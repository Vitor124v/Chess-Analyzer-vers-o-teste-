import { describe, expect, it } from 'vitest'
import { parseBestMove, parseInfoLine, scoreToWhite } from '../src/core/engine/uci.ts'

describe('parseInfoLine', () => {
  it('lê pontuação cp, wdl e pv', () => {
    const i = parseInfoLine(
      'info depth 12 seldepth 16 multipv 2 score cp 34 nodes 1000 nps 5000 wdl 400 500 100 time 200 pv e2e4 e7e5 g1f3',
    )
    expect(i).toMatchObject({
      depth: 12, multipv: 2, score: { type: 'cp', value: 34 },
      wdl: { win: 400, draw: 500, loss: 100 }, nodes: 1000, timeMs: 200,
    })
    expect(i?.pv).toEqual(['e2e4', 'e7e5', 'g1f3'])
  })
  it('lê mate', () => {
    expect(parseInfoLine('info depth 5 score mate -3 pv e1e2')?.score).toEqual({ type: 'mate', value: -3 })
  })
  it('ignora linhas sem análise ou parciais', () => {
    expect(parseInfoLine('info string NNUE enabled')).toBeNull()
    expect(parseInfoLine('info depth 3 currmove e2e4 currmovenumber 1')).toBeNull()
    expect(parseInfoLine('info depth 5 score cp 10 lowerbound pv e2e4')).toBeNull()
    expect(parseInfoLine('uciok')).toBeNull()
  })
})

describe('parseBestMove', () => {
  it('lê lance e ponder', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toEqual({ move: 'e2e4', ponder: 'e7e5' })
    expect(parseBestMove('bestmove (none)')).toEqual({ move: null })
    expect(parseBestMove('info depth 1')).toBeNull()
  })
})

describe('scoreToWhite', () => {
  it('inverte quando as pretas jogam', () => {
    const fenB = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
    expect(scoreToWhite({ type: 'cp', value: 30 }, fenB)).toEqual({ type: 'cp', value: -30 })
    expect(scoreToWhite({ type: 'cp', value: 30 }, 'x w y')).toEqual({ type: 'cp', value: 30 })
  })
})
