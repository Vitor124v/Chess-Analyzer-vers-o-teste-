// Leitura da referência (busca do motor até a profundidade 24) e das partidas de teste.
// Nada aqui calcula avaliação: só lê o que o motor real gravou.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parsePgn, type ParsedGame } from '../../src/core/pgn/index.ts'

export const BENCH_DIR = fileURLToPath(new URL('..', import.meta.url))

/** Uma iteração da busca iterativa do motor (profundidade d). */
export interface RefIter {
  d: number
  t: 'cp' | 'mate'
  v: number
  /** Nós pesquisados até o fim dessa iteração. */
  n: number
  /** Variante principal (até 8 lances), em UCI. */
  pv: string[]
}

export interface RefPosition {
  fen: string
  /** false = a busca foi interrompida por tempo antes de chegar ao fim. */
  complete: boolean
  /** Vazio em posições terminais (mate/afogamento), que não passam pelo motor. */
  iters: RefIter[]
}

export interface RefManifest {
  description: string
  engineId: string
  stockfishPackage: string
  sha256: Record<string, string>
  hashMb: number
  threads: number
  maxDepth: number
  hashPolicy: string
  positions: number
  incompletePositions: string[]
  collectedOn: string
}

export const sha256 = (data: string | Buffer) =>
  createHash('sha256').update(data).digest('hex')

/** Qual motor gerou a referência: 'lite' (Stockfish 19 lite) ou 'full' (Stockfish 19 completo). */
export type RefEngine = 'lite' | 'full'
export const REF_FILES: Record<RefEngine, { data: string; manifest: string }> = {
  lite: { data: 'd24-lite.jsonl', manifest: 'manifest.json' },
  full: { data: 'd24-full.jsonl', manifest: 'manifest-full.json' },
}

export function loadManifest(engine: RefEngine = 'lite'): RefManifest {
  return JSON.parse(readFileSync(`${BENCH_DIR}reference/${REF_FILES[engine].manifest}`, 'utf8'))
}

export function loadReference(engine: RefEngine = 'lite'): Map<string, RefPosition> {
  const map = new Map<string, RefPosition>()
  const text = readFileSync(`${BENCH_DIR}reference/${REF_FILES[engine].data}`, 'utf8')
  for (const line of text.split('\n')) {
    if (!line) continue
    const p = JSON.parse(line) as RefPosition
    map.set(p.fen, p)
  }
  return map
}

/** Última iteração com profundidade ≤ depth. Em busca de thread única isto é
 *  idêntico a `go depth <depth>` (verificado ao vivo em tests/bench.test.ts). */
export function iterAt(pos: RefPosition, depth: number): RefIter | null {
  let found: RefIter | null = null
  for (const it of pos.iters) if (it.d <= depth) found = it
  return found
}

export const GAME_NAMES = [
  'opera', 'imortal', 'evergreen', 'byrne_fischer', 'kasparov_topalov',
] as const

export interface BenchGame {
  name: string
  game: ParsedGame
}

export function loadGames(): BenchGame[] {
  const dir = `${BENCH_DIR}games/`
  const files = readdirSync(dir).filter((f) => f.endsWith('.pgn')).sort()
  return files.map((f) => ({
    name: f.replace(/\.pgn$/, ''),
    game: parsePgn(readFileSync(dir + f, 'utf8')),
  }))
}
