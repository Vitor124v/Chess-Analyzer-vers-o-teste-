import { describe, expect, it } from 'vitest'
import { coachLines, criticalMoments, type CoachMove } from '../src/ui/coach.ts'

const mv = (o: Partial<CoachMove> = {}): CoachMove => ({
  ply: 10, color: 'w', san: 'Bd3', classification: 'mistake', winPctLoss: 14.2, bestMoveSan: 'Nxe5',
  playedBest: false, moverWinPctBefore: 62, moverWinPctAfter: 48, sacrifice: false, ...o,
})

describe('treinador (frases por regras)', () => {
  it('erro: cita o lance, o melhor do motor, a chance antes/depois e a perda', () => {
    const t = coachLines(mv(), false).map((l) => l.text).join(' ')
    expect(t).toContain('Bd3 foi um erro')
    expect(t).toContain('O motor preferia Nxe5')
    expect(t).toContain('62% → 48%')
    expect(t).toContain('−14,2 p.p.')
  })
  it('números são "calculated"; interpretações são "rule"', () => {
    const l = coachLines(mv({ moverWinPctBefore: 70, moverWinPctAfter: 30 }), false)
    expect(l[0].kind).toBe('calculated')
    expect(l.slice(1).every((x) => x.kind === 'rule')).toBe(true)
    expect(l.length).toBeGreaterThan(1)
  })
  it('livro: só uma frase de regra, sem apontar erro', () => {
    const l = coachLines(mv(), true)
    expect(l).toHaveLength(1)
    expect(l[0].kind).toBe('rule')
    expect(l[0].text).toContain('teoria')
  })
  it('melhor lance e brilhante não falam em perda', () => {
    for (const c of ['best', 'brilliant'] as const) {
      const t = coachLines(mv({ classification: c, winPctLoss: 0, playedBest: true, bestMoveSan: null }), false).map((l) => l.text).join(' ')
      expect(t).not.toContain('p.p.')
    }
  })
  it('sacrifício em erro gera aviso de regra; sem melhor lance não inventa', () => {
    const l = coachLines(mv({ sacrifice: true, bestMoveSan: null }), false)
    expect(l.some((x) => x.text.includes('material') && x.kind === 'rule')).toBe(true)
    expect(l[0].text).not.toContain('preferia')
  })
})

describe('momentos críticos', () => {
  const moves = [
    mv({ ply: 1, winPctLoss: 30 }), mv({ ply: 2, winPctLoss: 1 }), mv({ ply: 7, winPctLoss: 9 }), mv({ ply: 8, winPctLoss: 20 }),
    mv({ ply: 9, winPctLoss: 5 }), mv({ ply: 12, winPctLoss: 4.9 }), mv({ ply: 15, winPctLoss: 12 }), mv({ ply: 16, winPctLoss: 7 }),
  ]
  it('ignora livro e perdas < 5, pega as maiores e devolve em ordem de jogo', () => {
    const r = criticalMoments(moves, 2, 3)
    expect(r.map((c) => c.ply)).toEqual([8, 15, 7].sort((a, b) => a - b))
    expect(criticalMoments(moves, 2).every((c) => c.loss >= 5 && c.ply > 2)).toBe(true)
  })
  it('limite padrão 5 e lista vazia quando nada passa do mínimo', () => {
    expect(criticalMoments(moves, 0).length).toBeLessThanOrEqual(5)
    expect(criticalMoments([mv({ winPctLoss: 1 })], 0)).toEqual([])
  })
})
