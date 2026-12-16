// Uso: node bench/run.ts [saida.json]  — imprime as tabelas e (opcional) grava o JSON.
import { writeFileSync } from 'node:fs'
import { computeBaseline } from './measure.ts'

const b = await computeBaseline()
const pct = (a: number, t: number) => `${a}/${t} (${Math.round((100 * a) / t)}%)`
console.log(`Motor da referência: ${b.manifest.engineId}, ${b.manifest.positions} posições, até d${b.manifest.maxDepth}\n`)
console.log('prof | melhor lance = d24 | |Δwin%| média / p95 / máx | pos. Δ>5 | classe ≠ d24 | erro↔não-erro')
for (const [k, c] of Object.entries(b.depthTable)) {
  console.log(
    `${k.padEnd(4)} | ${pct(c.bestMoveAgree, c.bestMoveTotal)} | ${c.meanAbsWinDelta} / ${c.p95AbsWinDelta} / ${c.maxAbsWinDelta} | ${c.positionsWithDeltaOver5} | ${pct(c.classDiffers, c.movesTotal)} | ${c.severeFlips}`,
  )
}
console.log('\nconfiança da classe (regra: mesma classe nas últimas 4 profundidades) x referência d24')
console.log('prof | conjunto | firmes | acerto firmes | provisórias | acerto provisórias | provados | sem dado | erro↔não-erro fora das firmes')
for (const [k, sets] of Object.entries(b.evidence)) {
  for (const [sn, r] of Object.entries(sets)) {
    console.log(
      `${k.padEnd(3)} | ${sn.padEnd(10)} | ${pct(r.firm, r.firm + r.provisional)} | ${pct(r.firmAgree, r.firm)} | ${r.provisional} | ${pct(r.provisionalAgree, r.provisional)} | ${r.proven} | ${r.unknown} | ${r.severeFlipsNotFirm}/${r.severeFlips}`,
    )
  }
}
const w = b.coldVsWarmD16
console.log(`\nfrio x quente (d16): melhor lance diferente em ${pct(w.bestMoveDiffers, w.positionsCompared)}; |Δwin%| média ${w.meanAbsWinDelta}; classe diferente ${pct(w.classDiffers, w.movesTotal)}; erro↔não-erro ${w.severeFlips}`)
const f = b.liteVsFull
console.log(`\nlite x completo (${f.positions} posições, ref. ${f.reference}):`, f.bestMoveAgreement)
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(b, null, 2) + '\n')
