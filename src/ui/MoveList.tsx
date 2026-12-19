import { useEffect, useRef } from 'react'
import type { MoveAnalysis, MoveEvidence } from '../core/analysis/index.ts'
import { CLASS_LABEL, CLASS_SYMBOL } from './labels.ts'

interface Props {
  moves: MoveAnalysis[]
  /** Evidência de cada lance (mesma ordem de `moves`). */
  evidences: MoveEvidence[]
  /** Lance atual (0 = nenhum, n = depois do lance n). */
  current: number
  onSelect: (ply: number) => void
  /** Lances (por ply) verificados: mostra o selo e, se diverge, o texto "Padrão → Verificada". */
  badges?: Record<number, { title: string }>
  /** Lances 1..bookPlies são de livro (teoria): mostram 📖 no lugar do símbolo da classe do motor. */
  bookPlies?: number
  /** Lances (ply) cuja classe ainda pode mudar: aguardam a análise mais profunda. */
  provisional?: ReadonlySet<number>
}

function Cell({ move, ev, active, onSelect, badge, book, prov }: { prov?: boolean; move?: MoveAnalysis; ev?: MoveEvidence; active: boolean; onSelect: (p: number) => void; badge?: { title: string }; book: boolean }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Rola só a própria lista de lances. scrollIntoView também rolava a página inteira e tirava o tabuleiro da tela ao avançar lance a lance.
    const el = ref.current
    const box = el?.closest<HTMLElement>('.movelist')
    if (!active || !el || !box || box.scrollHeight <= box.clientHeight) return
    const top = el.offsetTop - box.offsetTop
    if (top < box.scrollTop) box.scrollTop = top
    else if (top + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + el.offsetHeight - box.clientHeight
  }, [active])
  if (!move) return <span className="move-cell empty" />
  return (
    <button
      ref={ref}
      className={`move-cell cls-${book ? 'book' : move.classification} ${active ? 'active' : ''}`}
      onClick={() => onSelect(move.ply)}
      title={(book ? `Livro (teoria) · motor: ${CLASS_LABEL[move.classification]}` : CLASS_LABEL[move.classification]) + (prov || ev?.confidence === 'provisional' ? ' (classe provisória)' : '') + (badge ? ` — ${badge.title}` : '')}
    >
      <span className="san">{move.san}</span>
      <span className="sym" aria-label={book ? 'Livro' : CLASS_LABEL[move.classification]}>
        {book ? '📖' : CLASS_SYMBOL[move.classification]}
      </span>
      {!book && (prov || ev?.confidence === 'provisional') && <span className="prov" aria-label="classe provisória">~</span>}
      {badge && <span className="vbadge" aria-label={badge.title}>✓</span>}
    </button>
  )
}

export function MoveList({ moves, evidences, current, onSelect, badges, bookPlies = 0, provisional }: Props) {
  const rows: { n: number; w?: MoveAnalysis; b?: MoveAnalysis }[] = []
  for (const m of moves) {
    const n = Math.ceil(m.ply / 2)
    rows[n - 1] ??= { n }
    rows[n - 1][m.color] = m
  }
  return (
    <div className="movelist" role="list">
      {rows.map((r) => (
        <div className="move-row" key={r.n} role="listitem">
          <span className="move-num">{r.n}.</span>
          <Cell move={r.w} ev={r.w && evidences[r.w.ply - 1]} active={r.w?.ply === current} onSelect={onSelect} badge={r.w && badges?.[r.w.ply]} book={!!r.w && r.w.ply <= bookPlies} prov={!!r.w && provisional?.has(r.w.ply)} />
          <Cell move={r.b} ev={r.b && evidences[r.b.ply - 1]} active={r.b?.ply === current} onSelect={onSelect} badge={r.b && badges?.[r.b.ply]} book={!!r.b && r.b.ply <= bookPlies} prov={!!r.b && provisional?.has(r.b.ply)} />
        </div>
      ))}
    </div>
  )
}
