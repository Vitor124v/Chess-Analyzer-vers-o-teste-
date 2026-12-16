import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import {
  classifyMove, cpToWinPct, THRESHOLDS, detectSacrifice, formatScore, materialBalance,
  moveAccuracy, scoreToWinPct, summarize, type MoveAnalysis,
} from '../src/core/analysis/index.ts'

// Testes de funções puras (matemática e regras). Nenhum resultado do
// motor é simulado aqui; o motor real é exercitado em engine.test.ts e game.test.ts.

describe('winProbability', () => {
  it('cp 0 = 50%, simétrico e monotônico', () => {
    expect(cpToWinPct(0)).toBeCloseTo(50, 5)
    expect(cpToWinPct(200) + cpToWinPct(-200)).toBeCloseTo(100, 5)
    expect(cpToWinPct(300)).toBeGreaterThan(cpToWinPct(100))
    expect(cpToWinPct(100)).toBeCloseTo(59.1, 0) // valor calculado pela fórmula (ver teste de valores fixos)
  })
  it('mate vira 0 ou 100', () => {
    expect(scoreToWinPct({ type: 'mate', value: 2 })).toBe(100)
    expect(scoreToWinPct({ type: 'mate', value: -2 })).toBe(0)
  })
  it('precisão: 100 sem perda, cai com a perda, nunca sai de 0–100', () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 0)
    expect(moveAccuracy(10)).toBeLessThan(moveAccuracy(2))
    expect(moveAccuracy(100)).toBeGreaterThanOrEqual(0)
  })
})

describe('fórmulas: valores fixos (docs/FORMULAS.md)', () => {
  // Valores calculados à parte, em Python, a partir das fórmulas publicadas em
  // https://lichess.org/page/accuracy. Se uma constante mudar, estes testes falham.
  it('cpToWinPct', () => {
    const want: [number, number][] = [
      [0, 50], [100, 59.10258971916128], [-100, 40.89741028083871],
      [300, 75.11255009383484], [1000, 97.54474363414323], [-2000, 0.06331562304224292],
    ]
    for (const [cp, win] of want) expect(cpToWinPct(cp)).toBeCloseTo(win, 10)
  })
  it('moveAccuracy (e a limitação a 0–100, decisão do projeto)', () => {
    const want: [number, number][] = [
      [0, 99.9999], [2, 91.3961772409771], [5, 79.81704006344074],
      [10, 63.582619307109724], [20, 40.020427005686074], [50, 8.530271914344398],
    ]
    for (const [loss, acc] of want) expect(moveAccuracy(loss)).toBeCloseTo(acc, 8)
    expect(moveAccuracy(100)).toBe(0) // a fórmula daria -1.84
  })
  it('limites de classificação do projeto', () => {
    expect(THRESHOLDS).toEqual({ excellent: 2, good: 5, inaccuracy: 10, mistake: 20 })
  })
})

describe('classifyMove', () => {
  const base = { playedBest: false, sacrifice: false, moverWinPctAfter: 60 }
  it('respeita os limites', () => {
    expect(classifyMove({ ...base, playedBest: true, winPctLoss: 0 })).toBe('best')
    expect(classifyMove({ ...base, winPctLoss: 2 })).toBe('excellent')
    expect(classifyMove({ ...base, winPctLoss: 2.1 })).toBe('good')
    expect(classifyMove({ ...base, winPctLoss: 5.1 })).toBe('inaccuracy')
    expect(classifyMove({ ...base, winPctLoss: 10.1 })).toBe('mistake')
    expect(classifyMove({ ...base, winPctLoss: 20.1 })).toBe('blunder')
  })
  it('brilhante exige sacrifício, perda mínima e posição não perdida', () => {
    expect(classifyMove({ ...base, sacrifice: true, playedBest: true, winPctLoss: 0 })).toBe('brilliant')
    expect(classifyMove({ ...base, sacrifice: true, winPctLoss: 5 })).toBe('good')
    expect(classifyMove({ ...base, sacrifice: true, playedBest: true, winPctLoss: 0, moverWinPctAfter: 30 })).toBe('best')
  })
})

describe('material e sacrifício', () => {
  it('conta material', () => {
    expect(materialBalance(new Chess(), 'w')).toBe(0)
    expect(materialBalance(new Chess('4k3/8/8/8/8/8/8/4KQ2 w - - 0 1'), 'w')).toBe(9)
  })
  // Aqui só se testa a contagem de material sobre uma variante dada.
  it('dama por um peão, depois de a variante fechar a troca, é sacrifício', () => {
    const f = '3k4/3p4/8/8/8/8/8/3QK3 w - - 0 1'
    expect(detectSacrifice(f, 'd1d7', ['d8d7', 'e1e2'], 'w')).toBe(true)
  })
  it('troca equilibrada não é sacrifício', () => {
    const g = '3k4/3q4/8/8/8/8/8/3QK3 w - - 0 1'
    expect(detectSacrifice(g, 'd1d7', ['d8d7', 'e1e2'], 'w')).toBe(false)
  })
  it('captura do adversário ainda sem resposta não conta (leitura conservadora)', () => {
    const f = '3k4/3p4/8/8/8/8/8/3QK3 w - - 0 1'
    expect(detectSacrifice(f, 'd1d7', ['d8d7'], 'w')).toBe(false)
  })
})

describe('summarize e formatScore', () => {
  it('médias e contagens por cor', () => {
    const mk = (color: 'w' | 'b', classification: MoveAnalysis['classification'], accuracy: number) =>
      ({ color, classification, accuracy }) as MoveAnalysis
    const s = summarize([mk('w', 'best', 100), mk('b', 'blunder', 20), mk('w', 'good', 80)])
    expect(s.accuracy.w).toBe(90)
    expect(s.accuracy.b).toBe(20)
    expect(s.counts.w.best).toBe(1)
    expect(s.counts.b.blunder).toBe(1)
  })
  it('formata avaliações', () => {
    expect(formatScore({ type: 'cp', value: 34 })).toBe('+0.34')
    expect(formatScore({ type: 'cp', value: -120 })).toBe('-1.20')
    expect(formatScore({ type: 'mate', value: 3 })).toBe('M3')
    expect(formatScore({ type: 'mate', value: -2 })).toBe('-M2')
    expect(formatScore(undefined)).toBe('—')
  })
})
