import { Chess } from 'chess.js'
import type { GameAnalysis } from '../core/analysis/index.ts'
import type { Explanation, MoveContext } from './types.ts'
import { simulate } from './chessUtil.ts'
import { explain } from './explain.ts'

export type { Explanation } from './types.ts'
export { lineText } from './explain.ts'

/** Campos do lance que o treinador usa (a classe pode vir da visão "Verificada"; a análise guardada não muda). */
export interface CoachInput {
  index: number
  classification: string
  winPctLoss: number
  playedBest: boolean
  bestMoveUci: string | null
  bestMoveSan: string | null
  moverWinPctBefore: number
  moverWinPctAfter: number
  sacrifice: boolean
  uci: string
  san: string
}

export function buildContext(analysis: GameAnalysis, m: CoachInput, bookPlies: number): MoveContext | null {
  const pb = analysis.positions[m.index]
  const pa = analysis.positions[m.index + 1]
  if (!pb || !pa) return null
  try {
    const before = new Chess(pb.fen)
    const after = new Chess(pa.fen)
    const ply = m.index + 1
    return {
      index: m.index, ply, mover: before.turn(), playedUci: m.uci, playedSan: m.san, classification: m.classification,
      winPctLoss: m.winPctLoss, bestUci: m.bestMoveUci, bestSan: m.bestMoveSan, playedBest: m.playedBest, bookMove: ply <= bookPlies,
      before, after,
      bestLine: pb.pv.length ? simulate(pb.fen, pb.pv, 8) : null,
      playedLine: simulate(pb.fen, [m.uci, ...pa.pv], 8),
      moverWinBefore: m.moverWinPctBefore, moverWinAfter: m.moverWinPctAfter, sacrificeFlag: m.sacrifice, depth: pb.depth,
    }
  } catch {
    return null
  }
}

// Cache por análise e lance: a explicação é calculada uma vez e reaproveitada (nenhuma chamada ao motor).
const cache = new WeakMap<GameAnalysis, Map<string, Explanation | null>>()

export function explainMove(analysis: GameAnalysis, m: CoachInput, bookPlies: number): Explanation | null {
  let per = cache.get(analysis)
  if (!per) cache.set(analysis, (per = new Map()))
  const key = `${m.index}|${m.classification}|${bookPlies}`
  if (per.has(key)) return per.get(key) ?? null
  const ctx = buildContext(analysis, m, bookPlies)
  let out: Explanation | null = null
  if (ctx) { try { out = explain(ctx) } catch { out = null } }
  per.set(key, out)
  return out
}

/** Versão assíncrona: cede o fio de execução antes de calcular, para não travar a interface. */
export function explainMoveAsync(analysis: GameAnalysis, m: CoachInput, bookPlies: number): Promise<Explanation | null> {
  return new Promise((resolve) => setTimeout(() => resolve(explainMove(analysis, m, bookPlies)), 0))
}
