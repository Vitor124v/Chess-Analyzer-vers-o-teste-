// Etapa 4.2-B — tipos e constantes da camada de abertura (identificação por posição, sem motor, sem rede, sem relógio).
// Só tipos e constantes: nenhuma lógica. O resultado afirma apenas "catalogada na base"; não emite juízo de qualidade do jogo.

export const OPENINGS_SCHEMA_VERSION = 1 as const

/** Valores do marcador "sem base válida" (formato de BookRef: 40 e 64 hex). Nunca coincidem com uma base real (loadBook os recusa). */
export const NO_BOOK_COMMIT = '0'.repeat(40)
export const NO_BOOK_SHA256 = '0'.repeat(64)

/** Marcador de identidade não calculada: texto FORA do formato SHA-256 (não tem 64 hex); nunca confundível com uma identidade real. */
export const UNIDENTIFIABLE = 'unidentifiable'

/** Limites do contrato de entrada (D6). */
export const MAX_POSITIONS = 10_000
export const MAX_FEN_LENGTH = 128
export const MAX_KEY_LENGTH = 100
export const MAX_NAME_LENGTH = 200
export const MAX_DEPTH = 64
export const MAX_NODES = 1_000_000
export const MAX_TOTAL_CHARS = 5_000_000
export const MAX_STRING = 10_000

export const STANDARD_START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export type OpeningStatus = 'identified' | 'not-catalogued' | 'unavailable'

/** Lista fixa (7 códigos). `internal-error` é só a rede de segurança. */
export type UnavailableReason =
  | 'book-invalid'
  | 'invalid-analysis'
  | 'non-standard-start'
  | 'malformed-fen'
  | 'inconsistent-castling'
  | 'inconsistent-moves'
  | 'internal-error'

export const UNAVAILABLE_REASONS: readonly UnavailableReason[] = Object.freeze([
  'book-invalid', 'invalid-analysis', 'non-standard-start', 'malformed-fen', 'inconsistent-castling', 'inconsistent-moves', 'internal-error',
])

/** Versão da base: commit (40 hex minúsculos) e SHA-256 (64 hex minúsculos) dos bytes de openings.json. Sempre neste formato. */
export interface BookRef {
  commit: string
  sha256: string
}

/** Resultado. `name`/`eco`/`matchPly` só em `identified`; `reason` só em `unavailable`. Sem `viaTransposition` nem lista de lances. */
export interface GameOpening {
  schemaVersion: 1
  status: OpeningStatus
  name?: string
  eco?: string
  /** Índice em `analysis.positions` da posição catalogada mais profunda (0 = inicial, que nunca é consultada). */
  matchPly?: number
  reason?: UnavailableReason
  book: BookRef
  analysisIdentity: string
}

/** Códigos das regras de validação de chave (K1–K7) e de dados simples (P1–P4). */
export type KeyRule = 'K1' | 'K2' | 'K3' | 'K4' | 'K5' | 'K6' | 'K7'
export type PlainRule = 'P1' | 'P2' | 'P3' | 'P4'

/** Base carregada e validada por `loadBook` (opaca: só é aceita se produzida por `loadBook`). */
export interface LoadedBook {
  readonly commit: string
  readonly sha256: string
  readonly count: number
}

export type BookLoadResult =
  | { readonly ok: true; readonly base: LoadedBook }
  | { readonly ok: false; readonly code: 'book-invalid'; readonly detail: string }
