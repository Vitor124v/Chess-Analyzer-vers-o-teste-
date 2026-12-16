import type { Score } from '../engine/index.ts'
import type { Color } from '../pgn/index.ts'
import type { GameVerification } from '../verification/types.ts'

export type MoveClass =
  | 'brilliant'
  | 'excellent'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'

export const MOVE_CLASSES: readonly MoveClass[] = [
  'brilliant',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
]

export type TerminalKind = 'checkmate' | 'draw'

/** Empate que pode ser reivindicado pelas regras (repetição ou 50 lances). */
export type DrawClaim = 'threefold' | 'fifty-move'

/** Uma iteração da busca do motor numa posição, guardada para medir estabilidade. */
export interface PositionIteration {
  depth: number
  /** Chance de vitória das brancas nessa iteração, 0–100. */
  whiteWinPct: number
  /** Melhor lance (UCI) dessa iteração. */
  bestMove: string | null
}

/** Avaliação de uma posição, vinda do Stockfish (ou fim de partida detectado pelo chess.js). */
export interface PositionEval {
  fen: string
  /** Pontuação do motor, perspectiva das brancas. Ausente em posições terminais. */
  score?: Score
  /** Chance de vitória das brancas, 0–100 (cpToWinPct, fórmula publicada pelo Lichess; mate = 0 ou 100). */
  whiteWinPct: number
  /** Profundidade alcançada pelo motor (0 em posições terminais). */
  depth: number
  /** Nós pesquisados pelo motor nessa posição (ausente em posições terminais). */
  nodes?: number
  /**
   * Últimas iterações da busca (de baixo para cima). Ausente em posições terminais e em
   * análises salvas antes da etapa 2.
   */
  iterations?: PositionIteration[]
  /** Melhor lance do motor em UCI (null se não há lance legal). */
  bestMove: string | null
  /** Variante principal do motor em UCI. */
  pv: string[]
  terminal?: TerminalKind
  /**
   * Fato das regras, calculado do histórico dos lances (não vem do motor): nesta posição um
   * empate PODIA ser reivindicado. Não prova que foi reivindicado nem como a partida
   * terminou. A nota do motor não considera o histórico da partida e não é alterada.
   */
  drawClaim?: DrawClaim
}

export interface MoveAnalysis {
  ply: number
  color: Color
  san: string
  uci: string
  classification: MoveClass
  /** Perda de chance de vitória do jogador que moveu, em pontos percentuais (≥ 0). */
  winPctLoss: number
  /** Precisão do lance, 0–100. */
  accuracy: number
  /** Melhor lance do motor na posição, em UCI e SAN (null se o jogado já é o melhor). */
  bestMoveUci: string | null
  bestMoveSan: string | null
  playedBest: boolean
  /** Perspectiva do jogador que moveu. */
  moverWinPctBefore: number
  moverWinPctAfter: number
  /** Verdadeiro se a variante do motor mostra o jogador perdendo ≥ 3 pontos de material. */
  sacrifice: boolean
}

export type ClassCounts = Record<MoveClass, number>

export interface GameSummary {
  accuracy: Record<Color, number>
  counts: Record<Color, ClassCounts>
}

/**
 * Origem de uma análise: com isto dá para saber exatamente como cada número foi
 * obtido e reproduzi-lo. Ausente em análises salvas antes de existir este registro.
 */
export interface AnalysisProvenance {
  /** Linha "id name" declarada pelo motor (null se o motor não a enviou). */
  engineId: string | null
  hashMb: number
  threads: number
  /** 'per-position' = memória limpa antes de cada posição (reprodutível). */
  hashReset: 'per-position' | 'none'
  /** Profundidade pedida ao motor para cada posição. */
  depth: number
  /** Versão das regras de classificação e de cálculo (ver RULES_VERSION). */
  rulesVersion: string
}

export interface GameAnalysis {
  /** Versão do formato salvo; muda quando a análise deixa de ser compatível. */
  version: 1
  engine: string
  depth: number
  /** Como a análise foi obtida (motor, memória, profundidade, regras). */
  provenance?: AnalysisProvenance
  /** positions[i] = posição antes do lance i+1; a última é a posição final. */
  positions: PositionEval[]
  moves: MoveAnalysis[]
  summary: GameSummary
  /**
   * Verificação opcional com um motor mais forte (etapa 3). Registro SEPARADO: `positions`,
   * `moves` e `summary` acima são sempre a análise padrão, nunca sobrescritos.
   */
  verification?: GameVerification
}
