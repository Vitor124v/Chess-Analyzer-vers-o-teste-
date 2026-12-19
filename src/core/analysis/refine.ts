// Refinamento: a análise base é rápida (profundidade 16) e os lances cuja classe pode mudar com mais
// profundidade são reanalisados em profundidade maior, em segundo plano. Medido em 4 partidas reais (348 lances):
// a análise em 16 custa ~11% do tempo da 22; reaprofundar os lances incertos (margem 1,5 p.p.) leva a 99%
// de concordância com a 22 nas classes grossas e custa ~51% a mais do tempo da 22.
import type { StockfishEngine } from '../engine/index.ts'
import type { ParsedGame } from '../pgn/index.ts'
import { AnalysisCancelledError, evaluatePosition, scoreMove, summarize } from './analyzeGame.ts'
import { THRESHOLDS } from './classify.ts'
import type { GameAnalysis, MoveAnalysis } from './types.ts'

export const BASE_DEPTH = 16
export const REFINE_DEPTH = 22
/** Um lance é incerto se a perda de chance de vitória está a menos disto de um limite de classe. */
export const UNCERTAIN_MARGIN = 1.5
/** Profundidade a partir da qual a posição é considerada confirmada. */
export const CONFIRMED_DEPTH = 20
const EDGES = [THRESHOLDS.excellent, THRESHOLDS.good, THRESHOLDS.inaccuracy, THRESHOLDS.mistake]

const decided = (w: number) => w > 97 || w < 3

/** O lance pode mudar de classe com mais profundidade? (perto de um limite, ou "melhor lance" duvidoso). */
export function isUncertain(m: MoveAnalysis): boolean {
  if (decided(m.moverWinPctBefore) && decided(m.moverWinPctAfter)) return false
  if (m.playedBest) return false
  return EDGES.some((t) => Math.abs(m.winPctLoss - t) <= UNCERTAIN_MARGIN)
}

const confirmed = (a: GameAnalysis, i: number) => a.positions[i].depth >= CONFIRMED_DEPTH || !!a.positions[i].terminal

/** Lances (ply) ainda provisórios: incertos e sem as duas posições confirmadas. */
export function provisionalPlies(a: GameAnalysis): Set<number> {
  const out = new Set<number>()
  a.moves.forEach((m, i) => {
    if (isUncertain(m) && !(confirmed(a, i) && confirmed(a, i + 1))) out.add(m.ply)
  })
  return out
}

/** Índices das posições a reanalisar (antes e depois de cada lance incerto), em ordem. */
export function positionsToRefine(a: GameAnalysis): number[] {
  const s = new Set<number>()
  a.moves.forEach((m, i) => {
    if (isUncertain(m)) { if (!confirmed(a, i)) s.add(i); if (!confirmed(a, i + 1)) s.add(i + 1) }
  })
  return [...s].sort((x, y) => x - y)
}

export interface RefineOptions {
  depth?: number
  signal?: AbortSignal
  /** Chamado a cada posição reanalisada, com a análise atualizada. */
  onStep?: (analysis: GameAnalysis, done: number, total: number) => void
}

/** Reanalisa as posições dos lances incertos em profundidade maior. Devolve a análise refinada. */
export async function refineAnalysis(
  game: ParsedGame,
  base: GameAnalysis,
  engine: StockfishEngine,
  options: RefineOptions = {},
): Promise<GameAnalysis> {
  const depth = options.depth ?? REFINE_DEPTH
  const todo = positionsToRefine(base)
  let cur = base
  for (let k = 0; k < todo.length; k++) {
    if (options.signal?.aborted) throw new AnalysisCancelledError()
    const i = todo[k]
    const fresh = await evaluatePosition(engine, cur.positions[i].fen, depth, options.signal)
    if (cur.positions[i].drawClaim) fresh.drawClaim = cur.positions[i].drawClaim
    const positions = cur.positions.slice()
    positions[i] = fresh
    // Só reclassifica o lance quando as duas posições têm a mesma qualidade de busca (consistência).
    const moves = cur.moves.slice()
    for (const j of [i - 1, i]) {
      if (j < 0 || j >= moves.length) continue
      if (confirmed({ ...cur, positions }, j) && confirmed({ ...cur, positions }, j + 1)) {
        moves[j] = scoreMove(game.moves[j], positions[j], positions[j + 1])
      }
    }
    cur = { ...cur, positions, moves, summary: summarize(moves) }
    options.onStep?.(cur, k + 1, todo.length)
  }
  return cur
}
