// Etapa 4.2-B — identificação da abertura "mais profunda catalogada na base" a partir de uma análise existente.
// Função pura: não altera a entrada, não usa motor, rede, relógio nem aleatoriedade. Fala só de "catalogada na base";
// não emite nenhum juízo sobre a qualidade do jogo.
//
// Garantias por classe de entrada (seção 2.4 do planejamento):
//  A  dados comuns (inclusive hostis: acessores, ciclos, símbolos, bigint, textos enormes, classes…): não lança, não executa código do
//     chamador (leitura só por descritor), termina dentro dos limites, resultado sempre com a forma válida de `GameOpening`;
//  B  Proxy/exóticos: melhor esforço — exceção lançada por armadilha é capturada (⇒ invalid-analysis); Proxy REVOGADO nunca é aceito;
//     sem promessa de ausência de efeitos colaterais, de terminação ou de determinismo;
//  C  nativos adulterados, esgotamento do motor, outros realms: fora do contrato.
import { fullAnalysisIdentity } from '../labels/identity.ts'
import { bookRefOf, getBook, isLoadedBook, lookupKey, noBook } from './book.ts'
import { assertPlainData, checkFen, ownValue, positionKeyOfFen } from './positionKey.ts'
import {
  MAX_FEN_LENGTH, MAX_POSITIONS, OPENINGS_SCHEMA_VERSION, STANDARD_START_FEN, UNIDENTIFIABLE,
  type BookRef, type GameOpening, type LoadedBook, type UnavailableReason,
} from './types.ts'

const HEX40 = /^[0-9a-f]{40}$/
const HEX64 = /^[0-9a-f]{64}$/

/** Resultado `unavailable`. `book-invalid`, `invalid-analysis` e `internal-error` nunca têm identidade calculada (I2). */
function unavailable(reason: UnavailableReason, book: BookRef, identity: string | null): GameOpening {
  return { schemaVersion: OPENINGS_SCHEMA_VERSION, status: 'unavailable', reason, book, analysisIdentity: identity ?? UNIDENTIFIABLE }
}

/** Estado da base: válida (com a base) ou inválida. Nunca lança. */
function resolveBase(base: LoadedBook | undefined): LoadedBook | null {
  try {
    if (base !== undefined) return isLoadedBook(base) ? base : null
    const r = getBook()
    return r.ok ? r.base : null
  } catch {
    return null
  }
}

interface Snapshot { fens: string[]; plies: number[] }

/** Lê, por descritor, só o que a camada usa. Lança se a forma não servir (o chamador converte em `invalid-analysis`). */
function snapshotOf(analysis: unknown): Snapshot {
  if (typeof analysis !== 'object' || analysis === null || Array.isArray(analysis)) throw new TypeError('analysis')
  const p = ownValue(analysis, 'positions'), m = ownValue(analysis, 'moves')
  if (!p.ok || !m.ok || !Array.isArray(p.value) || !Array.isArray(m.value)) throw new TypeError('arrays')
  const positions = p.value as unknown[], moves = m.value as unknown[]
  if (positions.length < 1 || positions.length > MAX_POSITIONS || moves.length > MAX_POSITIONS) throw new RangeError('limits')
  const fens: string[] = [], plies: number[] = []
  for (let i = 0; i < positions.length; i++) {
    const e = ownValue(positions, i)
    if (!e.ok || typeof e.value !== 'object' || e.value === null || Array.isArray(e.value)) throw new TypeError('position')
    const f = ownValue(e.value, 'fen')
    if (!f.ok || typeof f.value !== 'string' || f.value.length > MAX_FEN_LENGTH) throw new TypeError('fen')
    fens.push(f.value)
  }
  for (let i = 0; i < moves.length; i++) {
    const e = ownValue(moves, i)
    if (!e.ok || typeof e.value !== 'object' || e.value === null || Array.isArray(e.value)) throw new TypeError('move')
    const q = ownValue(e.value, 'ply')
    if (!q.ok || typeof q.value !== 'number' || !Number.isSafeInteger(q.value) || q.value < 1 || q.value > MAX_POSITIONS) throw new RangeError('ply')
    plies.push(q.value)
  }
  return { fens, plies }
}

/** Primeira falha de validação da análise (ordem fixa) ou `null`. Opera só sobre o instantâneo (textos e inteiros). */
function validate(s: Snapshot): UnavailableReason | null {
  if (s.fens[0] !== STANDARD_START_FEN) return 'non-standard-start'
  let castling = false
  for (const fen of s.fens) {
    const c = checkFen(fen)
    if (c === 'malformed-fen') return 'malformed-fen'
    if (c === 'inconsistent-castling') castling = true
  }
  if (castling) return 'inconsistent-castling'
  if (s.plies.length !== s.fens.length - 1) return 'inconsistent-moves'
  for (let i = 0; i < s.plies.length; i++) if (s.plies[i] !== i + 1) return 'inconsistent-moves'
  for (let i = 0; i + 1 < s.fens.length; i++) {
    if ((s.fens[i] as string).split(' ')[1] === (s.fens[i + 1] as string).split(' ')[1]) return 'inconsistent-moves' // vez não alternou
  }
  return null
}

/**
 * Abertura mais profunda catalogada: de `n` até `1` (n = positions.length − 1), a primeira chave presente na base define
 * `matchPly` = índice em `analysis.positions`. A posição 0 nunca é consultada. Correspondência exata (sem prefixo/similaridade).
 */
export function identifyOpening(analysis: unknown, base?: LoadedBook): GameOpening {
  let ref: BookRef | null = null // estado memorizado da base, usado pela rede de segurança (nunca consulta a entrada)
  try {
    const book = resolveBase(base)
    if (book === null) return unavailable('book-invalid', noBook(), null) // a análise nem é lida (C6)
    ref = bookRefOf(book)
    if (assertPlainData(analysis) !== null) return unavailable('invalid-analysis', bookRefOf(book), null)
    let snap: Snapshot
    try { snap = snapshotOf(analysis) } catch { return unavailable('invalid-analysis', bookRefOf(book), null) }
    let identity: string
    try { identity = fullAnalysisIdentity(analysis) } catch { return unavailable('invalid-analysis', bookRefOf(book), null) }
    if (!HEX64.test(identity)) return unavailable('invalid-analysis', bookRefOf(book), null)
    const bad = validate(snap)
    if (bad !== null) return unavailable(bad, bookRefOf(book), identity)
    for (let i = snap.fens.length - 1; i >= 1; i--) {
      const key = positionKeyOfFen(snap.fens[i] as string)
      const hit = key === null ? undefined : lookupKey(book, key)
      if (hit !== undefined) {
        return { schemaVersion: OPENINGS_SCHEMA_VERSION, status: 'identified', name: hit.name, eco: hit.eco, matchPly: i, book: bookRefOf(book), analysisIdentity: identity }
      }
    }
    return { schemaVersion: OPENINGS_SCHEMA_VERSION, status: 'not-catalogued', book: bookRefOf(book), analysisIdentity: identity }
  } catch {
    // rede de segurança: só constantes e o estado memorizado da base; não toca na entrada. I1 vale aqui também.
    return ref === null ? unavailable('book-invalid', noBook(), null) : unavailable('internal-error', { commit: ref.commit, sha256: ref.sha256 }, null)
  }
}

// --- openingMatches (R1–R7) ----------------------------------------------------------------------------------------------

export type MatchRule = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7'

const KEYS_BY_STATUS: Record<string, readonly string[]> = {
  identified: ['schemaVersion', 'status', 'name', 'eco', 'matchPly', 'book', 'analysisIdentity'],
  'not-catalogued': ['schemaVersion', 'status', 'book', 'analysisIdentity'],
  unavailable: ['schemaVersion', 'status', 'reason', 'book', 'analysisIdentity'],
}

function hasExactKeys(o: object, keys: readonly string[]): boolean {
  const own = Reflect.ownKeys(o)
  return own.length === keys.length && keys.every((k) => own.includes(k))
}

/** Lê um objeto simples já aprovado por `assertPlainData` (propriedades próprias de dados) como mapa campo → valor. */
function fields(o: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof o !== 'object' || o === null || Array.isArray(o) || !hasExactKeys(o, keys)) return null
  const out: Record<string, unknown> = {}
  for (const k of keys) {
    const r = ownValue(o, k)
    if (!r.ok) return null
    out[k] = r.value
  }
  return out
}

const sameBook = (a: Record<string, unknown>, b: BookRef): boolean => a.commit === b.commit && a.sha256 === b.sha256 // POR VALOR

/**
 * Diagnóstico: devolve a PRIMEIRA regra R1–R7 que reprova `opening` (ordem fixa) ou `null` se todas passam. `openingMatches` é
 * exatamente `firstFailedRule(...) === null`. Não faz parte da API pública (index.ts não a reexporta); existe para que os testes
 * verifiquem qual regra rejeitou cada caso. Mesmas garantias por classe que `identifyOpening` (exceção ⇒ falha de R2).
 */
export function firstFailedRule(analysis: unknown, opening: unknown, base?: LoadedBook): MatchRule | null {
  try {
    const book = resolveBase(base)
    if (book === null) return 'R1' // base corrente inválida: nada é aceito
    // R2: forma, chaves exatas por status, formatos
    if (assertPlainData(opening) !== null) return 'R2'
    if (typeof opening !== 'object' || opening === null || Array.isArray(opening)) return 'R2'
    const st = ownValue(opening, 'status')
    if (!st.ok || typeof st.value !== 'string' || !Object.hasOwn(KEYS_BY_STATUS, st.value)) return 'R2'
    const o = fields(opening, KEYS_BY_STATUS[st.value] as readonly string[])
    if (o === null || o.schemaVersion !== OPENINGS_SCHEMA_VERSION) return 'R2'
    const b = fields(o.book, ['commit', 'sha256'])
    if (b === null || typeof b.commit !== 'string' || !HEX40.test(b.commit) || typeof b.sha256 !== 'string' || !HEX64.test(b.sha256)) return 'R2'
    if (typeof o.analysisIdentity !== 'string' || !HEX64.test(o.analysisIdentity)) return 'R2'
    // R3: resultados transitórios/defeituosos nunca são reutilizáveis
    if (o.status === 'unavailable' && (o.reason === 'book-invalid' || o.reason === 'internal-error')) return 'R3'
    // R4: o book guardado tem de ser IGUAL POR VALOR ao da base corrente (nunca por referência)
    if (!sameBook(b, bookRefOf(book))) return 'R4'
    // R6: a análise passa no percurso de dados simples e nos limites (a identidade só é calculada sobre dados aprovados)
    if (assertPlainData(analysis) !== null) return 'R6'
    // R5: identidade igual à recalculada
    let id: string
    try { id = fullAnalysisIdentity(analysis) } catch { return 'R5' }
    if (id !== o.analysisIdentity) return 'R5'
    // R7: igual, campo a campo, a um recálculo completo
    const fresh = identifyOpening(analysis, book) as unknown as Record<string, unknown>
    const fk = Object.keys(fresh)
    if (fk.length !== Object.keys(o).length) return 'R7'
    for (const k of fk) {
      if (k === 'book') {
        const fb = fresh.book as BookRef
        if (!sameBook(b, fb)) return 'R7'
      } else if (!Object.is(fresh[k], o[k])) return 'R7'
    }
    return null
  } catch {
    return 'R2'
  }
}

/**
 * `true` somente se TODAS as regras R1–R7 passam; qualquer falha ⇒ `false`. Garantia de não lançar conforme a classe da entrada
 * (A sim; B exceção de armadilha capturada ⇒ `false`; C fora do contrato).
 */
export function openingMatches(analysis: unknown, opening: unknown, base?: LoadedBook): boolean {
  return firstFailedRule(analysis, opening, base) === null
}
