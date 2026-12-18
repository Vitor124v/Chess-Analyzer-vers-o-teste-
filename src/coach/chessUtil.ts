import { Chess, type Square } from 'chess.js'
import type { Color, LineSim, PieceSymbol } from './types.ts'

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
export const NAME_PT: Record<PieceSymbol, string> = { p: 'peão', n: 'cavalo', b: 'bispo', r: 'torre', q: 'dama', k: 'rei' }
const ART: Record<PieceSymbol, [string, string]> = { p: ['o', 'um'], n: ['o', 'um'], b: ['o', 'um'], r: ['a', 'uma'], q: ['a', 'uma'], k: ['o', 'um'] }
export const the = (t: PieceSymbol) => `${ART[t][0]} ${NAME_PT[t]}`
export const a = (t: PieceSymbol) => `${ART[t][1]} ${NAME_PT[t]}`
const FEM = new Set<PieceSymbol>(['r', 'q'])
export const isFem = (t: PieceSymbol) => FEM.has(t)
/** "do cavalo" / "da dama" */
export const de = (t: PieceSymbol) => `${isFem(t) ? 'da' : 'do'} ${NAME_PT[t]}`
/** Concorda um adjetivo terminado em -o com a peça: atacado/atacada. */
export const agree = (t: PieceSymbol, adj: string) => (isFem(t) ? adj.replace(/o$/, 'a') : adj)
export const sideDe = (c: Color) => (c === 'w' ? 'das brancas' : 'das pretas')
export const cap1 = (x: string) => (x ? x[0].toUpperCase() + x.slice(1) : x)
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w')
export const sideName = (c: Color, plural = true) => (c === 'w' ? (plural ? 'as brancas' : 'brancas') : plural ? 'as pretas' : 'pretas')

export const FILES = 'abcdefgh'
export const sq = (f: number, r: number): Square => `${FILES[f]}${r + 1}` as Square
export const fileOf = (s: Square) => FILES.indexOf(s[0])
export const rankOf = (s: Square) => Number(s[1]) - 1

export function pieces(c: Chess, color?: Color) {
  const out: { square: Square; type: PieceSymbol; color: Color }[] = []
  for (const row of c.board()) for (const p of row) if (p && (!color || p.color === color)) out.push({ square: p.square, type: p.type, color: p.color })
  return out
}

export function material(c: Chess, color: Color): number {
  let n = 0
  for (const p of pieces(c, color)) n += VALUE[p.type]
  return n
}
/** Saldo de material do ponto de vista de `color`. */
export const balance = (c: Chess, color: Color) => material(c, color) - material(c, other(color))

export function uciParts(uci: string) {
  return { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci.length > 4 ? (uci[4] as PieceSymbol) : undefined }
}

/** Simula uma variante UCI com chess.js. Para na primeira ilegalidade: nada além do verificado é usado. */
export function simulate(fen: string, uci: readonly string[], limit = 8, perspective?: Color): LineSim {
  const c = new Chess(fen)
  const who = perspective ?? c.turn()
  const sim: LineSim = { uci: [], san: [], materialAfter: [], material0: balance(c, who), ended: 'end', finalFen: fen }
  for (const u of uci.slice(0, limit)) {
    const { from, to, promotion } = uciParts(u)
    try {
      const m = c.move({ from, to, promotion })
      sim.uci.push(u)
      sim.san.push(m.san)
      sim.materialAfter.push(balance(c, who))
    } catch {
      sim.ended = 'illegal'
      break
    }
    if (c.isCheckmate()) { sim.ended = 'mate'; break }
    if (c.isStalemate() || c.isDraw()) { sim.ended = 'stalemate'; break }
  }
  sim.finalFen = c.fen()
  return sim
}

/** Variação líquida de material ao fim da última captura da variante (evita parar no meio de uma troca). */
export function settledGain(sim: LineSim, fen: string): { gain: number; plies: number } {
  const c = new Chess(fen)
  let last = -1
  sim.uci.forEach((u, i) => {
    const { from, to } = uciParts(u)
    const cap = c.get(to) !== undefined || (c.get(from)?.type === 'p' && from[0] !== to[0])
    if (cap) last = i
    c.move({ from, to, promotion: uciParts(u).promotion })
  })
  if (last < 0) return { gain: 0, plies: 0 }
  return { gain: sim.materialAfter[last] - sim.material0, plies: last + 1 }
}

export const DIRS_ROOK: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]
export const DIRS_BISHOP: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]]
export const isSlider = (t: PieceSymbol) => t === 'b' || t === 'r' || t === 'q'
export function dirsOf(t: PieceSymbol): [number, number][] {
  return t === 'r' ? DIRS_ROOK : t === 'b' ? DIRS_BISHOP : t === 'q' ? [...DIRS_ROOK, ...DIRS_BISHOP] : []
}

/** Peças encontradas ao longo de uma direção a partir de `from` (as duas primeiras). */
export function rayHits(c: Chess, from: Square, d: [number, number]): { square: Square; type: PieceSymbol; color: Color }[] {
  const out: { square: Square; type: PieceSymbol; color: Color }[] = []
  let f = fileOf(from) + d[0]
  let r = rankOf(from) + d[1]
  while (f >= 0 && f < 8 && r >= 0 && r < 8 && out.length < 2) {
    const s = sq(f, r)
    const p = c.get(s)
    if (p) out.push({ square: s, type: p.type, color: p.color })
    f += d[0]
    r += d[1]
  }
  return out
}

/** Número de defensores/atacantes de uma casa. */
export const attackersOf = (c: Chess, s: Square, by: Color) => c.attackers(s, by)
