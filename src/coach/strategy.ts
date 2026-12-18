// Ideias estratégicas. Os fatos (contagens de peões, casas, colunas) são exatos; a leitura é sempre marcada como regra do app.
import type { Chess, Square } from 'chess.js'
import type { Color, Finding, MoveContext, PieceSymbol } from './types.ts'
import { FILES, VALUE, fileOf, other, pieces, rankOf, uciParts } from './chessUtil.ts'

export type Phase = 'abertura' | 'meio-jogo' | 'final'

export function phaseOf(c: Chess, ply: number): Phase {
  let total = 0
  for (const p of pieces(c)) if (p.type !== 'p' && p.type !== 'k') total += VALUE[p.type]
  if (total <= 26) return 'final'
  if (ply <= 20 && total >= 52) return 'abertura'
  return 'meio-jogo'
}

const HOME: Record<Color, Square[]> = { w: ['b1', 'g1', 'c1', 'f1'], b: ['b8', 'g8', 'c8', 'f8'] }

interface PawnInfo { isolated: Square[]; doubled: Square[]; passed: Square[] }
export function pawnInfo(c: Chess, color: Color): PawnInfo {
  const mine = pieces(c, color).filter((p) => p.type === 'p')
  const theirs = pieces(c, other(color)).filter((p) => p.type === 'p')
  const filesMine = new Map<number, Square[]>()
  for (const p of mine) filesMine.set(fileOf(p.square), [...(filesMine.get(fileOf(p.square)) ?? []), p.square])
  const out: PawnInfo = { isolated: [], doubled: [], passed: [] }
  for (const p of mine) {
    const f = fileOf(p.square)
    if (!filesMine.has(f - 1) && !filesMine.has(f + 1)) out.isolated.push(p.square)
    if ((filesMine.get(f)?.length ?? 0) > 1) out.doubled.push(p.square)
    const r = rankOf(p.square)
    const blocked = theirs.some((t) => Math.abs(fileOf(t.square) - f) <= 1 && (color === 'w' ? rankOf(t.square) > r : rankOf(t.square) < r))
    if (!blocked) out.passed.push(p.square)
  }
  return out
}

function shield(c: Chess, color: Color): number {
  const k = pieces(c, color).find((p) => p.type === 'k')
  if (!k) return 0
  const f = fileOf(k.square)
  const r = rankOf(k.square)
  let n = 0
  for (const p of pieces(c, color)) {
    if (p.type !== 'p') continue
    const dr = color === 'w' ? rankOf(p.square) - r : r - rankOf(p.square)
    if (Math.abs(fileOf(p.square) - f) <= 1 && dr >= 1 && dr <= 2) n++
  }
  return n
}
const castled = (c: Chess, color: Color) => {
  const k = pieces(c, color).find((p) => p.type === 'k')
  return !!k && (color === 'w' ? ['g1', 'h1', 'c1', 'b1', 'a1'] : ['g8', 'h8', 'c8', 'b8', 'a8']).includes(k.square)
}

function fileState(c: Chess, f: number, color: Color): 'open' | 'semi' | 'closed' {
  let mine = false
  let theirs = false
  for (const p of pieces(c)) {
    if (p.type !== 'p' || fileOf(p.square) !== f) continue
    if (p.color === color) mine = true
    else theirs = true
  }
  return !mine && !theirs ? 'open' : !mine ? 'semi' : 'closed'
}

export function strategicFindings(ctx: MoveContext): Finding[] {
  const out: Finding[] = []
  const { before, after, mover } = ctx
  const m = uciParts(ctx.playedUci)
  const piece = before.get(m.from)
  if (!piece) return out
  const phase = phaseOf(before, ctx.ply)

  if (ctx.playedSan.startsWith('O-O')) {
    out.push({ id: 'castles', evidence: 'verified', facts: { side: ctx.playedSan === 'O-O' ? 'curto' : 'longo' } })
  } else if (phase === 'abertura' && (piece.type === 'n' || piece.type === 'b') && HOME[mover].includes(m.from) && !HOME[mover].includes(m.to)) {
    const left = HOME[mover].filter((s) => after.get(s)?.color === mover && (after.get(s)?.type === 'n' || after.get(s)?.type === 'b')).length
    out.push({ id: 'develops', evidence: 'verified', facts: { piece: piece.type, to: m.to, undeveloped: left }, squares: [m.to], arrow: { from: m.from, to: m.to } })
  }

  if (piece.type === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(m.to) && !before.get(m.to)) {
    out.push({ id: 'center', evidence: 'verified', facts: { square: m.to }, squares: [m.to] })
  }

  const s0 = shield(before, mover)
  const s1 = shield(after, mover)
  if (castled(after, mover) && s1 < s0) {
    out.push({ id: 'king-safety', evidence: 'rule', facts: { before: s0, after: s1 }, squares: [m.to] })
  }

  const pb = pawnInfo(before, mover)
  const pa = pawnInfo(after, mover)
  const ob = pawnInfo(before, other(mover))
  const oa = pawnInfo(after, other(mover))
  const newMine = (k: keyof PawnInfo) => pa[k].filter((s) => !pb[k].includes(s))
  const newTheirs = (k: keyof PawnInfo) => oa[k].filter((s) => !ob[k].includes(s))
  const keys: [keyof PawnInfo, string][] = [['isolated', 'isolado'], ['doubled', 'dobrado'], ['passed', 'passado']]
  for (const [k] of keys) {
    const mine = newMine(k)
    const theirs = newTheirs(k)
    if (k === 'passed') {
      if (mine.length) out.push({ id: 'pawn-structure', evidence: 'verified', facts: { kind: k, owner: 'mover', squares: mine }, squares: mine as Square[] })
      if (theirs.length) out.push({ id: 'pawn-structure', evidence: 'verified', facts: { kind: k, owner: 'opponent', squares: theirs }, squares: theirs as Square[] })
    } else {
      if (mine.length) out.push({ id: 'pawn-structure', evidence: 'verified', facts: { kind: k, owner: 'mover', squares: mine }, squares: mine as Square[] })
      if (theirs.length) out.push({ id: 'pawn-structure', evidence: 'verified', facts: { kind: k, owner: 'opponent', squares: theirs }, squares: theirs as Square[] })
    }
  }

  if ((piece.type === 'r' || piece.type === 'q') && fileOf(m.from) !== fileOf(m.to)) {
    const st = fileState(after, fileOf(m.to), mover)
    if (st !== 'closed') out.push({ id: 'open-file', evidence: 'verified', facts: { file: FILES[fileOf(m.to)], state: st, piece: piece.type }, squares: [m.to] })
  }

  out.push({ id: 'phase', evidence: 'rule', facts: { phase } })
  const adv = ctx.moverWinAfter
  const band = adv >= 75 ? 'decisiva' : adv >= 60 ? 'clara' : adv <= 25 ? 'desvantagem decisiva' : adv <= 40 ? 'desvantagem' : 'equilibrada'
  out.push({ id: 'advantage', evidence: 'rule', facts: { band, win: Math.round(adv) } })
  return out
}
export type { PieceSymbol }
