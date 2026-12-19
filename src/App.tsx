import { useCallback, useMemo, useRef, useState } from 'react'
import { AnalysisCancelledError, positionsToRefine, refineAnalysis, type GameAnalysis } from './core/analysis/index.ts'
import { createStockfishWorkerEngine } from './core/engine/index.ts'
import { parsePgn, type ParsedGame } from './core/pgn/index.ts'
import { GameStore, newId, type SavedGame } from './core/storage/index.ts'
import { About } from './ui/About.tsx'
import { Analyze, type AnalysisDone } from './ui/Analyze.tsx'
import { History } from './ui/History.tsx'
import { Review } from './ui/Review.tsx'
import { VerifierPanel } from './ui/VerifierPanel.tsx'
import { createVerifier } from './ui/verifierEnv.ts'

type Tab = 'analyze' | 'history' | 'verifier' | 'about'
interface Open { game: ParsedGame; analysis: GameAnalysis; /** id no histórico (se foi salvo) */ id?: string }

export default function App() {
  const store = useMemo(() => new GameStore(), [])
  const verifier = useMemo(() => createVerifier(), [])
  const [tab, setTab] = useState<Tab>('analyze')
  const [open, setOpen] = useState<Open | null>(null)
  const [historyKey, setHistoryKey] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [refining, setRefining] = useState<{ id: string; done: number; total: number } | null>(null)
  const refineAbort = useRef<AbortController | null>(null)

  /** Segunda fase: reanalisa em profundidade maior os lances incertos, em segundo plano, e atualiza a tela e o histórico. */
  const startRefine = useCallback(
    async (id: string, game: ParsedGame, base: GameAnalysis) => {
      const total = positionsToRefine(base).length
      if (total === 0) return
      refineAbort.current?.abort()
      const controller = new AbortController()
      refineAbort.current = controller
      setRefining({ id, done: 0, total })
      let engine: ReturnType<typeof createStockfishWorkerEngine> | null = null
      let latest = base
      try {
        engine = createStockfishWorkerEngine()
        latest = await refineAnalysis(game, base, engine, {
          signal: controller.signal,
          onStep: (a, done, tot) => {
            latest = a
            setOpen((o) => (o && o.id === id ? { ...o, analysis: a } : o))
            setRefining({ id, done, total: tot })
          },
        })
      } catch (e) {
        if (!(e instanceof AnalysisCancelledError)) setNotice('O refinamento em profundidade maior foi interrompido; a análise rápida continua válida.')
      } finally {
        engine?.terminate()
        if (refineAbort.current === controller) refineAbort.current = null
        setRefining((r) => (r && r.id === id ? null : r))
        try {
          const saved = await store.get(id)
          if (saved && latest !== base) await store.save({ ...saved, analysis: latest })
        } catch { /* histórico indisponível: a tela já tem o resultado */ }
      }
    },
    [store],
  )

  const onDone = useCallback(
    async ({ pgn, game, analysis }: AnalysisDone) => {
      const id = newId()
      setOpen({ game, analysis, id })
      setNotice(null)
      try {
        await store.save({ id, createdAt: Date.now(), headers: game.headers, pgn, analysis })
        setHistoryKey((k) => k + 1)
      } catch {
        setNotice('A análise foi concluída, mas não foi possível salvá-la no histórico deste navegador.')
      }
      void startRefine(id, game, analysis)
    },
    [store, startRefine],
  )

  const openSaved = (saved: SavedGame) => {
    try {
      setOpen({ game: parsePgn(saved.pgn), analysis: saved.analysis, id: saved.id })
      setNotice(null)
    } catch {
      setNotice('Não foi possível reabrir essa partida salva.')
    }
  }

  /** Anexa a verificação à partida aberta e ao histórico. Ignora resultado que chega depois de a partida ser fechada. */
  const updateAnalysis = useCallback(
    async (id: string | undefined, analysis: GameAnalysis) => {
      setOpen((o) => (o && o.id === id ? { ...o, analysis } : o))
      if (!id) return
      try {
        const saved = await store.get(id)
        if (saved) await store.save({ ...saved, analysis })
      } catch {
        setNotice('A verificação foi concluída, mas não foi possível guardá-la no histórico deste navegador.')
      }
    },
    [store],
  )

  return (
    <div className="app">
      <nav className="topbar">
        <span className="brand">♞ Chess Analyzer</span>
        {(['analyze', 'history', 'verifier', 'about'] as const).map((t) => (
          <button
            key={t}
            className={`tab ${tab === t && !open ? 'active' : ''}`}
            onClick={() => {
              setTab(t)
              setOpen(null)
            }}
          >
            {t === 'analyze' ? 'Analisar' : t === 'history' ? 'Histórico' : t === 'verifier' ? 'Verificador' : 'Sobre'}
          </button>
        ))}
      </nav>
      <main>
        {notice && <p className="error" role="alert">{notice}</p>}
        {open ? (
          <Review
            key={open.id}
            game={open.game} analysis={open.analysis} onClose={() => setOpen(null)}
            verifier={{ installer: verifier.installer, panel: verifier.controller }}
            onAnalysisChange={(a) => void updateAnalysis(open.id, a)}
            onOpenVerifier={() => { setTab('verifier'); setOpen(null) }}
            refining={refining && refining.id === open.id ? refining : null}
            onCancelRefine={() => refineAbort.current?.abort()}
          />
        ) : tab === 'analyze' ? (
          <Analyze onDone={(r) => void onDone(r)} />
        ) : tab === 'history' ? (
          <History store={store} refreshKey={historyKey} onOpen={openSaved} />
        ) : tab === 'verifier' ? (
          <VerifierPanel controller={verifier.controller} />
        ) : (
          <About />
        )}
      </main>
    </div>
  )
}
