import { useEffect, useState, useSyncExternalStore } from 'react'
import { lastKnownLabel, stateLabel, type VerifierController } from './verifierController.ts'

const MiB = (n: number) => (n / 1048576).toFixed(n >= 10 * 1048576 ? 0 : 1)

export function VerifierPanel({ controller }: { controller: VerifierController }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)
  const [confirming, setConfirming] = useState(false)
  useEffect(() => { void controller.refresh() }, [controller])

  const { label, tone } = stateLabel(s)
  const idle = s.op === 'idle'
  const unconfirmed = s.statusUnconfirmed
  // Sem confirmação atual, nenhuma ação que dependa do estado é oferecida (só "Atualizar estado").
  const st = unconfirmed ? null : s.status
  const unsupported = s.unsupported
  const installing = s.op === 'preparing' || s.op === 'downloading' || s.op === 'finalizing'
  const canCancel = (installing || s.op === 'verifying') && !s.cancelRequested
  const pct = s.progress && s.progress.total > 0 ? Math.min(100, Math.floor((s.progress.received / s.progress.total) * 100)) : null
  const vpct = s.verifyProgress && s.verifyProgress.total > 0 ? Math.min(100, Math.floor((s.verifyProgress.done / s.verifyProgress.total) * 100)) : null

  return (
    <section className="panel verifier" aria-labelledby="verifier-title">
      <h2 id="verifier-title">Verificador completo</h2>
      <p className="small muted">
        Motor Stockfish completo, opcional, para reconferir lances duvidosos. A análise padrão funciona sem ele e
        instalá-lo não altera nenhuma análise já feita. Nesta versão o verificador é gerenciado aqui; a verificação de
        partidas por ele ainda não tem botão na tela de análise.
      </p>

      <div className={`vstate vstate-${tone}`} role="status" aria-live="polite" data-state={s.op !== 'idle' ? s.op : unconfirmed ? 'unconfirmed' : st?.state ?? 'loading'}>
        <span className="vdot" aria-hidden="true" />
        <strong>{label}</strong>
      </div>

      {idle && unconfirmed && (
        <p className="small error" role="status">
          {lastKnownLabel(s.status) ? `Último estado conhecido: ${lastKnownLabel(s.status)} (não confirmado agora). ` : ''}
          {s.lastCheck && `Última verificação de integridade: ${s.lastCheck.result === 'ok' ? 'íntegro' : s.lastCheck.result === 'invalid' ? 'inválido' : 'indisponível'} (isto não confirma o estado atual). `}
          Use "Atualizar estado" para confirmar.
        </p>
      )}

      {installing && (
        <div className="progress-wrap" aria-live="off">
          <progress aria-label="Progresso do download" max={100} {...(pct !== null && s.op !== 'preparing' ? { value: pct } : {})} />
          <span className="small">
            {s.op === 'preparing' && 'Consultando o site e o espaço livre…'}
            {s.op === 'downloading' && s.progress && `${MiB(s.progress.received)} de ${MiB(s.progress.total)} MiB (${pct}%)`}
            {s.op === 'finalizing' && 'Download conferido; gravando a confirmação…'}
          </span>
        </div>
      )}
      {s.op === 'verifying' && (
        <div className="progress-wrap">
          <progress aria-label="Progresso da verificação" max={100} {...(vpct !== null ? { value: vpct } : {})} />
          <span className="small">{s.verifyProgress ? `${MiB(s.verifyProgress.done)} de ${MiB(s.verifyProgress.total)} MiB conferidos` : 'Iniciando…'}</span>
        </div>
      )}
      {s.cancelRequested && <p className="small muted">Cancelando… aguarde a confirmação.</p>}

      {idle && st?.state === 'installed' && (
        <dl className="vfacts small">
          <div><dt>Motor</dt><dd>{st.engineId}</dd></div>
          <div><dt>Versão</dt><dd><code>{st.version}</code></dd></div>
          <div><dt>Tamanho guardado</dt><dd>{MiB(st.totalBytes)} MiB</dd></div>
          <div><dt>Instalado em</dt><dd>{new Date(st.installedAt).toLocaleString('pt-BR')}</dd></div>
          <div><dt>Armazenamento</dt><dd>{st.persisted === true ? 'protegido contra limpeza automática' : 'o navegador pode apagar se faltar espaço'}</dd></div>
          {s.lastCheck && <div><dt>Última verificação</dt><dd>{new Date(s.lastCheck.at).toLocaleTimeString('pt-BR')}: {s.lastCheck.result === 'ok' ? 'íntegro' : s.lastCheck.result === 'invalid' ? 'inválido' : 'indisponível'}</dd></div>}
        </dl>
      )}
      {idle && st?.state === 'installed' && (
        <p className="small">
          Instalado e pronto. O motor é lido do armazenamento deste navegador, sem novo download, e seus arquivos são
          reconferidos por SHA-256 antes de cada uso. Isso vale enquanto o navegador mantiver os dados; não é uma promessa
          de funcionamento do app inteiro sem internet.
        </p>
      )}
      {idle && st?.state === 'corrupt' && <p className="small error">{st.reason} Reinstale para recuperar.</p>}
      {idle && st?.state === 'incomplete' && (
        <p className="small">{st.reason} Se outra aba está instalando, aguarde e atualize o estado; senão, baixe de novo (os restos são limpos antes).</p>
      )}
      {idle && st?.state === 'not-installed' && (
        <p className="small">
          Download único de cerca de 95 MiB, só do próprio site, conferido por tamanho e SHA-256 antes de ser aceito.
          Prefira Wi-Fi. O tamanho exato vem do manifesto e aparece no progresso.
        </p>
      )}

      {unsupported && <p className="small error" role="alert">Este navegador não consegue guardar o verificador (falta Cache Storage ou leitura em partes). A análise padrão não é afetada.</p>}

      {s.notice && (
        <div className={`vnotice vnotice-${s.notice.kind}`} role={s.notice.kind === 'error' || s.notice.kind === 'busy' ? 'alert' : 'status'}>
          <span>{s.notice.text}</span>
          {s.notice.detail && s.notice.detail !== s.notice.text && (
            <details className="small"><summary>Detalhes técnicos</summary><code>{s.notice.detail}</code></details>
          )}
        </div>
      )}

      {confirming && idle && (
        <div className="vconfirm" role="alertdialog" aria-labelledby="vconfirm-t">
          <p id="vconfirm-t"><strong>Remover o verificador completo?</strong></p>
          <p className="small">Só os arquivos do verificador (~95 MiB) são apagados. Análises, histórico e o resto do app não são tocados. Para usá-lo de novo será preciso baixar outra vez.</p>
          <div className="row">
            <button className="btn danger" onClick={() => { setConfirming(false); void controller.remove() }}>Sim, remover</button>
            <button className="btn" onClick={() => setConfirming(false)}>Manter</button>
          </div>
        </div>
      )}

      <div className="row vactions">
        {idle && !unconfirmed && (st === null || st.state === 'not-installed' || st.state === 'incomplete' || st.state === 'corrupt') && (
          <button className="btn primary" disabled={st === null || unsupported} onClick={() => void controller.install()}>
            {st?.state === 'corrupt' ? 'Reinstalar o verificador' : 'Baixar verificador completo'}
          </button>
        )}
        {idle && st?.state === 'installed' && (
          <button className="btn" onClick={() => void controller.verify()}>Verificar integridade</button>
        )}
        {idle && (st?.state === 'installed' || st?.state === 'corrupt') && !confirming && (
          <button className="btn danger" onClick={() => setConfirming(true)}>Remover…</button>
        )}
        {(installing || s.op === 'verifying') && (
          <button className="btn" disabled={!canCancel} onClick={() => controller.cancel()}>{s.cancelRequested ? 'Cancelando…' : 'Cancelar'}</button>
        )}
        {s.op === 'removing' && <span className="small muted">Remoção em andamento (não pode ser cancelada).</span>}
        {idle && <button className="btn ghost" onClick={() => void controller.refresh()}>Atualizar estado</button>}
      </div>
    </section>
  )
}
