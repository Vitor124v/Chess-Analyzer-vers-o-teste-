export { StockfishEngine } from './StockfishEngine.ts'
export type {
  AnalysisResult,
  AnalyzeOptions,
  EngineInfo,
  Iteration,
  EngineOptions,
} from './StockfishEngine.ts'
export { WorkerTransport, defaultEngineUrl } from './transport.ts'
export type { EngineTransport } from './transport.ts'
export { parseBestMove, parseInfoLine, scoreToWhite } from './uci.ts'
export type { BestMove, InfoLine, Score } from './uci.ts'

import { StockfishEngine } from './StockfishEngine.ts'
import { WorkerTransport, defaultEngineUrl } from './transport.ts'

/** Cria um motor rodando em Web Worker (uso normal no navegador/Capacitor). */
export function createStockfishWorkerEngine(
  url: string = defaultEngineUrl(),
): StockfishEngine {
  return new StockfishEngine(new WorkerTransport(url))
}

/**
 * Cria o motor VERIFICADOR (Stockfish completo) em Web Worker. A URL (incluindo o fragmento
 * com o .wasm) é entregue pela camada de download/cache (etapa 3.3); nada é baixado aqui.
 */
export function createVerifierWorkerEngine(workerUrl: string): StockfishEngine {
  return new StockfishEngine(new WorkerTransport(workerUrl))
}
