import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BENCH_DIR, sha256 } from '../bench/lib/reference.ts'
import { FIXED, runValidation } from '../bench/validation-run.ts'

// Etapa 3.1: a validação única usa a configuração decidida antes e o resultado registrado é reproduzível.
describe('etapa 3.1: validação única (P2, Dv22)', () => {
  it('decisão e protocolo não foram alterados depois de fixados', () => {
    expect(sha256(readFileSync(`${BENCH_DIR}../docs/etapa-3.1-decisao.md`)))
      .toBe('772e24ae331b939c43c2f92701b0806887fa690abaef99efa8c90bdf0321a64f')
    expect(sha256(readFileSync(`${BENCH_DIR}../docs/etapa-3.1-protocolo.md`)))
      .toBe('98c9c7e3a88117e87a8e7708b394553004e4001c0d14fec2bfcfdc5bb48512e7')
    expect(FIXED).toEqual({ dv: 22, policy: 'P2' })
  })
  it('o resultado reproduz o snapshot gravado e G5.1–G5.4 conferem com ele', async () => {
    const out = await runValidation()
    const snap = JSON.parse(readFileSync(`${BENCH_DIR}expected/validation-3.1.json`, 'utf8'))
    expect(out).toEqual(snap)
    const v = out.validation
    expect(v.g5.g1).toBe(v.selectedAgree.verified >= v.selectedAgree.standard)
    expect(v.g5.g3).toBe(v.finalFlips.verified <= 0.6 * v.finalFlips.standard)
  })
})
