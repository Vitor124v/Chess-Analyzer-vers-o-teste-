import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { GameAnalysis } from '../core/analysis/index.ts'
import { attachVerification, mixedSummary } from '../core/verification/index.ts'
import { previewSelection, type GameVerifyController } from './gameVerifyController.ts'
import type { VerifierController } from './verifierController.ts'

export type ViewMode = 'standard' | 'verified'

interface Props {
  analysis: GameAnalysis
  gv: GameVerifyController
  /** Controlador do painel (3.4): é ele que diz, com estado CONFIRMADO, se o verificador está instalado. */
  panel: VerifierController
  mode: ViewMode
  onMode: (m: ViewMode) => void
  /** Recebe a análise com o registro de verificação anexado (a parte padrão não é tocada). */
  onResult: (a: GameAnalysis) => void
  onOpenVerifier?: () => void
}

const MiB = (n: number) => (n / 1048576).toFixed(0)
const fmtSecs = (s: number) => (s >= 90 ? `${Math.round(s / 60)} min` : `${Math.max(1, Math.round(s))} s`)

export function VerifyControls({ analysis, gv, panel, mode, onMode, onResult, onOpenVerifier }: Props) {
  const g = useSyncExternalStore(gv.subscribe, gv.getState, gv.getState)
  const ps = useSyncExternalStore(panel.subscribe, panel.getState, panel.getState)
  useEffect(() => { void panel.refresh() }, [panel])
  useEffect(() => () => gv.cancel(), [gv]) // sair da revisão cancela com segurança (o motor é liberado)

  const v = analysis.verification ?? null
  const preview = useMemo(() => previewSelection(analysis), [analysis])
  const mixed = useMemo(() => mixedSummary(analysis), [analysis])
  const ready = ps.status?.state === 'installed' && !ps.statusUnconfirmed && ps.op === 'idle'
  const working = g.phase === 'loading' || g.phase === 'running'
  const complete = v?.status === 'complete'
  const partial = !!v && !complete

  const run = async () => {
    const result = await gv.start(analysis)
    // Uma falha pode ter mudado o armazenamento (ex.: arquivo adulterado → instalação apagada): relê o estado real.
    if (gv.getState().phase === 'failed') void panel.refresh()
    if (result) onResult(attachVerification(analysis, result))
  }

  const diverging = v?.moves.filter((m) => m.diverges).length ?? 0
  const toSevere = v?.moves.filter((m) => m.severeChange === 'to-severe').length ?? 0
  const fromSevere = v?.moves.filter((m) => m.severeChange === 'from-severe').length ?? 0
  const p = g.progress
  const remaining = g.msPerPosition && p ? ((p.positionsTotal - p.positionsDone) * g.msPerPosition) / 1000 : null

  return (
    <section className="panel verify" aria-labelledby="gv-title">
      <h3 id="gv-title">Verificação com Stockfish completo</h3>
      <p className="small muted gv-fixed">
        Verificado significa reanalisado com um motor mais forte e mais fundo; não significa certo. A análise padrão
        continua guardada e a um toque.
      </p>

      {v && (
        <>
          <p className="small" data-testid="gv-status">
            {complete ? 'Verificação completa' : 'Verificação parcial'}: {v.moves.length} de {v.selection.length} lances
            escolhidos foram verificados (Stockfish completo, profundidade {v.provenance.depth}, política {v.provenance.policy}).
            {' '}{diverging} diverge{diverging === 1 ? '' : 'm'} da classe padrão
            {toSevere + fromSevere > 0 ? `; ${fromSevere} ${fromSevere === 1 ? 'deixou' : 'deixaram'} de ser erro e ${toSevere} ${toSevere === 1 ? 'passou' : 'passaram'} a ser erro` : ''}.
          </p>
          <div className="row gv-toggle" role="group" aria-label="Qual análise mostrar">
            <button className="btn" aria-pressed={mode === 'standard'} onClick={() => onMode('standard')}>Padrão</button>
            <button className="btn" aria-pressed={mode === 'verified'} disabled={v.moves.length === 0} onClick={() => onMode('verified')}>Verificada</button>
          </div>
          {mixed && (
            <p className="small">
              Precisão média, padrão: {mixed.standard.accuracy.w.toFixed(1)} / {mixed.standard.accuracy.b.toFixed(1)} (brancas / pretas).
              Com {mixed.verifiedMoves} de {mixed.totalMoves} lances verificados (uma <em>mistura</em>, não substitui o número
              padrão): {mixed.mixed.accuracy.w.toFixed(1)} / {mixed.mixed.accuracy.b.toFixed(1)}.
            </p>
          )}
          <p className="small muted">
            Custo desta verificação: {v.cost.positions} posições, {(v.cost.nodes / 1e6).toFixed(1)} M nós, {(v.cost.ms / 1000).toFixed(1)} s neste aparelho;
            memória {v.cost.peakMemoryBytes === null ? 'não medida neste navegador' : `${MiB(v.cost.peakMemoryBytes)} MiB (${v.cost.memorySource})`}.
          </p>
        </>
      )}

      {!working && !complete && preview.moves > 0 && (
        <p className="small">
          {partial ? 'Falta verificar parte dos lances. ' : ''}
          Serão verificados {preview.moves} lances ({preview.positions} posições; política {preview.policy}, profundidade {preview.depth}).
          Roda no seu aparelho e pode demorar vários minutos; dá para cancelar.
        </p>
      )}
      {!working && !v && preview.moves === 0 && <p className="small">Nenhum lance desta partida precisa de verificação.</p>}

      {working && (
        <div className="progress-wrap" aria-live="off">
          <progress aria-label="Progresso da verificação" max={p?.positionsTotal || 1} {...(g.phase === 'running' && p ? { value: p.positionsDone } : {})} />
          <span className="small">
            {g.phase === 'loading' && 'Carregando o verificador e conferindo o SHA-256…'}
            {g.phase === 'running' && p && `Posição ${p.positionsDone} de ${p.positionsTotal} · ${p.movesVerified} de ${p.movesSelected} lances verificados`}
            {g.phase === 'running' && remaining !== null && ` · estimativa pelo ritmo deste aparelho: cerca de ${fmtSecs(remaining)} restantes (pode variar)`}
          </span>
        </div>
      )}

      {g.error && (
        <div className="vnotice vnotice-error" role="alert">
          <span>{g.error.busy ? 'O verificador está ocupado (instalação ou remoção em andamento, aqui ou em outra aba). Tente de novo em instantes.' : g.error.text}</span>
          {g.error.detail && <details className="small"><summary>Detalhes técnicos</summary><code>{g.error.detail}</code></details>}
          <span className="small"> A análise padrão não foi alterada.</span>
        </div>
      )}
      {g.phase === 'cancelled' && <p className="small" role="status">Verificação cancelada. {partial ? 'O que já ficou pronto foi guardado como parcial.' : 'Nada foi alterado.'}</p>}
      {g.phase === 'done' && <p className="small" role="status">Verificação concluída. O resultado foi guardado junto da análise; a análise padrão não foi alterada.</p>}

      <div className="row vactions">
        {!working && !complete && preview.moves > 0 && (
          <button className="btn primary" disabled={!ready} onClick={() => void run()}>
            {partial ? 'Retomar verificação' : 'Verificar lances duvidosos'}
          </button>
        )}
        {working && <button className="btn" onClick={() => gv.cancel()}>Cancelar</button>}
        {!working && !complete && preview.moves > 0 && !ready && (
          <>
            <span className="small muted">
              {ps.status === null ? 'Lendo o estado do verificador…'
                : ps.statusUnconfirmed ? 'Não foi possível confirmar o estado do verificador.'
                  : ps.op !== 'idle' ? 'O painel do verificador está ocupado com outra operação.'
                    : 'O verificador completo não está instalado.'}
            </span>
            {onOpenVerifier && <button className="btn ghost" onClick={onOpenVerifier}>Abrir a aba Verificador</button>}
          </>
        )}
      </div>
    </section>
  )
}
