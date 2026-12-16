// Gera/atualiza a referência: busca real do Stockfish até a profundidade 24, uma
// posição por processo ("a frio"). Retomável: só busca o que ainda falta.
//
//   node bench/collect.ts                    busca as posições que faltam
//   node bench/collect.ts --retry-incomplete refaz as que foram interrompidas por tempo
//   node bench/collect.ts --limit 5          só as 5 primeiras que faltam (teste rápido)
//   node bench/collect.ts --maxms 900000     limite de tempo por posição (padrão 600000)
//   node bench/collect.ts --manifest         só reescreve o manifest.json
//   node bench/collect.ts --engine full      o mesmo para o Stockfish COMPLETO (d24-full.jsonl, manifest-full.json
//                                             e d24-full.timings.json com tempo e memória por posição)
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { Chess } from 'chess.js'
import { searchIterations, type EngineVariant } from './lib/engineRun.ts'
import {
  BENCH_DIR, REF_FILES, loadGames, loadReference, sha256, type RefEngine, type RefManifest, type RefPosition,
} from './lib/reference.ts'

const MAX_DEPTH = 24
const args = process.argv.slice(2)
const flag = (n: string) => args.includes(n)
const opt = (n: string, d: number) => {
  const i = args.indexOf(n)
  return i >= 0 ? Number(args[i + 1]) : d
}

const engineName: RefEngine = args[args.indexOf('--engine') + 1] === 'full' ? 'full' : 'lite'
const variant: EngineVariant = engineName === 'full' ? 'single' : 'lite-single'
const refPath = `${BENCH_DIR}reference/${REF_FILES[engineName].data}`
const manifestPath = `${BENCH_DIR}reference/${REF_FILES[engineName].manifest}`
const timingsPath = `${BENCH_DIR}reference/d24-full.timings.json`
const isTerminal = (fen: string) => {
  const c = new Chess(fen)
  return c.isCheckmate() || c.isStalemate() || c.isInsufficientMaterial()
}

function writeManifest(positions: Map<string, RefPosition>, engineId: string) {
  const require = createRequire(import.meta.url)
  const sf = require('stockfish')
  const path: string = sf.findEngine(variant)
  const incomplete = [...positions.values()].filter((p) => !p.complete).map((p) => p.fen)
  const m: RefManifest = {
    description:
      `Referência de precisão: busca real do Stockfish ${engineName === 'full' ? 'completo' : 'lite'} (thread única) até a profundidade 24, `
      + 'um processo novo por posição (memória vazia). A iteração d de uma busca profunda equivale a '
      + '`go depth d` em thread única; isto é verificado ao vivo em tests/bench.test.ts.',
    engineId,
    stockfishPackage: JSON.parse(readFileSync(require.resolve('stockfish/package.json'), 'utf8')).version,
    sha256: {
      [`stockfish-19-${variant}.js`]: sha256(readFileSync(path)),
      [`stockfish-19-${variant}.wasm`]: sha256(readFileSync(path.replace(/\.js$/, '.wasm'))),
      [REF_FILES[engineName].data]: sha256(readFileSync(refPath)),
    },
    hashMb: 32,
    threads: 1,
    maxDepth: MAX_DEPTH,
    hashPolicy: 'frio: processo novo por posição',
    positions: positions.size,
    incompletePositions: incomplete,
    collectedOn: '2026-11-09/10',
  }
  writeFileSync(manifestPath, JSON.stringify(m, null, 2) + '\n')
  console.log(`manifest.json escrito (${positions.size} posições, ${incomplete.length} incompletas)`)
}

function save(positions: Map<string, RefPosition>) {
  const lines = [...positions.values()]
    .sort((a, b) => (a.fen < b.fen ? -1 : 1))
    .map((p) => JSON.stringify(p))
  writeFileSync(refPath, lines.join('\n') + '\n')
}

const positions = (() => { try { return loadReference(engineName) } catch { return new Map<string, RefPosition>() } })()
const prevId = (() => {
  try { return JSON.parse(readFileSync(manifestPath, 'utf8')).engineId as string }
  catch { return engineName === 'full' ? 'Stockfish 19 WASM' : 'Stockfish 19 Lite WASM' }
})()

if (flag('--manifest')) {
  writeManifest(positions, prevId)
  process.exit(0)
}

const fens = [...new Set(loadGames().flatMap((g) => [g.game.startFen, ...g.game.moves.map((m) => m.fenAfter)]))]
const todo = fens.filter((f) => {
  const p = positions.get(f)
  if (!p) return true
  return flag('--retry-incomplete') && !p.complete && !isTerminal(f)
}).slice(0, opt('--limit', Infinity))
console.log(`posições nas partidas: ${fens.length}; a buscar agora: ${todo.length}`)

// Tempo e memória dependem da máquina: ficam num arquivo à parte, fora do hash da referência.
const timings: Record<string, { ms: number; peakRssKb: number | null; nodes: number }> = (() => {
  try { return JSON.parse(readFileSync(timingsPath, 'utf8')) } catch { return {} }
})()
const saveTimings = () => { if (engineName === 'full') writeFileSync(timingsPath, JSON.stringify(timings) + '\n') }

let engineId = prevId
let next = 0
const t0 = Date.now()
await Promise.all([0, 1].map(async () => {
  while (next < todo.length) {
    const fen = todo[next++]
    if (isTerminal(fen)) { positions.set(fen, { fen, complete: true, iters: [] }); continue }
    const r = await searchIterations(fen, MAX_DEPTH, { maxMs: opt('--maxms', 600_000), variant })
    timings[fen] = { ms: r.ms, peakRssKb: r.peakRssKb, nodes: r.iters.at(-1)?.n ?? 0 }
    saveTimings()
    engineId = r.engineId || engineId
    positions.set(fen, { fen, complete: r.complete, iters: r.iters.map(({ d, t, v, n, pv }) => ({ d, t, v, n, pv })) })
    console.log(`${next}/${todo.length} d${r.iters.at(-1)?.d} ${r.complete ? 'ok' : 'INTERROMPIDA'} ${((Date.now() - t0) / 1000).toFixed(0)}s`)
    save(positions)
  }
}))
save(positions)
writeManifest(positions, engineId)
