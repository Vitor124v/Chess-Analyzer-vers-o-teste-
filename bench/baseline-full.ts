// Etapa 3.0 — linha de base "padrão x referência independente (Stockfish COMPLETO d24)".
// É o ponto de partida do critério G5: quanto a análise padrão (lite) já concorda com o d24 do completo,
// ANTES de existir o verificador. Tudo calculado pelo código real do app sobre dados reais de motor.
import { loadManifest, loadReference } from './lib/reference.ts'
import {
  VALIDATION_GAMES, analyzeAll, compare, evidenceTable, refLookup, refIterations,
  type Comparison, type EvidenceRow,
} from './measure.ts'

export interface BaselineFull {
  reference: { lite: string; full: string; maxDepth: number; positions: number }
  /** lite d24 x completo d24: o quanto dois motores/redes diferentes já divergem na própria "verdade". */
  liteD24VsFullD24: Comparison
  /** análise padrão (lite, profundidade d) x completo d24 */
  liteVsFullD24: Record<string, Comparison>
  /** regra de classe estável (etapa 2) medida contra o completo d24, por conjunto */
  evidenceVsFullD24: Record<string, { all: EvidenceRow; train: EvidenceRow; validation: EvidenceRow }>
}

export async function computeBaselineFull(): Promise<BaselineFull> {
  const lm = loadManifest('lite'), fm = loadManifest('full')
  const lite = loadReference('lite'), full = loadReference('full')
  const lk = refLookup(lite), fk = refLookup(full)
  const truth = await analyzeAll(fk, fm.maxDepth, fm.engineId, refIterations(full))
  const liteD24 = await analyzeAll(lk, lm.maxDepth, lm.engineId, refIterations(lite))
  const liteVsFullD24: Record<string, Comparison> = {}
  for (const d of [8, 12, 16, 20, 22]) {
    liteVsFullD24[`d${d}`] = compare(await analyzeAll(lk, d, lm.engineId, refIterations(lite)), truth)
  }
  const evidenceVsFullD24: BaselineFull['evidenceVsFullD24'] = {}
  for (const d of [12, 16, 20]) {
    evidenceVsFullD24[`d${d}`] = {
      all: await evidenceTable(d, () => true, 'full'),
      train: await evidenceTable(d, (n) => !VALIDATION_GAMES.includes(n), 'full'),
      validation: await evidenceTable(d, (n) => VALIDATION_GAMES.includes(n), 'full'),
    }
  }
  return {
    reference: { lite: lm.engineId, full: fm.engineId, maxDepth: fm.maxDepth, positions: fm.positions },
    liteD24VsFullD24: compare(liteD24, truth),
    liteVsFullD24,
    evidenceVsFullD24,
  }
}
