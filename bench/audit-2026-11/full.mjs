// Lite (1,8 MB) vs completo (99 MB) em 40 posições: concordância do melhor lance e velocidade
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { readFileSync, writeFileSync } from 'node:fs'
const require = createRequire('/home/claude/chess-analyzer/')
const sf = require('stockfish')
const lite = sf.findEngine('lite-single'), full = sf.findEngine('single')
console.log('motores:', lite.split('/').pop(), '|', full.split('/').pop())
const fens = Object.keys(JSON.parse(readFileSync(new URL('./games.json', import.meta.url))).sample)
function run(path, fen, d) { return new Promise((res) => {
  const c = spawn(process.execPath, [path], { stdio: 'pipe' }); let last = null, t = 0, id = ''
  createInterface({ input: c.stdout }).on('line', (l) => {
    if (l.startsWith('id name')) id = l
    if (l === 'readyok') { t = Date.now(); c.stdin.write(`position fen ${fen}\ngo depth ${d}\n`) }
    if (l.startsWith('info depth') && / score (cp|mate) /.test(l) && !/(lower|upper)bound/.test(l)) { const s = /score (cp|mate) (-?\d+)/.exec(l); last = { t: s[1], v: +s[2], n: +/nodes (\d+)/.exec(l)[1], pv: / pv (\S+)/.exec(l)?.[1] } }
    if (l.startsWith('bestmove')) { c.kill(); res({ ...last, ms: Date.now() - t, id }) } })
  c.stdin.write('uci\nsetoption name Threads value 1\nsetoption name Hash value 32\nisready\n') }) }
const out = []
let i = 0
await Promise.all([0, 1].map(async () => { while (i < fens.length) { const f = fens[i++]
  const [l16, l20, f16, f20] = [await run(lite, f, 16), await run(lite, f, 20), await run(full, f, 16), await run(full, f, 20)]
  out.push({ f, l16, l20, f16, f20 }); if (out.length % 10 === 0) console.log('ok', out.length) } }))
writeFileSync(new URL('./full.json', import.meta.url).pathname, JSON.stringify(out))
