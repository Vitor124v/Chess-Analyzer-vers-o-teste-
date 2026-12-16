// O Stockfish WASM rodando no Chrome real (Web Worker, como no app) dá os MESMOS resultados
// que a referência gerada em Node? Compara valor, nós e variante, iteração por iteração (d12).
// Uso: npm run build && node scripts/browser-repro.mjs
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const PORT = 4180
const DEPTH = 12
const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome'
const ref = readFileSync('bench/reference/d24-lite.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
const sample = ref.filter((p) => p.iters.length).sort((a, b) => (a.fen < b.fen ? -1 : 1)).filter((_, i) => i % 24 === 0)

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' })
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => String(d).includes('Local') && res())
  server.on('exit', () => rej(new Error('vite preview terminou')))
  setTimeout(() => rej(new Error('vite preview não subiu')), 20000)
})
const browser = await puppeteer.launch({ executablePath: chromePath, args: ['--no-sandbox'], headless: true })
let bad = 0
try {
  const page = await browser.newPage()
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' })
  const live = await page.evaluate(async (fens, depth) => {
    const w = new Worker('stockfish-19-lite-single.js')
    const lines = []
    let wake = null
    w.onmessage = (e) => { lines.push(e.data); wake?.() }
    const until = async (pred) => { for (;;) { if (lines.some(pred)) return; await new Promise((r) => (wake = r)) } }
    const send = (c) => w.postMessage(c)
    send('uci'); await until((l) => l === 'uciok')
    // mesmas opções do app
    send('setoption name Threads value 1'); send('setoption name Hash value 32'); send('setoption name UCI_ShowWDL value true')
    const out = {}
    for (const fen of fens) {
      lines.length = 0
      send('ucinewgame'); send('isready'); await until((l) => l === 'readyok')
      lines.length = 0
      send(`position fen ${fen}`); send(`go depth ${depth}`)
      await until((l) => String(l).startsWith('bestmove'))
      out[fen] = lines.filter((l) => /^info depth \d+ .* score (cp|mate) /.test(l) && !/(lower|upper)bound/.test(l)).map((l) => {
        const sc = /score (cp|mate) (-?\d+)/.exec(l)
        return { d: +/depth (\d+)/.exec(l)[1], t: sc[1], v: +sc[2], n: +/nodes (\d+)/.exec(l)[1], pv: (/ pv (.*)$/.exec(l)?.[1] ?? '').split(' ').slice(0, 8) }
      })
    }
    w.terminate()
    return out
  }, sample.map((p) => p.fen), DEPTH)
  for (const p of sample) {
    const want = JSON.stringify(p.iters.filter((i) => i.d <= DEPTH))
    const got = JSON.stringify(live[p.fen])
    if (want !== got) { bad++; console.log('FAIL', p.fen) }
  }
  console.log(`${sample.length - bad}/${sample.length} posições idênticas à referência (valor, nós, variante, d1..d${DEPTH}) no Chrome`)
} finally {
  await browser.close(); server.kill()
}
process.exit(bad ? 1 : 0)
