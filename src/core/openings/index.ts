// Etapa 4.2-B — API pública da camada de abertura (re-exportações). Nada aqui é importado pelo app (4.2-C fará a ligação).
export {
  MAX_DEPTH, MAX_FEN_LENGTH, MAX_KEY_LENGTH, MAX_NAME_LENGTH, MAX_NODES, MAX_POSITIONS, MAX_STRING, MAX_TOTAL_CHARS,
  NO_BOOK_COMMIT, NO_BOOK_SHA256, OPENINGS_SCHEMA_VERSION, STANDARD_START_FEN, UNAVAILABLE_REASONS, UNIDENTIFIABLE,
} from './types.ts'
export type { BookLoadResult, BookRef, GameOpening, KeyRule, LoadedBook, OpeningStatus, PlainRule, UnavailableReason } from './types.ts'
export { assertPlainData, checkFen, checkKey, positionKeyOfFen } from './positionKey.ts'
export { getBook, isNoBook, loadBook, noBook } from './book.ts'
export { identifyOpening, openingMatches } from './identifyOpening.ts'
