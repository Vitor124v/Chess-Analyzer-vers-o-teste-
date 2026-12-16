import { formatScore } from '../core/analysis/index.ts'
import type { PositionEval } from '../core/analysis/index.ts'

interface Props {
  position: PositionEval
  orientation: 'white' | 'black'
}

/** Barra de avaliação: parte clara = chance de vitória das brancas. */
export function EvalBar({ position, orientation }: Props) {
  const white = Math.max(0, Math.min(100, position.whiteWinPct))
  const label =
    position.terminal === 'checkmate'
      ? '#'
      : position.terminal === 'draw'
        ? '½'
        : formatScore(position.score)
  const whiteOnTop = orientation === 'black'
  return (
    <div
      className={`evalbar ${whiteOnTop ? 'flipped' : ''}`}
      role="img"
      aria-label={`Avaliação ${label}; brancas com ${white.toFixed(0)}% de chance`}
    >
      <div className="evalbar-white" style={{ height: `${white}%` }} />
      <span className={`evalbar-label ${white >= 50 ? 'on-white' : 'on-black'}`}>{label}</span>
    </div>
  )
}
