import type { Confidence } from '../analysis/evidence.ts'
import type { MoveAnalysis, MoveClass, PositionEval } from '../analysis/types.ts'

/** Política de seleção. P2 = P1 + imprecisões (decidida no treino e validada: docs/etapa-3.1*.md). */
export type SelectionPolicy = 'P1' | 'P2'

/**
 * Por que o lance foi escolhido para verificação (ordem de prioridade):
 *  1 severe-unstable: erro/capivarada com classe provisória ou desconhecida;
 *  2 severe-stable:   erro/capivarada com classe estável;
 *  3 unstable:        demais lances com classe provisória ou desconhecida;
 *  4 inaccuracy:      imprecisão estável (só na P2).
 */
export type SelectionReason = 'severe-unstable' | 'severe-stable' | 'unstable' | 'inaccuracy'

export interface SelectedMove {
  /** Índice do lance em `analysis.moves` (0 = primeiro lance). */
  index: number
  ply: number
  reason: SelectionReason
  priority: 1 | 2 | 3 | 4
}

/** Origem do verificador: permite saber exatamente como cada valor verificado foi obtido. */
export interface VerifierProvenance {
  engineId: string | null
  hashMb: number
  threads: number
  hashReset: 'per-position' | 'none'
  /** Profundidade pedida ao verificador em cada posição (Dv). */
  depth: number
  policy: SelectionPolicy
  /** Versão das regras de pontuação (a mesma da análise padrão) e do verificador. */
  rulesVersion: string
  verifierVersion: string
}

export interface VerifiedMove extends MoveAnalysis {
  index: number
  reason: SelectionReason
  /** Classe verificada sem o "Brilhante" (cálculo do verificador). */
  baseClassification: MoveClass
  /** Classe e classe-base da análise padrão, para comparar lado a lado. */
  standardClassification: MoveClass
  standardBaseClassification: MoveClass
  /** Estabilidade da classe verificada ao longo das últimas profundidades da busca do verificador. */
  confidence: Confidence
  /** A classe verificada (com Brilhante) difere da padrão. */
  diverges: boolean
  /** Troca entre erro/capivarada e não-erro (pela classe-base). */
  severeChange: 'none' | 'to-severe' | 'from-severe'
}

export interface PositionCost {
  nodes: number
  ms: number
}

export interface VerificationCost {
  /** Posições pesquisadas pelo motor (terminais, sem busca, não contam). */
  positions: number
  nodes: number
  ms: number
  /**
   * Maior consumo de memória amostrado durante a verificação, em bytes; null quando o ambiente
   * não oferece medição. `memorySource` diz de onde veio (ex.: "node:rss") e o que significa.
   */
  peakMemoryBytes: number | null
  memorySource: string | null
  perPosition: Record<string, PositionCost>
}

export type VerificationStatus = 'complete' | 'cancelled' | 'failed'

/** Registro SEPARADO da análise padrão: `GameAnalysis.moves`/`positions` nunca são alterados. */
export interface GameVerification {
  version: 1
  status: VerificationStatus
  /** Mensagem da falha, quando status = 'failed'. */
  error?: string
  /**
   * Identidade (SHA-256) da partida analisada (FENs e lances) e da análise padrão usada. A retomada só
   * reaproveita resultados quando as duas coincidem com as da análise atual.
   */
  gameId: string
  standardId: string
  provenance: VerifierProvenance
  /** Todos os lances escolhidos, em ordem de prioridade (inclui os ainda não verificados). */
  selection: SelectedMove[]
  /** Avaliações do verificador, por FEN (uma por posição única). */
  positions: Record<string, PositionEval>
  /** Só lances com as DUAS posições avaliadas: resultado parcial nunca é apresentado como completo. */
  moves: VerifiedMove[]
  cost: VerificationCost
  finishedAt: number
}
