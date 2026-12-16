import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { SPACE_MARGIN_BYTES, VerifierError, VerifierInstaller, type InstallProgress } from '../src/core/verifier/index.ts'
import { FakeCaches, fakeFetch, makeServed, type Faults } from './helpers/fakeWeb.ts'

const BASE = 'https://app.example/chess/'
function setup(faults: Faults = {}, served = makeServed(1), storage?: Parameters<typeof mk>[0]['storage']) {
  const log: string[] = []
  const caches = new FakeCaches()
  return { served, log, caches, ...mk({ fetch: fakeFetch(served, log, faults), caches, storage }) }
}
function mk(o: { fetch: typeof fetch; caches: FakeCaches; storage?: { estimate?: () => Promise<{ quota?: number; usage?: number }>; persist?: () => Promise<boolean> } }) {
  const installer = new VerifierInstaller({ fetch: o.fetch, caches: o.caches as unknown as CacheStorage, storage: o.storage, baseUrl: BASE, now: () => 1234 })
  return { installer }
}
const code = async (p: Promise<unknown>) => { try { await p } catch (e) { return (e as VerifierError).code } return 'ok' }

describe('T5: download, conferência e cache do verificador', () => {
  it('instala: confere tamanho e SHA-256, guarda os bytes exatos, marca conclusão e só fala com o próprio site', async () => {
    const { installer, caches, served, log } = setup({}, undefined, { estimate: async () => ({ quota: 5e9, usage: 1e6 }), persist: async () => true })
    const prog: InstallProgress[] = []
    const st = await installer.install({ onProgress: (p) => prog.push(p), requestPersist: true })
    expect(st).toMatchObject({ state: 'installed', engineId: 'Stockfish 19 WASM', installedAt: 1234, persisted: true })
    const [cache] = [...caches.stores.values()]
    expect(cache.entries.get('verifier/stockfish-19-single.wasm')!.body).toEqual(served.wasm)
    expect(cache.entries.get('verifier/stockfish-19-single.js')!.body).toEqual(served.js)
    expect(cache.entries.has('verifier/meta.json')).toBe(true)
    expect(log.every((u) => u.startsWith(BASE))).toBe(true)
    const dl = prog.filter((p) => p.phase === 'download').map((p) => p.receivedBytes)
    expect(dl.every((v, i) => i === 0 || v >= dl[i - 1])).toBe(true)
    expect(dl.at(-1)).toBe(served.js.length + served.wasm.length)
    expect(prog.at(-1)!.phase).toBe('finalize')
  })

  it('SHA-256 errado (mesmo tamanho): descartado, nada fica guardado', async () => {
    const { installer, caches } = setup({ flipByte: true })
    expect(await code(installer.install())).toBe('hash-mismatch')
    expect(caches.stores.size).toBe(0)
    expect((await installer.status()).state).toBe('not-installed')
  })

  it('download truncado ou tamanho anunciado errado: recusado', async () => {
    const a = setup({ truncate: true })
    expect(await code(a.installer.install())).toBe('size-mismatch')
    expect(a.caches.stores.size).toBe(0)
    const b = setup({ wrongContentLength: true })
    expect(await code(b.installer.install())).toBe('size-mismatch')
    expect(b.caches.stores.size).toBe(0)
  })

  it('falhas de rede/HTTP e manifesto ausente ou malformado têm código claro', async () => {
    expect(await code(setup({ status: { 'stockfish-19-single.wasm': 404 } }).installer.install())).toBe('download-failed')
    expect(await code(setup({ status: { 'manifest.json': 404 } }).installer.install())).toBe('manifest-invalid')
    expect(await code(setup({ manifestOverride: { format: 2 } }).installer.install())).toBe('manifest-invalid')
    const s = makeServed(1)
    const bad = { ...s.manifest, files: [{ ...s.manifest.files[0], sha256: 'zz' }, s.manifest.files[1]] }
    expect(await code(setup({ manifestOverride: bad }, s).installer.install())).toBe('manifest-invalid')
  })

  it('cancelar no meio do download: nada fica guardado', async () => {
    const ac = new AbortController()
    const { installer, caches } = setup({ onWasmBytes: (n) => { if (n > 200_000) ac.abort() } })
    expect(await code(installer.install({ signal: ac.signal }))).toBe('cancelled')
    expect(caches.stores.size).toBe(0)
    expect((await installer.status()).state).toBe('not-installed')
  })

  it('falha ao atualizar mantém a instalação anterior que funcionava', async () => {
    const caches = new FakeCaches()
    const v1 = makeServed(1), log: string[] = []
    const i1 = mk({ fetch: fakeFetch(v1, log), caches }).installer
    await i1.install()
    const v2 = makeServed(2)
    const i2 = mk({ fetch: fakeFetch(v2, log, { flipByte: true }), caches }).installer
    expect(await code(i2.install())).toBe('hash-mismatch')
    expect((await i2.status()).state).toBe('installed')
    await i1.verifyIntegrity() // a versão 1 continua íntegra
    // atualização boa troca a versão e apaga a antiga
    const i3 = mk({ fetch: fakeFetch(v2, log), caches }).installer
    await i3.install()
    expect(caches.stores.size).toBe(1)
    await i3.verifyIntegrity()
  })

  it('espaço insuficiente (estimativa): recusa ANTES de baixar os arquivos; sem estimativa, segue; erro de cota ao gravar', async () => {
    const served = makeServed(1)
    const total = served.manifest.files.reduce((a, f) => a + f.size, 0)
    const small = setup({}, served, { estimate: async () => ({ quota: total + SPACE_MARGIN_BYTES - 1, usage: 0 }) })
    const exact = setup({}, served, { estimate: async () => ({ quota: total + SPACE_MARGIN_BYTES, usage: 0 }) })
    expect(await code(exact.installer.install())).toBe('ok')
    expect(await code(small.installer.install())).toBe('insufficient-space')
    expect(small.log.map((u) => u.split('/').pop())).toEqual(['manifest.json'])
    expect(small.caches.stores.size).toBe(0)
    expect(await code(setup({}, undefined, {}).installer.install())).toBe('ok')
    const q = setup()
    q.caches.putError = Object.assign(new Error('cheio'), { name: 'QuotaExceededError' })
    expect(await code(q.installer.install())).toBe('insufficient-space')
    expect(q.caches.stores.size).toBe(0)
  })

  it('instalação interrompida (sem marcador) é "incomplete" e nunca "installed"; reinstalar limpa', async () => {
    const { installer, caches } = setup()
    const c = await caches.open('chess-analyzer-verifier-abc')
    await c.put('verifier/stockfish-19-single.wasm', new Response('pedaço'))
    expect((await installer.status()).state).toBe('incomplete')
    await installer.install()
    expect((await installer.status()).state).toBe('installed')
  })

  it('conteúdo adulterado após instalar: tamanho diferente = corrupt; mesmo tamanho = detectado por verifyIntegrity e apagado', async () => {
    const a = setup(); await a.installer.install()
    const cacheA = [...a.caches.stores.values()][0]
    const w = cacheA.entries.get('verifier/stockfish-19-single.wasm')!
    cacheA.entries.set('verifier/stockfish-19-single.wasm', { ...w, body: w.body.slice(0, w.body.length - 1) })
    expect((await a.installer.status()).state).toBe('corrupt')
    expect(await code(a.installer.verifyIntegrity())).toBe('corrupt')
    expect(a.caches.stores.size).toBe(0)

    const b = setup(); await b.installer.install()
    const cacheB = [...b.caches.stores.values()][0]
    const w2 = cacheB.entries.get('verifier/stockfish-19-single.wasm')!
    const t = w2.body.slice(); t[5] ^= 0xff
    cacheB.entries.set('verifier/stockfish-19-single.wasm', { ...w2, body: t })
    expect((await b.installer.status()).state).toBe('installed') // a checagem barata não vê
    expect(await code(b.installer.verifyIntegrity())).toBe('corrupt')
    expect((await b.installer.status()).state).toBe('not-installed')
  })

  it('remover libera tudo e não depende de nada mais', async () => {
    const { installer, caches } = setup(); await installer.install()
    await installer.remove()
    expect(caches.stores.size).toBe(0)
    expect((await installer.status()).state).toBe('not-installed')
    expect(await code(installer.verifyIntegrity())).toBe('not-installed')
  })

  it('navegador sem Cache Storage: "unsupported", sem tocar na análise', async () => {
    const i = new VerifierInstaller({ fetch: fakeFetch(makeServed(), []), caches: undefined as unknown as CacheStorage, baseUrl: BASE })
    expect(await code(i.install())).toBe('unsupported')
    expect((await i.status()).state).toBe('not-installed')
  })
})

describe('service worker não toca no verificador', () => {
  function run(url: string) {
    const listeners: Record<string, (e: unknown) => void> = {}
    const self = { location: { origin: 'https://app.example' }, addEventListener: (t: string, f: (e: unknown) => void) => { listeners[t] = f }, skipWaiting() {}, clients: { claim() {} } }
    const ctx = createContext({ self, caches: { match: async () => undefined, open: async () => ({ put() {} }) }, fetch: async () => new Response('x'), URL, Response })
    runInContext(readFileSync('public/sw.js', 'utf8'), ctx)
    let responded = false
    listeners.fetch({ request: { method: 'GET', url, mode: 'cors' }, respondWith: () => { responded = true } })
    return responded
  }
  it('arquivos em /verifier/ passam direto (sem cache do SW); o resto do site continua sendo atendido', () => {
    expect(run('https://app.example/chess/verifier/stockfish-19-single.wasm')).toBe(false)
    expect(run('https://app.example/chess/verifier/manifest.json')).toBe(false)
    expect(run('https://app.example/chess/index-abc.js')).toBe(true)
  })
})

// ---- Correção pós-revisão: nova tentativa nunca apaga a instalação funcional ----
import { createHash } from 'node:crypto'
import { manifestVersion } from '../src/core/verifier/index.ts'
import type { Served } from './helpers/fakeWeb.ts'

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
/** Mesmo .wasm, JavaScript diferente. */
function withOtherJs(s: Served, text: string): Served {
  const js = new TextEncoder().encode(text.repeat(500))
  return { ...s, js, manifest: { ...s.manifest, files: [{ name: s.manifest.files[0].name, size: js.length, sha256: sha(js) }, s.manifest.files[1]] } }
}
async function withInstalled(served = makeServed(1)) {
  const caches = new FakeCaches(), log: string[] = []
  const first = mk({ fetch: fakeFetch(served, log), caches }).installer
  const st = await first.install()
  expect(st.state).toBe('installed')
  const [name] = [...caches.stores.keys()]
  const snapshot = new Map([...caches.stores.get(name)!.entries].map(([k, v]) => [k, sha(v.body)]))
  /** A instalação anterior segue exatamente como estava: mesmo cache, mesmos bytes, funcional. */
  const assertIntact = async () => {
    expect(caches.stores.has(name)).toBe(true)
    const now = new Map([...caches.stores.get(name)!.entries].map(([k, v]) => [k, sha(v.body)]))
    expect(now).toEqual(snapshot)
    const s = await first.status()
    expect(s).toMatchObject({ state: 'installed', version: manifestVersion(served.manifest) })
    expect(await first.currentCacheName()).toBe(name)
    await first.verifyIntegrity()
  }
  return { caches, served, name, first, assertIntact, log }
}
const reinstall = (caches: FakeCaches, served: Served, faults: Faults, extra: { baseUrl?: string } = {}) =>
  new VerifierInstaller({ fetch: fakeFetch(served, [], faults), caches: caches as unknown as CacheStorage, baseUrl: extra.baseUrl ?? BASE, now: () => 5678 })

describe('reinstalar/atualizar nunca apaga a instalação funcional', () => {
  it('mesma versão reinstalada com FALHA de download: a anterior continua funcionando', async () => {
    const t = await withInstalled()
    expect(await code(reinstall(t.caches, t.served, { status: { 'stockfish-19-single.wasm': 503 } }).install())).toBe('download-failed')
    expect(t.caches.stores.size).toBe(1)
    await t.assertIntact()
    expect(await code(reinstall(t.caches, t.served, { truncate: true }).install())).toBe('size-mismatch')
    await t.assertIntact()
  })

  it('mesma versão reinstalada com CANCELAMENTO (no meio e antes de começar): a anterior continua funcionando', async () => {
    const t = await withInstalled()
    const ac = new AbortController()
    const i = reinstall(t.caches, t.served, { onWasmBytes: (n) => { if (n > 200_000) ac.abort() } })
    expect(await code(i.install({ signal: ac.signal }))).toBe('cancelled')
    expect(t.caches.stores.size).toBe(1)
    await t.assertIntact()
    const pre = new AbortController(); pre.abort()
    expect(await code(reinstall(t.caches, t.served, {}).install({ signal: pre.signal }))).toBe('cancelled')
    await t.assertIntact()
  })

  it('mesma versão reinstalada com SHA-256 ERRADO: a anterior continua funcionando', async () => {
    const t = await withInstalled()
    expect(await code(reinstall(t.caches, t.served, { flipByte: true }).install())).toBe('hash-mismatch')
    expect(t.caches.stores.size).toBe(1)
    await t.assertIntact()
  })

  it('mesma versão reinstalada com ERRO DE COTA (ao gravar e na estimativa): a anterior continua funcionando', async () => {
    const t = await withInstalled()
    const q = reinstall(t.caches, t.served, {})
    t.caches.putError = Object.assign(new Error('cheio'), { name: 'QuotaExceededError' })
    expect(await code(q.install())).toBe('insufficient-space')
    t.caches.putError = null
    expect(t.caches.stores.size).toBe(1)
    await t.assertIntact()
    const total = t.served.manifest.files.reduce((a, f) => a + f.size, 0)
    const small = new VerifierInstaller({ fetch: fakeFetch(t.served, []), caches: t.caches as unknown as CacheStorage, baseUrl: BASE, storage: { estimate: async () => ({ quota: total, usage: total }) } })
    expect(await code(small.install())).toBe('insufficient-space')
    await t.assertIntact()
  })

  it('.wasm igual e JavaScript diferente: versões diferentes, sem colisão; falha preserva o JS antigo; sucesso troca', async () => {
    const t = await withInstalled()
    const novo = withOtherJs(t.served, 'novo js\n')
    expect(manifestVersion(novo.manifest)).not.toBe(manifestVersion(t.served.manifest))
    expect(novo.manifest.files[1].sha256).toBe(t.served.manifest.files[1].sha256) // o .wasm é o mesmo
    // atualização com falha (SHA-256 do .js errado): a antiga fica
    const badJs: Served = { ...novo, js: new Uint8Array(novo.js).map((b, i) => (i === 3 ? b ^ 1 : b)) }
    expect(await code(reinstall(t.caches, badJs, {}).install())).toBe('hash-mismatch')
    await t.assertIntact()
    expect((await t.caches.stores.get(t.name)!.match('verifier/stockfish-19-single.js'))!.status).toBe(200)
    // atualização boa: troca de versão e a antiga sai
    const st = await reinstall(t.caches, novo, {}).install()
    expect(st).toMatchObject({ state: 'installed', version: manifestVersion(novo.manifest) })
    expect(t.caches.stores.size).toBe(1)
    expect(t.caches.stores.has(t.name)).toBe(false)
    const [only] = [...t.caches.stores.values()]
    expect(only.entries.get('verifier/stockfish-19-single.js')!.body).toEqual(novo.js)
  })

  it('durante a atualização, status()/currentCacheName()/readMeta() apontam para a instalação válida (a antiga); a antiga só sai depois da conclusão', async () => {
    const t = await withInstalled()
    const novo = withOtherJs(t.served, 'v2\n')
    const seen: Promise<unknown>[] = []
    const snaps: { names: string[]; newHasMeta: boolean }[] = []
    const inst = reinstall(t.caches, novo, {
      onWasmBytes: (n) => { if (n > 100_000 && seen.length === 0) seen.push(inst.status(), inst.currentCacheName(), inst.readMeta()) },
    })
    const st = await inst.install({
      onProgress: (p) => {
        if (p.phase !== 'finalize') return
        const names = [...t.caches.stores.keys()]
        snaps.push({ names, newHasMeta: names.filter((n) => n !== t.name).some((n) => t.caches.stores.get(n)!.entries.has('verifier/meta.json')) })
      },
    })
    const [mid, curName, meta] = (await Promise.all(seen)) as [{ state: string; version: string }, string, { version: string }]
    expect(mid).toMatchObject({ state: 'installed', version: manifestVersion(t.served.manifest) })
    expect(curName).toBe(t.name)
    expect(meta.version).toBe(manifestVersion(t.served.manifest))
    // no fim do download, as duas existem e a nova ainda NÃO tem marcador; a antiga ainda não saiu
    expect(snaps[0].names).toContain(t.name)
    expect(snaps[0].names).toHaveLength(2)
    expect(snaps[0].newHasMeta).toBe(false)
    // depois da conclusão: só a nova
    expect(st).toMatchObject({ state: 'installed', version: manifestVersion(novo.manifest) })
    expect(t.caches.stores.has(t.name)).toBe(false)
    expect(t.caches.stores.size).toBe(1)
  })

  it('duas instalações simultâneas: uma conclui, a outra é recusada (busy) sem interferir; remover durante instalação também', async () => {
    const caches = new FakeCaches(), served = makeServed(1), logA: string[] = [], logB: string[] = []
    const mkI = (log: string[]) => new VerifierInstaller({ fetch: fakeFetch(served, log), caches: caches as unknown as CacheStorage, baseUrl: BASE })
    const a = mkI(logA), b = mkI(logB)
    const pa = a.install()
    const results = await Promise.allSettled([b.install(), a.remove(), pa])
    expect((results[0] as PromiseRejectedResult).reason.code).toBe('busy')
    expect((results[1] as PromiseRejectedResult).reason.code).toBe('busy')
    expect(results[2].status).toBe('fulfilled')
    expect(logB).toEqual([]) // a recusada nem chegou à rede
    expect(caches.stores.size).toBe(1)
    expect((await a.status()).state).toBe('installed')
    await a.verifyIntegrity()
    // a exclusividade é liberada ao terminar (com sucesso ou falha)
    expect(await code(a.install())).toBe('ok')
    expect(await code(reinstall(caches, served, { flipByte: true }).install())).toBe('hash-mismatch')
    expect(await code(a.install())).toBe('ok')
    expect(caches.stores.size).toBe(1)
  })

  it('duas instalações simultâneas "entre abas" (Web Locks, endereços internos diferentes): uma só roda', async () => {
    let held = false
    const locks = {
      request: async <T,>(_n: string, _o: { ifAvailable: true }, cb: (l: unknown) => Promise<T>) => {
        if (held) return cb(null)
        held = true
        try { return await cb({}) } finally { held = false }
      },
    }
    const caches = new FakeCaches(), served = makeServed(1)
    const mkI = (base: string) => new VerifierInstaller({ fetch: fakeFetch(served, []), caches: caches as unknown as CacheStorage, baseUrl: base, locks })
    const r = await Promise.allSettled([mkI(BASE).install(), mkI('https://outra.example/').install()])
    const codes = r.map((x) => (x.status === 'fulfilled' ? 'ok' : (x.reason as VerifierError).code)).sort()
    expect(codes).toEqual(['busy', 'ok'])
    expect(caches.stores.size).toBe(1)
    expect(await code(mkI(BASE).install())).toBe('ok') // lock liberado
    expect(caches.stores.size).toBe(1)
  })

  it('duas instalações válidas ao mesmo tempo (parada entre marcar e limpar): vale a mais nova VÁLIDA; adulteração apaga só a que falhou', async () => {
    const t = await withInstalled()
    const clone = (n: string, installedAt: number) => {
      const src = t.caches.stores.get(t.name)!
      const c = new (src.constructor as new () => typeof src)()
      for (const [k, v] of src.entries) c.entries.set(k, { body: v.body.slice(), headers: new Headers(v.headers) })
      const meta = JSON.parse(new TextDecoder().decode(c.entries.get('verifier/meta.json')!.body))
      meta.installedAt = installedAt
      c.entries.set('verifier/meta.json', { body: new TextEncoder().encode(JSON.stringify(meta)), headers: new Headers() })
      t.caches.stores.set(n, c)
      return c
    }
    const newer = clone('chess-analyzer-verifier-zzz-novo', 9_999_999)
    expect((await t.first.status()) as { installedAt: number }).toMatchObject({ installedAt: 9_999_999 })
    expect(await t.first.currentCacheName()).toBe('chess-analyzer-verifier-zzz-novo')
    // a mais nova com tamanho errado: a status/currentCacheName passam a apontar para a anterior, que é válida
    const w = newer.entries.get('verifier/stockfish-19-single.wasm')!
    newer.entries.set('verifier/stockfish-19-single.wasm', { ...w, body: w.body.slice(1) })
    expect((await t.first.status()).state).toBe('installed')
    expect(await t.first.currentCacheName()).toBe(t.name)
    // restaurada com mesmo tamanho e conteúdo adulterado: SHA-256 apaga só a nova; a antiga fica
    const tam = w.body.slice(); tam[7] ^= 0xff
    newer.entries.set('verifier/stockfish-19-single.wasm', { ...w, body: tam })
    expect(await t.first.currentCacheName()).toBe('chess-analyzer-verifier-zzz-novo')
    expect(await code(t.first.verifyIntegrity())).toBe('corrupt')
    expect(t.caches.stores.has('chess-analyzer-verifier-zzz-novo')).toBe(false)
    await t.assertIntact()
  })

  it('resto de tentativa morta (sem marcador) não atrapalha o status e é limpo na próxima instalação', async () => {
    const t = await withInstalled()
    const dead = await t.caches.open('chess-analyzer-verifier-dead-1')
    await dead.put('verifier/stockfish-19-single.wasm', new Response('pedaço'))
    expect((await t.first.status()).state).toBe('installed')
    await t.assertIntact()
    await reinstall(t.caches, t.served, {}).install()
    expect(t.caches.stores.size).toBe(1)
    expect(t.caches.stores.has('chess-analyzer-verifier-dead-1')).toBe(false)
  })
})
