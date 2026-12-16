import type { Score } from '../engine/index.ts'

/** Texto da avaliação na perspectiva das brancas: "+0.34", "-1.20", "M3", "-M2". */
export function formatScore(score: Score | undefined): string {
  if (!score) return '—'
  if (score.type === 'mate') {
    return score.value >= 0 ? `M${score.value}` : `-M${-score.value}`
  }
  const pawns = score.value / 100
  return (pawns > 0 ? '+' : '') + pawns.toFixed(2)
}
