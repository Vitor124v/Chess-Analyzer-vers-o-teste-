import type { CoachLine, CriticalMoment } from './coach.ts'

const TAG: Record<CoachLine['kind'], string> = { calculated: 'Calculado', rule: 'Regra do app' }

/** Frases do treinador para o lance atual. */
export function CoachNote({ lines }: { lines: CoachLine[] }) {
  if (lines.length === 0) return null
  return (
    <div className="coach" aria-label="Treinador">
      <div className="coach-head">🎓 Treinador</div>
      {lines.map((l, i) => (
        <p key={i} className="coach-line">
          {l.text} <span className={`ev ${l.kind === 'rule' ? 'ev-heuristic' : 'ev-proven'}`}>{TAG[l.kind]}</span>
        </p>
      ))}
    </div>
  )
}

/** Lista de momentos críticos; tocar leva ao lance. */
export function CriticalMoments({ items, current, onSelect }: { items: CriticalMoment[]; current: number; onSelect: (ply: number) => void }) {
  return (
    <section className="critical" aria-label="Momentos críticos">
      <h3>🎓 Momentos críticos</h3>
      {items.length === 0 ? (
        <p className="muted small">Nenhum lance perdeu 5 pontos percentuais ou mais fora do livro. Partida estável.</p>
      ) : (
        <ul>
          {items.map((c) => (
            <li key={c.ply}>
              <button className={`btn ghost crit-btn ${c.ply === current ? 'on' : ''}`} onClick={() => onSelect(c.ply)}>
                <span className="crit-n">{Math.ceil(c.ply / 2)}{c.color === 'w' ? '.' : '...'} {c.san}</span>
                <span className="muted small">
                  −{c.loss.toFixed(1).replace('.', ',')} p.p.{c.bestMoveSan ? ` · melhor: ${c.bestMoveSan}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">Os lances com maior perda de chance de vitória segundo o Stockfish. É um ponto de partida para estudar, não um veredito.</p>
    </section>
  )
}
