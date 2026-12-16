import { VerifierError, type InstallProgress, type VerifierInstaller, type VerifierStatus } from '../core/verifier/index.ts'

/**
 * Controlador da interface do verificador. NÃO implementa download, cache nem instalação: só chama
 * `VerifierInstaller` (Etapa 3.3) e traduz o que ele devolve em estados para a tela. Toda verdade sobre
 * "instalado" vem de `installer.status()`; a interface nunca presume sucesso.
 */
export type Op = 'idle' | 'preparing' | 'downloading' | 'finalizing' | 'verifying' | 'removing'

export interface Notice {
  kind: 'success' | 'info' | 'error' | 'busy' | 'cancelled'
  text: string
  /** Mensagem técnica original da infraestrutura (mostrada em "detalhes"). */
  detail?: string
  /** 'status-query': aviso sobre FALHA da consulta de estado; é substituído quando uma consulta posterior confirma o estado. */
  origin?: 'status-query'
}
export type CheckResult = { at: number; result: 'ok' | 'invalid' | 'unavailable'; text: string }

export interface VerifierUiState {
  /** Último estado REAL lido da infraestrutura (null enquanto a primeira leitura não terminou). */
  status: VerifierStatus | null
  /** true quando a ÚLTIMA consulta de estado falhou: `status` é então só o último estado conhecido, NÃO uma confirmação atual. */
  statusUnconfirmed: boolean
  /** O navegador não oferece Cache Storage/streams: a instalação não é possível aqui. */
  unsupported: boolean
  op: Op
  /** Bytes recebidos/total do manifesto durante o download (só números vindos da infraestrutura). */
  progress: { received: number; total: number; file?: string } | null
  /** Verificação de integridade em andamento: bytes lidos / total. */
  verifyProgress: { done: number; total: number } | null
  cancelRequested: boolean
  notice: Notice | null
  lastCheck: CheckResult | null
}

const initial: VerifierUiState = { status: null, statusUnconfirmed: false, unsupported: false, op: 'idle', progress: null, verifyProgress: null, cancelRequested: false, notice: null, lastCheck: null }

/** Tradução dos códigos de erro da infraestrutura para frases curtas. Nenhum é apresentado como sucesso. */
export function describeError(e: unknown): Notice {
  if (e instanceof VerifierError) {
    const map: Record<string, string> = {
      unsupported: 'Este navegador não consegue guardar o verificador.',
      'manifest-invalid': 'Este site não oferece o verificador completo (ou o manifesto dele é inválido).',
      'insufficient-space': 'Falta espaço de armazenamento para o verificador.',
      'download-failed': 'O download falhou. Nada foi instalado por esta tentativa.',
      'size-mismatch': 'O arquivo recebido não tem o tamanho esperado e foi descartado.',
      'hash-mismatch': 'O arquivo recebido não confere com o SHA-256 esperado e foi descartado.',
      cancelled: 'Cancelado.',
      'not-installed': 'O verificador não está instalado.',
      corrupt: 'A instalação não passou na conferência de integridade.',
      'engine-mismatch': 'O motor guardado não é o esperado.',
      busy: 'Há outra operação do verificador em andamento (nesta ou em outra aba). Tente de novo em instantes.',
    }
    return { kind: e.code === 'busy' ? 'busy' : e.code === 'cancelled' ? 'cancelled' : 'error', text: map[e.code] ?? e.message, detail: e.message }
  }
  const msg = e instanceof Error ? e.message : String(e)
  return { kind: 'error', text: 'Ocorreu um erro inesperado.', detail: msg }
}

export type Tone = 'neutral' | 'ok' | 'work' | 'bad'
/** Rótulo e tom do estado, derivados SOMENTE do estado real (status da infraestrutura + operação desta aba). */
/** Rótulo do ÚLTIMO estado conhecido (usado só para dizer, junto de "não confirmado", o que se sabia antes). */
export function lastKnownLabel(st: VerifierStatus | null): string | null {
  if (!st) return null
  return { 'not-installed': 'Não instalado', installed: 'Instalado e pronto', corrupt: 'Instalação inválida', incomplete: 'Instalação incompleta ou em andamento' }[st.state]
}

export function stateLabel(s: VerifierUiState): { label: string; tone: Tone } {
  switch (s.op) {
    case 'preparing': return { label: 'Preparando download', tone: 'work' }
    case 'downloading': return { label: 'Baixando e conferindo', tone: 'work' }
    case 'finalizing': return { label: 'Validando e confirmando', tone: 'work' }
    case 'verifying': return { label: 'Verificando integridade', tone: 'work' }
    case 'removing': return { label: 'Removendo', tone: 'work' }
  }
  if (s.statusUnconfirmed) return { label: 'Estado não confirmado', tone: 'bad' }
  const st = s.status
  if (!st) return { label: 'Lendo o estado…', tone: 'neutral' }
  switch (st.state) {
    case 'not-installed': return { label: 'Não instalado', tone: 'neutral' }
    case 'installed': return { label: 'Instalado e pronto', tone: 'ok' }
    case 'corrupt': return { label: 'Instalação inválida', tone: 'bad' }
    case 'incomplete': return { label: 'Instalação incompleta ou em andamento', tone: 'bad' }
  }
}

type Listener = () => void

export class VerifierController {
  private state: VerifierUiState = initial
  private listeners = new Set<Listener>()
  private abort: AbortController | null = null
  private readonly installer: VerifierInstaller
  private readonly now: () => number
  constructor(installer: VerifierInstaller, opts: { now?: () => number } = {}) {
    this.installer = installer
    this.now = opts.now ?? Date.now
  }

  getState = (): VerifierUiState => this.state
  subscribe = (l: Listener): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l) } }
  private set(patch: Partial<VerifierUiState>) { this.state = { ...this.state, ...patch }; for (const l of [...this.listeners]) l() }

  /** Relê o estado real. Não interfere numa operação em andamento desta aba. */
  async refresh(): Promise<void> {
    if (this.state.op !== 'idle') return
    try {
      const status = await this.installer.status()
      // Consulta bem-sucedida: o aviso de falha de consulta anterior está superado e sai; outros avisos ficam.
      const notice = this.state.notice?.origin === 'status-query' ? null : this.state.notice
      this.set({ unsupported: !this.installer.supported(), status, statusUnconfirmed: false, notice })
    } catch (e) {
      this.set({ statusUnconfirmed: true, notice: { ...describeError(e), text: 'Não foi possível ler o estado do verificador agora.', origin: 'status-query' } })
    }
  }

  private begin(op: Op): boolean {
    if (this.state.op !== 'idle') { this.set({ notice: { kind: 'busy', text: 'Já há uma operação em andamento nesta aba.' } }); return false }
    this.abort = new AbortController()
    this.set({ op, notice: null, progress: null, verifyProgress: null, cancelRequested: false })
    return true
  }
  /**
   * Encerra a operação. `confirmed` é um estado que a PRÓPRIA operação já obteve com sucesso da infraestrutura
   * (ex.: o retorno de `install()` ou a consulta feita pela remoção): é usado como está, sem nova consulta que
   * pudesse substituí-lo por um estado antigo ou desconhecido. Sem `confirmed`, faz UMA consulta; se ela falhar,
   * o último estado conhecido é mantido mas marcado como NÃO confirmado.
   */
  private async end(
    build: Partial<VerifierUiState> | ((status: VerifierStatus | null) => Partial<VerifierUiState>),
    confirmed?: { status: VerifierStatus } | { failed: unknown },
  ) {
    this.abort = null
    let status: VerifierStatus | null = this.state.status
    let unconfirmed = false
    if (confirmed && 'status' in confirmed) status = confirmed.status
    else if (confirmed) unconfirmed = true
    else {
      try { status = await this.installer.status() } catch { unconfirmed = true }
    }
    const patch = typeof build === 'function' ? build(unconfirmed ? null : status) : build
    this.set({ ...patch, status, statusUnconfirmed: unconfirmed, op: 'idle', progress: null, verifyProgress: null, cancelRequested: false })
  }

  /** Cancela instalação ou verificação em andamento (remoção não é cancelável). */
  cancel(): void {
    if (this.state.op === 'idle' || this.state.op === 'removing' || !this.abort) return
    this.abort.abort()
    this.set({ cancelRequested: true })
  }

  async install(): Promise<void> {
    if (!this.begin('preparing')) return
    const signal = this.abort!.signal
    try {
      const st = await this.installer.install({
        signal, requestPersist: true,
        onProgress: (p: InstallProgress) => {
          if (p.phase === 'finalize') this.set({ op: 'finalizing', progress: { received: p.receivedBytes, total: p.totalBytes } })
          else if (p.phase === 'download') this.set({ op: 'downloading', progress: { received: p.receivedBytes, total: p.totalBytes, file: p.file } })
          else this.set({ op: 'preparing', progress: p.totalBytes ? { received: 0, total: p.totalBytes } : null })
        },
      })
      // Sucesso só se a infraestrutura confirma o estado "installed".
      if (st.state === 'installed') {
        await this.end({ notice: { kind: 'success', text: 'Verificador instalado e confirmado.' + (this.state.cancelRequested ? ' O cancelamento chegou depois da confirmação e não pôde desfazer a instalação.' : '') } }, { status: st })
      } else {
        await this.end({ notice: { kind: 'error', text: 'A instalação terminou, mas o estado não é "instalado": não foi considerada concluída.', detail: JSON.stringify(st) } }, { status: st })
      }
    } catch (e) {
      const n = describeError(e)
      // O texto de "cancelado" depende do estado REAL lido depois do cancelamento.
      await this.end((st) => ({ notice: n.kind === 'cancelled'
        ? { ...n, text: st?.state === 'installed' ? 'Cancelado. A versão que já estava instalada continua valendo.' : 'Cancelado. Nada foi instalado.' }
        : n }))
    }
  }

  async verify(): Promise<void> {
    if (!this.begin('verifying')) return
    const signal = this.abort!.signal
    try {
      await this.installer.verifyIntegrity({ signal, onProgress: (done, total) => this.set({ verifyProgress: { done, total } }) })
      const text = 'Íntegro: tamanho e SHA-256 de todos os arquivos conferem com o manifesto.'
      await this.end({ lastCheck: { at: this.now(), result: 'ok', text }, notice: { kind: 'success', text } })
    } catch (e) {
      const n = describeError(e)
      if (e instanceof VerifierError && e.code === 'corrupt') {
        await this.end({ lastCheck: { at: this.now(), result: 'invalid', text: n.text }, notice: { ...n, text: 'Instalação inválida: ' + (e.message || n.text) + ' Ela não pode ser usada; reinstale o verificador.' } })
      } else if (e instanceof VerifierError && e.code === 'not-installed') {
        await this.end({ lastCheck: { at: this.now(), result: 'unavailable', text: n.text }, notice: n })
      } else if (n.kind === 'cancelled') {
        await this.end({ notice: { ...n, text: 'Verificação cancelada. Nada foi alterado.' } })
      } else {
        await this.end({ lastCheck: { at: this.now(), result: 'unavailable', text: n.text }, notice: { ...n, text: 'Verificação indisponível: ' + n.text } })
      }
    }
  }

  /** A confirmação do usuário é pedida pela tela ANTES de chamar este método. */
  async remove(): Promise<void> {
    if (!this.begin('removing')) return
    try {
      await this.installer.remove()
    } catch (e) {
      const n = describeError(e)
      await this.end({ notice: n.kind === 'busy' ? n : { kind: 'error', text: 'Não foi possível remover o verificador por completo. Estado atual mostrado abaixo.', detail: n.detail } })
      return
    }
    // A remoção só é declarada concluída se UMA consulta bem-sucedida confirmar `not-installed`.
    let st: VerifierStatus
    try {
      st = await this.installer.status()
    } catch (e) {
      const n = describeError(e)
      await this.end({
        lastCheck: null,
        notice: { kind: 'error', text: 'Não foi possível confirmar a remoção: o comando foi executado, mas a consulta do estado falhou. Atualize o estado antes de continuar.', detail: n.detail, origin: 'status-query' },
      }, { failed: e })
      return
    }
    if (st.state === 'not-installed') {
      await this.end({ lastCheck: null, notice: { kind: 'success', text: 'Verificador removido. Suas análises e o histórico não foram tocados.' } }, { status: st })
    } else {
      await this.end({ notice: { kind: 'error', text: 'A remoção terminou, mas ainda há dados do verificador: não foi considerada concluída.', detail: JSON.stringify(st) } }, { status: st })
    }
  }
}
