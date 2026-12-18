import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { GameAnalysis } from '../src/core/analysis/index.ts'
import { explainMove, type CoachInput } from '../src/coach/index.ts'

/** Monta uma análise mínima (sem motor): FEN antes, lance jogado, e as variantes do "motor" escritas à mão e checadas pelo chess.js. */
function setup(fen: string, played: string, pvBefore: string[], pvAfter: string[], o: Partial<CoachInput> & { white?: [number, number] } = {}) {
  const c = new Chess(fen)
  const san = c.move({ from: played.slice(0, 2), to: played.slice(2, 4), promotion: played[4] }).san
  const after = c.fen()
  const [wb, wa] = o.white ?? [50, 50]
  const analysis = {
    depth: 16,
    positions: [
      { fen, whiteWinPct: wb, depth: 16, bestMove: pvBefore[0] ?? null, pv: pvBefore },
      { fen: after, whiteWinPct: wa, depth: 16, bestMove: pvAfter[0] ?? null, pv: pvAfter },
    ],
  } as unknown as GameAnalysis
  const bestUci = pvBefore[0] ?? null
  const bc = new Chess(fen)
  const bestSan = bestUci ? bc.move({ from: bestUci.slice(0, 2), to: bestUci.slice(2, 4), promotion: bestUci[4] }).san : null
  const input: CoachInput = {
    index: 0, classification: 'good', winPctLoss: 0, playedBest: bestUci === played, bestMoveUci: bestUci === played ? null : bestUci,
    bestMoveSan: bestUci === played ? null : bestSan, moverWinPctBefore: fen.includes(' w ') ? wb : 100 - wb,
    moverWinPctAfter: fen.includes(' w ') ? wa : 100 - wa, sacrifice: false, uci: played, san, ...o,
  }
  return { analysis, input }
}
const text = (e: ReturnType<typeof explainMove>) => e!.sections.map((s) => `${s.title}: ${s.text}`).join('\n')
const ids = (e: ReturnType<typeof explainMove>, line?: string) => e!.findings.filter((f) => !line || f.facts.line === line).map((f) => f.id)

describe('treinador inteligente: padrões confirmados por lances legais', () => {
  it('garfo de cavalo: cita as duas peças e o ganho de material', () => {
    const { analysis, input } = setup('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7', ['d5c7', 'e8d7', 'c7a8'], ['e8d7', 'c7a8'], { classification: 'best', playedBest: true, white: [60, 99] })
    const e = explainMove(analysis, input, 0)!
    expect(ids(e, 'played')).toContain('fork')
    expect(text(e)).toMatch(/Garfo/)
    expect(text(e)).toContain('a torre em a8')
    expect(text(e)).toMatch(/ganham 5 pontos/)
  })

  it('controle: lance seguro não afirma peça à mercê', () => {
    const { analysis, input } = setup('4k3/8/3p4/8/8/8/3Q4/4K3 w - - 0 1', 'd2e3', ['d2d6'], ['d6e5'], { classification: 'blunder', winPctLoss: 40, white: [70, 20] })
    // jogada Qe3 não perde nada: caso de controle (nada é afirmado)
    const e0 = explainMove(analysis, input, 0)!
    expect(ids(e0)).not.toContain('hanging')
  })

  it('dama em e5 atacada por peão d6 e capturada: hanging verificado', () => {
    const { analysis, input } = setup('4k3/8/3p4/8/8/4Q3/8/4K3 w - - 0 1', 'e3e5', ['e3d4'], ['d6e5'], { classification: 'blunder', winPctLoss: 45, white: [75, 20] })
    const e = explainMove(analysis, input, 0)!
    expect(ids(e, undefined)).toContain('hanging')
    expect(text(e)).toContain('a dama em e5')
    expect(text(e)).toContain('Melhor alternativa')
    expect(text(e)).toMatch(/Qd4/)
  })

  it('mate em 1: reconhece o mate e não chama de erro', () => {
    const { analysis, input } = setup('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', 'a1a8', ['a1a8'], [], { classification: 'best', playedBest: true, white: [90, 100] })
    const e = explainMove(analysis, input, 0)!
    expect(ids(e, 'played')).toContain('mate')
    expect(text(e)).toMatch(/xeque-mate em 1 lance/)
    expect(text(e).toLowerCase()).not.toMatch(/erro|imprecis/)
  })

  it('cravada criada pelo lance (torre crava o cavalo no rei)', () => {
    const { analysis, input } = setup('4k3/4n3/8/8/8/8/8/R4K2 w - - 0 1', 'a1e1', ['a1e1'], ['e8d7'], { classification: 'best', playedBest: true })
    const e = explainMove(analysis, input, 0)!
    expect(ids(e, 'played')).toContain('pin')
    expect(text(e)).toMatch(/cravada: o cavalo em e7 fica preso ao rei/i)
  })

  it('ataque descoberto com xeque', () => {
    const { analysis, input } = setup('4k3/8/8/8/4N3/8/8/4RK2 w - - 0 1', 'e4c5', ['e4c5'], ['e8d8'], { classification: 'best', playedBest: true })
    const e = explainMove(analysis, input, 0)!
    expect(ids(e, 'played')).toContain('discovered')
    expect(text(e)).toMatch(/Ataque descoberto.*o rei/)
  })

  it('oportunidade perdida: havia mate em 1 e o jogador fez outro lance', () => {
    const { analysis, input } = setup('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', 'e1d2', ['a1a8'], ['g8f8'], { classification: 'blunder', winPctLoss: 60, white: [100, 40] })
    const e = explainMove(analysis, input, 0)!
    expect(ids(e, 'best')).toContain('mate')
    expect(text(e)).toMatch(/Perdeu um xeque-mate em 1/)
    expect(text(e)).toMatch(/Ra8#/)
  })

  it('sem padrão confirmado: texto neutro e honesto', () => {
    const { analysis, input } = setup('4k3/8/8/8/8/8/4K3/8 w - - 0 1', 'e2e3', ['e2d3'], ['e8d8'], { classification: 'inaccuracy', winPctLoss: 6, white: [55, 49] })
    const e = explainMove(analysis, input, 0)!
    expect(e.neutral).toBe(true)
    expect(text(e)).toMatch(/Não consegui confirmar/)
  })

  it('livro: não procura erro, cita teoria', () => {
    const { analysis, input } = setup('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4', ['e2e4'], ['e7e5'], { classification: 'best', playedBest: true })
    const e = explainMove(analysis, input, 1)!
    expect(e.headline).toBe('Lance de livro')
    expect(text(e)).toMatch(/teoria/)
    expect(text(e).toLowerCase()).not.toMatch(/erro|perdeu/)
  })

  it('consistência: classes positivas nunca falam em erro; negativas nunca elogiam', () => {
    const pos = setup('4k3/8/3p4/8/8/4Q3/8/4K3 w - - 0 1', 'e3d4', ['e3d4'], ['e8d7'], { classification: 'best', playedBest: true })
    expect(text(explainMove(pos.analysis, pos.input, 0)).toLowerCase()).not.toMatch(/\berro\b|imprecis|perdeu/)
    const neg = setup('4k3/8/3p4/8/8/4Q3/8/4K3 w - - 0 1', 'e3e5', ['e3d4'], ['d6e5'], { classification: 'mistake', winPctLoss: 12, white: [75, 20] })
    expect(text(explainMove(neg.analysis, neg.input, 0)).toLowerCase()).not.toMatch(/boa decisão|ótimo/)
  })

  it('PV ilegal é cortada: nada além do verificado é afirmado', () => {
    const { analysis, input } = setup('4k3/8/8/8/8/4Q3/8/4K3 w - - 0 1', 'e3e5', ['e3e5'], ['a1a8', 'h7h5'], { classification: 'good', white: [90, 90] })
    const e = explainMove(analysis, input, 0)!
    expect(ids(e)).not.toContain('hanging')
    expect(ids(e)).not.toContain('material-loss')
  })

  it('cache: a mesma análise/lance devolve o mesmo objeto', () => {
    const { analysis, input } = setup('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', 'a1a8', ['a1a8'], [], { classification: 'best', playedBest: true })
    expect(explainMove(analysis, input, 0)).toBe(explainMove(analysis, input, 0))
  })
})
