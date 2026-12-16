import {
  parseBestMove,
  parseInfoLine,
  type InfoLine,
  type Score,
} from './uci.ts'
import type { EngineTransport } from './transport.ts'

export interface AnalyzeOptions {
  /** Profundidade alvo. Padrão: 16 (se movetimeMs também não for dado). */
  depth?: number
  /** Tempo máximo em ms. Se dado junto com depth, vale o que terminar primeiro. */
  movetimeMs?: number
  /** Quantidade de variantes (MultiPV). Padrão: 1. */
  multiPv?: number
  /** Permite cancelar a análise; o resultado volta com completed = false. */
  signal?: AbortSignal
}

/** Resultado de uma iteração completa da busca (variante principal). */
export interface Iteration {
  depth: number
  /** Pontuação do ponto de vista de quem joga. */
  score: Score
  /** Primeiro lance da variante principal dessa iteração. */
  bestMove: string | null
}

export interface AnalysisResult {
  fen: string
  /** Maior profundidade alcançada entre as variantes. */
  depth: number
  /** Uma entrada por profundidade concluída (variante principal), em ordem crescente. */
  iterations: Iteration[]
  /** Variantes ordenadas por multipv (1 = melhor). Pontuação do ponto de vista de quem joga. */
  lines: InfoLine[]
  /** Melhor lance em UCI; null se não há lance legal (mate/afogamento). */
  bestMove: string | null
  /** false se a análise foi interrompida antes de terminar. */
  completed: boolean
}

export interface EngineOptions {
  /** Memória da tabela hash em MB. Padrão: 32 (conservador para celular). */
  hashMb?: number
  /** Ligar UCI_ShowWDL para receber vitória/empate/derrota. Padrão: true. */
  showWdl?: boolean
  /** Política de memória entre posições. Padrão: 'per-position' (reprodutível). */
  hashReset?: 'per-position' | 'none'
}

/** O que o motor declarou e como foi configurado: entra no registro de cada análise. */
export interface EngineInfo {
  /** Linha "id name" do UCI (ex.: "Stockfish 19 Lite WASM"); null antes do handshake. */
  id: string | null
  hashMb: number
  threads: number
  /**
   * Política de memória (tabela hash) entre posições:
   * 'per-position' = limpa antes de cada posição (ucinewgame): o resultado não depende
   *                  do que foi analisado antes (reprodutível);
   * 'none' = mantém a memória de uma posição para a outra (resultado depende da ordem).
   */
  hashReset: 'per-position' | 'none'
}

interface Pending {
  predicate: (line: string) => boolean
  resolve: (line: string) => void
}

/**
 * Cliente UCI do Stockfish. Toda análise vem do motor real; nada é estimado
 * ou inventado aqui. Análises são serializadas (uma por vez).
 */
export class StockfishEngine {
  private readonly transport: EngineTransport
  private readonly options: Required<EngineOptions>
  private pending: Pending | null = null
  private fatal: Error | null = null
  private rejectPending: ((e: Error) => void) | null = null
  private lineHandler: ((line: string) => void) | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private currentMultiPv = 1
  private ready: Promise<void> | null = null
  private terminated = false
  private idName: string | null = null

  constructor(transport: EngineTransport, options: EngineOptions = {}) {
    this.transport = transport
    this.options = { hashMb: 32, showWdl: true, hashReset: 'per-position', ...options }
    transport.onLine((line) => this.handleLine(line))
    transport.onError((error) => {
      this.fatal = error
      this.rejectPending?.(error)
    })
  }

  /** Inicia o motor (handshake UCI). Chamar várias vezes é seguro. */
  init(): Promise<void> {
    this.ready ??= this.doInit()
    return this.ready
  }

  private async doInit(): Promise<void> {
    this.transport.send('uci')
    await this.waitFor((l) => l === 'uciok')
    this.transport.send('setoption name Threads value 1')
    this.transport.send(`setoption name Hash value ${this.options.hashMb}`)
    this.transport.send(
      `setoption name UCI_ShowWDL value ${this.options.showWdl}`,
    )
    this.transport.send('isready')
    await this.waitFor((l) => l === 'readyok')
  }

  /** Identidade e configuração do motor, para registrar a origem de uma análise. */
  info(): EngineInfo {
    return {
      id: this.idName,
      hashMb: this.options.hashMb,
      threads: 1,
      hashReset: this.options.hashReset,
    }
  }

  /** Analisa uma posição (FEN). */
  analyze(fen: string, opts: AnalyzeOptions = {}): Promise<AnalysisResult> {
    const run = () => this.doAnalyze(fen, opts)
    const result = this.queue.then(run, run)
    this.queue = result.catch(() => undefined)
    return result
  }

  private async doAnalyze(
    fen: string,
    opts: AnalyzeOptions,
  ): Promise<AnalysisResult> {
    if (this.terminated) throw new Error('O motor foi encerrado.')
    await this.init()

    const multiPv = Math.max(1, Math.floor(opts.multiPv ?? 1))
    if (multiPv !== this.currentMultiPv) {
      this.transport.send(`setoption name MultiPV value ${multiPv}`)
      this.currentMultiPv = multiPv
    }

    const byPv = new Map<number, InfoLine>()
    const byDepth = new Map<number, Iteration>()
    let bestMove: string | null = null
    let aborted = false

    const onAbort = () => {
      aborted = true
      this.transport.send('stop')
    }
    if (opts.signal?.aborted) {
      return { fen, depth: 0, lines: [], iterations: [], bestMove: null, completed: false }
    }
    opts.signal?.addEventListener('abort', onAbort, { once: true })

    // Memória a frio: o motor esquece tudo da posição anterior, então o resultado
    // de uma posição não depende da ordem nem do que foi analisado antes.
    if (this.options.hashReset === 'per-position') this.transport.send('ucinewgame')
    this.transport.send('isready')
    await this.waitFor((l) => l === 'readyok')

    this.transport.send(`position fen ${fen}`)
    const go = ['go']
    if (opts.depth !== undefined) go.push('depth', String(opts.depth))
    if (opts.movetimeMs !== undefined) {
      go.push('movetime', String(opts.movetimeMs))
    }
    if (go.length === 1) go.push('depth', '16')

    this.lineHandler = (line) => {
      const info = parseInfoLine(line)
      if (info) {
        const prev = byPv.get(info.multipv)
        if (!prev || info.depth >= prev.depth) byPv.set(info.multipv, info)
        if (info.multipv === 1) {
          byDepth.set(info.depth, {
            depth: info.depth, score: info.score, bestMove: info.pv[0] ?? null,
          })
        }
      }
    }

    try {
      this.transport.send(go.join(' '))
      const done = await this.waitFor((l) => l.startsWith('bestmove'))
      bestMove = parseBestMove(done)?.move ?? null
    } finally {
      this.lineHandler = null
      opts.signal?.removeEventListener('abort', onAbort)
    }

    const lines = [...byPv.values()].sort((a, b) => a.multipv - b.multipv)
    return {
      fen,
      depth: lines.reduce((max, l) => Math.max(max, l.depth), 0),
      lines,
      iterations: [...byDepth.values()].sort((a, b) => a.depth - b.depth),
      bestMove,
      completed: !aborted,
    }
  }

  /** Interrompe a análise em andamento (o resultado vem com completed = false). */
  stop(): void {
    this.transport.send('stop')
  }

  /** Encerra o motor. Análises pendentes são rejeitadas. */
  terminate(): void {
    if (this.terminated) return
    this.terminated = true
    this.rejectPending?.(new Error('O motor foi encerrado.'))
    this.transport.terminate()
  }

  private handleLine(line: string): void {
    if (line.startsWith('id name ')) this.idName = line.slice(8).trim()
    this.lineHandler?.(line)
    if (this.pending?.predicate(line)) {
      const { resolve } = this.pending
      this.pending = null
      this.rejectPending = null
      resolve(line)
    }
  }

  private waitFor(predicate: (line: string) => boolean): Promise<string> {
    if (this.fatal) return Promise.reject(this.fatal)
    return new Promise<string>((resolve, reject) => {
      this.pending = { predicate, resolve }
      this.rejectPending = (e) => {
        this.pending = null
        this.rejectPending = null
        reject(e)
      }
    })
  }
}
