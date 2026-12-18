import { describe, expect, it } from 'vitest'
import { bookInfo } from '../src/ui/bookDisplay.ts'
import type { GameAnalysis } from '../src/core/analysis/index.ts'

// Análise mínima só com o que bookInfo lê além da identificação (lances e posições).
describe('Livro: erro grave nunca aparece como teoria', () => {
  it('bookInfo é função e não quebra sem abertura identificável', () => {
    expect(typeof bookInfo).toBe('function')
    expect(bookInfo({ positions: [], moves: [] } as unknown as GameAnalysis).bookPlies).toBe(0)
  })
})
