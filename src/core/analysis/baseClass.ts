import { classifyMove } from './classify.ts'
import type { MoveAnalysis, MoveClass } from './types.ts'

/** Classe sem o "Brilhante" (que é heurística, não cálculo): isola o que o motor calculou. */
export function baseClass(
  m: Pick<MoveAnalysis, 'winPctLoss' | 'playedBest' | 'moverWinPctAfter'>,
): MoveClass {
  return classifyMove({
    winPctLoss: m.winPctLoss,
    playedBest: m.playedBest,
    sacrifice: false,
    moverWinPctAfter: m.moverWinPctAfter,
  })
}

/** Erro ou capivarada: as classes que o verificador mais precisa acertar. */
export const isSevereClass = (c: MoveClass) => c === 'mistake' || c === 'blunder'
