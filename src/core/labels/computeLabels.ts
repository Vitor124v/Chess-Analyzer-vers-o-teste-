import type { GameAnalysis } from '../analysis/types.ts'
import { fullAnalysisIdentity } from './identity.ts'
import { DEFAULT_DETECTORS, LabelRegistryError, createRegistry } from './registry.ts'
import { LABELS_SCHEMA_VERSION, type GameLabels, type LabelDetector, type MoveLabel } from './types.ts'

export class LabelOutputError extends Error {}

function check(d: LabelDetector, l: MoveLabel, plies: number): void {
  if (l.id !== d.id) throw new LabelOutputError(`"${d.id}" devolveu rótulo com id "${l.id}"`)
  if (l.origin !== d.origin) throw new LabelOutputError(`"${d.id}" devolveu origem "${l.origin}" (declarada: "${d.origin}")`)
  if (!Number.isInteger(l.ply) || l.ply < 1 || l.ply > plies) throw new LabelOutputError(`"${d.id}" devolveu ply fora da partida: ${l.ply}`)
}

/**
 * Calcula os rótulos adicionais de uma análise. Função pura: não altera `analysis`, não usa motor, rede nem relógio.
 * Com o registro oficial (vazio na 4.1) o resultado tem `labels: []`.
 */
export function computeLabels(analysis: Readonly<GameAnalysis>, detectors: readonly LabelDetector[] = DEFAULT_DETECTORS): GameLabels {
  if (detectors !== DEFAULT_DETECTORS) createRegistry(detectors) // valida registros fornecidos de fora
  const out: MoveLabel[] = []
  const seen = new Set<string>()
  for (const d of detectors) {
    for (const l of d.detect(analysis)) {
      check(d, l, analysis.moves.length)
      const key = `${l.ply}|${l.id}`
      if (seen.has(key)) throw new LabelOutputError(`rótulo duplicado: ${key}`)
      seen.add(key)
      out.push({ ...l })
    }
  }
  out.sort((a, b) => a.ply - b.ply || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return {
    schemaVersion: LABELS_SCHEMA_VERSION,
    detectors: detectors.map((d) => ({ id: d.id, version: d.version, origin: d.origin })),
    analysisIdentity: fullAnalysisIdentity(analysis),
    labels: out,
  }
}

/** Confere se os rótulos pertencem a esta análise (a análise INTEIRA, campo a campo: qualquer alteração invalida); evita misturar rótulos de outra. */
export function labelsMatch(analysis: Readonly<GameAnalysis>, labels: GameLabels): boolean {
  return labels.schemaVersion === LABELS_SCHEMA_VERSION && labels.analysisIdentity === fullAnalysisIdentity(analysis)
}

export { LabelRegistryError }
