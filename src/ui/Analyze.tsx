import { useRef, useState } from 'react'
import {
  AnalysisCancelledError, DEFAULT_DEPTH, DEPTH_PRESETS, analyzeGame,
  type GameAnalysis,
} from '../core/analysis/index.ts'
import { createStockfishWorkerEngine, type StockfishEngine } from '../core/engine/index.ts'
import { PgnError, parsePgn, splitPgnGames, type ParsedGame } from '../core/pgn/index.ts'
import { OPERA_GAME } from '../data/sampleGames.ts'

/** Níveis oferecidos: os do núcleo mais um nível opcional mais profundo (só interface; o núcleo aceita qualquer profundidade). */
const DEPTH_CHOICES = [...DEPTH_PRESETS, { id: 'max', label: 'Máxima', depth: 22 }] as const

export interface AnalysisDone {
  pgn: string
  game: ParsedGame
  analysis: GameAnalysis
}

interface Props {
  onDone: (result: AnalysisDone) => void
}

export function Analyze({ onDone }: Props) {
  const [text, setText] = useState('')
  const [depth, setDepth] = useState<number>(DEFAULT_DEPTH)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const abort = useRef<AbortController | null>(null)
  const running = progress !== null

  const loadFile = async (file: File | undefined) => {
    if (!file) return
    try {
      setText(await file.text())
      setError(null)
    } catch {
      setError('Não foi possível ler o arquivo.')
    }
  }

  const run = async () => {
    setError(null)
    let game: ParsedGame
    let pgn: string
    try {
      const games = splitPgnGames(text)
      if (games.length === 0) throw new PgnError('Cole um PGN ou escolha um arquivo.')
      pgn = games[0]
      game = parsePgn(pgn)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return
    }

    const controller = new AbortController()
    abort.current = controller
    setProgress({ done: 0, total: game.moves.length + 1 })
    let engine: StockfishEngine | null = null
    try {
      engine = createStockfishWorkerEngine()
      const analysis = await analyzeGame(game, engine, {
        depth,
        signal: controller.signal,
        onProgress: (done, total) => setProgress({ done, total }),
      })
      onDone({ pgn, game, analysis })
    } catch (e) {
      if (!(e instanceof AnalysisCancelledError)) {
        setError(`Falha na análise: ${e instanceof Error ? e.message : String(e)}`)
      }
    } finally {
      engine?.terminate()
      abort.current = null
      setProgress(null)
    }
  }

  const multi = splitPgnGames(text).length > 1

  return (
    <section className="panel">
      <h2>Analisar uma partida</h2>
      <p className="muted">
        Cole o PGN ou escolha um arquivo <code>.pgn</code>. A análise roda no seu dispositivo,
        sem cadastro e sem enviar a partida para lugar nenhum.
      </p>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'[White "Você"]\n[Black "Adversário"]\n\n1. e4 e5 2. Nf3 ...'}
        rows={10}
        spellCheck={false}
        disabled={running}
      />
      {multi && (
        <p className="muted small">O texto tem mais de uma partida; a primeira será analisada.</p>
      )}

      <div className="row">
        <label className="btn ghost file">
          Escolher arquivo
          <input
            type="file"
            accept=".pgn,.txt,text/plain"
            hidden
            disabled={running}
            onChange={(e) => {
              void loadFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        <button className="btn ghost" onClick={() => setText(OPERA_GAME)} disabled={running}>
          Usar partida de exemplo
        </button>
        <label className="select">
          Profundidade
          <select value={depth} onChange={(e) => setDepth(Number(e.target.value))} disabled={running}>
            {DEPTH_CHOICES.map((p) => (
              <option key={p.id} value={p.depth}>
                {p.label} ({p.depth})
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted small">
        {depth <= 12
          ? 'Rápida serve para ter uma ideia: em testes com partidas reais, cerca de 1 em cada 3 lances muda de classe numa análise mais profunda. Para revisar com atenção, use Padrão ou mais.'
          : depth >= 22
            ? 'Máxima pode levar vários minutos no celular (mais de 10 em partidas longas). Dá para cancelar a qualquer momento.'
            : 'Quanto maior o nível, mais estável a classificação (e mais demorada a análise).'}
      </p>

      {error && <p className="error" role="alert">{error}</p>}

      {running ? (
        <div className="progress-wrap">
          <progress value={progress.done} max={progress.total} />
          <span className="small">
            Analisando posição {progress.done} de {progress.total}…
          </span>
          <button className="btn ghost" onClick={() => abort.current?.abort()}>Cancelar</button>
        </div>
      ) : (
        <button className="btn primary" onClick={() => void run()} disabled={!text.trim()}>
          Analisar partida
        </button>
      )}
    </section>
  )
}
