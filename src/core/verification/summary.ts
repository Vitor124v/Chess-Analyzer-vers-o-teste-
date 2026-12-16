import { summarize } from '../analysis/analyzeGame.ts'
import type { GameAnalysis, GameSummary } from '../analysis/types.ts'

export interface MixedSummary {
  /** Resumo da análise padrão, exatamente como antes: nunca é substituído. */
  standard: GameSummary
  /** Mistura: lances verificados com o valor do verificador, os demais com o padrão. */
  mixed: GameSummary
  verifiedMoves: number
  totalMoves: number
}

/** Resumo "padrão" e resumo "misto" lado a lado. O misto é uma mistura e deve ser rotulado como tal. */
export function mixedSummary(analysis: GameAnalysis): MixedSummary | null {
  const v = analysis.verification
  if (!v || v.moves.length === 0) return null
  const byIndex = new Map(v.moves.map((m) => [m.index, m]))
  const merged = analysis.moves.map((m, i) => {
    const vm = byIndex.get(i)
    return vm ? { ...m, classification: vm.classification, accuracy: vm.accuracy } : m
  })
  return {
    standard: analysis.summary,
    mixed: summarize(merged),
    verifiedMoves: v.moves.length,
    totalMoves: analysis.moves.length,
  }
}
