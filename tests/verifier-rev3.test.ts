import { describe, expect, it } from 'vitest'
import type { StockfishEngine } from '../src/core/engine/StockfishEngine.ts'
import { VerifierError, VerifierInstaller, loadVerifierEngine, manifestVersion, SPACE_MARGIN_BYTES } from '../src/core/verifier/index.ts'
import { FakeCaches, FakeLocks, fakeFetch, makeServed, type Faults, type Served } from './helpers/fakeWeb.ts'

// Revisão 3 da Etapa 3.3: (1) limpeza de instalação corrompida antes da checagem de espaço,
// (2) cancelamento durante a finalização, (3) leituras × instalação/remoção.
const BASE = 'https://app.example/chess/'
const WASM = 'verifier/stockfish-19-single.wasm'
const JS = 'verifier/stockfish-19-single.js'
const code = async (p: Promise<unknown>) => { try { await p } catch (e) { return e instanceof VerifierError ? e.code : `RAW:${(e as Error).message}` } return 'ok' }
const total = (s: Served) => s.manifest.files.reduce((n, f) => n + f.size, 0)

function mk(caches: FakeCaches, served: Served, o: { faults?: Faults; locks?: FakeLocks; quota?: number; now?: number } = {}) {
  return new VerifierInstaller({
    fetch: fakeFetch(served, [], o.faults), caches: caches as unknown as CacheStorage, baseUrl: BASE, now: () => o.now ?? 1,
    locks: o.locks as never,
    storage: o.quota === undefined ? undefined : { estimate: async () => ({ quota: o.quota, usage: caches.usage() }) },
  })
}
/** Cota tal que o novo download só cabe se o uso atual for no máximo `usageOk` bytes. */
const tightQuota = (s: Served, usageOk: number) => total(s) + SPACE_MARGIN_BYTES + usageOk
async function installed(seed = 1, now = 1) {
  const caches = new FakeCaches(), served = makeServed(seed)
  const i = mk(caches, served, { now })
  await i.install()
  return { caches, served, i, name: [...caches.stores.keys()][0] }
}
const entry = (c: FakeCaches, name: string, key: string) => c.stores.get(name)!.entries.get(key)!

describe('Problema 1: instalação comprovadamente inválida sai antes da checagem de espaço', () => {
  const cases: [string, (c: FakeCaches, n: string) => void, string][] = [
    ['arquivo ausente (.js apagado)', (c, n) => { c.stores.get(n)!.entries.delete(JS) }, 'corrupt'],
    ['arquivo ausente (.wasm apagado)', (c, n) => { c.stores.get(n)!.entries.delete(WASM) }, 'corrupt'],
    ['tamanho incorreto (.wasm truncado)', (c, n) => { const e = entry(c, n, WASM); e.body = e.body.slice(0, e.body.length - 7) }, 'corrupt'],
    ['registro meta.json ilegível', (c, n) => { entry(c, n, 'verifier/meta.json').body = new TextEncoder().encode('{lixo') }, 'corrupt'],
    ['conteúdo adulterado (mesmo tamanho)', (c, n) => { entry(c, n, WASM).body[100] ^= 0xff }, 'installed'],
  ]
  for (const [nome, corrupt, st] of cases) {
    it(`${nome}: nova instalação NÃO é recusada por falta de espaço`, async () => {
      const { caches, served, name } = await installed(1)
      corrupt(caches, name)
      const quota = tightQuota(served, 0) + 5_000 // só cabe se o cache inválido sair (uso restante mínimo ~22 KB > folga de 5 KB)
      const i2 = mk(caches, served, { quota, now: 2 })
      expect((await i2.status()).state).toBe(st) // a checagem barata vê (ou, no adulterado, não vê) o problema
      expect(await code(i2.install())).toBe('ok')
      expect(caches.stores.size).toBe(1)
      expect([...caches.stores.keys()][0]).not.toBe(name)
      expect(caches.orphans()).toEqual([])
      expect(await i2.status()).toMatchObject({ state: 'installed' })
      await i2.verifyIntegrity()
    })
  }

  it('instalação VÁLIDA nunca é apagada: sem espaço de verdade, recusa e preserva tudo', async () => {
    const { caches, served, name } = await installed(1)
    const before = caches.usage()
    const i2 = mk(caches, served, { quota: tightQuota(served, 0) + 5_000, now: 2 }) // uso da válida (~640 KB) não cabe
    expect(await code(i2.install())).toBe('insufficient-space')
    expect([...caches.stores.keys()]).toEqual([name])
    expect(caches.usage()).toBe(before)
    expect(await i2.status()).toMatchObject({ state: 'installed' })
    expect(await i2.currentCacheName()).toBe(name)
    await i2.verifyIntegrity()
  })

  it('cache inválido ao lado de uma instalação válida: só o inválido sai (discardIncomplete)', async () => {
    const { caches, i, name } = await installed(1, 10)
    const bad = 'chess-analyzer-verifier-xxxx-copia'
    const copy = await caches.open(bad) as never as { entries: Map<string, unknown> }
    for (const [k, v] of caches.stores.get(name)!.entries) copy.entries.set(k, { body: v.body.slice(), headers: v.headers })
    caches.stores.get(bad)!.entries.delete(JS)
    await i.discardIncomplete()
    expect([...caches.stores.keys()]).toEqual([name])
    await i.verifyIntegrity()
  })

  it('exclusividade preservada: limpeza durante instalação em andamento é recusada (busy)', async () => {
    const caches = new FakeCaches(), served = makeServed(1)
    const i = mk(caches, served)
    const inst = i.install()
    expect(await code(i.discardIncomplete())).toBe('busy')
    expect(await code(i.remove())).toBe('busy')
    await inst
    expect((await i.status()).state).toBe('installed')
  })
})

describe('Problema 2: cancelamento na finalização', () => {
  it('cancelar ao chegar em "finalize": cancelled, instalação anterior intacta, sem órfãos', async () => {
    const { caches, served, i: prev, name } = await installed(1, 1)
    const ac = new AbortController()
    const served2 = makeServed(2)
    const i2 = mk(caches, served2, { now: 2 })
    expect(await code(i2.install({ signal: ac.signal, onProgress: (p) => { if (p.phase === 'finalize') ac.abort() } }))).toBe('cancelled')
    expect([...caches.stores.keys()]).toEqual([name])
    expect(caches.orphans()).toEqual([])
    expect(await prev.status()).toMatchObject({ state: 'installed', version: manifestVersion(served.manifest) })
    expect(await i2.currentCacheName()).toBe(name)
    await prev.verifyIntegrity()
  })

  it('cancelar ao chegar em "finalize" sem instalação anterior: nada fica', async () => {
    const caches = new FakeCaches(), ac = new AbortController()
    const i = mk(caches, makeServed(1))
    expect(await code(i.install({ signal: ac.signal, onProgress: (p) => { if (p.phase === 'finalize') ac.abort() } }))).toBe('cancelled')
    expect(caches.stores.size).toBe(0)
    expect((await i.status()).state).toBe('not-installed')
  })

  it('cancelar DURANTE a gravação do meta.json: cancelled, anterior intacta', async () => {
    const { caches, served, i: prev, name } = await installed(1, 1)
    const ac = new AbortController()
    caches.rules.onPut = (_c, key) => { if (key === 'verifier/meta.json') ac.abort() }
    const i2 = mk(caches, makeServed(2), { now: 2 })
    expect(await code(i2.install({ signal: ac.signal }))).toBe('cancelled')
    caches.rules = {}
    expect([...caches.stores.keys()]).toEqual([name])
    expect(await prev.status()).toMatchObject({ state: 'installed', version: manifestVersion(served.manifest) })
    await prev.verifyIntegrity()
  })

  it('cancelar na finalização E falhar ao apagar o cache novo: a tentativa cancelada não vira a instalação ativa', async () => {
    const { caches, served, i: prev, name } = await installed(1, 1)
    const ac = new AbortController()
    caches.rules.onPut = (_c, key) => { if (key === 'verifier/meta.json') ac.abort() }
    caches.deleteFails = true
    const i2 = mk(caches, makeServed(2), { now: 2 })
    expect(await code(i2.install({ signal: ac.signal }))).toBe('cancelled')
    caches.rules = {}
    expect(await prev.status()).toMatchObject({ state: 'installed', version: manifestVersion(served.manifest) })
    expect(await prev.currentCacheName()).toBe(name)
    caches.deleteFails = false
    await prev.discardIncomplete() // o resto sem marcador é limpo
    expect([...caches.stores.keys()]).toEqual([name])
  })

  it('depois do ponto de confirmação, cancelar NÃO desfaz: instalação nova vale e a antiga sai', async () => {
    const { caches, i: prev, name } = await installed(1, 1)
    const served2 = makeServed(2), ac = new AbortController()
    const i2 = mk(caches, served2, { now: 2 })
    caches.onDelete = (n) => { if (n === name) ac.abort() } // limpeza da versão antiga acontece APÓS a confirmação
    const st = await i2.install({ signal: ac.signal })
    expect(st).toMatchObject({ state: 'installed', version: manifestVersion(served2.manifest) })
    expect(ac.signal.aborted).toBe(true)
    expect(caches.stores.size).toBe(1)
    expect(caches.stores.has(name)).toBe(false)
    expect(await prev.status()).toMatchObject({ version: manifestVersion(served2.manifest) })
    await i2.verifyIntegrity()
  })
})

describe('Problema 3: leituras × instalação/remoção', () => {
  it('verifyIntegrity × remove: a remoção é recusada (busy); a verificação termina; nada é recriado', async () => {
    const { caches, i, name } = await installed(1)
    let rm: Promise<unknown> | undefined
    await i.verifyIntegrity({ onProgress: () => { rm ??= i.remove().catch((e) => e) } })
    expect((await rm) as VerifierError).toMatchObject({ code: 'busy' })
    expect([...caches.stores.keys()]).toEqual([name])
    expect(caches.orphans()).toEqual([])
    await i.remove() // depois da leitura, remover funciona
    expect(caches.stores.size).toBe(0)
  })

  it('verifyIntegrity depois de remove: not-installed e NENHUM cache vazio é recriado', async () => {
    const { caches, i } = await installed(1)
    await i.remove()
    expect(await code(i.verifyIntegrity())).toBe('not-installed')
    expect(caches.stores.size).toBe(0)
  })

  it('verifyIntegrity × atualização: atualização recusada (busy) durante a leitura; instalação intacta', async () => {
    const { caches, served, i, name } = await installed(1)
    const i2 = mk(caches, makeServed(2), { now: 2 })
    let up: Promise<unknown> | undefined
    await i.verifyIntegrity({ onProgress: () => { up ??= i2.install().catch((e) => e) } })
    expect((await up) as VerifierError).toMatchObject({ code: 'busy' })
    expect([...caches.stores.keys()]).toEqual([name])
    expect(await i.status()).toMatchObject({ version: manifestVersion(served.manifest) })
  })

  it('atualização × verifyIntegrity: leitura durante a instalação é recusada (busy); a atualização conclui', async () => {
    const { caches, i } = await installed(1)
    const served2 = makeServed(2)
    const i2 = mk(caches, served2, { now: 2 })
    let rd: Promise<unknown> | undefined
    const st = await i2.install({ onProgress: (p) => { if (p.phase === 'download') rd ??= i.verifyIntegrity().catch((e) => e) } })
    expect((await rd) as VerifierError).toMatchObject({ code: 'busy' })
    expect(st).toMatchObject({ state: 'installed', version: manifestVersion(served2.manifest) })
    expect(caches.stores.size).toBe(1)
    await i2.verifyIntegrity()
  })

  const fakeEngine = (id: string, during?: () => Promise<void>) => () => ({
    init: async () => { await during?.() }, info: () => ({ id }), terminate: () => undefined,
  } as unknown as StockfishEngine)

  it('loadVerifierEngine × remove (na verificação e na criação do motor): remove recusada; motor carrega; depois remove funciona', async () => {
    const { caches, served, i, name } = await installed(1)
    const results: unknown[] = []
    const ld = await loadVerifierEngine(i, {
      onVerifyProgress: () => { if (results.length === 0) { results.push('v'); void i.remove().catch((e) => results.push(e)) } },
      createEngine: fakeEngine(served.manifest.engineId, async () => { await i.remove().catch((e) => results.push(e)) }),
    })
    expect(results.slice(1).map((e) => (e as VerifierError).code)).toEqual(['busy', 'busy'])
    expect(ld.engineId).toBe(served.manifest.engineId)
    expect([...caches.stores.keys()]).toEqual([name])
    ld.dispose()
    await i.remove()
    expect(caches.stores.size).toBe(0)
  })

  it('loadVerifierEngine × atualização: atualização recusada durante o carregamento; motor é o da versão que estava instalada', async () => {
    const { caches, served, i } = await installed(1)
    const i2 = mk(caches, makeServed(2), { now: 2 })
    let up: unknown
    const ld = await loadVerifierEngine(i, {
      createEngine: fakeEngine(served.manifest.engineId, async () => { up = await i2.install().catch((e) => e) }),
    })
    expect((up as VerifierError).code).toBe('busy')
    ld.dispose()
    expect(caches.stores.size).toBe(1)
    expect(await i.status()).toMatchObject({ version: manifestVersion(served.manifest) })
  })

  it('atualização × loadVerifierEngine: carregamento recusado (busy) durante a instalação', async () => {
    const { caches, i } = await installed(1)
    const served2 = makeServed(2)
    const i2 = mk(caches, served2, { now: 2 })
    let ld: Promise<unknown> | undefined
    await i2.install({ onProgress: (p) => { if (p.phase === 'download') ld ??= loadVerifierEngine(i, { createEngine: fakeEngine('x') }).catch((e) => e) } })
    expect((await ld) as VerifierError).toMatchObject({ code: 'busy' })
    expect(caches.stores.size).toBe(1)
  })

  it('duas leituras simultâneas: ambas concluem, nada é apagado', async () => {
    const { caches, i, name } = await installed(1)
    const i2 = mk(caches, makeServed(1))
    const r = await Promise.all([i.verifyIntegrity(), i2.verifyIntegrity(), i.verifyIntegrity()].map(code))
    expect(r).toEqual(['ok', 'ok', 'ok'])
    expect([...caches.stores.keys()]).toEqual([name])
  })

  it('falha de leitura concorrente (conteúdo adulterado) apaga só a instalação adulterada, nunca outra válida', async () => {
    const { caches, i, name } = await installed(1)
    entry(caches, name, WASM).body[5] ^= 1
    expect(await code(i.verifyIntegrity())).toBe('corrupt')
    expect(caches.stores.size).toBe(0)
    expect(caches.orphans()).toEqual([])
  })

  it('entre abas (Web Locks): outra aba escrevendo bloqueia leitura; outra aba lendo permite leitura e bloqueia escrita', async () => {
    const locks = new FakeLocks()
    const caches = new FakeCaches(), served = makeServed(1)
    const i = mk(caches, served, { locks })
    await i.install()
    const rel = locks.hold('chess-analyzer-verifier', 'exclusive')
    expect(await code(i.verifyIntegrity())).toBe('busy')
    expect(await code(loadVerifierEngine(i, { createEngine: fakeEngine(served.manifest.engineId) }))).toBe('busy')
    rel()
    await Promise.resolve()
    const relR = locks.hold('chess-analyzer-verifier', 'shared')
    expect(await code(i.verifyIntegrity())).toBe('ok')
    expect(await code(i.install())).toBe('busy')
    expect(await code(i.remove())).toBe('busy')
    relR()
    await Promise.resolve()
    expect(await code(i.remove())).toBe('ok')
    expect(caches.stores.size).toBe(0)
  })

  it('status(), currentCacheName() e verifyIntegrity() coerentes depois de cada cenário', async () => {
    const { caches, served, i, name } = await installed(1)
    await i.verifyIntegrity()
    expect(await i.status()).toMatchObject({ state: 'installed', version: manifestVersion(served.manifest) })
    expect(await i.currentCacheName()).toBe(name)
    expect(caches.orphans()).toEqual([])
  })
})

// ───────────────────────── Revisão 4 ─────────────────────────
describe('Revisão 4 — problema 1: leitura que detecta adulteração não apaga o cache enquanto outra o usa', () => {
  const tamper = (c: FakeCaches, name: string) => { entry(c, name, WASM).body[50] ^= 0xff }
  const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r }); return { p, open } }

  it('leitor B usando o cache enquanto A detecta adulteração: B continua lendo; o cache só sai depois que todos terminam', async () => {
    const { caches, i, name } = await installed(1)
    tamper(caches, name)
    const g = gate(), started = gate()
    const b = i.withRead(async (s) => { started.open(); await g.p; return (await s.file('stockfish-19-single.js')).arrayBuffer().then((x) => x.byteLength) })
    await started.p
    let kept = false
    try { expect(await code(i.verifyIntegrity())).toBe('corrupt'); kept = caches.stores.has(name) } finally { g.open() } // A detecta
    expect(kept).toBe(true)                                  // mas NÃO apagou: B ainda usa
    expect(await code(b)).toBe('ok')                        // B leu sem erro
    expect(caches.stores.size).toBe(0)                      // última leitura saiu → invalidação concluída
    expect(caches.orphans()).toEqual([])
  })

  it('o mesmo com loadVerifierEngine como leitor B (motor iniciando) e A detectando', async () => {
    const { caches, served, i, name } = await installed(1)
    tamper(caches, name) // só o .wasm; B não confere o hash (verifyHash:false) e usa o cache
    const g = gate(), started = gate()
    const b = loadVerifierEngine(i, { verifyHash: false, createEngine: () => ({
      init: async () => { started.open(); await g.p }, info: () => ({ id: served.manifest.engineId }), terminate: () => undefined,
    } as unknown as StockfishEngine) })
    await started.p
    let kept = false
    try { expect(await code(i.verifyIntegrity())).toBe('corrupt'); kept = caches.stores.has(name) } finally { g.open() }
    expect(kept).toBe(true)
    const ld = await b
    ld.dispose()
    expect(caches.stores.size).toBe(0)
  })

  it('nunca apaga instalação nova/válida por engano: nome pendente obsoleto não atinge a versão 2', async () => {
    const locks = new FakeLocks()
    const caches = new FakeCaches(), s1 = makeServed(1), s2 = makeServed(2)
    const i = mk(caches, s1, { locks })
    await i.install()
    const [name1] = [...caches.stores.keys()]
    tamper(caches, name1)
    const otherTab = locks.hold('chess-analyzer-verifier', 'shared') // outra aba lendo
    expect(await code(i.verifyIntegrity())).toBe('corrupt')
    expect(caches.stores.has(name1)).toBe(true)                      // adiado: outra aba usa
    otherTab(); await Promise.resolve()
    const i2 = mk(caches, s2, { locks, now: 5 })
    await i2.install()                                               // a v2 entra (a v1 adulterada sai na limpeza pós-confirmação)
    const [name2] = [...caches.stores.keys()]
    expect(name2).not.toBe(name1)
    expect(await code(i.verifyIntegrity())).toBe('ok')               // qualquer leitura seguinte tenta a pendência
    expect([...caches.stores.keys()]).toEqual([name2])
    expect(await i.status()).toMatchObject({ state: 'installed', version: manifestVersion(s2.manifest) })
  })

  it('entre abas (Web Locks): outra aba lendo adia a exclusão; ela ocorre na próxima operação depois que a outra sai', async () => {
    const locks = new FakeLocks()
    const caches = new FakeCaches(), served = makeServed(1)
    const i = mk(caches, served, { locks })
    await i.install()
    const [name] = [...caches.stores.keys()]
    tamper(caches, name)
    const other = locks.hold('chess-analyzer-verifier', 'shared')
    expect(await code(i.verifyIntegrity())).toBe('corrupt')
    expect(caches.stores.has(name)).toBe(true)
    other(); await Promise.resolve()
    expect(await code(i.verifyIntegrity())).toBe('corrupt') // detecta de novo e agora consegue apagar
    expect(caches.stores.size).toBe(0)
  })

  it('duas leituras detectando a mesma adulteração ao mesmo tempo: sem erro bruto, nada mais é apagado, sem órfãos', async () => {
    const { caches, i, name } = await installed(1)
    tamper(caches, name)
    const r = await Promise.all([i.verifyIntegrity(), i.verifyIntegrity()].map(code))
    expect(r).toEqual(['corrupt', 'corrupt'])
    expect(caches.stores.size).toBe(0)
    expect(caches.orphans()).toEqual([])
  })
})

describe('Revisão 4 — problema 2: loadVerifierEngine decide DENTRO da operação protegida', () => {
  const eng = (id = 'Stockfish 19 WASM') => () => ({ init: async () => undefined, info: () => ({ id }), terminate: () => undefined } as unknown as StockfishEngine)

  it('primeira instalação em andamento (sem instalação anterior): carregar → busy (não corrupt)', async () => {
    const caches = new FakeCaches(), served = makeServed(1)
    const i = mk(caches, served)
    let ld: Promise<unknown> | undefined, seen = ''
    await i.install({ onProgress: (p) => { if (p.phase === 'download') ld ??= (async () => { seen = (await i.status()).state; return code(loadVerifierEngine(i, { createEngine: eng() })) })() } })
    expect(seen).toBe('incomplete')          // o estado que enganava a checagem antecipada
    expect(await ld).toBe('busy')
    expect((await i.status()).state).toBe('installed')
  })

  it('atualização em andamento: carregar → busy; depois da atualização carrega a versão nova', async () => {
    const { caches } = await installed(1)
    const served2 = makeServed(2), i2 = mk(caches, served2, { now: 2 })
    let ld: Promise<string> | undefined
    await i2.install({ onProgress: (p) => { if (p.phase === 'download') ld ??= code(loadVerifierEngine(i2, { createEngine: eng() })) } })
    expect(await ld).toBe('busy')
    const l = await loadVerifierEngine(i2, { createEngine: eng() })
    l.dispose()
  })

  it('remoção em andamento: carregar → busy; depois da remoção → not-installed', async () => {
    const { caches, i } = await installed(1)
    let ld: Promise<string> | undefined
    caches.onDelete = () => { ld ??= code(loadVerifierEngine(i, { createEngine: eng() })) }
    await i.remove()
    expect(await ld).toBe('busy')
    expect(await code(loadVerifierEngine(i, { createEngine: eng() }))).toBe('not-installed')
    expect(caches.stores.size).toBe(0)
  })

  it('carregamentos simultâneos: ambos concluem', async () => {
    const { i } = await installed(1)
    const r = await Promise.all([loadVerifierEngine(i, { createEngine: eng() }), loadVerifierEngine(i, { createEngine: eng() })])
    r.forEach((x) => x.dispose())
    expect(r).toHaveLength(2)
  })

  it('sem nada instalado: not-installed; resto de instalação morta (sem marcador) e nada rodando: corrupt', async () => {
    const caches = new FakeCaches(), served = makeServed(1), i = mk(caches, served)
    expect(await code(loadVerifierEngine(i, { createEngine: eng() }))).toBe('not-installed')
    await caches.open('chess-analyzer-verifier-dead-1')
    expect(await code(loadVerifierEngine(i, { createEngine: eng() }))).toBe('corrupt')
    expect(caches.stores.has('chess-analyzer-verifier-dead-1')).toBe(true) // carregar nunca apaga por conta própria
  })
})
