// Etapa 4.2-A — lado chess.js da validação cruzada. Emite (JSON determinístico) as chaves de posição de:
//  (1) as 3.865 linhas da base; (2) posições de partidas reais — SOMENTE treino da 4.0 (holdout lacrado, nunca lido)
//  + as 5 partidas de bench/games; (3) casos de borda de en passant e roque (tools/edge-cases.json).
// Uso: node --experimental-strip-types bench/etapa4-openings/tools/keys-js.ts <saida.json>
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Chess } from 'chess.js'
import { build, chessJsVersion, positionKey, sha256 } from './build.ts'
import { loadTrain } from '../../etapa4/tools/dataset.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const BENCH = join(HERE, '..', '..')

export type EdgeCase = { id: string; kind: 'ep' | 'castle' | 'inconsistent'; fen?: string; sans?: string[] }
export const loadEdgeCases = (): EdgeCase[] => (JSON.parse(readFileSync(join(HERE, 'edge-cases.json'), 'utf8')) as { cases: EdgeCase[] }).cases

export type GameKeys = { id: string; sans: string[]; keys: string[] }

/** Extrai as partidas de um texto PGN (lances SAN; comentários/variantes/NAGs ignorados). */
export function gamesOf(text: string, prefix: string): GameKeys[] {
  const out: GameKeys[] = []
  let n = 0
  for (const blk of text.replace(/\r\n|\r/g, '\n').split(/\n\n(?=\[Event)/)) {
    const body = blk.split('\n').filter((l) => !l.startsWith('[')).join(' ')
      .replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\$\d+/g, ' ').replace(/\d+\.(\.\.)?/g, ' ')
      .replace(/1-0|0-1|1\/2-1\/2|\*/g, ' ').trim().split(/\s+/).filter(Boolean)
    if (!body.length) continue
    const c = new Chess()
    const keys = [positionKey(c.fen())]
    for (const t of body) { c.move(t); keys.push(positionKey(c.fen())) }
    out.push({ id: `${prefix}#${++n}`, sans: body, keys })
  }
  return out
}

export function realGames(): { games: GameKeys[]; inputs: Record<string, string> } {
  const train = loadTrain()
  const games = gamesOf(train, 'train')
  const inputs: Record<string, string> = { 'bench/etapa4/data/train.pgn': sha256(train) }
  const dir = join(BENCH, 'games')
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.pgn')).sort()) {
    const t = readFileSync(join(dir, f), 'utf8')
    inputs[`bench/games/${f}`] = sha256(t)
    games.push(...gamesOf(t, `bench/games/${f}`))
  }
  return { games, inputs }
}

export function edgeKeys(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const c of loadEdgeCases()) {
    try {
      const ch = c.fen ? new Chess(c.fen) : new Chess()
      for (const s of c.sans ?? []) ch.move(s)
      out[c.id] = positionKey(ch.fen())
    } catch (e) { out[c.id] = `ERRO: ${(e as Error).message.slice(0, 80)}` }
  }
  return out
}

export function computeJsKeys() {
  const b = build()
  const { games, inputs } = realGames()
  return {
    chessJs: chessJsVersion(),
    rows: b.rows.map((r) => ({ file: r.file, line: r.line, eco: r.eco, name: r.name, key: r.key })),
    games, inputs, edge: edgeKeys(),
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = process.argv[2]
  if (!out) { console.error('uso: keys-js.ts <saida.json>'); process.exit(2) }
  const r = computeJsKeys()
  writeFileSync(out, JSON.stringify(r))
  console.log(`chess.js ${r.chessJs}: ${r.rows.length} linhas, ${r.games.length} partidas, ${r.games.reduce((a, g) => a + g.keys.length, 0)} posições, ${Object.keys(r.edge).length} casos de borda`)
}
