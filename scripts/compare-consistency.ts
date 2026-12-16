// Compara as medições do Chrome (scripts/measure-consistency.mjs) com a referência congelada (bench/, só leitura).
//  C1: por posição verificada, nós/valor/1º lance == iteração 22 de d24-full.
//  C2: por partida (as que têm snapshot individual) e no total das cinco partidas == bench/expected/validation-3.1.json.
//      O total do snapshot conta POSIÇÕES ÚNICAS (FEN) entre as partidas: aqui as posições repetidas entre partidas são
//      deduplicadas por FEN, seus nós entram uma só vez e as repetições precisam ser idênticas entre as partidas.
// Exige exatamente as cinco partidas esperadas (arquivo ausente ou extra = falha). Código de saída 0 somente se tudo passa.
// Uso: node --experimental-strip-types scripts/compare-consistency.ts <pasta-das-medições>
import { readFileSync, readdirSync } from 'node:fs'
import { iterAt, loadReference } from '../bench/lib/reference.ts'

const EXPECTED = ['byrne_fischer', 'evergreen', 'imortal', 'kasparov_topalov', 'opera']
const dir = process.argv[2]
if (!dir) { console.error('uso: compare-consistency.ts <pasta>'); process.exit(2) }
const ref = loadReference('full')
const snap = JSON.parse(readFileSync('bench/expected/validation-3.1.json', 'utf8'))
let ok = true
const line = (c: boolean, m: string) => { console.log(c ? 'OK  ' : 'FALHA', m); if (!c) ok = false }

const present = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort()
const missing = EXPECTED.filter((n) => !present.includes(n)), extra = present.filter((n) => !EXPECTED.includes(n))
line(missing.length === 0 && extra.length === 0, `arquivos: exatamente as 5 partidas esperadas (${EXPECTED.join(', ')})${missing.length ? `; AUSENTES: ${missing}` : ''}${extra.length ? `; EXTRAS: ${extra}` : ''}`)

interface Rec { nodes: number; type: string; value: number; pv0: string; games: string[] }
const unique = new Map<string, Rec>()   // FEN -> primeira medição (valor na perspectiva de quem joga)
let selectedSum = 0, rawPositions = 0, rawNodes = 0

for (const name of EXPECTED.filter((n) => present.includes(n))) {
  const r = JSON.parse(readFileSync(`${dir}/${name}.json`, 'utf8'))
  line(r.game === name, `${name}: o arquivo declara a partida "${r.game}"`)
  line(r.status === 'complete', `${name}: status ${r.status}`)
  const bad: string[] = []
  let n = 0
  for (const [fen, p] of Object.entries<any>(r.positions)) {
    n++; rawPositions++; rawNodes += p.nodes
    const sign = fen.split(' ')[1] === 'b' ? -1 : 1 // PositionEval guarda o valor na perspectiva das brancas; a referência, na de quem joga
    const mine = { nodes: p.nodes as number, type: p.score?.type as string, value: sign * p.score?.value, pv0: p.pv?.[0] as string }
    const rp = ref.get(fen), it = rp && iterAt(rp, 22)
    if (!it || it.d !== 22) bad.push(`${fen}: sem iteração 22 na referência`)
    else if (mine.nodes !== it.n || mine.type !== it.t || mine.value !== it.v || mine.pv0 !== it.pv[0])
      bad.push(`${fen}: Chrome nós=${mine.nodes} ${mine.type}${mine.value} pv0=${mine.pv0} | ref nós=${it.n} ${it.t}${it.v} pv0=${it.pv[0]}`)
    const prev = unique.get(fen)
    if (!prev) unique.set(fen, { ...mine, games: [name] })
    else {
      prev.games.push(name)
      const same = prev.nodes === mine.nodes && prev.type === mine.type && prev.value === mine.value && prev.pv0 === mine.pv0
      line(same, `FEN repetida entre ${prev.games.join(' e ')} idêntica (nós/valor/1º lance): ${fen}${same ? ` — ${mine.nodes} nós` : ` — DIFERE: ${JSON.stringify(prev)} vs ${JSON.stringify(mine)}`}`)
    }
  }
  line(bad.length === 0, `C1 ${name}: ${n - bad.length}/${n} posições idênticas à iteração 22 de d24-full${bad.length ? '\n   ' + bad.join('\n   ') : ''}`)
  const sv = snap.validationPerGame[name]
  if (sv) line(r.selected === sv.selected && r.cost.positions === sv.positionsVerified && r.cost.nodes === sv.nodesVerifier,
    `C2 ${name} (snapshot individual): selecionados ${r.selected}/${sv.selected}, posições ${r.cost.positions}/${sv.positionsVerified}, nós ${r.cost.nodes}/${sv.nodesVerifier}`)
  else console.log(`     C2 ${name}: sem snapshot individual (só entra no total das cinco): selecionados ${r.selected}, posições ${r.cost.positions}, nós ${r.cost.nodes}`)
  selectedSum += r.selected
  console.log(`     C3 ${name}: análise padrão ${(r.msStd / 1000).toFixed(1)} s; verificação ${(r.msVerify / 1000).toFixed(1)} s (${(r.msVerify / r.cost.positions / 1000).toFixed(2)} s/posição); RSS base ${r.rssBaselineMiB.toFixed(0)} → pico ${r.rssPeakMiB.toFixed(0)} MiB (todo o Chrome)`)
}

if (missing.length === 0 && extra.length === 0) {
  const a = snap.allFiveGames
  const uniqNodes = [...unique.values()].reduce((s, x) => s + x.nodes, 0)
  const shared = [...unique.entries()].filter(([, x]) => x.games.length > 1)
  console.log(`     soma bruta por partida: ${rawPositions} posições, ${rawNodes} nós; repetidas entre partidas: ${shared.length} FEN(s) (${rawPositions - unique.size} repetições)`)
  line(selectedSum === a.selected, `C2 cinco partidas, lances selecionados: ${selectedSum}/${a.selected}`)
  line(unique.size === a.positionsVerified, `C2 cinco partidas, posições ÚNICAS (FEN): ${unique.size}/${a.positionsVerified}`)
  line(uniqNodes === a.nodesVerifier, `C2 cinco partidas, nós das posições únicas (cada uma uma vez): ${uniqNodes}/${a.nodesVerifier}`)
}
console.log(ok ? '\nC1 e C2 atendidos' : '\nC1/C2 NÃO atendidos (ver FALHA acima; nenhum critério foi alterado)')
process.exit(ok ? 0 : 1)
