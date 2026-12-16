import { Chess } from 'chess.js'
import { baseClass, isSevereClass } from '../analysis/baseClass.ts'
import { AnalysisCancelledError, RULES_VERSION, evaluatePosition, scoreMove } from '../analysis/analyzeGame.ts'
import { moveEvidence } from '../analysis/evidence.ts'
import type { GameAnalysis, PositionEval } from '../analysis/types.ts'
import type { StockfishEngine } from '../engine/index.ts'
import { gameIdentity, standardIdentity } from './hash.ts'
import { positionsNeeded, selectMoves } from './selection.ts'
import type {
  GameVerification, PositionCost, SelectionPolicy, VerifiedMove, VerifierProvenance,
} from './types.ts'

/** Configuração decidida no treino e confirmada na validação (docs/etapa-3.1*.md). */
export const VERIFIER_DEPTH = 22
export const VERIFIER_POLICY: SelectionPolicy = 'P2'
/** Muda quando a lógica do verificador muda. */
export const VERIFIER_VERSION = 'v1-2026-11'

export class VerifierSameEngineError extends Error {
  constructor(id: string) {
    super(`O verificador precisa ser um motor diferente da análise padrão (ambos: "${id}").`)
    this.name = 'VerifierSameEngineError'
  }
}

export interface VerifyProgress {
  positionsDone: number
  positionsTotal: number
  movesVerified: number
  movesSelected: number
}

export interface VerifyOptions {
  depth?: number
  policy?: SelectionPolicy
  signal?: AbortSignal
  onProgress?: (p: VerifyProgress) => void
  /** Retoma uma verificação cancelada/falha da MESMA configuração, sem refazer o que já está pronto. */
  previous?: GameVerification
  /** Relógios e amostragem de memória injetáveis (testes; no navegador/Android, o que o ambiente oferecer). */
  clock?: () => number
  now?: () => number
  memorySampler?: () => number | null
  memorySource?: string
}

const sameConfig = (a: VerifierProvenance, b: VerifierProvenance) =>
  a.engineId === b.engineId && a.depth === b.depth && a.policy === b.policy &&
  a.rulesVersion === b.rulesVersion && a.verifierVersion === b.verifierVersion &&
  a.hashMb === b.hashMb && a.hashReset === b.hashReset

const isTerminalFen = (fen: string) => {
  const c = new Chess(fen)
  return c.isCheckmate() || c.isStalemate() || c.isInsufficientMaterial()
}

/**
 * Reanalisa os lances duvidosos com um motor mais forte. NUNCA altera `analysis`: devolve um
 * registro novo (`GameVerification`). Cancelar ou falhar devolve o que já ficou pronto, marcado
 * como parcial; uma posição interrompida é descartada, nunca usada pela metade.
 */
export async function verifyGame(
  analysis: GameAnalysis,
  engine: StockfishEngine,
  options: VerifyOptions = {},
): Promise<GameVerification> {
  const depth = options.depth ?? VERIFIER_DEPTH
  const policy = options.policy ?? VERIFIER_POLICY
  const clock = options.clock ?? (() => performance.now())
  const now = options.now ?? (() => Date.now())

  await engine.init()
  const info = engine.info()
  if (info.id && analysis.provenance?.engineId && info.id === analysis.provenance.engineId) {
    throw new VerifierSameEngineError(info.id)
  }
  const provenance: VerifierProvenance = {
    engineId: info.id, hashMb: info.hashMb, threads: info.threads, hashReset: info.hashReset,
    depth, policy, rulesVersion: RULES_VERSION, verifierVersion: VERIFIER_VERSION,
  }

  const selection = selectMoves(analysis, policy)
  const needed = positionsNeeded(analysis, selection)

  // Retomada: só reaproveita resultados da MESMA configuração, da MESMA partida e da MESMA análise padrão.
  const gameId = gameIdentity(analysis), standardId = standardIdentity(analysis)
  const p0 = options.previous
  const prev = p0 && p0.gameId === gameId && p0.standardId === standardId &&
    sameConfig(p0.provenance, provenance) ? p0 : null
  const positions: Record<string, PositionEval> = { ...(prev?.positions ?? {}) }
  const perPosition: Record<string, PositionCost> = { ...(prev?.cost.perPosition ?? {}) }
  // Defesa extra: só entram lances que batem com o lance da análise atual e cujas duas posições existem.
  const moves: VerifiedMove[] = (prev?.moves ?? []).filter((m) => {
    const std = analysis.moves[m.index]
    return !!std && std.ply === m.ply && std.uci === m.uci &&
      !!positions[analysis.positions[m.index].fen] && !!positions[analysis.positions[m.index + 1].fen]
  })
  const doneIdx = new Set(moves.map((m) => m.index))
  let peak = prev?.cost.peakMemoryBytes ?? null
  let carriedMs = prev?.cost.ms ?? 0
  let ms = 0
  let status: GameVerification['status'] = 'complete'
  let error: string | undefined
  const sample = () => {
    const v = options.memorySampler?.() ?? null
    if (v !== null && (peak === null || v > peak)) peak = v
  }
  const progress = () =>
    options.onProgress?.({
      positionsDone: needed.filter((f) => positions[f]).length,
      positionsTotal: needed.length,
      movesVerified: moves.length,
      movesSelected: selection.length,
    })
  progress()

  try {
    for (const sel of selection) {
      if (doneIdx.has(sel.index)) continue
      const before = analysis.positions[sel.index]
      const after = analysis.positions[sel.index + 1]
      for (const fen of [before.fen, after.fen]) {
        if (positions[fen]) continue
        if (options.signal?.aborted) throw new AnalysisCancelledError()
        const t0 = clock()
        const ev = await evaluatePosition(engine, fen, depth, options.signal)
        const dt = clock() - t0
        positions[fen] = ev
        if (!isTerminalFen(fen)) {
          ms += dt
          perPosition[fen] = { nodes: ev.nodes ?? 0, ms: Math.round(dt) }
        }
        sample()
        progress()
      }
      const std = analysis.moves[sel.index]
      const vb = positions[before.fen], va = positions[after.fen]
      const scored = scoreMove(
        { ply: std.ply, color: std.color, san: std.san, uci: std.uci, fenBefore: before.fen }, vb, va,
      )
      const ev = moveEvidence(scored, vb, va)
      const vBase = baseClass(scored), sBase = baseClass(std)
      moves.push({
        ...scored,
        index: sel.index,
        reason: sel.reason,
        baseClassification: vBase,
        standardClassification: std.classification,
        standardBaseClassification: sBase,
        confidence: ev.confidence,
        diverges: scored.classification !== std.classification,
        severeChange: isSevereClass(vBase) === isSevereClass(sBase)
          ? 'none' : isSevereClass(vBase) ? 'to-severe' : 'from-severe',
      })
      doneIdx.add(sel.index)
      progress()
    }
  } catch (e) {
    if (e instanceof AnalysisCancelledError) status = 'cancelled'
    else { status = 'failed'; error = e instanceof Error ? e.message : String(e) }
  }

  const searched = Object.values(perPosition)
  return {
    version: 1,
    status,
    gameId,
    standardId,
    ...(error ? { error } : {}),
    provenance,
    selection,
    positions,
    moves,
    cost: {
      positions: searched.length,
      nodes: searched.reduce((s, p) => s + p.nodes, 0),
      ms: Math.round(carriedMs + ms),
      peakMemoryBytes: peak,
      memorySource: peak === null ? null : (options.memorySource ?? null),
      perPosition,
    },
    finishedAt: now(),
  }
}

/** Anexa o registro à análise sem tocar em `moves`/`positions` (mesmas referências). */
export function attachVerification(analysis: GameAnalysis, verification: GameVerification): GameAnalysis {
  return { ...analysis, verification }
}
