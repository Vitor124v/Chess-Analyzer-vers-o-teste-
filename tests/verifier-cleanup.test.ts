import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { VerifierError, VerifierInstaller, manifestVersion, parseManifest, SPACE_MARGIN_BYTES } from '../src/core/verifier/index.ts'
import { FakeCaches, fakeFetch, makeServed, type Faults, type Served } from './helpers/fakeWeb.ts'

// Auditoria de limpeza: TODAS as saídas de install() (e a instalação anterior) — cancelamento, rede, SHA-256,
// cota, falha ao gravar meta.json, gravação silenciosamente curta, falha ao apagar e concorrência.
const BASE = 'https://app.example/chess/'
const quota = () => Object.assign(new Error('cheio'), { name: 'QuotaExceededError' })
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const code = async (p: Promise<unknown>) => { try { await p } catch (e) { return e instanceof VerifierError ? e.code : `RAW:${(e as Error).message}` } return 'ok' }
const mkI = (caches: FakeCaches, served: Served, faults: Faults = {}, extra: Partial<ConstructorParameters<typeof VerifierInstaller>[0]> = {}) =>
  new VerifierInstaller({ fetch: fakeFetch(served, [], faults), caches: caches as unknown as CacheStorage, baseUrl: BASE, now: () => 1, ...extra })

async function withPrev() {
  const caches = new FakeCaches(), served = makeServed(1)
  const prev = mkI(caches, served)
  await prev.install()
  const [name] = [...caches.stores.keys()]
  const snap = new Map([...caches.stores.get(name)!.entries].map(([k, v]) => [k, sha(v.body)]))
  const intact = async () => {
    expect([...caches.stores.keys()]).toEqual([name])
    expect(new Map([...caches.stores.get(name)!.entries].map(([k, v]) => [k, sha(v.body)]))).toEqual(snap)
    expect(await prev.status()).toMatchObject({ state: 'installed', version: manifestVersion(served.manifest) })
    expect(await prev.currentCacheName()).toBe(name)
    await prev.verifyIntegrity()
  }
  return { caches, served, prev, name, intact }
}

type Scenario = { nome: string; esperado: string; setup: (c: FakeCaches, ac: AbortController) => Faults; pre?: (c: FakeCaches) => void; signal?: boolean }
const metaFail = (err: Error) => (c: FakeCaches) => { c.rules.failKey = { key: 'verifier/meta.json', err } }
const SCENARIOS: Scenario[] = [
  { nome: 'cancelamento no meio do download', esperado: 'cancelled', signal: true, setup: (_c, ac) => ({ onWasmBytes: (n) => { if (n > 200_000) ac.abort() } }) },
  { nome: 'interrupção de rede no meio do fluxo', esperado: 'download-failed', setup: () => ({ networkErrorAt: 200_000 }) },
  { nome: 'rede fora do ar ao pedir o .wasm', esperado: 'download-failed', setup: () => ({ fetchRejects: true }) },
  { nome: 'HTTP 503', esperado: 'download-failed', setup: () => ({ status: { 'stockfish-19-single.wasm': 503 } }) },
  { nome: 'SHA-256 errado (mesmo tamanho)', esperado: 'hash-mismatch', setup: () => ({ flipByte: true }) },
  { nome: 'download truncado', esperado: 'size-mismatch', setup: () => ({ truncate: true }) },
  { nome: 'QuotaExceededError em cache.put do .wasm', esperado: 'insufficient-space', setup: () => ({}), pre: (c) => { c.rules.failKey = { key: 'verifier/stockfish-19-single.wasm', err: quota() } } },
  { nome: 'QuotaExceededError em cache.put do .js', esperado: 'insufficient-space', setup: () => ({}), pre: (c) => { c.rules.failKey = { key: 'verifier/stockfish-19-single.js', err: quota() } } },
  { nome: 'QuotaExceededError ao gravar meta.json', esperado: 'insufficient-space', setup: () => ({}), pre: metaFail(quota()) },
  { nome: 'erro qualquer ao gravar meta.json', esperado: 'download-failed', setup: () => ({}), pre: metaFail(new Error('disco com defeito')) },
  { nome: 'gravação silenciosamente curta (put "ok" com menos bytes)', esperado: 'size-mismatch', setup: () => ({}), pre: (c) => { c.rules.truncateKey = 'verifier/stockfish-19-single.wasm' } },
]

describe('limpeza: cada saída de install() sem instalação anterior não deixa NADA', () => {
  for (const sc of SCENARIOS) {
    it(sc.nome, async () => {
      const caches = new FakeCaches(), served = makeServed(1), ac = new AbortController()
      sc.pre?.(caches)
      const i = mkI(caches, served, sc.setup(caches, ac))
      expect(await code(i.install({ signal: sc.signal ? ac.signal : undefined }))).toBe(sc.esperado)
      expect(caches.stores.size).toBe(0)
      expect(caches.orphans()).toEqual([])
      expect((await i.status()).state).toBe('not-installed')
      // e uma nova tentativa normal funciona
      caches.rules = {}
      expect(await code(mkI(caches, served).install())).toBe('ok')
    })
  }
})

describe('limpeza + preservação: cada saída com instalação anterior funcional', () => {
  for (const sc of SCENARIOS) {
    it(sc.nome, async () => {
      const t = await withPrev(), ac = new AbortController()
      sc.pre?.(t.caches)
      const nova = mkI(t.caches, makeServed(2), sc.setup(t.caches, ac)) // versão diferente: coexistiriam
      expect(await code(nova.install({ signal: sc.signal ? ac.signal : undefined }))).toBe(sc.esperado)
      t.caches.rules = {}
      expect(t.caches.orphans()).toEqual([])
      await t.intact()
    })
  }
})

describe('falhas durante a própria limpeza', () => {
  it('falha ao apagar o cache da tentativa: o erro ORIGINAL é preservado, a instalação anterior continua e a próxima instalação limpa o resto', async () => {
    const t = await withPrev()
    t.caches.deleteFails = true
    const nova = mkI(t.caches, makeServed(2), { flipByte: true })
    expect(await code(nova.install())).toBe('hash-mismatch') // não vira "falha ao apagar"
    const orfaos = t.caches.orphans()
    expect(orfaos.length).toBeLessThanOrEqual(1) // risco residual (apagar falhou), sem tocar na anterior
    expect((await t.prev.status()).state).toBe('installed')
    expect(await t.prev.currentCacheName()).toBe(t.name)
    t.caches.deleteFails = false
    expect(await code(mkI(t.caches, makeServed(1)).install())).toBe('ok')
    expect(t.caches.orphans()).toEqual([])
    expect(t.caches.stores.size).toBe(1)
  })

  it('falha ao apagar a versão ANTIGA depois de concluir a nova: a instalação nova vale e install() NÃO falha', async () => {
    const t = await withPrev()
    t.caches.deleteFails = new Set([t.name])
    const novo = makeServed(2)
    const st = await code(mkI(t.caches, novo, {}, { now: () => 2 }).install()) // instalada DEPOIS da anterior (now=1)
    expect(st).toBe('ok')
    const s = await t.prev.status()
    expect(s).toMatchObject({ state: 'installed', version: manifestVersion(novo.manifest) })
    expect(t.caches.stores.size).toBe(2) // a antiga ficou (apagar falhou), mas a válida mais nova é a nova
    t.caches.deleteFails = false
    await mkI(t.caches, novo).install()
    expect(t.caches.stores.size).toBe(1)
  })
})

describe('restos de uma aba fechada no meio do download (sem catch para limpar)', () => {
  const orfao = async (caches: FakeCaches, bytes: number) => {
    const c = await caches.open('chess-analyzer-verifier-dead-9')
    await c.put('verifier/stockfish-19-single.wasm', new Response(new Uint8Array(bytes)))
  }
  it('o resto não vira "instalado", e uma instalação com instalação anterior continua válida', async () => {
    const t = await withPrev()
    await orfao(t.caches, 1000)
    expect((await t.prev.status()).state).toBe('installed')
    expect(t.caches.orphans()).toEqual(['chess-analyzer-verifier-dead-9'])
  })
  it('o resto NÃO impede a instalação por falta de espaço: é limpo ANTES da checagem de espaço', async () => {
    const caches = new FakeCaches(), served = makeServed(1)
    const total = served.manifest.files.reduce((a, f) => a + f.size, 0)
    await orfao(caches, total) // um download quase completo que ficou para trás
    const storage = { estimate: async () => ({ quota: total + SPACE_MARGIN_BYTES + 1000, usage: caches.usage() }) }
    const i = mkI(caches, served, {}, { storage })
    expect(await code(i.install())).toBe('ok')
    expect(caches.stores.size).toBe(1)
  })
  it('discardIncomplete() limpa os restos sem instalar nada e nunca toca numa instalação válida', async () => {
    const t = await withPrev()
    await orfao(t.caches, 1000)
    await t.prev.discardIncomplete()
    expect(t.caches.orphans()).toEqual([])
    await t.intact()
  })
  it('discardIncomplete() recusa (busy) durante uma instalação em andamento e não apaga o cache dela', async () => {
    const caches = new FakeCaches(), served = makeServed(1)
    let r: Promise<unknown> | undefined
    const a = mkI(caches, served, { onWasmBytes: (n) => { if (n > 100_000 && !r) r = a.discardIncomplete().then(() => 'ok', (e: VerifierError) => e.code) } })
    expect(await code(a.install())).toBe('ok')
    expect(await r).toBe('busy')
    expect(caches.stores.size).toBe(1)
  })
})

describe('erro de cota para o download cedo (não baixa 95 MiB para só então falhar)', () => {
  it('quota no put do .wasm interrompe a leitura da rede', async () => {
    const caches = new FakeCaches(), served = makeServed(1, 3_000_000)
    caches.rules.failKey = { key: 'verifier/stockfish-19-single.wasm', err: quota() }
    let sent = 0, cancelled = false
    const i = mkI(caches, served, { onWasmBytes: (n) => { sent = n }, onWasmCancel: () => { cancelled = true } })
    expect(await code(i.install())).toBe('insufficient-space')
    expect(sent).toBeLessThan(served.wasm.length)
    expect(cancelled).toBe(true)
    expect(caches.stores.size).toBe(0)
  })
})

describe('duas instalações simultâneas com instalação anterior, uma delas falhando', () => {
  it('a segunda é recusada (busy), a primeira falha e limpa só o que é dela; a anterior sobrevive; depois tudo volta ao normal', async () => {
    const t = await withPrev()
    const falha = mkI(t.caches, makeServed(2), { flipByte: true })
    const outra = mkI(t.caches, makeServed(2))
    const r = await Promise.allSettled([falha.install(), outra.install()])
    expect([(r[0] as PromiseRejectedResult).reason.code, (r[1] as PromiseRejectedResult).reason.code]).toEqual(['hash-mismatch', 'busy'])
    expect(t.caches.orphans()).toEqual([])
    await t.intact()
    expect(await code(mkI(t.caches, makeServed(2)).install())).toBe('ok')
    expect(t.caches.stores.size).toBe(1)
  })
})

describe('validação do manifesto e dos arquivos ANTES de gravar meta.json', () => {
  it('no instante em que meta.json é gravado, TODOS os arquivos do manifesto já estão no cache, com tamanho e SHA-256 corretos', async () => {
    const caches = new FakeCaches(), served = makeServed(1)
    const snaps: { name: string; size: number; ok: boolean }[] = []
    caches.rules.onPut = (cache, key) => {
      if (key !== 'verifier/meta.json') return
      for (const f of served.manifest.files) {
        const e = cache.entries.get(`verifier/${f.name}`)
        snaps.push({ name: f.name, size: e?.body.length ?? -1, ok: !!e && e.body.length === f.size && sha(e.body) === f.sha256 })
      }
    }
    await mkI(caches, served).install()
    expect(snaps.map((s) => s.name).sort()).toEqual(served.manifest.files.map((f) => f.name).sort())
    expect(snaps.every((s) => s.ok)).toBe(true)
  })

  it('basta UM arquivo do manifesto estar errado (tamanho ou SHA-256) para que meta.json nunca seja gravado', async () => {
    for (const bad of ['js', 'wasm'] as const) {
      const caches = new FakeCaches(), served = makeServed(1)
      const puts: string[] = []
      caches.rules.onPut = (_c, key) => { puts.push(key) }
      const m = structuredClone(served.manifest)
      const f = m.files.find((x) => x.name.endsWith(bad))!
      f.sha256 = f.sha256.replace(/^./, f.sha256[0] === '0' ? '1' : '0') // manifesto promete outro hash
      const r = await code(mkI(caches, { ...served, manifest: m }).install())
      expect(r).toBe('hash-mismatch')
      expect(puts).not.toContain('verifier/meta.json')
      expect(caches.stores.size).toBe(0)
      const m2 = structuredClone(served.manifest)
      m2.files.find((x) => x.name.endsWith(bad))!.size += 1 // manifesto promete outro tamanho
      const caches2 = new FakeCaches(), puts2: string[] = []
      caches2.rules.onPut = (_c, key) => { puts2.push(key) }
      expect(await code(mkI(caches2, { ...served, manifest: m2 }).install())).toBe('size-mismatch')
      expect(puts2).not.toContain('verifier/meta.json')
    }
  })

  it('o manifesto é validado por inteiro: nome fora do padrão, duplicado, tamanho ou SHA-256 inválidos em QUALQUER arquivo', () => {
    const s = makeServed(1)
    const extra = (o: object) => ({ ...s.manifest, files: [...s.manifest.files, { name: 'extra.bin', size: 10, sha256: 'a'.repeat(64), ...o }] })
    expect(() => parseManifest(extra({}))).not.toThrow()
    for (const o of [{ name: '../x' }, { name: 'a/b' }, { name: '' }, { size: 0 }, { size: 1.5 }, { size: -3 }, { sha256: 'xyz' }, { name: 'stockfish-19-single.js' }]) {
      expect(() => parseManifest(extra(o)), JSON.stringify(o)).toThrow(VerifierError)
    }
    expect(() => parseManifest({ ...s.manifest, files: s.manifest.files.slice(0, 1) })).toThrow(VerifierError)
  })
})
