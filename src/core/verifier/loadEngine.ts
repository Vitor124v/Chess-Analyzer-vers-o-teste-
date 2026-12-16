import { StockfishEngine } from '../engine/StockfishEngine.ts'
import { WorkerTransport } from '../engine/transport.ts'
import type { VerifierInstaller } from './installer.ts'
import { VerifierError } from './types.ts'

export interface LoadedVerifier {
  engine: StockfishEngine
  engineId: string
  /** Encerra o motor e libera os endereços temporários. */
  dispose: () => void
}

/**
 * Carrega o verificador a partir do armazenamento (sem rede). Antes de usar, confere tamanho e SHA-256
 * (a menos que `verifyHash: false`); se não conferir, a instalação é apagada e nada é carregado.
 * O .wasm vai para o Worker por um endereço blob: no fragmento da URL do script (é assim que o
 * Stockfish localiza o .wasm).
 */
export async function loadVerifierEngine(
  installer: VerifierInstaller,
  opts: {
    verifyHash?: boolean; onVerifyProgress?: (done: number, total: number) => void; signal?: AbortSignal
    /** Só para teste (Node não tem Worker): cria o motor a partir do endereço do Worker. */
    createEngine?: (workerUrl: string) => StockfishEngine
  } = {},
): Promise<LoadedVerifier> {
  // Tudo sob a leitura protegida: escolha da instalação, conferência, cópia para Blob e início do motor.
  // Remoção/atualização (nesta ou em outra aba) são recusadas (`busy`) até terminar; nada reabre cache por nome.
  return installer.withRead(async (s) => {
    if (opts.verifyHash !== false) await s.verify({ onProgress: opts.onVerifyProgress, signal: opts.signal })
    const { meta } = s
    const blobOf = async (name: string, type: string) => new Blob([await (await s.file(name)).blob()], { type })
    const urls: string[] = []
    const dispose = () => { for (const u of urls) URL.revokeObjectURL(u) }
    let engine: StockfishEngine
    try {
      urls.push(URL.createObjectURL(await blobOf('stockfish-19-single.js', 'text/javascript')))
      urls.push(URL.createObjectURL(await blobOf('stockfish-19-single.wasm', 'application/wasm')))
      engine = (opts.createEngine ?? ((u) => new StockfishEngine(new WorkerTransport(u))))(`${urls[0]}#${encodeURIComponent(urls[1])}`)
    } catch (e) { dispose(); throw e }
    try {
      await engine.init()
    } catch (e) {
      engine.terminate(); dispose()
      throw new VerifierError('corrupt', `O motor não iniciou: ${e instanceof Error ? e.message : String(e)}`)
    }
    const id = engine.info().id
    if (id !== meta.manifest.engineId) {
      engine.terminate(); dispose()
      throw new VerifierError('engine-mismatch', `O motor se identificou como "${id}", esperado "${meta.manifest.engineId}".`)
    }
    return { engine, engineId: id, dispose: () => { engine.terminate(); dispose() } }
  }, { incompleteIsCorrupt: true })
}
