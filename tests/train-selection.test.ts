import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BENCH_DIR, loadGames, loadReference, sha256 } from '../bench/lib/reference.ts'
import { refLookup, VALIDATION_GAMES } from '../bench/measure.ts'
import { guarded, runTrainSelection, trainFens } from '../bench/train-selection.ts'

// Etapa 3.1: a escolha de Dv/política usa só o treino; o resultado é reproduzível e a regra foi aplicada como fixada.
describe('etapa 3.1: seleção só no treino', () => {
  it('a validação é bloqueada: posição exclusiva da validação lança erro', () => {
    const allowed = trainFens()
    const g = guarded(refLookup(loadReference('lite')), allowed)
    const val = loadGames().filter((x) => VALIDATION_GAMES.includes(x.name))
    const only = val.flatMap((x) => x.game.moves.map((m) => m.fenAfter)).find((f) => !allowed.has(f))!
    expect(() => g(only, 16)).toThrow(/BLOQUEADO/)
    expect(() => g([...allowed][1], 16)).not.toThrow()
  })

  it('o protocolo não foi alterado depois de fixado', () => {
    const h = sha256(readFileSync(`${BENCH_DIR}../docs/etapa-3.1-protocolo.md`))
    expect(h).toBe('98c9c7e3a88117e87a8e7708b394553004e4001c0d14fec2bfcfdc5bb48512e7')
  })

  it('o resultado reproduz o snapshot e a decisão segue a regra', async () => {
    const out = await runTrainSelection()
    const snap = JSON.parse(readFileSync(`${BENCH_DIR}expected/train-selection.json`, 'utf8'))
    expect(out).toEqual(snap)
    const p1 = out.results.filter((r) => r.policy === 'P1')
    const first = p1.find((r) => r.g5.all)
    expect(first?.dv).toBe(out.decision?.dv)
  })
})
