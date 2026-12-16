/**
 * Canal de texto UCI com o motor. Abstrai o Web Worker para que o cliente
 * possa ser testado em Node (ver tests/) e trocado por outra implementação
 * (ex.: plugin nativo no Android) sem mexer na lógica de análise.
 */
export interface EngineTransport {
  /** Envia um comando UCI (uma linha, sem \n). */
  send(command: string): void
  /** Registra o receptor de linhas de saída do motor. */
  onLine(listener: (line: string) => void): void
  /** Registra o receptor de falhas fatais (worker caiu, wasm não carregou). */
  onError(listener: (error: Error) => void): void
  terminate(): void
}

/**
 * Transporte via Web Worker. O próprio arquivo do Stockfish é o worker:
 * ele recebe comandos UCI por postMessage e responde com linhas de texto.
 */
export class WorkerTransport implements EngineTransport {
  private readonly worker: Worker

  constructor(scriptUrl: string) {
    this.worker = new Worker(scriptUrl)
  }

  send(command: string): void {
    this.worker.postMessage(command)
  }

  onLine(listener: (line: string) => void): void {
    this.worker.onmessage = (ev: MessageEvent<unknown>) => {
      if (typeof ev.data === 'string') listener(ev.data)
    }
  }

  onError(listener: (error: Error) => void): void {
    this.worker.onerror = (ev: ErrorEvent) => {
      listener(new Error(ev.message || 'Falha ao carregar o Stockfish.'))
    }
  }

  terminate(): void {
    this.worker.terminate()
  }
}

/** URL do motor servido em public/ (respeita o `base` do Vite/Capacitor). */
export function defaultEngineUrl(): string {
  return `${import.meta.env.BASE_URL}stockfish-19-lite-single.js`
}
