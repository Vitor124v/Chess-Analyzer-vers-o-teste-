import { StockfishEngine } from '../../src/core/engine/index.ts'
import type { GameAnalysis } from '../../src/core/analysis/index.ts'
import { analyzeGame } from '../../src/core/analysis/index.ts'
import { loadGames, loadManifest, loadReference } from '../../bench/lib/reference.ts'
import { ReplayTransport, type Lookup } from '../../bench/lib/replay.ts'
import { refIterations, refLookup } from '../../bench/measure.ts'

export const liteRef = loadReference('lite')
export const fullRef = loadReference('full')
export const liteId = loadManifest('lite').engineId
export const fullId = loadManifest('full').engineId

/** Análise PADRÃO (lite d16) de cada partida, pelo código real do app sobre dados reais gravados. */
export async function standardAnalyses(): Promise<Map<string, GameAnalysis>> {
  const out = new Map<string, GameAnalysis>()
  for (const { name, game } of loadGames()) {
    const engine = new StockfishEngine(new ReplayTransport(refLookup(liteRef), liteId, refIterations(liteRef)))
    out.set(name, await analyzeGame(game, engine, { depth: 16 }))
    engine.terminate()
  }
  return out
}

/** Motor "verificador" de reprodução: entrega as iterações reais gravadas do Stockfish completo. */
export function replayVerifier(lookup: Lookup = refLookup(fullRef)): StockfishEngine {
  return new StockfishEngine(new ReplayTransport(lookup, fullId, refIterations(fullRef)))
}

export function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}
