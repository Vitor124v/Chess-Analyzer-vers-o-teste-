export interface ManifestFile { name: string; size: number; sha256: string }

/** Descreve os arquivos do verificador; gerado no build a partir dos arquivos reais (scripts/verifier-assets.mjs). */
export interface VerifierManifest {
  format: 1
  engineId: string
  stockfishPackage: string
  files: ManifestFile[]
}

export type VerifierErrorCode =
  | 'unsupported'        // o navegador não tem Cache Storage / streams
  | 'manifest-invalid'   // manifesto ausente ou malformado
  | 'insufficient-space' // sem espaço (estimativa ou erro de cota ao gravar)
  | 'download-failed'    // rede, resposta não-OK ou fluxo interrompido
  | 'size-mismatch'      // tamanho recebido ≠ manifesto
  | 'hash-mismatch'      // SHA-256 recebido ≠ manifesto
  | 'cancelled'          // o usuário cancelou
  | 'not-installed'
  | 'corrupt'            // instalado, mas não confere (tamanho ou SHA-256)
  | 'engine-mismatch'    // o motor carregado não é o declarado no manifesto
  | 'busy'               // já existe uma instalação/remoção em andamento (nesta aba ou em outra)

export class VerifierError extends Error {
  readonly code: VerifierErrorCode
  constructor(code: VerifierErrorCode, message: string) {
    super(message)
    this.name = 'VerifierError'
    this.code = code
  }
}

export type VerifierStatus =
  | { state: 'not-installed' }
  | { state: 'installed'; engineId: string; /** identidade dos DOIS arquivos (nome, tamanho, SHA-256) */ version: string; totalBytes: number; installedAt: number; persisted: boolean | null }
  | { state: 'incomplete' | 'corrupt'; reason: string }

export interface InstallProgress {
  phase: 'manifest' | 'space' | 'download' | 'finalize'
  file?: string
  /** Bytes já recebidos de TODOS os arquivos / total anunciado pelo manifesto. */
  receivedBytes: number
  totalBytes: number
}

export interface StorageLike {
  estimate?: () => Promise<{ quota?: number; usage?: number }>
  persist?: () => Promise<boolean>
}

/** Dependências do ambiente, injetáveis para teste (no app: fetch, caches e navigator.storage). */
export interface InstallerEnv {
  fetch: typeof fetch
  caches: CacheStorage
  storage?: StorageLike
  /** Endereço (com barra final) a partir do qual /verifier/... é servido; o próprio site do app. */
  baseUrl: string
  now?: () => number
  /** Gerador de identificador único por tentativa de instalação (padrão: crypto.randomUUID). */
  randomId?: () => string
  /** Web Locks (navigator.locks): instalação/remoção pedem o lock exclusivo, leituras o compartilhado — inclusive entre abas. */
  locks?: {
    request: <T>(name: string, options: { ifAvailable: true; mode?: 'shared' | 'exclusive' }, cb: (lock: unknown) => Promise<T>) => Promise<T>
  }
}
