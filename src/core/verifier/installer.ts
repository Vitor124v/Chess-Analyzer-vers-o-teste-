import { Sha256, sha256Hex } from '../verification/hash.ts'
import {
  VerifierError, type InstallProgress, type InstallerEnv, type ManifestFile, type VerifierManifest,
  type VerifierStatus,
} from './types.ts'

const CACHE_PREFIX = 'chess-analyzer-verifier-'
/** Folga exigida além do tamanho do download ao conferir o espaço livre. */
export const SPACE_MARGIN_BYTES = 64 * 1024 * 1024
const REQUIRED_FILES = ['stockfish-19-single.js', 'stockfish-19-single.wasm']
const META_KEY = 'verifier/meta.json'

export interface Meta { manifest: VerifierManifest; version: string; installedAt: number; persisted: boolean | null }
interface Scanned { name: string; meta: Meta | null; problem: string | null }

/** Identidade da versão: os DOIS arquivos (nome, tamanho e SHA-256), não só o .wasm. */
export function manifestVersion(m: VerifierManifest): string {
  return sha256Hex(m.files.map((f) => `${f.name}:${f.size}:${f.sha256}`).join('\n')).slice(0, 12)
}

/**
 * Operações em andamento neste contexto (por endereço do site); complementa os Web Locks entre abas.
 * Leitura (verificar, carregar) é compartilhada: várias ao mesmo tempo. Instalação e remoção são exclusivas:
 * só rodam se não houver nenhuma outra operação, e nenhuma leitura começa enquanto elas rodam.
 */
const activeHere = new Map<string, { readers: number; writer: boolean }>()
const LOCK_NAME = 'chess-analyzer-verifier'
/**
 * Instalações que uma leitura PROVOU inválidas (SHA-256), por endereço do site. Uma leitura nunca apaga: outras leituras
 * (nesta ou noutra aba) podem estar usando o mesmo cache. A exclusão é feita depois, com o lock exclusivo, e se
 * alguém ainda estiver lendo a pendência fica para a próxima operação. Só nomes (únicos por tentativa) entram aqui.
 */
const pendingInvalid = new Map<string, Set<string>>()

/** Leitura protegida: a instalação escolhida não pode ser apagada nem trocada enquanto a sessão durar. */
export interface ReadSession {
  name: string
  meta: Meta
  /** Lê um arquivo da instalação escolhida (nunca recria o cache; se faltar, erro `corrupt`). */
  file(fileName: string): Promise<Response>
  /** Reconfere o SHA-256 de tudo; se não conferir, apaga SÓ esta instalação e lança `corrupt`. */
  verify(opts?: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void }): Promise<void>
}

const MIME: Record<string, string> = { js: 'text/javascript', wasm: 'application/wasm' }
const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError' || (e as { name?: string })?.name === 'AbortError'
const isQuota = (e: unknown) => (e as { name?: string })?.name === 'QuotaExceededError'

const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** Valida o manifesto POR INTEIRO: todo arquivo precisa de nome seguro, tamanho inteiro positivo e SHA-256 válido. */
export function parseManifest(raw: unknown): VerifierManifest {
  const bad = (why: string): never => { throw new VerifierError('manifest-invalid', `Manifesto do verificador inválido: ${why}.`) }
  const m = raw as Partial<VerifierManifest> | null
  if (!m || m.format !== 1 || typeof m.engineId !== 'string' || !Array.isArray(m.files)) return bad('formato')
  const seen = new Set<string>()
  for (const f of m.files) {
    if (!f || typeof f.name !== 'string' || !FILE_NAME.test(f.name)) return bad('nome de arquivo')
    if (seen.has(f.name)) return bad(`arquivo repetido ${f.name}`)
    seen.add(f.name)
    if (!Number.isInteger(f.size) || f.size <= 0) return bad(`tamanho de ${f.name}`)
    if (typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256)) return bad(`SHA-256 de ${f.name}`)
  }
  for (const name of REQUIRED_FILES) if (!seen.has(name)) return bad(`falta ${name}`)
  return m as VerifierManifest
}

/**
 * Download único, conferência (tamanho e SHA-256), cache e remoção do verificador.
 * Tudo vem do próprio site; nada é enviado a terceiros. O que está no cache só é usado se conferir.
 *
 * Regras de segurança da instalação:
 *  - cada tentativa grava num cache EXCLUSIVO (versão + identificador único da tentativa); nunca reaproveita
 *    nem apaga o cache de uma instalação funcional;
 *  - o marcador `meta.json` é gravado por último; só cache com marcador conta como instalado;
 *  - instalações anteriores só são apagadas DEPOIS que a nova está completa, conferida e marcada;
 *  - falha, cancelamento, SHA-256 errado ou cota estourada apagam apenas o cache da própria tentativa;
 *  - duas instalações/remoções ao mesmo tempo não se atropelam: a segunda é recusada com `busy`.
 */
export class VerifierInstaller {
  private readonly env: InstallerEnv
  constructor(env: InstallerEnv) { this.env = env }

  private url(path: string) { return `${this.env.baseUrl}verifier/${path}` }
  private key(name: string) { return `verifier/${name}` }

  supported(): boolean { return !!this.env.caches && typeof ReadableStream !== 'undefined' }

  async fetchManifest(signal?: AbortSignal): Promise<VerifierManifest> {
    let res: Response
    try { res = await this.env.fetch(this.url('manifest.json'), { cache: 'no-store', signal }) }
    catch (e) { throw isAbort(e) ? new VerifierError('cancelled', 'Cancelado.') : new VerifierError('download-failed', 'Não foi possível consultar o verificador no site.') }
    if (!res.ok) throw new VerifierError('manifest-invalid', `Este site não oferece o verificador (HTTP ${res.status}).`)
    return parseManifest(await res.json().catch(() => null))
  }

  private async cacheNames(): Promise<string[]> {
    return (await this.env.caches.keys()).filter((k) => k.startsWith(CACHE_PREFIX))
  }

  /** Lê todos os caches do verificador: quais têm marcador de conclusão e se o conteúdo guardado tem o tamanho certo. */
  private async scan(): Promise<Scanned[]> {
    const out: Scanned[] = []
    for (const name of await this.cacheNames()) {
      // caches.match(..., {cacheName}) só lê: diferente de caches.open(), nunca recria um cache já apagado.
      const metaRes = await this.env.caches.match(META_KEY, { cacheName: name })
      if (!metaRes) { out.push({ name, meta: null, problem: null }); continue } // sem marcador: em andamento ou interrompida
      let meta: Meta
      try {
        meta = await metaRes.json() as Meta
        parseManifest(meta.manifest)
        if (typeof meta.version !== 'string' || typeof meta.installedAt !== 'number') throw new Error('meta')
      } catch { out.push({ name, meta: null, problem: 'Registro da instalação ilegível.' }); continue }
      let problem: string | null = null
      for (const f of meta.manifest.files) {
        const hit = await this.env.caches.match(this.key(f.name), { cacheName: name })
        if (!hit) { problem = `Falta ${f.name} no armazenamento.`; break }
        const size = (await hit.blob()).size
        if (size !== f.size) { problem = `${f.name}: tamanho ${size} ≠ ${f.size} esperado.`; break }
      }
      out.push({ name, meta, problem })
    }
    return out
  }

  /** A instalação válida mais recente (se há duas por um instante, vale a mais nova). */
  private pick(scanned: Scanned[]): Scanned | null {
    const ok = scanned.filter((x) => x.meta && !x.problem)
    ok.sort((a, b) => b.meta!.installedAt - a.meta!.installedAt || (a.name < b.name ? 1 : -1))
    return ok[0] ?? null
  }

  /** O que está instalado agora. Verificação barata (marcador e tamanhos); o SHA-256 completo é `verifyIntegrity`. */
  async status(): Promise<VerifierStatus> {
    if (!this.supported()) return { state: 'not-installed' }
    const scanned = await this.scan()
    if (scanned.length === 0) return { state: 'not-installed' }
    const cur = this.pick(scanned)
    if (cur) {
      const m = cur.meta!
      return {
        state: 'installed', engineId: m.manifest.engineId, version: m.version,
        totalBytes: m.manifest.files.reduce((s, f) => s + f.size, 0), installedAt: m.installedAt, persisted: m.persisted,
      }
    }
    const bad = scanned.find((x) => x.problem)
    if (bad) return { state: 'corrupt', reason: bad.problem! }
    return { state: 'incomplete', reason: 'Instalação interrompida ou em andamento (sem marcador de conclusão).' }
  }

  /** Nome do cache da instalação válida atual (o mesmo critério de `status()`). */
  async currentCacheName(): Promise<string> {
    const cur = this.pick(await this.scan())
    if (!cur) throw new VerifierError('not-installed', 'O verificador não está instalado.')
    return cur.name
  }

  async readMeta(): Promise<Meta> {
    const cur = this.pick(await this.scan())
    if (!cur) throw new VerifierError('not-installed', 'O verificador não está instalado.')
    return cur.meta!
  }

  /** Nome do cache e registro lidos numa só varredura (evita trocar de instalação entre duas leituras). */
  async current(): Promise<{ name: string; meta: Meta }> {
    const cur = this.pick(await this.scan())
    if (!cur) throw new VerifierError('not-installed', 'O verificador não está instalado.')
    return { name: cur.name, meta: cur.meta! }
  }

  /**
   * Executa `fn` com coordenação: `exclusive` (instalar/remover) exige que NADA mais esteja rodando;
   * `shared` (ler) convive com outras leituras, mas não com instalação/remoção. Se não puder, recusa com `busy`
   * (sem esperar). Entre abas, vale o mesmo por Web Locks (quando o navegador os tem).
   */
  private async coordinated<T>(mode: 'shared' | 'exclusive', fn: () => Promise<T>): Promise<T> {
    const key = this.env.baseUrl
    const busy = () => new VerifierError('busy', mode === 'exclusive'
      ? 'Já há outra operação do verificador em andamento (instalação, remoção ou leitura).'
      : 'O verificador está sendo instalado ou removido agora.')
    const st = activeHere.get(key) ?? { readers: 0, writer: false }
    if (mode === 'exclusive' ? st.writer || st.readers > 0 : st.writer) throw busy()
    activeHere.set(key, st)
    if (mode === 'exclusive') st.writer = true; else st.readers++
    try {
      if (!this.env.locks) return await fn()
      let ran = false
      const result = await this.env.locks.request(LOCK_NAME, { ifAvailable: true, mode }, async (lock) => {
        if (!lock) return undefined
        ran = true
        return fn()
      })
      if (!ran) throw busy()
      return result as T
    } finally {
      if (mode === 'exclusive') st.writer = false; else st.readers--
      if (!st.writer && st.readers === 0) activeHere.delete(key)
    }
  }

  /** Verifica espaço livre; devolve false se o navegador não informa (nesse caso o erro de cota é tratado ao gravar). */
  private async ensureSpace(totalBytes: number): Promise<boolean> {
    const est = await this.env.storage?.estimate?.().catch(() => undefined)
    if (!est || est.quota === undefined || est.usage === undefined) return false
    const free = est.quota - est.usage
    if (free < totalBytes + SPACE_MARGIN_BYTES) {
      const mib = (n: number) => Math.round(n / 1048576)
      throw new VerifierError('insufficient-space',
        `Espaço insuficiente: livre ~${mib(free)} MiB, necessário ~${mib(totalBytes + SPACE_MARGIN_BYTES)} MiB.`)
    }
    return true
  }

  /**
   * Baixa e instala. A nova instalação é montada num cache só dela; a anterior (se houver) continua
   * valendo até a nova estar completa, conferida e marcada. Em qualquer falha só o cache desta tentativa é apagado.
   * Atenção: durante a atualização o armazenamento guarda as DUAS versões (~2 × 95 MiB); a checagem de espaço
   * já considera o que está em uso.
   */
  async install(opts: { signal?: AbortSignal; onProgress?: (p: InstallProgress) => void; requestPersist?: boolean } = {}): Promise<VerifierStatus> {
    if (!this.supported()) throw new VerifierError('unsupported', 'Este navegador não permite guardar o verificador.')
    return this.coordinated('exclusive', () => this.installLocked(opts))
  }

  private async installLocked(opts: { signal?: AbortSignal; onProgress?: (p: InstallProgress) => void; requestPersist?: boolean }): Promise<VerifierStatus> {
    const { signal, onProgress } = opts
    const report = (p: InstallProgress) => onProgress?.(p)
    // Com a exclusividade garantida, o que COMPROVADAMENTE não é uma instalação (sem marcador, registro ilegível,
    // arquivo ausente ou de tamanho errado) é apagado primeiro: senão ocuparia espaço e poderia fazer a
    // checagem abaixo recusar a instalação. Instalação válida nunca é apagada aqui.
    await this.dropIncomplete()
    report({ phase: 'manifest', receivedBytes: 0, totalBytes: 0 })
    const manifest = await this.fetchManifest(signal)
    const totalBytes = manifest.files.reduce((s, f) => s + f.size, 0)

    report({ phase: 'space', receivedBytes: 0, totalBytes })
    try {
      await this.ensureSpace(totalBytes)
    } catch (e) {
      // Sem espaço: antes de recusar, confere o SHA-256 das instalações que parecem boas (tamanhos certos). Se alguma
      // estiver adulterada (comprovadamente inválida), ela sai e a checagem é refeita. Instalação íntegra fica.
      if (!(e instanceof VerifierError && e.code === 'insufficient-space') || !(await this.dropTampered(signal))) throw e
      await this.ensureSpace(totalBytes)
    }
    let persisted: boolean | null = null
    if (opts.requestPersist && this.env.storage?.persist) persisted = await this.env.storage.persist().catch(() => null)

    const version = manifestVersion(manifest)
    const attempt = (this.env.randomId ?? (() => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)))()
    const cacheName = `${CACHE_PREFIX}${version}-${attempt}`
    const cache = await this.env.caches.open(cacheName)
    let received = 0
    try {
      // TODOS os arquivos do manifesto são baixados e conferidos (tamanho recebido, SHA-256 e tamanho gravado)
      // antes de qualquer marcador: meta.json só existe se tudo conferiu.
      for (const f of manifest.files) {
        await this.downloadOne(cache, f, signal, (n) => {
          received += n
          report({ phase: 'download', file: f.name, receivedBytes: received, totalBytes })
        })
      }
      report({ phase: 'finalize', receivedBytes: totalBytes, totalBytes })
      // Cancelamento é respeitado até o PONTO DE CONFIRMAÇÃO (abaixo). Antes do marcador:
      if (signal?.aborted) throw new VerifierError('cancelled', 'Download cancelado.')
      const meta: Meta = { manifest, version, installedAt: (this.env.now ?? Date.now)(), persisted }
      await cache.put(META_KEY, new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }))
      // Confirmação: o marcador gravado precisa ser lido de volta, e só então o sinal é consultado pela última vez.
      if (!(await this.env.caches.match(META_KEY, { cacheName }))) throw new VerifierError('download-failed', 'O marcador da instalação não foi gravado.')
      if (signal?.aborted) throw new VerifierError('cancelled', 'Download cancelado.')
      // ── PONTO DE CONFIRMAÇÃO ── daqui em diante a instalação é oficial: cancelar já não a desfaz
      // (a limpeza das versões antigas abaixo corre até o fim, e o resultado é `installed`).
    } catch (e) {
      // Só o cache DESTA tentativa. Se apagar falhar, o erro original é preservado e o resto (sem marcador)
      // é limpo no início da próxima instalação; nunca é confundido com uma instalação.
      // O marcador sai primeiro: se apagar o cache falhar, a tentativa cancelada/falha NÃO pode virar a instalação ativa.
      await cache.delete(META_KEY).catch(() => undefined)
      await this.env.caches.delete(cacheName).catch(() => undefined)
      if (e instanceof VerifierError) throw e
      if (isAbort(e) || signal?.aborted) throw new VerifierError('cancelled', 'Download cancelado.')
      if (isQuota(e)) throw new VerifierError('insufficient-space', 'O armazenamento do navegador não tem espaço para o verificador.')
      throw new VerifierError('download-failed', `Falha no download: ${e instanceof Error ? e.message : String(e)}`)
    }
    // Só agora, com a nova instalação completa e marcada, as anteriores saem. Se apagar falhar, a instalação nova
    // já vale (status escolhe a válida mais nova) e a antiga é limpa numa próxima instalação: install() não falha por isso.
    for (const n of await this.cacheNames().catch(() => [] as string[])) {
      if (n !== cacheName) await this.env.caches.delete(n).catch(() => undefined)
    }
    return this.status()
  }

  /**
   * Apaga o que comprovadamente não é instalação utilizável: sem marcador, registro ilegível, arquivo ausente
   * ou de tamanho errado. Não apaga instalação válida. Só chamar com a exclusividade em mãos.
   */
  private async dropIncomplete(): Promise<void> {
    for (const x of await this.scan()) {
      if (!x.meta || x.problem) await this.env.caches.delete(x.name).catch(() => undefined)
    }
  }

  /** Confere o SHA-256 das instalações que passaram na checagem barata e apaga as adulteradas. true se apagou alguma. */
  private async dropTampered(signal?: AbortSignal): Promise<boolean> {
    let dropped = false
    for (const x of await this.scan()) {
      if (!x.meta || x.problem) continue
      if (await this.hashMismatch(x.name, x.meta, { signal })) {
        await this.env.caches.delete(x.name).catch(() => undefined)
        dropped = true
      }
    }
    return dropped
  }

  /**
   * Limpa restos de instalações interrompidas ou inválidas, sem instalar nada e sem tocar numa instalação válida.
   * Recusa (`busy`) se há instalação em andamento.
   */
  async discardIncomplete(): Promise<void> {
    await this.coordinated('exclusive', () => this.dropIncomplete())
  }

  private async downloadOne(cache: Cache, f: ManifestFile, signal: AbortSignal | undefined, onBytes: (n: number) => void) {
    const res = await this.env.fetch(this.url(f.name), { signal, cache: 'no-store' })
    if (!res.ok) throw new VerifierError('download-failed', `${f.name}: o site respondeu HTTP ${res.status}.`)
    const announced = Number(res.headers.get('content-length'))
    if (announced && announced !== f.size) {
      await res.body?.cancel().catch(() => undefined)
      throw new VerifierError('size-mismatch', `${f.name}: tamanho anunciado ${announced} ≠ ${f.size} esperado.`)
    }
    if (!res.body) throw new VerifierError('unsupported', 'Este navegador não permite ler o download em partes.')
    // Um ramo vai direto para o armazenamento, o outro é conferido ao chegar: o arquivo nunca fica inteiro na memória.
    const [toCache, toHash] = res.body.tee()
    const reader = toHash.getReader()
    const stored = new Response(toCache, { headers: { 'Content-Type': MIME[f.name.split('.').pop()!] ?? 'application/octet-stream', 'Content-Length': String(f.size) } })
    const putting = cache.put(this.key(f.name), stored)
    // Se a gravação falhar (ex.: cota), para de ler a rede agora em vez de baixar o resto à toa.
    putting.catch(() => reader.cancel().catch(() => undefined))
    const hash = new Sha256()
    let count = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        hash.update(value)
        count += value.length
        onBytes(value.length)
      }
      await putting // se a gravação falhou, o erro dela (cota etc.) sobe aqui
      if (count !== f.size) throw new VerifierError('size-mismatch', `${f.name}: recebidos ${count} bytes, esperado ${f.size}.`)
      if (hash.hex() !== f.sha256) throw new VerifierError('hash-mismatch', `${f.name}: SHA-256 não confere; o arquivo foi descartado.`)
      // O que foi GRAVADO também tem que ter o tamanho certo (um put que "funciona" mas grava a menos não passa).
      const hit = await cache.match(this.key(f.name))
      const stored = hit ? (await hit.blob()).size : -1
      if (stored !== f.size) throw new VerifierError('size-mismatch', `${f.name}: gravado com ${stored} bytes, esperado ${f.size}.`)
    } catch (e) {
      reader.cancel().catch(() => undefined)
      await putting.catch(() => undefined) // nenhuma gravação em andamento quando o chamador apagar o cache
      throw e
    }
  }

  /** Lê um arquivo do cache da instalação escolhida, sem criar cache (ver `scan`). */
  private async readFile(cacheName: string, fileName: string): Promise<Response> {
    let hit: Response | undefined
    try { hit = await this.env.caches.match(this.key(fileName), { cacheName }) } catch { hit = undefined }
    if (!hit?.body) throw new VerifierError('corrupt', `Falta ${fileName} no armazenamento.`)
    return hit
  }

  /** Nome do primeiro arquivo cujo SHA-256 não confere (ou null se tudo confere). */
  private async hashMismatch(cacheName: string, meta: Meta, opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}): Promise<string | null> {
    const total = meta.manifest.files.reduce((s, f) => s + f.size, 0)
    let done = 0
    for (const f of meta.manifest.files) {
      const reader = (await this.readFile(cacheName, f.name)).body!.getReader()
      const hash = new Sha256()
      for (;;) {
        if (opts.signal?.aborted) { reader.cancel().catch(() => undefined); throw new VerifierError('cancelled', 'Verificação cancelada.') }
        const { done: end, value } = await reader.read()
        if (end) break
        hash.update(value)
        done += value.length
        opts.onProgress?.(done, total)
      }
      if (hash.hex() !== f.sha256) return f.name
    }
    return null
  }

  /**
   * Leitura protegida: escolhe a instalação válida e a mantém intocável (nem remoção nem atualização, nem nesta
   * aba nem em outras com Web Locks) até `fn` terminar. Quem precisa dos arquivos deve copiá-los (Blob) dentro de `fn`.
   * Se instalação/remoção está em andamento, recusa com `busy`.
   */
  async withRead<T>(fn: (s: ReadSession) => Promise<T>, opts: { deleteInvalid?: boolean; incompleteIsCorrupt?: boolean } = {}): Promise<T> {
    const key = this.env.baseUrl
    const mark = (name: string) => { (pendingInvalid.get(key) ?? pendingInvalid.set(key, new Set()).get(key)!).add(name) }
    try {
      return await this.coordinated('shared', async () => {
        // Seleção e verificação de disponibilidade DENTRO da operação protegida (se há instalação/remoção, já saiu com `busy`).
        const scanned = await this.scan()
        const cur = this.pick(scanned)
        if (!cur) {
          const bad = scanned.filter((x) => x.problem)
          if (opts.deleteInvalid) for (const b of bad) mark(b.name)
          if (bad.length) throw new VerifierError('corrupt', bad[0].problem!)
          if (scanned.length && opts.incompleteIsCorrupt) throw new VerifierError('corrupt', 'Instalação interrompida (sem marcador de conclusão).')
          throw new VerifierError('not-installed', 'O verificador não está instalado.')
        }
        const { name, meta } = { name: cur.name, meta: cur.meta! }
        return fn({
          name, meta,
          file: (n) => this.readFile(name, n),
          verify: async (o) => {
            const bad = await this.hashMismatch(name, meta, o)
            if (bad) {
              mark(name) // não apaga agora: outra leitura pode estar usando este cache
              throw new VerifierError('corrupt', `${bad}: o conteúdo guardado não confere com o SHA-256; a instalação foi invalidada.`)
            }
          },
        })
      })
    } finally {
      await this.flushInvalid()
    }
  }

  /** Apaga as instalações provadas inválidas, se (e só se) nenhuma outra operação estiver em curso; senão tenta de novo depois. */
  private async flushInvalid(): Promise<void> {
    const key = this.env.baseUrl
    const names = pendingInvalid.get(key)
    if (!names?.size) return
    try {
      await this.coordinated('exclusive', async () => {
        for (const n of [...names]) {
          await this.env.caches.delete(n).then(() => names.delete(n), () => undefined)
        }
      })
    } catch (e) { if (!(e instanceof VerifierError && e.code === 'busy')) throw e }
    if (!names.size) pendingInvalid.delete(key)
  }

  /**
   * Reconfere tamanho e SHA-256 do que está guardado, lendo em partes. Se não conferir, apaga SÓ a instalação
   * que falhou (não mexe numa instalação em andamento nem em outra válida). Convive com outras leituras;
   * é recusada (`busy`) durante instalação/remoção, que por sua vez esperam (recusam) enquanto ela lê.
   */
  async verifyIntegrity(opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}): Promise<void> {
    await this.withRead((s) => s.verify(opts), { deleteInvalid: true })
  }

  /** Remove o verificador e libera o espaço. Não toca em nenhuma análise. Recusa (`busy`) se há instalação em andamento. */
  async remove(): Promise<void> {
    await this.coordinated('exclusive', async () => {
      for (const n of await this.cacheNames()) await this.env.caches.delete(n)
    })
  }
}
