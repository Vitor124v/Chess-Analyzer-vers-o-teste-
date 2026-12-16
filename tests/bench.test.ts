import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { computeBaseline, analyzeAll, refLookup } from '../bench/measure.ts'
import { computeBaselineFull } from '../bench/baseline-full.ts'
import { searchIterations } from '../bench/lib/engineRun.ts'
import {
  BENCH_DIR, GAME_NAMES, loadGames, loadManifest, loadReference, sha256,
} from '../bench/lib/reference.ts'

// Etapa 0: a base de medição. Estes testes garantem que a referência é íntegra,
// que foi gerada pelo mesmo motor que está instalado, que as medições da auditoria
// se reproduzem pelo código real do app e que o próprio motor é reprodutível.

const manifest = loadManifest()
const ref = loadReference()
const games = loadGames()
const allFens = [...new Set(games.flatMap((g) => [g.game.startFen, ...g.game.moves.map((m) => m.fenAfter)]))]
const isTerminal = (fen: string) => {
  const c = new Chess(fen)
  return c.isCheckmate() || c.isStalemate() || c.isInsufficientMaterial()
}

describe('referência: integridade', () => {
  it('as 5 partidas de teste são lidas por inteiro', () => {
    expect(games.map((g) => g.name).sort()).toEqual([...GAME_NAMES].sort())
    expect(games.reduce((s, g) => s + g.game.moves.length, 0)).toBe(294)
    expect(allFens).toHaveLength(289)
  })

  it('o arquivo de referência é o descrito no manifest (hash)', () => {
    const body = readFileSync(`${BENCH_DIR}reference/d24-lite.jsonl`, 'utf8')
    expect(sha256(body)).toBe(manifest.sha256['d24-lite.jsonl'])
    expect(manifest.positions).toBe(ref.size)
  })

  it('a referência foi gerada pelo motor atualmente instalado (hash do .js e do .wasm)', () => {
    const path: string = createRequire(import.meta.url)('stockfish').findEngine('lite-single')
    expect(sha256(readFileSync(path))).toBe(manifest.sha256['stockfish-19-lite-single.js'])
    expect(sha256(readFileSync(path.replace(/\.js$/, '.wasm')))).toBe(
      manifest.sha256['stockfish-19-lite-single.wasm'],
    )
  })

  it('cobre todas as posições das partidas; só as terminais não têm busca', () => {
    for (const fen of allFens) {
      const p = ref.get(fen)
      expect(p, fen).toBeDefined()
      if (isTerminal(fen)) expect(p!.iters).toEqual([])
      else expect(p!.iters.length).toBeGreaterThan(0)
    }
    expect(allFens.filter(isTerminal)).toHaveLength(4)
  })

  it('toda posição pesquisada chegou à profundidade 24, ou está declarada como incompleta', () => {
    const incomplete = new Set(manifest.incompletePositions)
    for (const p of ref.values()) {
      if (p.iters.length === 0) continue
      const max = p.iters.at(-1)!.d
      expect(p.complete === (max === manifest.maxDepth), p.fen).toBe(true)
      expect(incomplete.has(p.fen), p.fen).toBe(!p.complete)
      // iterações em ordem crescente e nós crescentes
      p.iters.forEach((it, i) => {
        if (i > 0) {
          expect(it.d).toBeGreaterThan(p.iters[i - 1].d)
          expect(it.n).toBeGreaterThanOrEqual(p.iters[i - 1].n)
        }
      })
    }
  })
})

describe('pipeline real do app sobre a referência', () => {
  it('reproduz exatamente a linha de base documentada (bench/expected/baseline.json)', async () => {
    const expected = JSON.parse(readFileSync(`${BENCH_DIR}expected/baseline.json`, 'utf8'))
    const got = await computeBaseline()
    expect(got).toEqual(expected)
  }, 60_000)

  it('etapa 2: critérios de aprovação da classe firme (definidos antes da medição, ver docs/etapa-2.md)', () => {
    const ev = JSON.parse(readFileSync(`${BENCH_DIR}expected/baseline.json`, 'utf8')).evidence
    const rate = (a: number, b: number) => a / b
    for (const d of ['d12', 'd16', 'd20']) {
      for (const set of ['all', 'train', 'validation']) {
        const r = ev[d][set]
        // coerência: a classe da última profundidade comparada é a classe mostrada
        expect(r.finalClassConsistent, `${d}/${set}`).toBe(r.firm + r.provisional)
        // C3: em todas as profundidades as firmes concordam mais com o d24 que as provisórias
        expect(rate(r.firmAgree, r.firm), `${d}/${set}`).toBeGreaterThan(rate(r.provisionalAgree, r.provisional))
      }
    }
    // C1 no padrão do app (d16): firmes concordam com o d24 em >= 80% (todas as partidas e só as de validação)
    // e a diferença para as provisórias é >= 20 pontos percentuais
    for (const set of ['all', 'validation']) {
      const r = ev.d16[set]
      expect(rate(r.firmAgree, r.firm)).toBeGreaterThanOrEqual(0.8)
      expect(rate(r.firmAgree, r.firm) - rate(r.provisionalAgree, r.provisional)).toBeGreaterThanOrEqual(0.2)
    }
    // todos os lances foram classificados em algum nível
    const a = ev.d16.all
    expect(a.firm + a.provisional + a.proven + a.unknown).toBe(a.moves)
    expect(a.unknown).toBe(0)
  })

  it('análise de referência (d24) registra a origem e usa só dados da referência', async () => {
    const a = (await analyzeAll(refLookup(ref), 24, manifest.engineId)).get('opera')!
    expect(a.provenance?.engineId).toBe(manifest.engineId)
    expect(a.provenance?.depth).toBe(24)
    expect(a.positions[0].nodes).toBe(ref.get(a.positions[0].fen)!.iters.at(-1)!.n)
  })

  it('sem dado real o pipeline falha em vez de inventar', async () => {
    await expect(analyzeAll(() => null, 16, 'x')).rejects.toThrow(/Sem dado real/)
  })
})

describe('o motor é reprodutível (condição para a referência valer)', () => {
  // Amostra fixa: toda 24ª posição pesquisada, em ordem alfabética de FEN.
  const sample = allFens.filter((f) => !isTerminal(f)).sort().filter((_, i) => i % 24 === 0)

  it('nova busca a frio até d12 reproduz iteração por iteração (valor, nós, variante)', async () => {
    expect(sample.length).toBeGreaterThanOrEqual(10)
    for (const fen of sample) {
      const live = await searchIterations(fen, 12)
      const stored = ref.get(fen)!.iters.filter((i) => i.d <= 12)
      expect(live.iters, fen).toEqual(stored)
    }
  }, 120_000)

  it('a iteração d de uma busca d24 é igual a `go depth d` (d16, 6 posições)', async () => {
    for (const fen of sample.slice(0, 6)) {
      const live = await searchIterations(fen, 16)
      const stored = ref.get(fen)!.iters.filter((i) => i.d <= 16)
      expect(live.iters.at(-1), fen).toEqual(stored.at(-1))
      expect(live.bestMove).toBe(stored.at(-1)!.pv[0])
    }
  }, 120_000)
})

// Etapa 3.0: referência independente do Stockfish COMPLETO (d24). Os blocos acima não foram alterados.
describe('referência do Stockfish completo (etapa 3.0): integridade', () => {
  const fm = loadManifest('full')
  const fref = loadReference('full')

  it('o arquivo é o descrito no manifest e o motor instalado é o mesmo (hash do .js e do .wasm)', () => {
    expect(sha256(readFileSync(`${BENCH_DIR}reference/d24-full.jsonl`, 'utf8'))).toBe(fm.sha256['d24-full.jsonl'])
    const path: string = createRequire(import.meta.url)('stockfish').findEngine('single')
    expect(sha256(readFileSync(path))).toBe(fm.sha256['stockfish-19-single.js'])
    expect(sha256(readFileSync(path.replace(/\.js$/, '.wasm')))).toBe(fm.sha256['stockfish-19-single.wasm'])
    expect(fm.engineId).toBe('Stockfish 19 WASM')
    expect(fm.hashMb).toBe(32)
    expect(fm.threads).toBe(1)
  })

  it('cobre exatamente as mesmas posições da referência lite, todas até d24 (ou declaradas incompletas)', () => {
    expect(new Set(fref.keys())).toEqual(new Set(ref.keys()))
    expect(fm.positions).toBe(fref.size)
    const incomplete = new Set(fm.incompletePositions)
    for (const p of fref.values()) {
      if (isTerminal(p.fen)) { expect(p.iters).toEqual([]); continue }
      expect(p.complete === (p.iters.at(-1)?.d === 24), p.fen).toBe(true)
      expect(incomplete.has(p.fen), p.fen).toBe(!p.complete)
      p.iters.forEach((it, i) => {
        if (i > 0) {
          expect(it.d).toBeGreaterThan(p.iters[i - 1].d)
          expect(it.n).toBeGreaterThanOrEqual(p.iters[i - 1].n)
        }
      })
    }
  })

  it('o motor completo também é reprodutível: busca nova a frio até d12 = referência (valor, nós, variante)', async () => {
    const sample = [...fref.keys()].filter((f) => !isTerminal(f)).sort().filter((_, i) => i % 48 === 0)
    expect(sample.length).toBeGreaterThanOrEqual(5)
    for (const fen of sample) {
      const live = await searchIterations(fen, 12, { variant: 'single' })
      expect(live.engineId).toBe('Stockfish 19 WASM')
      expect(live.iters, fen).toEqual(fref.get(fen)!.iters.filter((i) => i.d <= 12))
    }
  }, 180_000)
})

describe('linha de base contra o completo d24 (etapa 3.0)', () => {
  it('reproduz exatamente bench/expected/baseline-full-ref.json (ponto de partida do critério G5)', async () => {
    const expected = JSON.parse(readFileSync(`${BENCH_DIR}expected/baseline-full-ref.json`, 'utf8'))
    expect(await computeBaselineFull()).toEqual(expected)
  }, 120_000)

  it('as linhas de base das etapas 0–2 continuam intactas (chaves que já existiam)', async () => {
    const expected = JSON.parse(readFileSync(`${BENCH_DIR}expected/baseline.json`, 'utf8'))
    expect(Object.keys(expected).sort()).toEqual(['coldVsWarmD16', 'depthTable', 'evidence', 'liteVsFull', 'manifest'])
  })
})
