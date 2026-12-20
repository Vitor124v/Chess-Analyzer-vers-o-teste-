import { Chess } from 'chess.js'
import type { Key } from 'chessground/types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { classifyMove, evaluatePosition, formatScore, type PositionEval } from '../core/analysis/index.ts'
import { createStockfishWorkerEngine, type StockfishEngine } from '../core/engine/index.ts'
import { Board } from './Board.tsx'
import { EvalBar } from './EvalBar.tsx'
import { CLASS_LABEL } from './labels.ts'

const EXPLORE_DEPTH = 16

interface Step { san: string; uci: string; fen: string; ev?: PositionEval; label?: string }
interface Props {
  /** Posição da partida de onde a exploração começa. */
  startFen: string
  /** Avaliação já calculada dessa posição (base para medir a perda do primeiro lance testado). */
  startEval: PositionEval
  orientation: 'white' | 'black'
  onExit: () => void
}

const moverPct = (ev: PositionEval, color: 'w' | 'b') => (color === 'w' ? ev.whiteWinPct : 100 - ev.whiteWinPct)

function pvSan(fen: string, pv: string[], max = 6): string {
  const c = new Chess(fen)
  const out: string[] = []
  for (const u of pv.slice(0, max)) {
    try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san) } catch { break }
  }
  return out.join(' ')
}

/** Tabuleiro de exploração: o usuário testa lances a partir da posição atual e o Stockfish avalia cada um. */
export function Explore({ startFen, startEval, orientation, onExit }: Props) {
  const [steps, setSteps] = useState<Step[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const engine = useRef<StockfishEngine | null>(null)
  const seq = useRef(0)

  useEffect(() => () => { seq.current++; engine.current?.terminate(); engine.current = null }, [])

  const curFen = steps.length ? steps[steps.length - 1].fen : startFen
  const curEval = steps.length ? steps[steps.length - 1].ev : startEval
  const chess = useMemo(() => new Chess(curFen), [curFen])
  const turn = chess.turn()

  const dests = useMemo(() => {
    const m = new Map<Key, Key[]>()
    for (const mv of chess.moves({ verbose: true })) {
      const k = mv.from as Key
      m.set(k, [...(m.get(k) ?? []), mv.to as Key])
    }
    return m
  }, [chess])

  const evaluate = useCallback(async (fen: string, idx: number, before: PositionEval, mover: 'w' | 'b', uci: string) => {
    const my = ++seq.current
    setBusy(true); setError(null)
    try {
      engine.current ??= createStockfishWorkerEngine()
      const ev = await evaluatePosition(engine.current, fen, EXPLORE_DEPTH)
      if (my !== seq.current) return
      const playedBest = before.bestMove === uci
      const loss = playedBest ? 0 : Math.max(0, moverPct(before, mover) - moverPct(ev, mover))
      const cls = classifyMove({ winPctLoss: loss, playedBest, sacrifice: false, moverWinPctAfter: moverPct(ev, mover) })
      const label = `${CLASS_LABEL[cls]} (aprox.${loss > 0.05 ? `, −${loss.toFixed(1)} p.p.` : ''})`
      setSteps((s) => s.map((st, i) => (i === idx ? { ...st, ev, label } : st)))
    } catch (e) {
      if (my === seq.current) setError(`Falha ao avaliar: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      if (my === seq.current) setBusy(false)
    }
  }, [])

  const onMove = useCallback((from: string, to: string) => {
    if (!curEval) return
    const c = new Chess(curFen)
    let mv
    try { mv = c.move({ from, to, promotion: 'q' }) } catch { return }
    const step: Step = { san: mv.san, uci: from + to + (mv.promotion ?? ''), fen: c.fen() }
    const idx = steps.length
    setSteps((s) => [...s, step])
    void evaluate(step.fen, idx, curEval, mv.color, step.uci)
  }, [curEval, curFen, steps.length, evaluate])

  const undo = () => { seq.current++; setBusy(false); setSteps((s) => s.slice(0, -1)) }
  const last = steps[steps.length - 1]
  const shownEval = curEval ?? startEval
  const movable = useMemo(
    () => (busy || !curEval || chess.isGameOver() ? undefined : { color: turn === 'w' ? ('white' as const) : ('black' as const), dests, onMove }),
    [busy, curEval, chess, turn, dests, onMove],
  )

  return (
    <>
      <div className="board-wrap">
        <EvalBar position={shownEval} orientation={orientation} />
        <Board fen={curFen} orientation={orientation} lastMoveUci={last?.uci} movable={movable} interactive />
      </div>
      <div className="explore-panel">
        <div className="explore-head">
          <strong>🧪 Testando lances</strong>
          <span className="muted small"> — arraste uma peça para testar; o Stockfish avalia em profundidade {EXPLORE_DEPTH} (aprox.)</span>
        </div>
        {steps.length > 0 && (
          <p className="small explore-line">
            {steps.map((s, i) => <span key={i}>{i === 0 ? '' : ' '}{s.san}</span>)}
          </p>
        )}
        {busy && <p className="small muted" role="status">Avaliando…</p>}
        {error && <p className="error small" role="alert">{error}</p>}
        {last?.ev && !busy && (
          <p className="small">
            <strong>{last.san}</strong>: {last.label}. Avaliação: {last.ev.terminal === 'checkmate' ? 'xeque-mate' : formatScore(last.ev.score)}.
            {last.ev.pv.length > 0 && <> Linha do motor: {pvSan(last.fen, last.ev.pv)}.</>}
          </p>
        )}
        {!last && startEval.bestMove && (
          <p className="small muted">Melhor lance do motor aqui: {pvSan(startFen, startEval.pv, 1) || startEval.bestMove}.</p>
        )}
        <div className="controls">
          <button className="btn" onClick={undo} disabled={steps.length === 0}>↩ Desfazer</button>
          <button className="btn ghost" onClick={onExit}>Voltar à partida</button>
        </div>
      </div>
    </>
  )
}
