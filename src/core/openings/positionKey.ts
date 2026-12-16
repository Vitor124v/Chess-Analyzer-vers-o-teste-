// Etapa 4.2-B — chave de posição (4 primeiros campos do FEN), validação estrutural de FEN/chave e percurso de dados simples.
// Sem biblioteca de xadrez, sem motor, sem DOM. Todas as funções são puras.
//
// Garantias (seção 2.4 do planejamento): `positionKeyOfFen`, `checkFen` e `checkKey` só usam `typeof` e operações sobre TEXTO
// (nunca inspecionam propriedades de objetos): qualquer valor é seguro. `assertPlainData` e `ownValue` inspecionam objetos
// por DESCRITOR (nunca invocam getters): classe A (dados comuns) não lança nem executa código do chamador; classe B (Proxy)
// é melhor esforço (exceção lançada por armadilha é capturada ⇒ recusa); classe C (nativos adulterados) fora do contrato.
import { MAX_DEPTH, MAX_FEN_LENGTH, MAX_KEY_LENGTH, MAX_NODES, MAX_STRING, MAX_TOTAL_CHARS, type KeyRule, type PlainRule } from './types.ts'

// --- chave e FEN ------------------------------------------------------------------------------------------------------

/** Os 4 primeiros campos (peças, vez, roques, en passant). Texto sem 4 campos ou valor não textual ⇒ null. Não valida. */
export function positionKeyOfFen(fen: string): string | null {
  if (typeof fen !== 'string') return null
  const f = fen.split(' ')
  return f.length >= 4 ? f.slice(0, 4).join(' ') : null
}

type Board = readonly (readonly string[])[] // board[0] = fileira 8 … board[7] = fileira 1; casa vazia = ''

const PIECES = /^[pnbrqkPNBRQK1-8]+$/

function parseBoard(placement: string): Board | null {
  const ranks = placement.split('/')
  if (ranks.length !== 8) return null
  const board: string[][] = []
  const count: Record<string, number> = { k: 0, K: 0 }
  let pawnsW = 0, pawnsB = 0, totalW = 0, totalB = 0
  for (let r = 0; r < 8; r++) {
    const rank = ranks[r] as string
    if (!PIECES.test(rank)) return null
    const row: string[] = []
    let prevDigit = false
    for (const ch of rank) {
      if (ch >= '1' && ch <= '8') {
        if (prevDigit) return null // nenhum par de dígitos adjacentes
        prevDigit = true
        for (let i = 0; i < Number(ch); i++) row.push('')
      } else {
        prevDigit = false
        row.push(ch)
        const white = ch >= 'A' && ch <= 'Z'
        if (white) totalW++; else totalB++
        if (ch === 'k' || ch === 'K') count[ch] = (count[ch] as number) + 1
        if (ch === 'P') { pawnsW++; if (r === 0 || r === 7) return null }
        if (ch === 'p') { pawnsB++; if (r === 0 || r === 7) return null }
      }
      if (row.length > 8) return null
    }
    if (row.length !== 8) return null
    board.push(row)
  }
  if (count.k !== 1 || count.K !== 1) return null
  if (pawnsW > 8 || pawnsB > 8 || totalW > 16 || totalB > 16) return null
  return board
}

const at = (b: Board, file: number, rank: number): string => (b[8 - rank] as readonly string[])[file] as string

/**
 * Valida os 4 campos de posição (K2–K7). Devolve a primeira regra violada, na ordem K1(feita antes), K2, K3, K4, K6, K7 e,
 * por último, K5 (roques × peças): assim, FEN com defeito de formato nunca é classificado como "roque incoerente".
 */
function checkFields(f: readonly string[]): KeyRule | null {
  const board = parseBoard(f[0] as string)
  if (!board) return 'K2'
  const turn = f[1] as string
  if (turn !== 'w' && turn !== 'b') return 'K3'
  const castling = f[2] as string
  if (castling !== '-' && !/^K?Q?k?q?$/.test(castling)) return 'K4' // subsequência ordenada, sem repetição, não vazia
  const ep = f[3] as string
  if (ep !== '-') {
    if (!/^[a-h][36]$/.test(ep)) return 'K6'
    if (turn === 'w' ? ep[1] !== '6' : ep[1] !== '3') return 'K6'
    const file = ep.charCodeAt(0) - 97
    if (turn === 'w') {
      if (at(board, file, 6) !== '' || at(board, file, 7) !== '' || at(board, file, 5) !== 'p') return 'K7'
    } else if (at(board, file, 3) !== '' || at(board, file, 2) !== '' || at(board, file, 4) !== 'P') return 'K7'
  }
  if (castling !== '-') {
    if (castling.includes('K') && !(at(board, 4, 1) === 'K' && at(board, 7, 1) === 'R')) return 'K5'
    if (castling.includes('Q') && !(at(board, 4, 1) === 'K' && at(board, 0, 1) === 'R')) return 'K5'
    if (castling.includes('k') && !(at(board, 4, 8) === 'k' && at(board, 7, 8) === 'r')) return 'K5'
    if (castling.includes('q') && !(at(board, 4, 8) === 'k' && at(board, 0, 8) === 'r')) return 'K5'
  }
  return null
}

/** Campos separados por UM espaço ASCII, sem campos vazios (K1). */
function fieldsOf(text: string, n: number): string[] | null {
  const f = text.split(' ')
  if (f.length !== n) return null
  for (const x of f) if (x === '') return null
  return f
}

/** K1–K7 sobre uma chave de 4 campos. `null` = ok; senão a regra violada. Aceita qualquer valor (não textual ⇒ K1). */
export function checkKey(valor: unknown): KeyRule | null {
  if (typeof valor !== 'string' || valor.length > MAX_KEY_LENGTH) return 'K1'
  const f = fieldsOf(valor, 4)
  return f ? checkFields(f) : 'K1'
}

const HALFMOVE = /^(0|[1-9][0-9]*)$/
const FULLMOVE = /^[1-9][0-9]*$/

/**
 * FEN completo (6 campos, ≤ 128 caracteres): K2–K7 nos 4 primeiros; halfmove inteiro seguro ≥ 0; fullmove inteiro seguro ≥ 1.
 * `null` = ok. K5 ⇒ 'inconsistent-castling'; todo o resto (inclusive valor não textual) ⇒ 'malformed-fen'. Aceita qualquer valor.
 */
export function checkFen(valor: unknown): 'malformed-fen' | 'inconsistent-castling' | null {
  if (typeof valor !== 'string' || valor.length > MAX_FEN_LENGTH) return 'malformed-fen'
  const f = fieldsOf(valor, 6)
  if (!f) return 'malformed-fen'
  const half = f[4] as string, full = f[5] as string
  if (!HALFMOVE.test(half) || !Number.isSafeInteger(Number(half))) return 'malformed-fen'
  if (!FULLMOVE.test(full) || !Number.isSafeInteger(Number(full))) return 'malformed-fen'
  const r = checkFields(f)
  return r === null ? null : r === 'K5' ? 'inconsistent-castling' : 'malformed-fen'
}

// --- leitura por descritor e percurso de dados simples ---------------------------------------------------------------

/** Valor de uma propriedade PRÓPRIA de dados, lido por descritor (nunca invoca getter). Ausente ou acessora ⇒ `{ ok: false }`. */
export function ownValue(obj: object, key: string | number): { ok: true; value: unknown } | { ok: false } {
  const d = Object.getOwnPropertyDescriptor(obj, key)
  if (d === undefined || d.get !== undefined || d.set !== undefined || !('value' in d)) return { ok: false }
  return { ok: true, value: d.value }
}

export interface PlainLimits { maxDepth: number; maxNodes: number; maxTotalChars: number; maxString: number }
export const DEFAULT_PLAIN_LIMITS: PlainLimits = Object.freeze({ maxDepth: MAX_DEPTH, maxNodes: MAX_NODES, maxTotalChars: MAX_TOTAL_CHARS, maxString: MAX_STRING })

/**
 * Percorre o valor INTEIRO por descritor (sem invocar getters) e recusa: P1 acessor; P2 bigint/função/símbolo, chave-símbolo,
 * objeto que não seja simples (protótipo Object.prototype ou null) nem array (protótipo Array.prototype), propriedade própria NÃO
 * ENUMERÁVEL (a identidade canônica só enxerga as enumeráveis), propriedade própria de array que não seja índice (exceto `length`:
 * a identidade só cobre os índices), ou exceção ao inspecionar (p.ex. Proxy revogado ou armadilha que lança); P3 ciclo; P4 limites de profundidade, nós, caracteres ou tamanho de texto.
 * Aceita (⇒ null): null, undefined, booleanos, números (inclusive NaN, ±Infinity, -0), textos, arrays (furos contam como undefined)
 * e objetos simples. Nunca lança.
 */
export function assertPlainData(valor: unknown, limites: PlainLimits = DEFAULT_PLAIN_LIMITS): PlainRule | null {
  let nodes = 0, chars = 0
  const ancestors = new Set<object>()
  const text = (s: string): PlainRule | null => {
    if (s.length > limites.maxString) return 'P4'
    chars += s.length
    return chars > limites.maxTotalChars ? 'P4' : null
  }
  const walk = (v: unknown, depth: number): PlainRule | null => {
    if (++nodes > limites.maxNodes) return 'P4'
    switch (typeof v) {
      case 'undefined': case 'boolean': case 'number': return null
      case 'string': return text(v)
      case 'bigint': case 'function': case 'symbol': return 'P2'
    }
    if (v === null) return null
    const o = v as object
    if (depth > limites.maxDepth) return 'P4'
    if (ancestors.has(o)) return 'P3'
    const isArr = Array.isArray(o) // lança TypeError em Proxy revogado
    const proto = Object.getPrototypeOf(o) as unknown
    if (isArr ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) return 'P2'
    const keys = Reflect.ownKeys(o)
    if (isArr) {
      const ld = Object.getOwnPropertyDescriptor(o, 'length')
      const len = ld && 'value' in ld ? (ld.value as unknown) : NaN
      if (typeof len !== 'number' || !Number.isSafeInteger(len) || len < 0) return 'P2'
      if (nodes + len > limites.maxNodes) return 'P4' // vetores esparsos gigantes são recusados sem laço
    }
    ancestors.add(o)
    for (const k of keys) {
      if (typeof k === 'symbol') return 'P2'
      if (isArr && k === 'length') continue
      const e = text(k)
      if (e) return e
      const d = Object.getOwnPropertyDescriptor(o, k)
      if (d === undefined || d.enumerable !== true) return 'P2' // não enumerável: invisível à identidade canônica (Object.keys)
      if (isArr && !/^(0|[1-9][0-9]*)$/.test(k)) return 'P2' // array com propriedade nomeada: a identidade só cobre os índices
      if (d.get !== undefined || d.set !== undefined || !('value' in d)) return 'P1'
      const r = walk(d.value, depth + 1)
      if (r) return r
    }
    ancestors.delete(o)
    return null
  }
  try {
    return walk(valor, 1)
  } catch {
    return 'P2'
  }
}
