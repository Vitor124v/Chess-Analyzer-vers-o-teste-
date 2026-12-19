import { describe, expect, it } from 'vitest'
import { isUncertain, provisionalPlies, positionsToRefine, CONFIRMED_DEPTH } from '../src/core/analysis/index.ts'
import type { GameAnalysis, MoveAnalysis, PositionEval } from '../src/core/analysis/index.ts'

const mv = (ply: number, loss: number, o: Partial<MoveAnalysis> = {}): MoveAnalysis => ({
  ply, color: ply % 2 ? 'w' : 'b', san: 'x', uci: 'a2a3', classification: 'good', winPctLoss: loss, accuracy: 90,
  bestMoveUci: null, bestMoveSan: null, playedBest: false, moverWinPctBefore: 55, moverWinPctAfter: 55 - loss, sacrifice: false, ...o,
})
const pos = (depth: number): PositionEval => ({ fen: 'f', whiteWinPct: 50, depth, bestMove: null, pv: [] })
const analysis = (moves: MoveAnalysis[], depths: number[]): GameAnalysis => ({ moves, positions: depths.map(pos) } as unknown as GameAnalysis)

describe('refinamento', () => {
  it('lance perto de um limite de classe é incerto; longe não é', () => {
    expect(isUncertain(mv(1, 4.2))).toBe(true)
    expect(isUncertain(mv(1, 7.5))).toBe(false)
    expect(isUncertain(mv(1, 9.1))).toBe(true)
    expect(isUncertain(mv(1, 0, { playedBest: true }))).toBe(false)
  })
  it('posição decidida não é incerta', () => {
    expect(isUncertain(mv(1, 4.5, { moverWinPctBefore: 99, moverWinPctAfter: 98.5 }))).toBe(false)
  })
  it('marca provisórios e lista posições a reanalisar; confirmadas saem da lista', () => {
    const a = analysis([mv(1, 4.2), mv(2, 7.5), mv(3, 9.5)], [16, 16, 16, 16])
    expect([...provisionalPlies(a)]).toEqual([1, 3])
    expect(positionsToRefine(a)).toEqual([0, 1, 2, 3])
    const b = analysis([mv(1, 4.2), mv(2, 7.5), mv(3, 9.5)], [CONFIRMED_DEPTH, CONFIRMED_DEPTH, 16, 16])
    expect([...provisionalPlies(b)]).toEqual([3])
    expect(positionsToRefine(b)).toEqual([2, 3])
  })
})
