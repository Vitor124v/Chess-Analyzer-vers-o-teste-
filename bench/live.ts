// Verificação ao vivo: o app REAL (StockfishEngine com a política padrão + analyzeGame)
// analisa as 5 partidas e cada posição é comparada, valor por valor, com a referência.
// Uso: node bench/live.ts [profundidade=16] [saida.json]   (minutos; não roda em `npm test`)
import { writeFileSync } from 'node:fs'
import { StockfishEngine } from '../src/core/engine/index.ts'
import { analyzeGame, moveEvidence } from '../src/core/analysis/index.ts'
import { NodeTransport } from '../tests/helpers/nodeTransport.ts'
import { iterAt, loadGames, loadReference } from './lib/reference.ts'
import { analyzeAll, baseClass, refIterations, refLookup } from './measure.ts'

const depth = Number(process.argv[2] ?? 16)
const ref = loadReference()
const t0 = Date.now()
const live = new Map(await Promise.all(loadGames().map(async ({ name, game }) => {
  const engine = new StockfishEngine(new NodeTransport())
  const a = await analyzeGame(game, engine, { depth })
  engine.terminate()
  return [name, a] as const
})))
const replay = await analyzeAll(refLookup(ref), depth, 'ref', refIterations(ref))

let positions = 0, identical = 0, valueDiff = 0, nodesDiff = 0, bestDiff = 0, moves = 0, classDiff = 0, evidenceDiff = 0
const examples: string[] = []
for (const [name, a] of live) {
  const r = replay.get(name)!
  a.positions.forEach((p, i) => {
    if (p.terminal) return
    positions++
    const it = iterAt(ref.get(p.fen)!, depth)!
    const same = p.score?.value === (p.fen.split(' ')[1] === 'w' ? it.v : -it.v) && p.nodes === it.n && p.bestMove === it.pv[0]
    if (same) identical++
    else if (examples.length < 5) examples.push(`${name}#${i} ${p.fen}`)
    if (p.nodes !== it.n) nodesDiff++
    if (p.bestMove !== it.pv[0]) bestDiff++
    if (p.score?.value !== (p.fen.split(' ')[1] === 'w' ? it.v : -it.v)) valueDiff++
  })
  a.moves.forEach((m, i) => { moves++; const e1 = moveEvidence(m, a.positions[i], a.positions[i + 1]), e2 = moveEvidence(r.moves[i], r.positions[i], r.positions[i + 1]); if (JSON.stringify(e1) !== JSON.stringify(e2)) evidenceDiff++; if (baseClass(m) !== baseClass(r.moves[i]) || m.classification !== r.moves[i].classification) classDiff++ })
}
const result = { depth, positions, identical, valueDiff, nodesDiff, bestDiff, moves, classDiff, evidenceDiff, examples }
console.log(result, `${((Date.now() - t0) / 1000).toFixed(0)}s`)
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(result, null, 2) + '\n')
