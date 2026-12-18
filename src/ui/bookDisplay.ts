// Exibição de "Livro" (teoria de abertura). Só apresentação: não altera a análise, a classificação, a precisão nem nada guardado.
// Usa a camada de aberturas (4.2-B) sobre a base Lichess; calculado na hora, nunca persistido.
import type { GameAnalysis } from '../core/analysis/index.ts'
import { identifyOpening } from '../core/openings/index.ts'

export interface BookInfo {
  /** Lances 1..bookPlies estão dentro de uma abertura catalogada (0 = nenhum). */
  bookPlies: number
  name?: string
  eco?: string
}

export const NO_BOOK_INFO: BookInfo = { bookPlies: 0 }

/** Livro = todos os lances até a posição catalogada mais profunda da partida (`matchPly`). */
export function bookInfo(analysis: GameAnalysis): BookInfo {
  try {
    const o = identifyOpening(analysis)
    if (o.status !== 'identified' || typeof o.matchPly !== 'number' || o.matchPly < 1) return NO_BOOK_INFO
    // Um lance que o motor considera Erro ou Capivarada nunca é mostrado como "Livro", mesmo catalogado na base.
    const severe = analysis.moves.find((m) => m.ply <= o.matchPly! && (m.classification === 'mistake' || m.classification === 'blunder'))
    const bookPlies = severe ? severe.ply - 1 : o.matchPly
    if (bookPlies < 1) return NO_BOOK_INFO
    return { bookPlies, name: o.name, eco: o.eco }
  } catch {
    return NO_BOOK_INFO
  }
}
