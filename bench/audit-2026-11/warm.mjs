// Reproduz o uso do app: UM motor por partida, posições em sequência, SEM ucinewgame, Hash 32 (memória acumulada).
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { writeFileSync } from 'node:fs'
import { GAMES, expand } from './games.mjs'
const require = createRequire('/home/claude/chess-analyzer/')
const enginePath = require('stockfish').findEngine('lite-single')
const D = 16
async function runGame(name) {
  const mv = expand(name); const fens = [mv[0].before, ...mv.map((m) => m.after)]
  const out = {}
  const c = spawn(process.execPath, [enginePath], { stdio: 'pipe' })
  const rl = createInterface({ input: c.stdout }); let cur = null, resolveNext = null
  rl.on('line', (l) => {
    if (l === 'readyok') resolveNext?.()
    if (l.startsWith('info depth') && / score (cp|mate) /.test(l) && !/(lower|upper)bound/.test(l)) {
      const sc = /score (cp|mate) (-?\d+)/.exec(l); cur = { d: +/depth (\d+)/.exec(l)[1], t: sc[1], v: +sc[2], pv: (/ pv (.*)$/.exec(l)?.[1] ?? '').split(' ').slice(0, 4) }
    }
    if (l.startsWith('bestmove')) resolveNext?.(l)
  })
  const wait = () => new Promise((r) => (resolveNext = r))
  c.stdin.write('uci\nsetoption name Threads value 1\nsetoption name Hash value 32\nisready\n'); await wait()
  for (const f of fens) {
    cur = null; c.stdin.write(`position fen ${f}\ngo depth ${D}\n`); await wait()
    out[f] = cur
  }
  c.kill(); return out
}
const names = Object.keys(GAMES); const res = {}; let i = 0
await Promise.all([0, 1].map(async () => { while (i < names.length) { const n = names[i++]; Object.assign(res, await runGame(n)); console.log('ok', n) } }))
writeFileSync(new URL('./warm.json', import.meta.url).pathname, JSON.stringify(res))
