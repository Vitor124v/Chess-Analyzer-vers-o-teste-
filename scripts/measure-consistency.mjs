// Etapa 3.5, critérios C1–C3 (docs/etapa-3.5-plano.md): no Chrome real, por partida: análise padrão (Stockfish lite, d16) →
// seleção P2 → verifyGame REAL com o motor completo carregado do Cache Storage. Grava um JSON por partida com cada posição
// verificada (nós, valor, 1º lance) e o custo; a comparação com a referência é feita por scripts/compare-consistency.ts.
// Uso: node scripts/measure-consistency.mjs <pasta-de-saída> [partida ...]
import { spawn, execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const out = process.argv[2]; mkdirSync(out, { recursive: true })
const names = process.argv.slice(3).length ? process.argv.slice(3) : ['opera', 'imortal', 'evergreen', 'byrne_fischer', 'kasparov_topalov']
const PORT = 4184
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' })
await new Promise((res, rej) => { server.stdout.on('data', (d) => String(d).includes('Local') && res()); setTimeout(() => rej(new Error('vite')), 30000) })
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true, protocolTimeout: 3600000 })
const rssMiB = () => { try { return Number(execSync(`ps -o rss= -p $(pgrep -d, -f "chrome") 2>/dev/null | awk '{s+=$1} END {print s}'`, { shell: '/bin/bash' }).toString().trim() || 0) / 1024 } catch { return 0 } }
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await page.goto(`http://localhost:${PORT}/scripts/verifier-harness/measure.html`)
  await page.waitForFunction('window.ready === true', { timeout: 30000 })
  const t0 = Date.now()
  await page.evaluate(() => window.h.installer.install())
  console.log(`instalado em ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  for (const name of names) {
    const file = `${out}/${name}.json`
    if (existsSync(file)) { console.log(`${name}: já medida, pulando`); continue }
    const pgn = readFileSync(`bench/games/${name}.pgn`, 'utf8')
    const base = rssMiB(); let peak = base
    const timer = setInterval(() => { peak = Math.max(peak, rssMiB()) }, 1000)
    const tg = Date.now()
    const res = await page.evaluate(async (pgn) => {
      const h = window.h, game = h.parsePgn(pgn)
      const lite = h.createStockfishWorkerEngine()
      const ta = performance.now()
      const analysis = await h.analyzeGame(game, lite, { depth: 16 }); lite.terminate()
      const msStd = performance.now() - ta
      const sel = h.selectMoves(analysis, 'P2'), need = h.positionsNeeded(analysis, sel)
      const loaded = await h.loadVerifierEngine(h.installer, { verifyHash: true })
      const tv = performance.now()
      const v = await h.verifyGame(analysis, loaded.engine)
      const msVerify = performance.now() - tv
      loaded.dispose?.()
      return { name: analysis && game.headers?.White, status: v.status, selected: sel.length, positionsNeeded: need.length, totalMoves: analysis.moves.length,
        msStd, msVerify, cost: { positions: v.cost.positions, nodes: v.cost.nodes, ms: v.cost.ms }, positions: v.positions }
    }, pgn)
    clearInterval(timer)
    res.game = name; res.rssBaselineMiB = base; res.rssPeakMiB = peak; res.wallSeconds = (Date.now() - tg) / 1000
    writeFileSync(file, JSON.stringify(res))
    console.log(`${name}: ${res.status}, ${res.selected} lances, ${res.cost.positions} posições, ${res.cost.nodes} nós, verificação ${(res.msVerify / 1000).toFixed(0)} s, RSS pico ${peak.toFixed(0)} MiB (base ${base.toFixed(0)})`)
  }
} finally { await browser.close(); server.kill() }
