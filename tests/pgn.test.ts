import { describe, expect, it } from 'vitest'
import { PgnError, parsePgn, splitPgnGames } from '../src/core/pgn/index.ts'

const SCHOLARS = `[Event "Teste"]
[White "Ana"]
[Black "Bia"]
[Result "1-0"]

1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0`

describe('parsePgn', () => {
  it('lê cabeçalhos, lances e FENs', () => {
    const g = parsePgn(SCHOLARS)
    expect(g.headers.White).toBe('Ana')
    expect(g.result).toBe('1-0')
    expect(g.moves).toHaveLength(7)
    expect(g.moves[0]).toMatchObject({ ply: 1, moveNumber: 1, color: 'w', san: 'e4', uci: 'e2e4' })
    expect(g.moves[1]).toMatchObject({ ply: 2, moveNumber: 1, color: 'b', san: 'e5' })
    expect(g.moves[6].san).toBe('Qxf7#')
    expect(g.moves[6].captured).toBe('p')
    expect(g.moves[0].fenBefore).toBe(g.startFen)
    expect(g.moves[1].fenBefore).toBe(g.moves[0].fenAfter)
  })

  it('aceita FEN inicial customizado', () => {
    const g = parsePgn(`[SetUp "1"]
[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]

1. e4 Kd7 *`)
    expect(g.startFen).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1')
    expect(g.moves[0].uci).toBe('e2e4')
  })

  it('inclui promoção no UCI', () => {
    const g = parsePgn(`[SetUp "1"]
[FEN "8/4P2k/8/8/8/8/8/4K3 w - - 0 1"]

1. e8=Q *`)
    expect(g.moves[0].uci).toBe('e7e8q')
    expect(g.moves[0].promotion).toBe('q')
  })

  it('captura comentários', () => {
    const g = parsePgn('1. e4 {melhor abertura} e5 *')
    expect(g.moves[0].comment).toBe('melhor abertura')
  })

  it('rejeita PGN vazio, ilegal e sem lances', () => {
    expect(() => parsePgn('   ')).toThrow(PgnError)
    expect(() => parsePgn('1. e4 e5 2. Ke4 *')).toThrow(PgnError)
    expect(() => parsePgn('[Event "x"]\n\n*')).toThrow(PgnError)
  })
})

describe('splitPgnGames', () => {
  it('separa várias partidas', () => {
    const two = `${SCHOLARS}\n\n[Event "Outra"]\n\n1. d4 d5 *`
    const games = splitPgnGames(two)
    expect(games).toHaveLength(2)
    expect(parsePgn(games[1]).moves).toHaveLength(2)
  })
})
