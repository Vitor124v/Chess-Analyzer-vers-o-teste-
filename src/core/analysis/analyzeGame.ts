import { Chess } from 'chess.js'
import type { StockfishEngine } from '../engine/index.ts'
import type { Color, ParsedGame, ParsedMove } from '../pgn/index.ts'
import { classifyMove } from './classify.ts'
import { detectSacrifice } from './material.ts'
import {
  MOVE_CLASSES,
  type ClassCounts,
  type DrawClaim,
  type GameAnalysis,
  type GameSummary,
  type MoveAnalysis,
  type PositionEval,
} from './types.ts'
import { moveAccuracy, scoreToWinPct } from './winProbability.ts'

export const ENGINE_NAME = 'Stockfish 19 lite (WASM)'
export const DEFAULT_DEPTH = 16
/** Quantas das últimas iterações da busca ficam guardadas em cada posição. */
export const ITERATIONS_KEPT = 8
/** Muda sempre que uma regra de cálculo ou de classificação muda. */
export const RULES_VERSION = 'r2-2026-11'

/** Presets de profundidade oferecidos na interface. */
export const DEPTH_PRESETS = [
  { id: "fast", label: "Rápida", depth: 12 },
  { id: "standard", label: "Padrão", depth: 16 },
  { id: "deep", label: "Profunda", depth: 18 },
] as const

export class AnalysisCancelledError extends Error {
  constructor() {
    super('Análise cancelada.')
    this.name = 'AnalysisCancelledError'
  }
}

/**
 * Posições em que, pelas regras, um empate PODIA ser reivindicado, a partir do histórico
 * dos FENs: terceira ocorrência da mesma posição (mesmas peças, vez, roques e en passant)
 * ou 100 meio-lances sem captura nem lance de peão. Isto só diz que a reivindicação era
 * possível; não prova que alguém a fez nem que a partida terminou assim.
 */
export function findDrawClaims(fens: string[]): (DrawClaim | undefined)[] {
  const seen = new Map<string, number>()
  return fens.map((fen) => {
    const [placement, side, castling, ep, halfmove] = fen.split(' ')
    const key = `${placement} ${side} ${castling} ${ep}`
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    if (count >= 3) return 'threefold'
    if (Number(halfmove) >= 100) return 'fifty-move'
    return undefined
  })
}

export interface AnalyzeGameOptions {
  depth?: number
  /** Chamado após cada posição avaliada. */
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

function emptyCounts(): ClassCounts {
  return Object.fromEntries(MOVE_CLASSES.map((c) => [c, 0])) as ClassCounts
}

function uciToSan(fen: string, uci: string): string | null {
  try {
    const chess = new Chess(fen)
    const promotion = uci.length > 4 ? uci[4] : undefined
    return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion }).san
  } catch {
    return null
  }
}

/** Avalia uma posição: fim de partida pelo chess.js, o resto pelo Stockfish. */
export async function evaluatePosition(
  engine: StockfishEngine,
  fen: string,
  depth: number,
  signal?: AbortSignal,
): Promise<PositionEval> {
  const chess = new Chess(fen)
  const whiteToMove = chess.turn() === 'w'

  if (chess.isCheckmate()) {
    // Quem tem a vez foi mateado.
    return {
      fen, whiteWinPct: whiteToMove ? 0 : 100, depth: 0,
      bestMove: null, pv: [], terminal: 'checkmate',
    }
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial()) {
    return { fen, whiteWinPct: 50, depth: 0, bestMove: null, pv: [], terminal: 'draw' }
  }

  const result = await engine.analyze(fen, { depth, multiPv: 1, signal })
  if (!result.completed) throw new AnalysisCancelledError()
  const line = result.lines[0]
  if (!line) {
    // Sem linha de análise não há avaliação: falhar é melhor que inventar um valor.
    throw new Error(`O Stockfish não devolveu avaliação para a posição: ${fen}`)
  }

  const sideWinPct = scoreToWinPct(line.score)
  const sign = whiteToMove ? 1 : -1
  return {
    fen,
    score: { type: line.score.type, value: line.score.value * sign },
    whiteWinPct: whiteToMove ? sideWinPct : 100 - sideWinPct,
    depth: line.depth,
    nodes: line.nodes,
    iterations: result.iterations.slice(-ITERATIONS_KEPT).map((it) => {
      const side = scoreToWinPct(it.score)
      return {
        depth: it.depth,
        whiteWinPct: whiteToMove ? side : 100 - side,
        bestMove: it.bestMove,
      }
    }),
    bestMove: result.bestMove ?? line.pv[0] ?? null,
    pv: line.pv,
  }
}

const moverWinPct = (p: PositionEval, color: Color) =>
  color === 'w' ? p.whiteWinPct : 100 - p.whiteWinPct

/**
 * Pontua um lance a partir das avaliações de ANTES e DEPOIS. É a única regra de pontuação:
 * a análise padrão e o verificador (etapa 3) usam esta mesma função, só com motores diferentes.
 */
export function scoreMove(
  m: Pick<ParsedMove, 'ply' | 'color' | 'san' | 'uci' | 'fenBefore'>,
  before: PositionEval,
  after: PositionEval,
): MoveAnalysis {
  const winBefore = moverWinPct(before, m.color)
  const winAfter = moverWinPct(after, m.color)
  const playedBest = before.bestMove === m.uci
  // Se o lance jogado é o primeiro lance do motor, a posição "antes" e a
  // "depois" medem o mesmo lance em duas buscas independentes; qualquer
  // diferença entre elas é ruído de busca, não perda real. Nesse caso a
  // perda é zero por definição (o motor não tem lance melhor a mostrar).
  const winPctLoss = playedBest ? 0 : Math.max(0, winBefore - winAfter)
  const sacrifice = detectSacrifice(m.fenBefore, m.uci, after.pv, m.color)

  return {
    ply: m.ply,
    color: m.color,
    san: m.san,
    uci: m.uci,
    classification: classifyMove({
      winPctLoss, playedBest, sacrifice, moverWinPctAfter: winAfter,
    }),
    winPctLoss,
    accuracy: moveAccuracy(winPctLoss),
    bestMoveUci: playedBest ? null : before.bestMove,
    bestMoveSan:
      playedBest || !before.bestMove ? null : uciToSan(m.fenBefore, before.bestMove),
    playedBest,
    moverWinPctBefore: winBefore,
    moverWinPctAfter: winAfter,
    sacrifice,
  }
}

/** Analisa a partida inteira com o Stockfish e classifica cada lance. */
export async function analyzeGame(
  game: ParsedGame,
  engine: StockfishEngine,
  options: AnalyzeGameOptions = {},
): Promise<GameAnalysis> {
  const depth = options.depth ?? DEFAULT_DEPTH
  const fens = [game.startFen, ...game.moves.map((m) => m.fenAfter)]

  // O empate reivindicável é só um fato registrado: não altera a nota do motor e não
  // conclui como a partida terminou (um PGN empatado numa posição assim pode ter sido
  // acordo, e não reivindicação).
  const claims = findDrawClaims(fens)
  const positions: PositionEval[] = []
  for (let i = 0; i < fens.length; i++) {
    if (options.signal?.aborted) throw new AnalysisCancelledError()
    const pos = await evaluatePosition(engine, fens[i], depth, options.signal)
    if (claims[i]) pos.drawClaim = claims[i]
    positions.push(pos)
    options.onProgress?.(i + 1, fens.length)
  }

  const moves: MoveAnalysis[] = game.moves.map((m, i) => scoreMove(m, positions[i], positions[i + 1]))

  const info = engine.info()
  return {
    version: 1,
    engine: ENGINE_NAME,
    depth,
    provenance: {
      engineId: info.id,
      hashMb: info.hashMb,
      threads: info.threads,
      hashReset: info.hashReset,
      depth,
      rulesVersion: RULES_VERSION,
    },
    positions,
    moves,
    summary: summarize(moves),
  }
}

export function summarize(moves: MoveAnalysis[]): GameSummary {
  const counts: Record<Color, ClassCounts> = { w: emptyCounts(), b: emptyCounts() }
  const sum: Record<Color, number> = { w: 0, b: 0 }
  const n: Record<Color, number> = { w: 0, b: 0 }
  for (const m of moves) {
    counts[m.color][m.classification]++
    sum[m.color] += m.accuracy
    n[m.color]++
  }
  const avg = (c: Color) => (n[c] ? sum[c] / n[c] : 0)
  return { accuracy: { w: avg('w'), b: avg('b') }, counts }
}
