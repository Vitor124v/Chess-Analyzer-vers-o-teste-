// Etapa 3.1 — escolha da profundidade Dv e da política (P1 x P2) USANDO SÓ O TREINO.
// Protocolo fixado antes: docs/etapa-3.1-protocolo.md. O verificador é SIMULADO com dados reais
// de motor gravados (iteração Dv da busca completa d24 == `go depth Dv`, thread única).
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Chess } from 'chess.js'
import {
  BENCH_DIR, loadGames, loadManifest, loadReference, type RefIter,
} from './lib/reference.ts'
import { moveEvidence } from '../src/core/analysis/index.ts'
import {
  VALIDATION_GAMES, analyzeAll, baseClass, refIterations, refLookup,
} from './measure.ts'
import type { Lookup } from './lib/replay.ts'
import type { MoveClass } from '../src/core/analysis/index.ts'

export const TRAIN_FILTER = (n: string) => !VALIDATION_GAMES.includes(n)
export const DV_CANDIDATES = [18, 20, 22] as const
export type Policy = 'P1' | 'P2'
const isSevere = (c: MoveClass) => c === 'mistake' || c === 'blunder'

/** FENs alcançáveis pelas partidas de treino (calculado só pelo PGN, sem dado de motor). */
export function trainFens(): Set<string> {
  const s = new Set<string>()
  for (const g of loadGames()) {
    if (!TRAIN_FILTER(g.name)) continue
    s.add(g.game.startFen)
    for (const m of g.game.moves) s.add(m.fenAfter)
  }
  return s
}

/** Bloqueia qualquer consulta a posição que só existe na validação. */
export function guarded(lookup: Lookup, allowed: Set<string>): Lookup {
  return (fen, depth) => {
    if (!allowed.has(fen)) throw new Error(`BLOQUEADO (etapa 3.1 só usa o treino): ${fen}`)
    return lookup(fen, depth)
  }
}

export interface PolicyDepthResult {
  policy: Policy
  dv: number
  movesTotal: number
  selected: number
  provisionalMoves: number
  positionsVerified: number
  positionsTotal: number
  nodesVerifier: number
  estSecondsVerifier: number
  nodesControl: number
  estSecondsControl: number
  selectedAgree: { standard: number; verified: number; control: number }
  provisionalAgree: { standard: number; verified: number }
  finalFlips: { standard: number; verified: number; control: number; introducedByVerifier: number; fixedByVerifier: number }
  vsLiteD24: { selected: number; verifiedAgree: number; controlAgree: number; standardAgree: number }
  g5: { g1: boolean; g2: boolean; g3: boolean; g4: boolean; all: boolean }
  g2GainPp: number | null
}

const isTerminal = (fen: string) => {
  const c = new Chess(fen)
  return c.isCheckmate() || c.isStalemate() || c.isInsufficientMaterial()
}

export interface SelOpts {
  filter: (gameName: string) => boolean
  dvs: readonly number[]
  policies: readonly Policy[]
}
export const TRAIN_OPTS: SelOpts = { filter: TRAIN_FILTER, dvs: DV_CANDIDATES, policies: ['P1', 'P2'] }

export async function runTrainSelection() { return runSelection(TRAIN_OPTS) }

export function gameFens(filter: (n: string) => boolean): Set<string> {
  const s = new Set<string>()
  for (const g of loadGames()) {
    if (!filter(g.name)) continue
    s.add(g.game.startFen)
    for (const m of g.game.moves) s.add(m.fenAfter)
  }
  return s
}

export async function runSelection(opts: SelOpts) {
  const TRAIN_FILTER = opts.filter
  const DV_CANDIDATES = opts.dvs
  const lm = loadManifest('lite'), fm = loadManifest('full')
  const liteRef = loadReference('lite'), fullRef = loadReference('full')
  const allowed = gameFens(opts.filter)
  const lite = guarded(refLookup(liteRef), allowed)
  const full = guarded(refLookup(fullRef), allowed)
  const liteIters = (fen: string, d: number) => {
    if (!allowed.has(fen)) throw new Error(`BLOQUEADO: ${fen}`)
    return refIterations(liteRef)(fen, d)
  }
  const fullIters = (fen: string, d: number) => {
    if (!allowed.has(fen)) throw new Error(`BLOQUEADO: ${fen}`)
    return refIterations(fullRef)(fen, d)
  }
  const timings = JSON.parse(readFileSync(`${BENCH_DIR}reference/d24-full.timings.json`, 'utf8')) as
    Record<string, { ms: number; nodes: number }>

  const std = await analyzeAll(lite, 16, lm.engineId, liteIters, TRAIN_FILTER)
  const truth = await analyzeAll(full, fm.maxDepth, fm.engineId, fullIters, TRAIN_FILTER)
  const liteD24 = await analyzeAll(lite, lm.maxDepth, lm.engineId, liteIters, TRAIN_FILTER)
  const positionsTotal = [...allowed].filter((f) => !isTerminal(f)).length

  const results: PolicyDepthResult[] = []
  for (const dv of DV_CANDIDATES) {
    const fullAt = refLookup(fullRef)
    const fullNodesAt = (fen: string) => {
      if (!allowed.has(fen)) throw new Error(`BLOQUEADO: ${fen}`)
      return fullAt(fen, dv)?.n ?? 0
    }
    const ver = await analyzeAll(full, dv, fm.engineId, undefined, TRAIN_FILTER)
    // Controle: por posição, a iteração mais funda do lite cujos nós acumulados cabem nos do completo em dv.
    const controlLookup: Lookup = (fen) => {
      const budget = fullNodesAt(fen)
      const its = liteRef.get(fen)?.iters ?? []
      let pick: RefIter | null = null
      for (const it of its) if (it.n <= budget) pick = it
      return pick ?? its[0] ?? null
    }
    const ctl = await analyzeAll(controlLookup, 24, 'controle', undefined, TRAIN_FILTER)

    for (const policy of opts.policies) {
      const r: PolicyDepthResult = {
        policy, dv, movesTotal: 0, selected: 0, provisionalMoves: 0, positionsVerified: 0, positionsTotal,
        nodesVerifier: 0, estSecondsVerifier: 0, nodesControl: 0, estSecondsControl: 0,
        selectedAgree: { standard: 0, verified: 0, control: 0 },
        provisionalAgree: { standard: 0, verified: 0 },
        finalFlips: { standard: 0, verified: 0, control: 0, introducedByVerifier: 0, fixedByVerifier: 0 },
        vsLiteD24: { selected: 0, verifiedAgree: 0, controlAgree: 0, standardAgree: 0 },
        g5: { g1: false, g2: false, g3: false, g4: false, all: false }, g2GainPp: null,
      }
      const verFens = new Set<string>()
      for (const [name, g] of std) {
        const t = truth.get(name)!, v = ver.get(name)!, c = ctl.get(name)!, l24 = liteD24.get(name)!
        g.moves.forEach((m, i) => {
          r.movesTotal++
          const ev = moveEvidence(m, g.positions[i], g.positions[i + 1])
          const cs = baseClass(m), ct = baseClass(t.moves[i]), cv = baseClass(v.moves[i]), cc = baseClass(c.moves[i])
          const proven = ev.level === 'proven'
          const prov = !proven && ev.confidence === 'provisional'
          const sel = !proven && (
            ev.confidence !== 'firm' || isSevere(cs) || (policy === 'P2' && cs === 'inaccuracy'))
          const finalV = sel ? cv : cs
          const finalC = sel ? cc : cs
          const fs = isSevere(cs) !== isSevere(ct), fv = isSevere(finalV) !== isSevere(ct), fc = isSevere(finalC) !== isSevere(ct)
          if (fs) r.finalFlips.standard++
          if (fv) r.finalFlips.verified++
          if (fc) r.finalFlips.control++
          if (fv && !fs) r.finalFlips.introducedByVerifier++
          if (fs && !fv) r.finalFlips.fixedByVerifier++
          if (!sel) return
          r.selected++
          if (cs === ct) r.selectedAgree.standard++
          if (cv === ct) r.selectedAgree.verified++
          if (cc === ct) r.selectedAgree.control++
          const cl = baseClass(l24.moves[i])
          r.vsLiteD24.selected++
          if (cs === cl) r.vsLiteD24.standardAgree++
          if (cv === cl) r.vsLiteD24.verifiedAgree++
          if (cc === cl) r.vsLiteD24.controlAgree++
          if (prov) {
            r.provisionalMoves++
            if (cs === ct) r.provisionalAgree.standard++
            if (cv === ct) r.provisionalAgree.verified++
          }
          verFens.add(g.positions[i].fen); verFens.add(g.positions[i + 1].fen)
        })
      }
      for (const fen of verFens) {
        if (isTerminal(fen)) continue
        r.positionsVerified++
        const nFull = fullNodesAt(fen)
        const tm = timings[fen]
        r.nodesVerifier += nFull
        r.estSecondsVerifier += tm ? (tm.ms / 1000) * (nFull / tm.nodes) : 0
        const cn = controlLookup(fen, 24)?.n ?? 0
        r.nodesControl += cn
        r.estSecondsControl += tm ? (tm.ms / 1000) * (cn / tm.nodes) : 0
      }
      r.estSecondsVerifier = Math.round(r.estSecondsVerifier)
      r.estSecondsControl = Math.round(r.estSecondsControl)
      const s = r.selectedAgree
      const gain = r.provisionalMoves
        ? 100 * (r.provisionalAgree.verified - r.provisionalAgree.standard) / r.provisionalMoves : null
      r.g2GainPp = gain === null ? null : Math.round(gain * 10) / 10
      r.g5.g1 = s.verified >= s.standard
      r.g5.g2 = gain !== null && gain >= 15
      r.g5.g3 = r.finalFlips.verified <= 0.6 * r.finalFlips.standard
      r.g5.g4 = s.verified > s.control
      r.g5.all = r.g5.g1 && r.g5.g2 && r.g5.g3 && r.g5.g4
      results.push(r)
    }
  }

  const p1 = results.filter((r) => r.policy === 'P1')
  const chosenP1 = p1.find((r) => r.g5.all) ?? null
  let decision: { dv: number; policy: Policy } | null = null
  let p2Note = 'não avaliada (P1 não cumpriu G5 em nenhuma profundidade)'
  if (chosenP1) {
    decision = { dv: chosenP1.dv, policy: 'P1' }
    const p2 = results.find((r) => r.policy === 'P2' && r.dv === chosenP1.dv)!
    const fewer = chosenP1.finalFlips.verified - p2.finalFlips.verified
    const extra = (p2.nodesVerifier - chosenP1.nodesVerifier) / chosenP1.nodesVerifier
    const ok = fewer >= 1 && p2.g5.all && extra <= 0.25
    p2Note = `P2 vs P1 em d${chosenP1.dv}: trocas finais ${p2.finalFlips.verified} vs ${chosenP1.finalFlips.verified} (a menos: ${fewer}); G5 ${p2.g5.all ? 'ok' : 'falha'}; nós +${(extra * 100).toFixed(1)}%`
    if (ok) decision = { dv: chosenP1.dv, policy: 'P2' }
  }
  const protocolSha = createHash('sha256')
    .update(readFileSync(`${BENCH_DIR}../docs/etapa-3.1-protocolo.md`)).digest('hex')
  return {
    protocolSha256: protocolSha, trainMoves: results[0].movesTotal,
    standardFlips: results[0].finalFlips.standard, results, decision, p2Note,
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = await runTrainSelection()
  if (process.argv.includes('--write')) {
    writeFileSync(`${BENCH_DIR}expected/train-selection.json`, JSON.stringify(out, null, 2) + '\n')
  }
  console.log('protocolo sha256', out.protocolSha256)
  console.log(`lances de treino: ${out.trainMoves}; trocas erro↔não-erro do padrão: ${out.standardFlips}`)
  for (const r of out.results) {
    console.log(`${r.policy} d${r.dv}: sel ${r.selected}/${r.movesTotal}, prov ${r.provisionalMoves}, pos ${r.positionsVerified}/${r.positionsTotal}`,
      `| concord. sel padrão ${r.selectedAgree.standard} verif ${r.selectedAgree.verified} ctrl ${r.selectedAgree.control}`,
      `| prov padrão ${r.provisionalAgree.standard} verif ${r.provisionalAgree.verified} (${r.g2GainPp}pp)`,
      `| trocas finais pad ${r.finalFlips.standard} verif ${r.finalFlips.verified} ctrl ${r.finalFlips.control} (+${r.finalFlips.introducedByVerifier}/-${r.finalFlips.fixedByVerifier})`,
      `| nós ${r.nodesVerifier} ctrl ${r.nodesControl} | ~${r.estSecondsVerifier}s | G5 ${JSON.stringify(r.g5)}`)
  }
  console.log(out.p2Note)
  console.log('DECISÃO:', JSON.stringify(out.decision))
}
