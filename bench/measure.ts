// Medições de precisão. Tudo passa pelo código REAL do app (analyzeGame e
// classifyMove); só o motor é substituído por dados reais já gravados.
import { readFileSync } from 'node:fs'
import { StockfishEngine } from '../src/core/engine/index.ts'
import { baseClass } from '../src/core/analysis/baseClass.ts'
import {
  analyzeGame, moveEvidence, type GameAnalysis, type MoveClass,
} from '../src/core/analysis/index.ts'
import {
  BENCH_DIR, iterAt, loadGames, loadManifest, loadReference,
  type RefEngine, type RefIter, type RefPosition,
} from './lib/reference.ts'
import { ReplayTransport, type Lookup } from './lib/replay.ts'

const round = (x: number, k = 2) => Math.round(x * 10 ** k) / 10 ** k
const isSevere = (c: MoveClass) => c === 'mistake' || c === 'blunder'

export { baseClass }

type Analyses = Map<string, GameAnalysis>

export const refIterations = (ref: Map<string, RefPosition>) =>
  (fen: string, depth: number) => ref.get(fen)?.iters.filter((i) => i.d <= depth) ?? []

export async function analyzeAll(
  lookup: Lookup,
  depth: number,
  label: string,
  all?: (fen: string, depth: number) => RefIter[],
  /** Se dado, analisa só as partidas para as quais devolve true (etapa 3.1: só o treino). */
  only?: (gameName: string) => boolean,
): Promise<Analyses> {
  const out: Analyses = new Map()
  for (const { name, game } of loadGames()) {
    if (only && !only(name)) continue
    const engine = new StockfishEngine(new ReplayTransport(lookup, label, all))
    out.set(name, await analyzeGame(game, engine, { depth }))
    engine.terminate()
  }
  return out
}

export function refLookup(ref: Map<string, RefPosition>): Lookup {
  return (fen, depth) => {
    const pos = ref.get(fen)
    if (!pos) return null
    const it = iterAt(pos, depth)
    if (!it) return null
    // Não finge profundidade que o motor não chegou a pesquisar.
    if (!pos.complete && it.d < depth) return null
    return it
  }
}

interface Flat {
  fen: string
  whiteWinPct: number
  terminal: boolean
  best: string | null
}

/** Posições únicas (por FEN) de todas as partidas, na ordem em que aparecem. */
function uniquePositions(a: Analyses): Map<string, Flat> {
  const m = new Map<string, Flat>()
  for (const g of a.values()) {
    for (const p of g.positions) {
      if (!m.has(p.fen)) {
        m.set(p.fen, { fen: p.fen, whiteWinPct: p.whiteWinPct, terminal: !!p.terminal, best: p.bestMove })
      }
    }
  }
  return m
}

export interface Comparison {
  /** lances cujo melhor lance do motor coincide com o da referência / lances comparados */
  bestMoveAgree: number
  bestMoveTotal: number
  /** |Δ chance de vitória| (pontos percentuais) entre a análise e a referência */
  meanAbsWinDelta: number
  p95AbsWinDelta: number
  maxAbsWinDelta: number
  positionsWithDeltaOver5: number
  /** lances com classe-base diferente da referência */
  classDiffers: number
  movesTotal: number
  /** lances que mudam entre "erro/capivarada" e "não erro" */
  severeFlips: number
}

/** Compara uma análise com a referência. */
export function compare(a: Analyses, ref: Analyses): Comparison {
  let agree = 0, total = 0, classDiff = 0, flips = 0, moves = 0
  for (const [name, ga] of a) {
    const gr = ref.get(name)!
    ga.moves.forEach((m, i) => {
      const r = gr.moves[i]
      const posA = ga.positions[i], posR = gr.positions[i]
      if (posR.bestMove) {
        total++
        if (posA.bestMove === posR.bestMove) agree++
      }
      moves++
      const ca = baseClass(m), cr = baseClass(r)
      if (ca !== cr) classDiff++
      if (isSevere(ca) !== isSevere(cr)) flips++
    })
  }
  const ua = uniquePositions(a), ur = uniquePositions(ref)
  const deltas: number[] = []
  for (const [fen, pr] of ur) {
    if (pr.terminal) continue
    deltas.push(Math.abs(ua.get(fen)!.whiteWinPct - pr.whiteWinPct))
  }
  deltas.sort((x, y) => x - y)
  const mean = deltas.reduce((s, x) => s + x, 0) / deltas.length
  return {
    bestMoveAgree: agree,
    bestMoveTotal: total,
    meanAbsWinDelta: round(mean),
    p95AbsWinDelta: round(deltas[Math.floor(0.95 * deltas.length) - 1], 1),
    maxAbsWinDelta: round(deltas[deltas.length - 1], 1),
    positionsWithDeltaOver5: deltas.filter((x) => x > 5).length,
    classDiffers: classDiff,
    movesTotal: moves,
    severeFlips: flips,
  }
}

export interface EvidenceRow {
  moves: number
  /** lances que deram xeque-mate (provados pelas regras; fora das taxas abaixo) */
  proven: number
  firm: number
  provisional: number
  unknown: number
  /** entre os firmes: classe-base igual à da referência d24 */
  firmAgree: number
  /** entre os provisórios: idem */
  provisionalAgree: number
  /** trocas erro↔não-erro (vs d24) e quantas delas estavam em lances NÃO firmes */
  severeFlips: number
  severeFlipsNotFirm: number
  /** a classe da última profundidade comparada coincide com a classe final do lance (deve ser = firm+provisional) */
  finalClassConsistent: number
}

export const VALIDATION_GAMES = ['byrne_fischer', 'kasparov_topalov']

/** Mede a regra de "classe firme": quanto as firmes e as provisórias concordam com a referência d24. */
export async function evidenceTable(
  depth: number,
  games: (name: string) => boolean = () => true,
  /** Referência que serve de "verdade": 'lite' (d24 do lite, padrão das etapas 0–2) ou 'full' (d24 do completo, etapa 3). */
  truthEngine: RefEngine = 'lite',
): Promise<EvidenceRow> {
  const manifest = loadManifest()
  const ref = loadReference()
  const lookup = refLookup(ref)
  const iters = refIterations(ref)
  const truthRef = truthEngine === 'lite' ? ref : loadReference(truthEngine)
  const truthManifest = truthEngine === 'lite' ? manifest : loadManifest(truthEngine)
  const truth = await analyzeAll(
    truthEngine === 'lite' ? lookup : refLookup(truthRef),
    truthManifest.maxDepth, truthManifest.engineId, refIterations(truthRef),
  )
  const a = await analyzeAll(lookup, depth, manifest.engineId, iters)
  const row: EvidenceRow = {
    moves: 0, proven: 0, firm: 0, provisional: 0, unknown: 0, firmAgree: 0,
    provisionalAgree: 0, severeFlips: 0, severeFlipsNotFirm: 0, finalClassConsistent: 0,
  }
  for (const [name, g] of a) {
    if (!games(name)) continue
    g.moves.forEach((m, i) => {
      row.moves++
      const ev = moveEvidence(m, g.positions[i], g.positions[i + 1])
      if (ev.level === 'proven') { row.proven++; return }
      const t = truth.get(name)!.moves[i]
      const agree = baseClass(m) === baseClass(t)
      const flip = isSevere(baseClass(m)) !== isSevere(baseClass(t))
      if (flip) row.severeFlips++
      if (ev.confidence === 'unknown') { row.unknown++; return }
      if (ev.byDepth.at(-1)!.cls === baseClass(m)) row.finalClassConsistent++
      if (ev.confidence === 'firm') { row.firm++; if (agree) row.firmAgree++ }
      else { row.provisional++; if (agree) row.provisionalAgree++ }
      if (flip && ev.confidence !== 'firm') row.severeFlipsNotFirm++
    })
  }
  return row
}

export const DEPTHS = [8, 10, 12, 14, 16, 18, 20, 22] as const

export interface Baseline {
  manifest: { engineId: string; maxDepth: number; positions: number }
  /** 1 posição de referência não chegou ao d24 (ver manifest). */
  depthTable: Record<string, Comparison>
  coldVsWarmD16: Comparison & { positionsCompared: number; bestMoveDiffers: number }
  /** Regra de classe firme x referência d24 (etapa 2). */
  evidence: Record<string, { all: EvidenceRow; train: EvidenceRow; validation: EvidenceRow }>
  liteVsFull: {
    positions: number
    reference: string
    bestMoveAgreement: Record<string, number>
  }
}

export async function computeBaseline(): Promise<Baseline> {
  const manifest = loadManifest()
  const ref = loadReference()
  const lookup = refLookup(ref)
  const iters = refIterations(ref)
  const refAnalysis = await analyzeAll(lookup, manifest.maxDepth, manifest.engineId, iters)

  const depthTable: Record<string, Comparison> = {}
  for (const d of DEPTHS) {
    depthTable[`d${d}`] = compare(await analyzeAll(lookup, d, manifest.engineId, iters), refAnalysis)
  }

  // Política "quente" (como o app faz hoje) x "fria" (cada posição isolada), ambas d16.
  const warm = JSON.parse(readFileSync(`${BENCH_DIR}reference/warm-d16.json`, 'utf8')) as
    Record<string, { d: number; t: 'cp' | 'mate'; v: number; pv: string[] } | null>
  const warmLookup: Lookup = (fen) => {
    const w = warm[fen]
    return w ? { d: w.d, t: w.t, v: w.v, n: 0, pv: w.pv } : null
  }
  const warmA = await analyzeAll(warmLookup, 16, 'warm')
  const coldA = await analyzeAll(lookup, 16, manifest.engineId, iters)
  const cw = compare(warmA, coldA)
  const uw = uniquePositions(warmA), uc = uniquePositions(coldA)
  let n = 0, bd = 0
  for (const [fen, pc] of uc) {
    if (pc.terminal) continue
    n++
    if (uw.get(fen)!.best !== pc.best) bd++
  }

  // Lite x completo: concordância do melhor lance com o completo em d20.
  const full = JSON.parse(readFileSync(`${BENCH_DIR}reference/lite-vs-full.json`, 'utf8')) as
    { f: string; l16: RefIter2; l20: RefIter2; f16: RefIter2; f20: RefIter2 }[]
  type RefIter2 = { pv: string }
  const agree = (k: 'l16' | 'l20' | 'f16') => full.filter((x) => x[k].pv === x.f20.pv).length

  const evidence: Baseline['evidence'] = {}
  for (const d of [12, 16, 20]) {
    evidence[`d${d}`] = {
      all: await evidenceTable(d),
      train: await evidenceTable(d, (n) => !VALIDATION_GAMES.includes(n)),
      validation: await evidenceTable(d, (n) => VALIDATION_GAMES.includes(n)),
    }
  }

  return {
    manifest: { engineId: manifest.engineId, maxDepth: manifest.maxDepth, positions: manifest.positions },
    depthTable,
    evidence,
    coldVsWarmD16: { ...cw, positionsCompared: n, bestMoveDiffers: bd },
    liteVsFull: {
      positions: full.length,
      reference: 'Stockfish 19 completo, profundidade 20',
      bestMoveAgreement: { lite_d16: agree('l16'), lite_d20: agree('l20'), full_d16: agree('f16') },
    },
  }
}
