import type { MoveClass } from './types.ts'

export interface ClassifyInput {
  /** Perda de chance de vitória em pontos percentuais (≥ 0). */
  winPctLoss: number
  /** O lance jogado é o primeiro lance do motor na posição. */
  playedBest: boolean
  /** O motor mostra que o lance entrega material (≥ 3 pontos) sem perder valor. */
  sacrifice: boolean
  /** Chance de vitória de quem jogou depois do lance. */
  moverWinPctAfter: number
}

/**
 * Limites de perda de chance de vitória (em pontos percentuais):
 * Excelente ≤ 2, Bom ≤ 5, Imprecisão ≤ 10, Erro ≤ 20, acima disso "capivarada".
 */
export const THRESHOLDS = {
  excellent: 2,
  good: 5,
  inaccuracy: 10,
  mistake: 20,
} as const

export function classifyMove(input: ClassifyInput): MoveClass {
  const { winPctLoss, playedBest, sacrifice, moverWinPctAfter } = input
  if (sacrifice && winPctLoss <= THRESHOLDS.excellent && moverWinPctAfter >= 50) {
    return 'brilliant'
  }
  if (playedBest) return 'best'
  if (winPctLoss <= THRESHOLDS.excellent) return 'excellent'
  if (winPctLoss <= THRESHOLDS.good) return 'good'
  if (winPctLoss <= THRESHOLDS.inaccuracy) return 'inaccuracy'
  if (winPctLoss <= THRESHOLDS.mistake) return 'mistake'
  return 'blunder'
}
