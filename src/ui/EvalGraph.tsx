import type { GameAnalysis } from '../core/analysis/index.ts'

interface Props {
  analysis: GameAnalysis
  /** Posição atual (0 = inicial, n = depois do lance n). */
  current: number
  onSelect: (index: number) => void
}

const W = 600
const H = 100

/** Gráfico da chance de vitória das brancas ao longo da partida. */
export function EvalGraph({ analysis, current, onSelect }: Props) {
  const n = analysis.positions.length
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W)
  const y = (pct: number) => H - (pct / 100) * H
  const pts = analysis.positions.map((p, i) => `${x(i).toFixed(1)},${y(p.whiteWinPct).toFixed(1)}`)
  const area = `0,${H} ${pts.join(' ')} ${W},${H}`

  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const ratio = (e.clientX - r.left) / r.width
    onSelect(Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1)))))
  }

  return (
    <svg
      className="evalgraph"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      onClick={pick}
      role="img"
      aria-label="Gráfico de avaliação da partida; clique para ir a um lance"
    >
      <rect width={W} height={H} className="graph-bg" />
      <polygon points={area} className="graph-area" />
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="graph-mid" />
      <line x1={x(current)} x2={x(current)} y1="0" y2={H} className="graph-cursor" />
    </svg>
  )
}
