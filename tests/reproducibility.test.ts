import { describe, expect, it } from 'vitest'
import { analyzeGame, findDrawClaims } from '../src/core/analysis/index.ts'
import { StockfishEngine } from '../src/core/engine/StockfishEngine.ts'
import { parsePgn } from '../src/core/pgn/index.ts'
import { loadGames, loadReference } from '../bench/lib/reference.ts'
import { NodeTransport } from './helpers/nodeTransport.ts'

// Etapa 1: o resultado de uma posição não pode depender do que foi analisado antes,
// da ordem, nem de quantas vezes se analisa. Tudo com o motor real.

const ref = loadReference()
const games = loadGames()
const sample = [...new Set(games.flatMap((g) => g.game.moves.map((m) => m.fenBefore)))]
  .sort().filter((_, i) => i % 40 === 0)
const D = 12

type Row = { v: number; t: string; n?: number; pv0: string; depth: number }
async function run(engine: StockfishEngine, fens: string[]): Promise<Record<string, Row>> {
  const out: Record<string, Row> = {}
  for (const fen of fens) {
    const r = await engine.analyze(fen, { depth: D })
    const l = r.lines[0]
    out[fen] = { v: l.score.value, t: l.score.type, n: l.nodes, pv0: l.pv[0], depth: l.depth }
  }
  return out
}

describe('memória a frio (motor real)', () => {
  it('amostra fixa tem tamanho útil', () => expect(sample.length).toBeGreaterThanOrEqual(7))

  it('uma instância em sequência = processo novo por posição (valor, nós e variante da referência)', async () => {
    const engine = new StockfishEngine(new NodeTransport())
    const got = await run(engine, sample)
    engine.terminate()
    for (const fen of sample) {
      const it = ref.get(fen)!.iters.filter((i) => i.d <= D).at(-1)!
      expect(got[fen], fen).toEqual({ v: it.v, t: it.t, n: it.n, pv0: it.pv[0], depth: D })
    }
  }, 120_000)

  it('a ordem não importa: sequência invertida dá exatamente o mesmo', async () => {
    const a = new StockfishEngine(new NodeTransport())
    const b = new StockfishEngine(new NodeTransport())
    const fwd = await run(a, sample)
    const rev = await run(b, [...sample].reverse())
    a.terminate(); b.terminate()
    expect(rev).toEqual(fwd)
  }, 120_000)

  it('analisar a mesma partida duas vezes na mesma instância dá análises idênticas', async () => {
    const game = games.find((g) => g.name === 'opera')!.game
    const engine = new StockfishEngine(new NodeTransport())
    const first = await analyzeGame(game, engine, { depth: 10 })
    const second = await analyzeGame(game, engine, { depth: 10 })
    engine.terminate()
    expect(second).toEqual(first)
  }, 120_000)

  it('contraste: com memória acumulada ("none") o resultado muda (o teste enxerga a diferença)', async () => {
    const warm = new StockfishEngine(new NodeTransport(), { hashReset: 'none' })
    const got = await run(warm, sample)
    warm.terminate()
    const different = sample.filter((fen) => {
      const it = ref.get(fen)!.iters.filter((i) => i.d <= D).at(-1)!
      return got[fen].n !== it.n || got[fen].v !== it.v
    })
    expect(different.length).toBeGreaterThan(0)
  }, 120_000)
})

describe('empate reivindicável (repetição e 50 lances): fato registrado, sem conclusão', () => {
  it('findDrawClaims: terceira ocorrência e relógio de 100 meio-lances', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    const other = 'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1'
    expect(findDrawClaims([start, other, start, other, start])).toEqual(
      [undefined, undefined, undefined, undefined, 'threefold'],
    )
    expect(findDrawClaims(['4k3/8/8/8/8/8/R7/4K3 w - - 99 80', '4k3/8/8/8/8/R7/8/4K3 b - - 100 80']))
      .toEqual([undefined, 'fifty-move'])
  })

  it('partida que termina empatada numa posição reivindicável: só registra o fato, sem concluir o motivo', async () => {
    const pgn = '[Result "1/2-1/2"]\n\n1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 1/2-1/2'
    const engine = new StockfishEngine(new NodeTransport())
    const a = await analyzeGame(parsePgn(pgn), engine, { depth: 8 })
    engine.terminate()
    const last = a.positions.at(-1)!
    // a nota vem do motor (a posição não foi trocada por "empate"); há só o aviso de que era reivindicável
    expect(last.terminal).toBeUndefined()
    expect(last.depth).toBeGreaterThan(0)
    expect(last.drawClaim).toBe('threefold')
    expect(a.positions.filter((p) => p.drawClaim)).toHaveLength(1)
  }, 60_000)

  it('50 lances: relógio 100 no fim de uma partida empatada também só é registrado', async () => {
    const pgn = '[FEN "4k3/8/8/8/8/8/R7/4K3 w - - 99 80"]\n[Result "1/2-1/2"]\n\n80. Ra3 1/2-1/2'
    const engine = new StockfishEngine(new NodeTransport())
    const a = await analyzeGame(parsePgn(pgn), engine, { depth: 8 })
    engine.terminate()
    expect(a.positions.at(-1)).toMatchObject({ drawClaim: 'fifty-move' })
    expect(a.positions.at(-1)!.terminal).toBeUndefined()
  }, 60_000)

  it('partida que continua depois da repetição: a nota do motor é mantida, só há o aviso', async () => {
    const pgn = '[Result "*"]\n\n1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 5. e4 e5'
    const engine = new StockfishEngine(new NodeTransport())
    const a = await analyzeGame(parsePgn(pgn), engine, { depth: 8 })
    engine.terminate()
    expect(a.positions.every((p) => p.terminal === undefined)).toBe(true)
    expect(a.positions.filter((p) => p.drawClaim)).toHaveLength(1)
    expect(a.positions.find((p) => p.drawClaim)?.depth).toBeGreaterThan(0)
  }, 60_000)
})
