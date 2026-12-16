// Transporte "de reprodução": entrega ao cliente UCI, linha a linha, o que o motor
// real já gravou. Assim o código REAL do app (analyzeGame, classificação, regras)
// roda sobre dados reais do motor, de forma instantânea e sem variação.
// Nunca inventa avaliação: se a posição/profundidade não existe, falha.
import type { EngineTransport } from '../../src/core/engine/transport.ts'
import type { RefIter } from './reference.ts'

export type Lookup = (fen: string, depth: number) => RefIter | null

export class ReplayTransport implements EngineTransport {
  private listener: (line: string) => void = () => {}
  private errorListener: (e: Error) => void = () => {}
  private fen = ''
  private closed = false

  private readonly lookup: Lookup
  private readonly engineId: string

  /** Todas as iterações até a profundidade pedida (para medir estabilidade). */
  private readonly allIterations?: (fen: string, depth: number) => RefIter[]

  constructor(lookup: Lookup, engineId: string, allIterations?: (fen: string, depth: number) => RefIter[]) {
    this.lookup = lookup
    this.engineId = engineId
    this.allIterations = allIterations
  }

  private emit(...lines: string[]) {
    // Assíncrono de propósito: o motor real responde depois do envio.
    queueMicrotask(() => {
      if (!this.closed) for (const l of lines) this.listener(l)
    })
  }

  send(command: string): void {
    if (command === 'uci') this.emit(`id name ${this.engineId}`, 'uciok')
    else if (command === 'isready') this.emit('readyok')
    else if (command.startsWith('position fen ')) this.fen = command.slice(13)
    else if (command.startsWith('go depth ')) {
      const depth = Number(command.split(' ')[2])
      const it = this.lookup(this.fen, depth)
      if (!it) {
        queueMicrotask(() =>
          this.errorListener(new Error(`Sem dado real para ${this.fen} na profundidade ${depth}.`)),
        )
        return
      }
      const upTo = this.allIterations?.(this.fen, depth) ?? [it]
      this.emit(
        ...upTo.map((x) =>
          `info depth ${x.d} seldepth ${x.d} multipv 1 score ${x.t} ${x.v} nodes ${x.n} pv ${x.pv.join(' ')}`),
        `bestmove ${it.pv[0]}`,
      )
    }
  }

  onLine(l: (line: string) => void): void { this.listener = l }
  onError(l: (e: Error) => void): void { this.errorListener = l }
  terminate(): void { this.closed = true }
}
