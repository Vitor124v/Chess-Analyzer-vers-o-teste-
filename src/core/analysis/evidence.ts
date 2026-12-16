import type { Color } from '../pgn/index.ts'
import { classesByDepth, type DepthClass } from './stability.ts'
import type { GameAnalysis, MoveAnalysis, PositionEval } from './types.ts'

/**
 * Nível de evidência de um resultado mostrado ao usuário:
 *  - proven:     decorre das regras do jogo (ex.: o lance deu xeque-mate);
 *  - calculated: valor do motor, válido para os parâmetros registrados na análise;
 *  - heuristic:  interpretação do app sobre valores calculados (ex.: "Brilhante").
 */
export type EvidenceLevel = 'proven' | 'calculated' | 'heuristic'

/**
 * Confiança na classe de um lance calculado:
 *  - firm:        a classe foi a mesma nas últimas STABILITY_WINDOW profundidades da busca;
 *  - provisional: a classe mudou entre essas profundidades (uma busca mais funda pode alterá-la);
 *  - unknown:     não há iterações suficientes (análise antiga ou busca curta).
 * "Firme" NÃO significa certa: significa estável na busca feita (taxas medidas em docs/etapa-2.md).
 */
export type Confidence = 'firm' | 'provisional' | 'unknown'

/** Número de profundidades finais da busca que precisam concordar para a classe ser "firme". */
export const STABILITY_WINDOW = 4

export interface MoveEvidence {
  level: EvidenceLevel
  confidence: Confidence
  /** Classe (sem "Brilhante") em cada uma das últimas profundidades comparadas, da mais rasa à final. */
  byDepth: DepthClass[]
}

export function moveEvidence(
  move: Pick<MoveAnalysis, 'color' | 'uci' | 'classification'>,
  before: PositionEval,
  after: PositionEval,
): MoveEvidence {
  // Deu xeque-mate: provado pelas regras; não há lance melhor que isso.
  if (after.terminal === 'checkmate') {
    return { level: 'proven', confidence: 'firm', byDepth: [] }
  }
  const byDepth = classesByDepth(before, after, move.color as Color, move.uci, STABILITY_WINDOW)
  const level: EvidenceLevel = move.classification === 'brilliant' ? 'heuristic' : 'calculated'
  if (byDepth.length < STABILITY_WINDOW) return { level, confidence: 'unknown', byDepth }
  const firm = byDepth.every((d) => d.cls === byDepth[0].cls)
  return { level, confidence: firm ? 'firm' : 'provisional', byDepth }
}

export interface EvidenceCounts {
  proven: number
  firm: number
  provisional: number
  unknown: number
}

/** Quantos lances de cada jogador estão em cada nível de confiança (provados contam à parte). */
export function evidenceCounts(analysis: GameAnalysis): Record<Color, EvidenceCounts> {
  const out: Record<Color, EvidenceCounts> = {
    w: { proven: 0, firm: 0, provisional: 0, unknown: 0 },
    b: { proven: 0, firm: 0, provisional: 0, unknown: 0 },
  }
  analysis.moves.forEach((m, i) => {
    const ev = moveEvidence(m, analysis.positions[i], analysis.positions[i + 1])
    if (ev.level === 'proven') out[m.color].proven++
    else out[m.color][ev.confidence]++
  })
  return out
}
