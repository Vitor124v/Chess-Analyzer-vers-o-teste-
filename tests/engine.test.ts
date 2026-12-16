import { describe, expect, it } from 'vitest'
import { StockfishEngine } from '../src/core/engine/StockfishEngine.ts'
import { NodeTransport } from './helpers/nodeTransport.ts'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
// Mate em 1 para as brancas: Ra8#.
const MATE_IN_1 = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1'
const CHECKMATED = 'R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1'

describe('StockfishEngine (motor real)', () => {
  it('analisa a posição inicial com MultiPV e fica consistente', async () => {
    const engine = new StockfishEngine(new NodeTransport())
    const r = await engine.analyze(START, { depth: 10, multiPv: 3 })
    expect(r.completed).toBe(true)
    expect(r.lines).toHaveLength(3)
    expect(r.lines.map((l) => l.multipv)).toEqual([1, 2, 3])
    expect(r.depth).toBeGreaterThanOrEqual(10)
    expect(r.bestMove).toMatch(/^[a-h][1-8][a-h][1-8]/)
    expect(r.lines[0].pv[0]).toBe(r.bestMove)

    // segunda análise na mesma instância (fila + troca de MultiPV)
    const r2 = await engine.analyze(MATE_IN_1, { depth: 8 })
    expect(r2.lines).toHaveLength(1)
    expect(r2.bestMove).toBe('a1a8')
    expect(r2.lines[0].score).toEqual({ type: 'mate', value: 1 })
    engine.terminate()
  }, 60_000)

  it('declara identidade e configuração (usadas no registro de cada análise)', async () => {
    const engine = new StockfishEngine(new NodeTransport(), { hashMb: 16 })
    expect(engine.info().id).toBeNull() // antes do handshake
    await engine.init()
    expect(engine.info()).toEqual({
      id: 'Stockfish 19 Lite WASM', hashMb: 16, threads: 1, hashReset: 'per-position',
    })
    engine.terminate()
  }, 30_000)

  it('posição sem lance legal devolve bestMove null', async () => {
    const engine = new StockfishEngine(new NodeTransport())
    const r = await engine.analyze(CHECKMATED, { depth: 5 })
    expect(r.bestMove).toBeNull()
    engine.terminate()
  }, 30_000)

  it('cancelamento devolve completed = false', async () => {
    const engine = new StockfishEngine(new NodeTransport())
    const ctrl = new AbortController()
    const p = engine.analyze(START, { depth: 40, signal: ctrl.signal })
    setTimeout(() => ctrl.abort(), 300)
    const r = await p
    expect(r.completed).toBe(false)
    expect(r.depth).toBeLessThan(40)
    engine.terminate()
  }, 30_000)
})
