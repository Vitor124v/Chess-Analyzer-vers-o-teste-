import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { StockfishEngine } from '../src/core/engine/index.ts'
import { analyzeGame } from '../src/core/analysis/index.ts'
import { loadGames } from '../bench/lib/reference.ts'
import { ReplayTransport } from '../bench/lib/replay.ts'
import { refIterations, refLookup } from '../bench/measure.ts'
import { verifyGame } from '../src/core/verification/index.ts'
import { NodeTransport } from './helpers/nodeTransport.ts'
import { fullRef, liteId, liteRef, deepFreeze } from './helpers/verifyFixtures.ts'

// T3 (pipeline): o verificador REAL (Stockfish 19 completo, WASM, em Node) passando pelo pipeline de produção.
const game = loadGames().find((g) => g.name === 'byrne_fischer')!.game
const short = { ...game, moves: game.moves.slice(0, 8) }
const peakRss = (pid: number | undefined) => {
  try { return Number(/VmHWM:\s+(\d+) kB/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))![1]) * 1024 } catch { return null }
}
const std = async () => {
  const e = new StockfishEngine(new ReplayTransport(refLookup(liteRef), liteId, refIterations(liteRef)))
  return analyzeGame(short, e, { depth: 16 })
}

describe('verificador real (Stockfish completo em Node)', () => {
  it('reproduz a referência (valor, nós, variante) e registra custo e memória', async () => {
    const g = deepFreeze(await std())
    const tr = new NodeTransport('single')
    const engine = new StockfishEngine(tr)
    const v = await verifyGame(g, engine, {
      depth: 12, memorySampler: () => peakRss(tr.pid), memorySource: 'linux:VmHWM do processo do motor (Node x86)',
    })
    engine.terminate()
    expect(v.status).toBe('complete')
    expect(v.provenance.engineId).toBe('Stockfish 19 WASM')
    expect(v.moves.length).toBeGreaterThanOrEqual(3)
    for (const [fen, p] of Object.entries(v.positions)) {
      if (p.terminal) continue
      const ref = fullRef.get(fen)!.iters.find((i) => i.d === 12)!
      expect(p.nodes, fen).toBe(ref.n)
      expect(p.score, fen).toEqual({ type: ref.t, value: ref.v * (fen.split(' ')[1] === 'w' ? 1 : -1) })
      expect(p.pv[0], fen).toBe(ref.pv[0])
    }
    expect(v.cost.nodes).toBeGreaterThan(0)
    expect(v.cost.ms).toBeGreaterThan(0)
    // Medição, não tolerância de aprovação: só garante que foi registrada e é plausível.
    expect(v.cost.peakMemoryBytes).toBeGreaterThan(50 * 1024 * 1024)
    expect(v.cost.memorySource).toMatch(/VmHWM/)
    console.log('[3.2] real d12:', JSON.stringify({ positions: v.cost.positions, nodes: v.cost.nodes, ms: v.cost.ms, peakMiB: Math.round(v.cost.peakMemoryBytes! / 1048576) }))
  }, 120_000)

  it('cancelar no meio de uma busca funda: posição interrompida é descartada e o motor continua utilizável', async () => {
    const g = deepFreeze(await std())
    const engine = new StockfishEngine(new NodeTransport('single'))
    const ac = new AbortController()
    setTimeout(() => ac.abort(), 1500)
    const t0 = Date.now()
    const v = await verifyGame(g, engine, { depth: 30, signal: ac.signal })
    expect(Date.now() - t0).toBeLessThan(20_000)
    expect(v.status).toBe('cancelled')
    expect(v.moves).toHaveLength(0)
    expect(Object.keys(v.positions)).toHaveLength(0)
    // mesmo motor, nova verificação rasa: funciona
    const again = await verifyGame(g, engine, { depth: 8, previous: v })
    expect(again.status).toBe('complete')
    expect(again.moves.length).toBeGreaterThan(0)
    engine.terminate()
  }, 120_000)
})
