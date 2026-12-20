import { useCallback, useEffect, useMemo, useState } from 'react'
import type { GameAnalysis } from '../core/analysis/index.ts'
import { formatScore, moveEvidence, provisionalPlies, type MoveEvidence } from '../core/analysis/index.ts'
import type { ParsedGame } from '../core/pgn/index.ts'
import { Board } from './Board.tsx'
import { Explore } from './Explore.tsx'
import { EvalBar } from './EvalBar.tsx'
import { EvalGraph } from './EvalGraph.tsx'
import { MoveList } from './MoveList.tsx'
import { Summary } from './Summary.tsx'
import { bookInfo } from './bookDisplay.ts'
import { CoachPanel, type CoachBoardState } from './CoachPanel.tsx'
import { CriticalMoments } from './Coach.tsx'
import { criticalMoments } from './coach.ts'
import { VerifyControls, type ViewMode } from './VerifyControls.tsx'
import { GameVerifyController, type GvOptions } from './gameVerifyController.ts'
import type { VerifierController } from './verifierController.ts'
import type { VerifierInstaller } from '../core/verifier/index.ts'
import {
  CLASS_DESCRIPTION, CLASS_LABEL, CLASS_SYMBOL, CONFIDENCE_LABEL, EVIDENCE_LABEL, evidenceText, playerName,
} from './labels.ts'

interface Props {
  game: ParsedGame
  analysis: GameAnalysis
  onClose: () => void
  /** Verificador completo (opcional): instalador da 3.3 e controlador do painel da 3.4. */
  verifier?: { installer: VerifierInstaller; panel: VerifierController; /** só para teste */ createEngine?: GvOptions['createEngine'] }
  /** Recebe a análise com a verificação anexada (a parte padrão não é tocada). */
  onAnalysisChange?: (a: GameAnalysis) => void
  onOpenVerifier?: () => void
  /** Refinamento em andamento (análise mais profunda dos lances incertos). */
  refining?: { done: number; total: number } | null
  onCancelRefine?: () => void
}

export function Review({ game, analysis, onClose, verifier, onAnalysisChange, onOpenVerifier, refining, onCancelRefine }: Props) {
  const total = game.moves.length
  const [ply, setPly] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [coachBoard, setCoachBoard] = useState<CoachBoardState | null>(null)
  const [arrow, setArrow] = useState(true)
  const [exploring, setExploring] = useState(false)
  const [mode, setMode] = useState<ViewMode>('standard')
  // Dependências são os campos, não o objeto `verifier` (o pai pode recriá-lo a cada render sem trocar o instalador).
  const vInstaller = verifier?.installer, vCreate = verifier?.createEngine
  const gv = useMemo(() => (vInstaller ? new GameVerifyController(vInstaller, { createEngine: vCreate }) : null), [vInstaller, vCreate])

  const go = useCallback(
    (p: number) => { setExploring(false); setPly(Math.max(0, Math.min(total, p))) },
    [total],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT') return
      if (e.key === 'ArrowLeft') go(ply - 1)
      else if (e.key === 'ArrowRight') go(ply + 1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(total)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, ply, total])

  const evidences = useMemo<MoveEvidence[]>(
    () => analysis.moves.map((m, i) => moveEvidence(m, analysis.positions[i], analysis.positions[i + 1])),
    [analysis],
  )
  const book = useMemo(() => bookInfo(analysis), [analysis])
  const provisional = useMemo(() => provisionalPlies(analysis), [analysis])
  const v = analysis.verification
  // Visão "Verificada": só vale se há lances verificados; lances não verificados seguem com a classe padrão.
  const verified = mode === 'verified' && !!v && v.moves.length > 0
  const vMap = useMemo(() => new Map((v?.moves ?? []).map((m) => [m.index, m])), [v])
  const shownEvidences = useMemo<MoveEvidence[]>(() => {
    if (!verified || !v) return evidences
    return evidences.map((e, i) => {
      const vm = vMap.get(i)
      return vm ? moveEvidence(vm, v.positions[analysis.positions[i].fen], v.positions[analysis.positions[i + 1].fen]) : e
    })
  }, [verified, v, vMap, evidences, analysis.positions])
  const shownMoves = useMemo(
    () => (verified ? analysis.moves.map((m, i) => { const vm = vMap.get(i); return vm ? { ...m, classification: vm.classification, accuracy: vm.accuracy } : m }) : analysis.moves),
    [verified, vMap, analysis.moves],
  )
  const badges = useMemo(() => {
    if (!verified || !v) return undefined
    const out: Record<number, { title: string }> = {}
    for (const vm of v.moves) {
      out[vm.ply] = { title: `Verificado (Stockfish completo, profundidade ${v.provenance.depth})` + (vm.diverges ? ` · Padrão: ${CLASS_LABEL[vm.standardClassification]} → Verificada: ${CLASS_LABEL[vm.classification]}` : '') }
    }
    return out
  }, [verified, v])
  const evidence = ply > 0 ? shownEvidences[ply - 1] : undefined
  const moments = useMemo(() => criticalMoments(shownMoves, book.bookPlies), [shownMoves, book.bookPlies])
  const stdPosition = analysis.positions[ply]
  const position = verified && v ? (v.positions[stdPosition.fen] ?? stdPosition) : stdPosition
  const stdMove = ply > 0 ? analysis.moves[ply - 1] : undefined
  const vm = verified && ply > 0 ? vMap.get(ply - 1) : undefined
  const move = vm ?? stdMove
  const orientation = flipped ? 'black' : 'white'
  const title = useMemo(
    () => `${playerName(game.headers, 'w')} × ${playerName(game.headers, 'b')}`,
    [game.headers],
  )

  return (
    <div className="review">
      <header className="review-head">
        <button className="btn ghost" onClick={onClose}>← Voltar</button>
        <div className="review-title">
          <h2>{title}</h2>
          <p className="muted small">
            {[game.headers.Event, game.headers.Date?.replace(/\.\?\?/g, ''), game.result]
              .filter((s) => s && s !== '?')
              .join(' · ')}
          </p>
          {book.name && <p className="small book-opening">📖 {book.name} <span className="muted">({book.eco})</span></p>}
        </div>
      </header>
      {(refining || provisional.size > 0) && (
        <p className="refine-note small" role="status">
          {refining
            ? <>Refinando: reanalisando em profundidade mais alta os lances incertos ({refining.done} de {refining.total}). Os marcados com <b>~</b> ainda podem mudar de classe. </>
            : <>{provisional.size} lance{provisional.size > 1 ? 's' : ''} marcado{provisional.size > 1 ? 's' : ''} com <b>~</b> não {provisional.size > 1 ? 'foram' : 'foi'} reanalisado{provisional.size > 1 ? 's' : ''} em profundidade maior e a classe pode mudar. </>}
          {refining && onCancelRefine && <button className="link" onClick={onCancelRefine}>Parar refinamento</button>}
        </p>
      )}
      <p className="beta-note small muted">
        Versão beta para clubes. A análise é do Stockfish em profundidade limitada (cálculo, não verdade absoluta);
        o treinador explica por regras a partir da linha do motor e marca o que não foi confirmado; nomes de abertura
        e “Livro” ainda não passaram por auditoria independente.
      </p>

      <div className="review-grid">
        <div className="board-col">
          {exploring ? (
            <Explore startFen={stdPosition.fen} startEval={stdPosition} orientation={orientation} onExit={() => setExploring(false)} />
          ) : (
            <div className="board-wrap">
              <EvalBar position={position} orientation={orientation} />
              <Board
                fen={coachBoard?.fen ?? stdPosition.fen}
                orientation={orientation}
                lastMoveUci={coachBoard?.fen ? coachBoard.uci : stdMove?.uci}
                bestMoveUci={arrow && !coachBoard?.fen ? position.bestMove : null}
                shapes={coachBoard?.shapes}
              />
            </div>
          )}

          <div className="controls">
            <button className="btn" onClick={() => go(0)} disabled={ply === 0} aria-label="Início">⏮</button>
            <button className="btn" onClick={() => go(ply - 1)} disabled={ply === 0} aria-label="Lance anterior">◀</button>
            <button className="btn" onClick={() => go(ply + 1)} disabled={ply === total} aria-label="Próximo lance">▶</button>
            <button className="btn" onClick={() => go(total)} disabled={ply === total} aria-label="Fim">⏭</button>
            <button className="btn ghost" onClick={() => setFlipped((f) => !f)}>⇅ Virar</button>
            <button className="btn ghost" onClick={() => { setCoachBoard(null); setExploring(true) }} disabled={exploring || !!position.terminal}>🧪 Testar lances</button>
            <label className="check">
              <input type="checkbox" checked={arrow} onChange={(e) => setArrow(e.target.checked)} />
              Seta do motor
            </label>
          </div>

          <div className={`movecard ${move ? `cls-${ply <= book.bookPlies ? 'book' : move.classification}` : ''}`}>
            {move ? (
              <>
                <div className="movecard-title">
                  <span className="sym">{ply <= book.bookPlies ? '📖' : CLASS_SYMBOL[move.classification]}</span>
                  <strong>{move.san}</strong> — {ply <= book.bookPlies ? 'Livro' : CLASS_LABEL[move.classification]}
                  {!(ply <= book.bookPlies) && move.sacrifice && move.classification !== 'brilliant' ? ' (com sacrifício)' : ''}
                </div>
                <div className="small">
                  {move.bestMoveSan ? (
                    <>Melhor era <strong>{move.bestMoveSan}</strong>. </>
                  ) : null}
                  Avaliação: {position.terminal === 'checkmate' ? 'xeque-mate' : formatScore(position.score)}
                  {move.winPctLoss > 0.05 ? ` · perdeu ${move.winPctLoss.toFixed(1)} p.p. de chance de vitória` : ''}
                </div>
                {vm && v && (
                  <div className="small gv-seal">
                    ✓ Verificado (Stockfish completo, profundidade {v.provenance.depth})
                    {vm.diverges && stdMove && <> · Padrão: {CLASS_LABEL[stdMove.classification]} → Verificada: {CLASS_LABEL[vm.classification]}</>}
                  </div>
                )}
                {verified && !vm && (
                  <div className="muted small">Este lance não foi reverificado: vale a classe padrão.</div>
                )}
                {ply <= book.bookPlies ? (
                  <div className="muted small">
                    Lance dentro de uma abertura catalogada (base Lichess). Pelo motor, este lance seria: {CLASS_LABEL[move.classification]}.
                  </div>
                ) : (
                  <div className="muted small">{CLASS_DESCRIPTION[move.classification]}</div>
                )}
                {evidence && (
                  <div className="evidence small">
                    <span className={`ev ev-${evidence.level}`}>{EVIDENCE_LABEL[evidence.level]}</span>
                    {evidence.level !== 'proven' && (
                      <span className={`ev conf-${evidence.confidence}`}>{CONFIDENCE_LABEL[evidence.confidence]}</span>
                    )}
                    <span className="muted"> {evidenceText(evidence, position.depth || analysis.depth)}</span>
                  </div>
                )}
                {stdPosition.drawClaim && (
                  <div className="muted small">
                    Nesta posição um empate podia ser reivindicado (repetição ou regra dos 50 lances). A avaliação do
                    motor não considera o histórico da partida.
                  </div>
                )}
              </>
            ) : (
              <div className="small">
                Posição inicial · avaliação {formatScore(position.score)}. Use ← → para navegar.
              </div>
            )}
          </div>

          {move && stdMove && (
            <CoachPanel
              key={`${ply}-${move.classification}-${mode}`}
              analysis={analysis}
              input={{ index: ply - 1, classification: move.classification, winPctLoss: stdMove.winPctLoss, playedBest: stdMove.playedBest, bestMoveUci: stdMove.bestMoveUci, bestMoveSan: stdMove.bestMoveSan, moverWinPctBefore: stdMove.moverWinPctBefore, moverWinPctAfter: stdMove.moverWinPctAfter, sacrifice: stdMove.sacrifice, uci: stdMove.uci, san: stdMove.san }}
              bookPlies={book.bookPlies}
              classLabel={ply <= book.bookPlies ? 'Livro' : CLASS_LABEL[move.classification]}
              classSymbol={ply <= book.bookPlies ? '📖' : CLASS_SYMBOL[move.classification]}
              classKey={ply <= book.bookPlies ? 'book' : move.classification}
              onBoard={setCoachBoard}
            />
          )}

          <EvalGraph analysis={analysis} current={ply} onSelect={go} />
        </div>

        <aside className="side-col">
          <CriticalMoments items={moments} current={ply} onSelect={(p) => { go(p); document.querySelector('.board-wrap')?.scrollIntoView({ block: 'start' }) }} />
          <Summary analysis={analysis} headers={game.headers} bookPlies={book.bookPlies} />
          {gv && verifier && (
            <VerifyControls
              analysis={analysis} gv={gv} panel={verifier.panel} mode={mode} onMode={setMode}
              onResult={(a) => { onAnalysisChange?.(a) }} onOpenVerifier={onOpenVerifier}
            />
          )}
          <MoveList moves={shownMoves} evidences={shownEvidences} current={ply} onSelect={go} badges={badges} bookPlies={book.bookPlies} provisional={provisional} />
        </aside>
      </div>
    </div>
  )
}
