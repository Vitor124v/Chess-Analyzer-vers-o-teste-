import type { Color } from '../pgn/index.ts'
import { classifyMove } from './classify.ts'
import type { MoveClass, PositionEval } from './types.ts'

/** Classe do lance (sem "Brilhante") como seria se a busca tivesse parado em `depth`. */
export interface DepthClass {
  depth: number
  /** Perda de chance de vitória do jogador que moveu nessa profundidade (pontos percentuais). */
  loss: number
  cls: MoveClass
}

const mover = (whiteWinPct: number, color: Color) =>
  color === 'w' ? whiteWinPct : 100 - whiteWinPct

/**
 * Reavalia o lance em cada uma das últimas `window` profundidades que as duas posições
 * têm em comum (a mais nova é a análise final). Só usa o que o motor reportou.
 * Devolve [] se não há iterações guardadas (análise antiga) ou se não há profundidade comum.
 */
export function classesByDepth(
  before: PositionEval,
  after: PositionEval,
  color: Color,
  uci: string,
  window: number,
): DepthClass[] {
  const b = before.iterations
  if (!b || b.length === 0) return []
  const afterByDepth = new Map((after.iterations ?? []).map((it) => [it.depth, it]))
  const aligned = b.filter((it) => after.iterations === undefined || afterByDepth.has(it.depth))
  // `after` terminal (sem iterações): vale o valor exato em toda profundidade.
  const terminalAfter = after.iterations === undefined
  return aligned.slice(-window).map((it) => {
    const winBefore = mover(it.whiteWinPct, color)
    const winAfter = mover(
      terminalAfter ? after.whiteWinPct : afterByDepth.get(it.depth)!.whiteWinPct,
      color,
    )
    const playedBest = it.bestMove === uci
    const loss = playedBest ? 0 : Math.max(0, winBefore - winAfter)
    return {
      depth: it.depth,
      loss,
      cls: classifyMove({ winPctLoss: loss, playedBest, sacrifice: false, moverWinPctAfter: winAfter }),
    }
  })
}
