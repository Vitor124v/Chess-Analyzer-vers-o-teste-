// Exploração (não faz parte da regressão): qual regra de estabilidade separa bem as
// classes que a busca mais funda confirma das que ela muda? Treino x validação por partida.
import { classesByDepth } from '../src/core/analysis/stability.ts'
import { loadManifest, loadReference } from './lib/reference.ts'
import { analyzeAll, baseClass, refIterations, refLookup } from './measure.ts'

const ref = loadReference(), man = loadManifest(), lookup = refLookup(ref), iters = refIterations(ref)
const truth = await analyzeAll(lookup, 24, man.engineId, iters)
const TRAIN = new Set(['opera', 'imortal', 'evergreen'])
const severe = (c: string) => c === 'mistake' || c === 'blunder'
type Rule = { name: string; k: number; firm: (ds: ReturnType<typeof classesByDepth>) => boolean }
const rules: Rule[] = []
for (const K of [2, 3, 4, 5, 6]) {
  rules.push({ name: `mesma classe nas últimas ${K}`, k: K, firm: (ds) => ds.length >= K && ds.every((d) => d.cls === ds.at(-1)!.cls) })
  rules.push({ name: `mesma gravidade (erro/não) nas últimas ${K}`, k: K, firm: (ds) => ds.length >= K && ds.every((d) => severe(d.cls) === severe(ds.at(-1)!.cls)) })
}
for (const r of [1, 2, 3, 5]) for (const K of [3, 5]) {
  rules.push({ name: `variação da perda ≤ ${r} p.p. nas últimas ${K}`, k: K, firm: (ds) => ds.length >= K && Math.max(...ds.map((d) => d.loss)) - Math.min(...ds.map((d) => d.loss)) <= r })
}
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%`.padStart(4) : '  - ')

for (const D of (process.argv[2] ? [Number(process.argv[2])] : [12, 16, 20])) {
  const a = await analyzeAll(lookup, D, man.engineId, iters)
  console.log(`\n=== d${D} ===`)
  for (const set of ['treino', 'validação'] as const) {
    console.log(`-- ${set}`)
    console.log('regra | firmes | acerto firmes (classe=d24) | acerto provisórias | erros-trocas pegas | gravidade=d24 nas firmes')
    for (const rule of rules) {
      let n = 0, firm = 0, firmOk = 0, provOk = 0, flips = 0, flipsFlagged = 0, firmSevOk = 0
      for (const [name, g] of a) {
        if ((set === 'treino') !== TRAIN.has(name)) continue
        g.moves.forEach((m, i) => {
          const t = truth.get(name)!.moves[i]
          const all = classesByDepth(g.positions[i], g.positions[i + 1], m.color, m.uci, 6)
          const ds = all.slice(-rule.k)
          const ok = baseClass(m) === baseClass(t)
          const isFirm = rule.firm(ds)
          n++
          if (isFirm) { firm++; if (ok) firmOk++; if (severe(baseClass(m)) === severe(baseClass(t))) firmSevOk++ } else if (ok) provOk++
          if (severe(baseClass(m)) !== severe(baseClass(t))) { flips++; if (!isFirm) flipsFlagged++ }
        })
      }
      console.log(`${rule.name.padEnd(46)} | ${pct(firm, n)} | ${pct(firmOk, firm)} | ${pct(provOk, n - firm)} | ${flipsFlagged}/${flips} | ${pct(firmSevOk, firm)}`)
    }
  }
}
