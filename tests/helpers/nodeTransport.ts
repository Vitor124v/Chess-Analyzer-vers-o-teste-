import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import type { EngineTransport } from '../../src/core/engine/transport.ts'

// Transporte Node: roda o mesmo motor lite single-thread real do pacote
// "stockfish" em um processo filho e fala UCI por stdin/stdout.
export class NodeTransport implements EngineTransport {
  private child: ChildProcessWithoutNullStreams
  private errorListener: (e: Error) => void = () => {}
  /** PID do processo do motor (para medir memória no Linux). */
  get pid(): number | undefined { return this.child.pid }
  constructor(variant: 'lite-single' | 'single' = 'lite-single') {
    const require = createRequire(import.meta.url)
    const enginePath: string = require('stockfish').findEngine(variant)
    this.child = spawn(process.execPath, [enginePath], { stdio: 'pipe' })
    this.child.on('error', (e) => this.errorListener(e))
  }
  send(c: string) { this.child.stdin.write(c + '\n') }
  onLine(l: (line: string) => void) {
    createInterface({ input: this.child.stdout }).on('line', l)
  }
  onError(l: (e: Error) => void) { this.errorListener = l }
  terminate() { this.child.kill() }
}

