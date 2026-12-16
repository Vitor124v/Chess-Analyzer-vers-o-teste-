import type { GameAnalysis } from '../core/analysis/index.ts'
import type { StockfishEngine } from '../core/engine/index.ts'
import {
  VERIFIER_DEPTH, VERIFIER_POLICY, positionsNeeded, selectMoves, verifyGame,
  type GameVerification, type VerifyProgress,
} from '../core/verification/index.ts'
import { loadVerifierEngine, type VerifierInstaller } from '../core/verifier/index.ts'
import { describeError } from './verifierController.ts'

/**
 * Controlador do uso do verificador numa partida (Etapa 3.5). Só ORQUESTRA funções que já existem:
 * `loadVerifierEngine` (leitura protegida da 3.3) e `verifyGame` (3.2). Não altera a análise padrão:
 * devolve o registro `GameVerification` para quem chamou anexá-lo.
 */
export type GvPhase = 'idle' | 'loading' | 'running' | 'done' | 'cancelled' | 'failed'

export interface GvState {
  phase: GvPhase
  progress: VerifyProgress | null
  /** Ritmo medido NESTA execução (ms por posição), só depois de `MIN_SAMPLE` posições; senão null. */
  msPerPosition: number | null
  error: { text: string; detail?: string; busy: boolean } | null
}

/** Posições medidas antes de mostrar qualquer estimativa de tempo. */
export const MIN_SAMPLE = 3

export interface GvOptions {
  createEngine?: (workerUrl: string) => StockfishEngine
  clock?: () => number
}

/** O que será verificado (mostrado antes de iniciar): números exatos da seleção da política P2. */
export function previewSelection(analysis: GameAnalysis) {
  const selection = selectMoves(analysis, VERIFIER_POLICY)
  return { moves: selection.length, positions: positionsNeeded(analysis, selection).length, policy: VERIFIER_POLICY, depth: VERIFIER_DEPTH }
}

type Listener = () => void
const initial: GvState = { phase: 'idle', progress: null, msPerPosition: null, error: null }

export class GameVerifyController {
  private state: GvState = initial
  private listeners = new Set<Listener>()
  private abort: AbortController | null = null
  private readonly installer: VerifierInstaller
  private readonly opts: GvOptions
  constructor(installer: VerifierInstaller, opts: GvOptions = {}) { this.installer = installer; this.opts = opts }

  getState = (): GvState => this.state
  subscribe = (l: Listener): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l) } }
  private set(p: Partial<GvState>) { this.state = { ...this.state, ...p }; for (const l of [...this.listeners]) l() }
  get busy(): boolean { return this.state.phase === 'loading' || this.state.phase === 'running' }

  cancel(): void { this.abort?.abort() }

  /**
   * Verifica a partida. Retorna o registro (completo, cancelado ou falho, com o que ficou pronto) ou null se
   * nada foi produzido (motor não carregou). Retoma o resultado parcial anterior da MESMA configuração.
   */
  async start(analysis: GameAnalysis): Promise<GameVerification | null> {
    if (this.busy) return null
    const ac = new AbortController()
    this.abort = ac
    const clock = this.opts.clock ?? (() => performance.now())
    this.set({ phase: 'loading', progress: null, msPerPosition: null, error: null })
    let loaded: Awaited<ReturnType<typeof loadVerifierEngine>> | null = null
    try {
      loaded = await loadVerifierEngine(this.installer, { verifyHash: true, signal: ac.signal, createEngine: this.opts.createEngine })
      if (ac.signal.aborted) { this.set({ phase: 'cancelled' }); return null }
      this.set({ phase: 'running' })
      let t0 = 0, done0 = -1
      const previous = analysis.verification && analysis.verification.status !== 'complete' ? analysis.verification : undefined
      const v = await verifyGame(analysis, loaded.engine, {
        signal: ac.signal, previous, clock,
        onProgress: (p) => {
          if (done0 < 0) { done0 = p.positionsDone; t0 = clock() }
          const n = p.positionsDone - done0
          this.set({ progress: p, msPerPosition: n >= MIN_SAMPLE ? (clock() - t0) / n : null })
        },
      })
      this.set({
        phase: v.status === 'complete' ? 'done' : v.status === 'cancelled' ? 'cancelled' : 'failed',
        error: v.status === 'failed' ? { text: 'A verificação foi interrompida por um erro. O que já ficou pronto foi guardado como parcial.', detail: v.error, busy: false } : null,
      })
      return v
    } catch (e) {
      const n = describeError(e)
      this.set({
        phase: n.kind === 'cancelled' ? 'cancelled' : 'failed',
        error: n.kind === 'cancelled' ? null : { text: n.text, detail: n.detail ?? (e instanceof Error ? e.message : undefined), busy: n.kind === 'busy' },
      })
      return null
    } finally {
      loaded?.dispose()
      this.abort = null
    }
  }
}
