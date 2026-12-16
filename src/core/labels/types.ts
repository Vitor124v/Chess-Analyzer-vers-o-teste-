import type { GameAnalysis } from '../analysis/types.ts'

/**
 * Etapa 4.1 — esquema dos rótulos adicionais. Camada ADITIVA: nada aqui altera `GameAnalysis`, a classificação
 * padrão (limites 2/5/10/20), o verificador ou a precisão média. Os rótulos ficam num registro SEPARADO (`GameLabels`).
 */
export const LABELS_SCHEMA_VERSION = 2 as const

/**
 * Como o rótulo foi obtido (mesma honestidade da análise):
 * - 'proven'     : decorre das regras do xadrez (ex.: mate);
 * - 'calculated' : decorre de números do motor, por regra declarada;
 * - 'heuristic'  : regra do projeto sem gabarito objetivo — nunca apresentar como certeza;
 * - 'table'      : consulta a uma tabela externa com origem e licença registradas (ex.: livro de aberturas).
 */
export const LABEL_ORIGINS = ['proven', 'calculated', 'heuristic', 'table'] as const
export type LabelOrigin = (typeof LABEL_ORIGINS)[number]

/** Identificador estável do rótulo/detector: minúsculas, dígitos e hífens (ex.: "missed-chance"). */
export const LABEL_ID_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

export interface MoveLabel {
  /** Mesmo id do detector que o produziu. */
  id: string
  /** Lance ao qual se refere (1 = primeiro lance, igual a `MoveAnalysis.ply`). */
  ply: number
  origin: LabelOrigin
  /** Texto curto opcional, sem afirmar mais do que a origem prova. */
  note?: string
}

export interface LabelDetector {
  id: string
  /** Versão da regra do detector; muda quando o resultado pode mudar. */
  version: string
  origin: LabelOrigin
  description: string
  /** Função PURA: mesma análise → mesmos rótulos; não pode alterar `analysis`, usar motor, rede ou relógio. */
  detect(analysis: Readonly<GameAnalysis>): MoveLabel[]
}

export interface GameLabels {
  schemaVersion: typeof LABELS_SCHEMA_VERSION
  /** Detectores usados (id e versão), na ordem do registro. Vazio enquanto nenhum detector existir. */
  detectors: { id: string; version: string; origin: LabelOrigin }[]
  /** Identidade COMPLETA da análise (todos os campos, ver `fullAnalysisIdentity`) sobre a qual os rótulos foram calculados. */
  analysisIdentity: string
  /** Ordenados por (ply, id), sem duplicatas. */
  labels: MoveLabel[]
}
