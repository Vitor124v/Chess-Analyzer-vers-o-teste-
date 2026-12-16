import { useEffect, useState } from 'react'
import type { GameStore, SavedGame } from '../core/storage/index.ts'
import { playerName } from './labels.ts'

interface Props {
  store: GameStore
  /** Muda quando o histórico é alterado fora desta tela. */
  refreshKey: number
  onOpen: (game: SavedGame) => void
}

export function History({ store, refreshKey, onOpen }: Props) {
  const [games, setGames] = useState<SavedGame[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    store
      .list()
      .then((g) => alive && setGames(g))
      .catch(() => alive && setError('Não foi possível abrir o histórico neste navegador.'))
    return () => {
      alive = false
    }
  }, [store, refreshKey])

  const remove = async (id: string) => {
    await store.delete(id)
    setGames((g) => g?.filter((x) => x.id !== id) ?? g)
  }
  const clear = async () => {
    if (!window.confirm('Apagar todo o histórico? Isso não pode ser desfeito.')) return
    await store.clear()
    setGames([])
  }

  if (error) return <p className="error" role="alert">{error}</p>
  if (!games) return <p className="muted">Carregando…</p>

  return (
    <section className="panel">
      <div className="row between">
        <h2>Histórico</h2>
        {games.length > 0 && (
          <button className="btn ghost danger" onClick={() => void clear()}>Apagar tudo</button>
        )}
      </div>
      {games.length === 0 ? (
        <p className="muted">Nenhuma partida analisada ainda. As análises ficam salvas só neste dispositivo.</p>
      ) : (
        <ul className="history">
          {games.map((g) => (
            <li key={g.id}>
              <button className="history-open" onClick={() => onOpen(g)}>
                <strong>{playerName(g.headers, 'w')} × {playerName(g.headers, 'b')}</strong>
                <span className="muted small">
                  {new Date(g.createdAt).toLocaleString('pt-BR')} · {g.headers.Result ?? '*'} ·{' '}
                  {g.analysis.moves.length} lances · precisão média {g.analysis.summary.accuracy.w.toFixed(0)} /{' '}
                  {g.analysis.summary.accuracy.b.toFixed(0)}
                </span>
              </button>
              <button className="btn ghost danger" onClick={() => void remove(g.id)} aria-label="Apagar partida">
                Apagar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
