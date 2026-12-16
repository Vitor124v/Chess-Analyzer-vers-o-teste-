import { describe, expect, it } from 'vitest'
import {
  moveEvidence, STABILITY_WINDOW, type PositionEval,
} from '../src/core/analysis/index.ts'

// Regras de evidência e de confiança com posições montadas à mão (sem motor):
// o objetivo é provar a LÓGICA (nunca rotular como firme o que oscilou, etc.).
// A medição com dados reais do motor está em tests/bench.test.ts.

const iter = (depth: number, whiteWinPct: number, bestMove: string | null) => ({ depth, whiteWinPct, bestMove })
const pos = (whiteWinPct: number, iterations?: ReturnType<typeof iter>[], extra: Partial<PositionEval> = {}): PositionEval => ({
  fen: 'x', whiteWinPct, depth: 16, bestMove: 'a2a3', pv: [], iterations, ...extra,
})
const mv = (classification: 'best' | 'good' | 'brilliant' | 'blunder' | 'excellent' | 'inaccuracy' | 'mistake') =>
  ({ color: 'w' as const, uci: 'e2e4', classification })

describe('moveEvidence', () => {
  it('xeque-mate dado: provado pelas regras', () => {
    const ev = moveEvidence(mv('best'), pos(50, [iter(16, 50, 'e2e4')]), pos(100, undefined, { terminal: 'checkmate' }))
    expect(ev).toMatchObject({ level: 'proven', confidence: 'firm' })
  })

  it('mesma classe nas últimas profundidades: calculado e firme', () => {
    const depths = [13, 14, 15, 16]
    const before = pos(50, depths.map((d) => iter(d, 50, 'e2e4')))
    const after = pos(50, depths.map((d) => iter(d, 50, 'a7a6')))
    const ev = moveEvidence(mv('best'), before, after)
    expect(STABILITY_WINDOW).toBe(4)
    expect(ev).toMatchObject({ level: 'calculated', confidence: 'firm' })
    expect(ev.byDepth).toHaveLength(4)
  })

  it('classe que oscila entre profundidades: provisória (nunca firme)', () => {
    // antes: 50 em todas; depois: a perda do lance (branco) vai de 0 a 25 p.p. conforme a profundidade
    const depths = [13, 14, 15, 16]
    const before = pos(50, depths.map((d) => iter(d, 50, 'a2a3')))
    const after = pos(25, [13, 14, 15, 16].map((d, i) => iter(d, [50, 48, 30, 25][i], 'a7a6')))
    const ev = moveEvidence(mv('blunder'), before, after)
    expect(ev.confidence).toBe('provisional')
    expect(new Set(ev.byDepth.map((d) => d.cls)).size).toBeGreaterThan(1)
    expect(ev.byDepth.at(-1)!.cls).toBe('blunder') // a classe mostrada é a da última profundidade
  })

  it('sem iterações guardadas (análise antiga): confiança desconhecida, nunca firme', () => {
    const ev = moveEvidence(mv('good'), pos(50), pos(50))
    expect(ev).toMatchObject({ level: 'calculated', confidence: 'unknown', byDepth: [] })
  })

  it('menos profundidades que a janela: desconhecida', () => {
    const before = pos(50, [iter(15, 50, 'a2a3'), iter(16, 50, 'a2a3')])
    const after = pos(50, [iter(15, 50, 'a7a6'), iter(16, 50, 'a7a6')])
    expect(moveEvidence(mv('good'), before, after).confidence).toBe('unknown')
  })

  it('Brilhante é sempre heurístico, mesmo com classe-base firme', () => {
    const depths = [13, 14, 15, 16]
    const before = pos(50, depths.map((d) => iter(d, 50, 'e2e4')))
    const after = pos(50, depths.map((d) => iter(d, 50, 'a7a6')))
    expect(moveEvidence(mv('brilliant'), before, after)).toMatchObject({ level: 'heuristic', confidence: 'firm' })
  })

  it('só alinha profundidades que as duas posições têm em comum', () => {
    const before = pos(50, [10, 11, 12, 13, 14, 15, 16].map((d) => iter(d, 50, 'a2a3')))
    const after = pos(50, [12, 13, 14, 15, 16].map((d) => iter(d, 50, 'a7a6')))
    expect(moveEvidence(mv('good'), before, after).byDepth.map((d) => d.depth)).toEqual([13, 14, 15, 16])
  })
})
