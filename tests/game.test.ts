import { describe, expect, it } from 'vitest'
import { analyzeGame, formatScore, RULES_VERSION } from '../src/core/analysis/index.ts'
import { StockfishEngine } from '../src/core/engine/StockfishEngine.ts'
import { parsePgn } from '../src/core/pgn/index.ts'
import { OPERA_GAME } from '../src/data/sampleGames.ts'
import { NodeTransport } from './helpers/nodeTransport.ts'

describe('analyzeGame (Stockfish real, partida da Ópera)', () => {
  it('analisa e classifica a partida inteira', async () => {
    const game = parsePgn(OPERA_GAME)
    const engine = new StockfishEngine(new NodeTransport())
    const progress: number[] = []
    const a = await analyzeGame(game, engine, {
      depth: 16,
      onProgress: (d) => progress.push(d),
    })
    engine.terminate()

    for (const m of a.moves) {
      console.log(
        String(m.ply).padStart(2), m.color, m.san.padEnd(7), m.classification.padEnd(10),
        'perda', m.winPctLoss.toFixed(1).padStart(5),
        'melhor', (m.bestMoveSan ?? '=').padEnd(6), m.sacrifice ? 'SAC' : '',
        formatScore(a.positions[m.ply].score),
      )
    }
    console.log('precisão', a.summary.accuracy, a.summary.counts)

    expect(a.positions).toHaveLength(game.moves.length + 1)
    expect(a.moves).toHaveLength(33)
    expect(progress.at(-1)).toBe(34)
    // 17. Rd8# termina em xeque-mate: posição final terminal, brancas com 100%.
    expect(a.positions.at(-1)).toMatchObject({ terminal: 'checkmate', whiteWinPct: 100 })
    expect(a.moves.at(-1)?.classification).toBe('best')
    // todos os valores vêm do motor: profundidade real registrada
    expect(a.positions[0].depth).toBeGreaterThanOrEqual(16)
    expect(a.summary.accuracy.w).toBeGreaterThan(a.summary.accuracy.b)
    expect(a.moves.find((m) => m.san === 'Qb8+')?.classification).toBe('brilliant')
    // origem da análise registrada: motor declarado, configuração, profundidade, regras
    expect(a.provenance).toEqual({
      engineId: 'Stockfish 19 Lite WASM', hashMb: 32, threads: 1,
      hashReset: 'per-position', depth: 16, rulesVersion: RULES_VERSION,
    })
    expect(a.positions[0].nodes).toBeGreaterThan(0)
    expect(a.positions.at(-1)?.nodes).toBeUndefined() // posição terminal não passa pelo motor
    // lance igual ao do motor nunca tem perda
    expect(a.moves.filter((m) => m.playedBest).every((m) => m.winPctLoss === 0)).toBe(true)
  }, 180_000)
})
