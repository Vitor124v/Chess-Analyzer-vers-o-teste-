import { describe, expect, it } from 'vitest'
import { AUTO_MAX_DEPTH, AUTO_MIN_DEPTH, pickDepth, samplePositions } from '../src/ui/autoDepth.ts'

describe('profundidade automática', () => {
  it('aparelho rápido e partida curta: vai ao máximo (22)', () => {
    expect(pickDepth(20, 40)).toBe(AUTO_MAX_DEPTH)
  })
  it('aparelho lento e partida longa: nunca abaixo de 16', () => {
    expect(pickDepth(5000, 130)).toBe(AUTO_MIN_DEPTH)
  })
  it('é monotônica: mais lento nunca escolhe profundidade maior', () => {
    let prev = 99
    for (const ms of [10, 50, 100, 300, 800, 2000, 8000]) {
      const d = pickDepth(ms, 60)
      expect(d).toBeLessThanOrEqual(prev)
      prev = d
    }
  })
  it('entradas inválidas caem no mínimo', () => {
    expect(pickDepth(NaN, 50)).toBe(AUTO_MIN_DEPTH)
    expect(pickDepth(0, 50)).toBe(AUTO_MIN_DEPTH)
    expect(pickDepth(100, 0)).toBe(AUTO_MIN_DEPTH)
  })
  it('amostra posições dentro da partida', () => {
    const fens = Array.from({ length: 41 }, (_, i) => `f${i}`)
    const s = samplePositions(fens)
    expect(s).toHaveLength(3)
    expect(s.every((x) => fens.includes(x))).toBe(true)
    expect(samplePositions(['a', 'b'])).toEqual(['a', 'b'])
  })
})
