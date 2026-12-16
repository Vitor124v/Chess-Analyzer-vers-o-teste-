import { createHash, randomBytes } from 'node:crypto'
import type { VerifierManifest } from '../../src/core/verifier/index.ts'

// Cache Storage e fetch falsos, só para testar o instalador (o Chrome real é testado em scripts/verifier-browser.mjs).
/** Regras de falha injetáveis no Cache Storage falso. */
export interface CacheRules {
  /** put() desta chave rejeita com este erro (ex.: QuotaExceededError). */
  failKey?: { key: string; err: Error }
  /** put() desta chave "funciona", mas grava menos bytes (falha silenciosa de gravação). */
  truncateKey?: string
  /** chamado no instante em que uma chave vai ser gravada, com o cache e o conteúdo atual dele. */
  onPut?: (cache: FakeCache, key: string) => void
}
export class FakeCache {
  entries = new Map<string, { body: Uint8Array; headers: Headers }>()
  failPutWith: Error | null = null
  rules: CacheRules = {}
  async put(key: string, res: Response) {
    // Como no navegador, um put que falha abandona o corpo da resposta (cancela o fluxo).
    const fail = async (e: Error): Promise<never> => { res.body?.cancel().catch(() => undefined); throw e } // sem await: cancelar um ramo do tee só conclui quando o outro também for cancelado
    if (this.failPutWith) return fail(this.failPutWith)
    if (this.rules.failKey?.key === key) return fail(this.rules.failKey.err)
    this.rules.onPut?.(this, key)
    let body = new Uint8Array(await res.arrayBuffer())
    if (this.rules.truncateKey === key) body = body.slice(0, body.length - 10)
    this.entries.set(key, { body, headers: new Headers(res.headers) })
  }
  /** Marcado quando o cache foi apagado: como no Chrome, um objeto Cache antigo falha ao ler (não recria nada). */
  deleted = false
  async match(key: string) {
    if (this.deleted) throw new Error('cache removido (objeto Cache obsoleto)')
    const e = this.entries.get(key)
    return e ? new Response(e.body.slice(), { headers: e.headers }) : undefined
  }
  async delete(key: string) { return this.entries.delete(key) }
}
export class FakeCaches {
  stores = new Map<string, FakeCache>()
  putError: Error | null = null
  rules: CacheRules = {}
  /** delete() destes nomes rejeita (ou de todos, se true). */
  deleteFails: Set<string> | boolean = false
  /** chamado quando um cache vai ser apagado (permite disparar outra operação nesse instante). */
  onDelete?: (name: string) => void
  /** Bytes guardados em todos os caches (o que o navegador contaria como uso). */
  usage() { let n = 0; for (const c of this.stores.values()) for (const e of c.entries.values()) n += e.body.length; return n }
  /** Caches sem marcador de conclusão (instalação em andamento, interrompida ou morta). */
  orphans() { return [...this.stores].filter(([, c]) => !c.entries.has('verifier/meta.json')).map(([n]) => n) }
  async keys() { return [...this.stores.keys()] }
  async open(n: string) {
    let c = this.stores.get(n)
    if (!c) { c = new FakeCache(); this.stores.set(n, c) }
    c.failPutWith = this.putError
    c.rules = this.rules
    return c as unknown as Cache
  }
  /** caches.match(chave, {cacheName}): como o real, NÃO cria o cache se ele não existe. */
  async match(key: string, opts?: { cacheName?: string }) {
    const c = opts?.cacheName ? this.stores.get(opts.cacheName) : undefined
    return c ? c.match(key) : undefined
  }
  async delete(n: string) {
    this.onDelete?.(n)
    if (this.deleteFails === true || (this.deleteFails instanceof Set && this.deleteFails.has(n))) throw new Error('falha ao apagar')
    const c = this.stores.get(n)
    if (c) c.deleted = true
    return this.stores.delete(n)
  }
}

export interface Served {
  js: Uint8Array
  wasm: Uint8Array
  manifest: VerifierManifest
}
export function makeServed(seed = 1, wasmBytes = 600_000): Served {
  const js = new TextEncoder().encode(`// fake js ${seed}\n`.repeat(2000))
  const wasm = new Uint8Array(randomBytes(wasmBytes))
  wasm[0] = seed
  const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
  return {
    js, wasm,
    manifest: {
      format: 1, engineId: 'Stockfish 19 WASM', stockfishPackage: '19.0.1',
      files: [
        { name: 'stockfish-19-single.js', size: js.length, sha256: sha(js) },
        { name: 'stockfish-19-single.wasm', size: wasm.length, sha256: sha(wasm) },
      ],
    },
  }
}

export interface Faults {
  flipByte?: boolean
  truncate?: boolean
  wrongContentLength?: boolean
  status?: Record<string, number>
  /** chama quando o download do wasm passou de N bytes (para cancelar no meio) */
  onWasmBytes?: (sent: number) => void
  /** o fluxo do .wasm quebra (erro de rede) depois de N bytes */
  networkErrorAt?: number
  /** fetch do .wasm rejeita já na chamada (rede fora do ar) */
  fetchRejects?: boolean
  /** o consumidor cancelou o fluxo do .wasm (download interrompido de verdade) */
  onWasmCancel?: () => void
  manifestOverride?: unknown
}

export function fakeFetch(served: Served, log: string[], f: Faults = {}): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    log.push(url)
    const name = url.split('/').pop()!
    if (f.status?.[name]) return new Response('x', { status: f.status[name] })
    if (f.fetchRejects && name.endsWith('.wasm')) throw new TypeError('Failed to fetch')
    if (name === 'manifest.json') return new Response(JSON.stringify(f.manifestOverride ?? served.manifest))
    let data = name.endsWith('.wasm') ? served.wasm : served.js
    if (f.flipByte && name.endsWith('.wasm')) { data = data.slice(); data[data.length - 1] ^= 1 }
    if (f.truncate && name.endsWith('.wasm')) data = data.slice(0, data.length - 1000)
    const CH = 50_000
    let off = 0
    const signal = init?.signal
    const stream = new ReadableStream<Uint8Array>({
      async pull(c) {
        if (signal?.aborted) return c.error(new DOMException('aborted', 'AbortError'))
        await new Promise((r) => setTimeout(r, 1))
        if (signal?.aborted) return c.error(new DOMException('aborted', 'AbortError'))
        if (f.networkErrorAt !== undefined && name.endsWith('.wasm') && off >= f.networkErrorAt) return c.error(new TypeError('network error'))
        if (off >= data.length) return c.close()
        c.enqueue(data.slice(off, off + CH)); off += CH
        if (name.endsWith('.wasm')) f.onWasmBytes?.(Math.min(off, data.length))
      },
      cancel() { if (name.endsWith('.wasm')) f.onWasmCancel?.() },
    })
    const len = f.wrongContentLength && name.endsWith('.wasm') ? data.length + 5 : data.length
    return new Response(stream, { headers: { 'content-length': String(len) } })
  }) as typeof fetch
}

/** Web Locks falso (shared/exclusive, ifAvailable), para simular outras abas. */
export class FakeLocks {
  private st = new Map<string, { exclusive: boolean; shared: number }>()
  private of(n: string) { let s = this.st.get(n); if (!s) { s = { exclusive: false, shared: 0 }; this.st.set(n, s) } return s }
  async request<T>(name: string, opts: { ifAvailable: true; mode?: 'shared' | 'exclusive' }, cb: (lock: unknown) => Promise<T>): Promise<T> {
    const s = this.of(name), mode = opts.mode ?? 'exclusive'
    if (mode === 'exclusive' ? s.exclusive || s.shared > 0 : s.exclusive) return cb(null)
    if (mode === 'exclusive') s.exclusive = true; else s.shared++
    try { return await cb({}) } finally { if (mode === 'exclusive') s.exclusive = false; else s.shared-- }
  }
  /** Simula outra aba segurando o lock; devolve a função que o solta. */
  hold(name: string, mode: 'shared' | 'exclusive'): () => void {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    void this.request(name, { ifAvailable: true, mode }, () => gate)
    return release
  }
}
