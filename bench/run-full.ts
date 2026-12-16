// Uso: node bench/run-full.ts [saida.json]
import { writeFileSync } from 'node:fs'
import { computeBaselineFull } from './baseline-full.ts'

const b = await computeBaselineFull()
const pct = (a: number, t: number) => `${a}/${t} (${Math.round((100 * a) / t)}%)`
console.log(`Referência independente: ${b.reference.full} d${b.reference.maxDepth}, ${b.reference.positions} posições\n`)
const row = (k: string, c: (typeof b)['liteD24VsFullD24']) =>
  `${k.padEnd(10)} | ${pct(c.bestMoveAgree, c.bestMoveTotal)} | ${c.meanAbsWinDelta} / ${c.p95AbsWinDelta} / ${c.maxAbsWinDelta} | ${pct(c.classDiffers, c.movesTotal)} | ${c.severeFlips}`
console.log('análise padrão (lite) x completo d24\nprof       | melhor lance igual | |Δwin%| média/p95/máx | classe ≠ | erro↔não-erro')
console.log(row('lite d24', b.liteD24VsFullD24))
for (const [k, c] of Object.entries(b.liteVsFullD24)) console.log(row(k, c))
console.log('\nclasse estável x completo d24 (conjunto | estáveis | acerto | provisórias | acerto | erro↔não-erro fora das estáveis)')
for (const [k, sets] of Object.entries(b.evidenceVsFullD24)) {
  for (const [sn, r] of Object.entries(sets)) {
    console.log(`${k} ${sn.padEnd(10)} | ${pct(r.firm, r.firm + r.provisional)} | ${pct(r.firmAgree, r.firm)} | ${r.provisional} | ${pct(r.provisionalAgree, r.provisional)} | ${r.severeFlipsNotFirm}/${r.severeFlips}`)
  }
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(b, null, 2) + '\n')
