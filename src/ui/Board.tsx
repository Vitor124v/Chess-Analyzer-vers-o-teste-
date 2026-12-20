import { Chessground } from 'chessground'
import type { Api } from 'chessground/api'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { useEffect, useRef } from 'react'
import 'chessground/assets/chessground.base.css'
import 'chessground/assets/chessground.brown.css'
import 'chessground/assets/chessground.cburnett.css'

interface Props {
  fen: string
  orientation: 'white' | 'black'
  /** Lance que levou à posição, em UCI (ex.: "e2e4"). */
  lastMoveUci?: string
  /** Seta com o melhor lance do motor, em UCI. */
  bestMoveUci?: string | null
  /** Desenhos extras do treinador (setas e círculos). */
  shapes?: DrawShape[]
  /** Modo de exploração: o usuário pode mover as peças da cor da vez. */
  /** Tabuleiro de exploração (aceita arrastar peças quando `movable` está definido). Fixo durante a vida do componente. */
  interactive?: boolean
  movable?: { color: 'white' | 'black'; dests: Map<Key, Key[]>; onMove: (from: string, to: string) => void }
}

const toKeys = (uci?: string | null): Key[] | undefined =>
  uci && uci.length >= 4 ? [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key] : undefined

/** Tabuleiro somente leitura (chessground, GPLv3). */
export function Board({ fen, orientation, lastMoveUci, bestMoveUci, shapes: extra, movable, interactive = false }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)

  useEffect(() => {
    if (!host.current) return
    api.current = Chessground(host.current, {
      viewOnly: !interactive,
      coordinates: true,
      animation: { enabled: true, duration: 150 },
    })
    return () => {
      api.current?.destroy()
      api.current = null
    }
  }, [interactive])

  useEffect(() => {
    const best = toKeys(bestMoveUci)
    const shapes: DrawShape[] = [...(best ? [{ orig: best[0], dest: best[1], brush: 'green' } as DrawShape] : []), ...(extra ?? [])]
    api.current?.set({
      fen,
      orientation,
      lastMove: toKeys(lastMoveUci),
      drawable: { autoShapes: shapes },
      turnColor: movable?.color,
      movable: movable
        ? { free: false, color: movable.color, dests: movable.dests, showDests: true, events: { after: (o, d) => movable.onMove(o, d) } }
        : { free: false, color: undefined, dests: new Map() },
    })
  }, [fen, orientation, lastMoveUci, bestMoveUci, extra, movable])

  return <div className="board" ref={host} />
}
