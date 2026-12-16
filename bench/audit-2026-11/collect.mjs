import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { GAMES, expand } from './games.mjs'
const require = createRequire('/home/claude/chess-analyzer/')
const enginePath = require('stockfish').findEngine('lite-single')
const OUT = new URL('./iter.jsonl', import.meta.url).pathname
const MAXD = 24

function search(fen, goArgs, { hash = 32, maxMs = 180000 } = {}) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [enginePath], { stdio: 'pipe' })
    const iters = []; let best = null; const t0 = Date.now()
    const timer = setTimeout(() => { c.kill(); resolve({ iters, best, timeout: true, ms: Date.now() - t0 }) }, maxMs)
    createInterface({ input: c.stdout }).on('line', (l) => {
      if (l === 'readyok') c.stdin.write(`position fen ${fen}\ngo ${goArgs}\n`)
      else if (l.startsWith('info depth') && / score (cp|mate) /.test(l) && !/(lower|upper)bound/.test(l)) {
        const g = (re) => { const m = re.exec(l); return m ? m[1] : null }
        const sc = /score (cp|mate) (-?\d+)/.exec(l)
        iters.push({ d: +g(/depth (\d+)/), sd: +g(/seldepth (\d+)/), t: sc[1], v: +sc[2], n: +g(/nodes (\d+)/), ms: +g(/time (\d+)/), pv: (/ pv (.*)$/.exec(l)?.[1] ?? '').split(' ').slice(0, 8) })
      } else if (l.startsWith('bestmove')) { best = l.split(' ')[1]; clearTimeout(timer); c.kill(); resolve({ iters, best, ms: Date.now() - t0 }) }
    })
    c.stdin.write(`uci\nsetoption name Hash value ${hash}\nisready\n`)
  })
}
async function pool(items, n, fn) {
  let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k) } }))
}

const moves = Object.keys(GAMES).flatMap(expand)
const fens = [...new Set(moves.flatMap((m) => [m.before, m.after]))]
// retomada: lê o que já foi gravado
const doneF = new Set(), doneP = new Set()
if (existsSync(OUT)) for (const l of readFileSync(OUT, 'utf8').split('\n')) { if (!l) continue; try { const r = JSON.parse(l); (r.k === 'f' ? doneF : doneP).add(r.key) } catch {} }
const todoF = fens.filter((f) => !doneF.has(f))
const todoP = moves.filter((m) => !doneP.has(`${m.before}|${m.uci}`))
console.log(`posições ${fens.length} (faltam ${todoF.length}); lances ${moves.length} (faltam ${todoP.length})`)
const t0 = Date.now(); let n = 0
await pool(todoF, 2, async (fen) => {
  const res = await search(fen, `depth ${MAXD}`)
  appendFileSync(OUT, JSON.stringify({ k: 'f', key: fen, res }) + '\n')
  if (++n % 20 === 0) console.log(`fase1 +${n} ${((Date.now() - t0) / 1000).toFixed(0)}s`)
})
n = 0
await pool(todoP, 2, async (m) => {
  const key = `${m.before}|${m.uci}`
  const res = await search(m.before, `depth 16 searchmoves ${m.uci}`)
  appendFileSync(OUT, JSON.stringify({ k: 'p', key, res }) + '\n')
  if (++n % 40 === 0) console.log(`fase2 +${n} ${((Date.now() - t0) / 1000).toFixed(0)}s`)
})
console.log('BLOCO CONCLUÍDO', ((Date.now() - t0) / 1000).toFixed(0) + 's')
