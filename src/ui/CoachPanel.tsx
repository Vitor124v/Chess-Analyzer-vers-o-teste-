import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { useEffect, useMemo, useState } from 'react'
import type { GameAnalysis } from '../core/analysis/index.ts'
import { explainMoveAsync, type CoachInput, type Explanation } from '../coach/index.ts'

export interface CoachBoardState {
  fen?: string
  uci?: string
  shapes: DrawShape[]
}

interface Props {
  analysis: GameAnalysis
  input: CoachInput
  bookPlies: number
  classLabel: string
  classSymbol: string
  classKey: string
  onBoard: (s: CoachBoardState | null) => void
}

/** Avatar original do treinador (desenho próprio). */
function Avatar() {
  return (
    <svg className="coach-avatar" viewBox="0 0 64 64" role="img" aria-label="Avatar do Chess Analyzer Coach">
      <circle cx="32" cy="32" r="31" fill="var(--accent)" />
      <circle cx="32" cy="36" r="17" fill="#fff4dc" />
      <circle cx="26" cy="34" r="2.4" fill="#23301f" />
      <circle cx="38" cy="34" r="2.4" fill="#23301f" />
      <path d="M25 42 Q32 48 39 42" stroke="#23301f" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M12 22 L32 13 L52 22 L32 31 Z" fill="#23301f" />
      <path d="M22 26 V32 Q32 37 42 32 V26" fill="#2f3f2a" />
      <path d="M52 22 V32" stroke="#e6c34a" strokeWidth="2" />
      <circle cx="52" cy="34" r="2.4" fill="#e6c34a" />
    </svg>
  )
}

const sq = (s: string) => s as Key

export function CoachPanel({ analysis, input, bookPlies, classLabel, classSymbol, classKey, onBoard }: Props) {
  const [exp, setExp] = useState<Explanation | null | undefined>(undefined)
  const [showIdeas, setShowIdeas] = useState(false)
  const [step, setStep] = useState<number | null>(null)

  const pvUci = analysis.positions[input.index]?.pv.slice(0, 6) ?? []
  const preview = useMemo(() => {
    const c = new Chess(analysis.positions[input.index].fen)
    const out: { fen: string; uci: string; san: string }[] = []
    for (const u of pvUci) {
      try {
        const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })
        out.push({ fen: c.fen(), uci: u, san: m.san })
      } catch { break }
    }
    return out
  }, [analysis.positions, input.index, pvUci.join(',')]) // eslint-disable-line

  useEffect(() => {
    let live = true
    void explainMoveAsync(analysis, input, bookPlies).then((e) => { if (live) setExp(e) })
    return () => { live = false }
  }, [analysis, input.index, input.classification, bookPlies]) // eslint-disable-line

  useEffect(() => {
    if (step !== null && preview[step]) {
      const p = preview[step]
      onBoard({ fen: p.fen, uci: p.uci, shapes: [{ orig: sq(p.uci.slice(0, 2)), dest: sq(p.uci.slice(2, 4)), brush: 'green' }] })
    } else if (showIdeas && exp) {
      const shapes: DrawShape[] = [
        ...exp.arrows.filter((a) => a.kind === 'idea').map((a) => ({ orig: sq(a.from), dest: sq(a.to), brush: 'blue' }) as DrawShape),
        ...exp.highlights.map((h) => ({ orig: sq(h), brush: 'yellow' }) as DrawShape),
      ]
      onBoard({ shapes })
    } else onBoard(null)
  }, [step, showIdeas, exp, preview]) // eslint-disable-line
  useEffect(() => () => onBoard(null), []) // eslint-disable-line

  const verified = exp ? exp.findings.filter((f) => f.evidence === 'verified').length : 0
  const rules = exp ? exp.findings.filter((f) => f.evidence === 'rule').length : 0

  return (
    <section className="coach-panel" aria-label="Chess Analyzer Coach">
      <header className="coach-top">
        <Avatar />
        <div>
          <strong>Chess Analyzer Coach</strong>
          <div className="muted small">Explicações geradas no seu aparelho, a partir da análise do Stockfish</div>
        </div>
        <span className={`coach-class cls-${classKey}`} title={classLabel}><span className="sym">{classSymbol}</span> {classLabel}</span>
      </header>
      {exp === undefined && <p className="muted small">Preparando a explicação…</p>}
      {exp === null && <p className="muted small">Não consegui preparar a explicação deste lance. A classificação continua válida.</p>}
      {exp && (
        <>
          <h3 className="coach-headline">{exp.headline}</h3>
          {exp.sections.map((s) => (
            <div key={s.key} className={`coach-sec sec-${s.key}`}>
              <div className="coach-sec-title">{s.title}</div>
              <p>{s.text}</p>
            </div>
          ))}
          <div className="coach-actions">
            {exp.highlights.length + exp.arrows.filter((a) => a.kind === 'idea').length > 0 && (
              <button className={`btn ghost ${showIdeas && step === null ? 'on' : ''}`} onClick={() => { setStep(null); setShowIdeas((v) => !v) }}>
                {showIdeas && step === null ? 'Ocultar no tabuleiro' : 'Mostrar no tabuleiro'}
              </button>
            )}
            {preview.length > 1 && !input.playedBest && (
              <button className="btn ghost" onClick={() => setStep(step === null ? 0 : null)}>
                {step === null ? 'Ver melhor continuação' : 'Voltar à partida'}
              </button>
            )}
          </div>
          {step !== null && preview[step] && (
            <div className="coach-preview">
              <button className="btn ghost" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0} aria-label="Lance anterior da continuação">◀</button>
              <span className="small">Melhor continuação: <strong>{preview.slice(0, step + 1).map((p) => p.san).join(' ')}</strong> ({step + 1}/{preview.length})</span>
              <button className="btn ghost" onClick={() => setStep(Math.min(preview.length - 1, step + 1))} disabled={step === preview.length - 1} aria-label="Próximo lance da continuação">▶</button>
            </div>
          )}
          <p className="muted small coach-foot">
            {verified} fato{verified === 1 ? '' : 's'} confirmado{verified === 1 ? '' : 's'} por lances legais na variante do Stockfish
            {rules > 0 ? ` · ${rules} leitura${rules === 1 ? '' : 's'} do app (regra, não provada)` : ''}. {exp.neutral ? 'Explicação neutra: nenhum padrão específico foi confirmado.' : ''}
          </p>
        </>
      )}
    </section>
  )
}
