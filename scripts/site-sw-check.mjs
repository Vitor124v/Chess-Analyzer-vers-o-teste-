// Chrome real sobre o site com verificador (npm run build:site): o service worker fica ativo, o cache offline
// automático tem 13 arquivos e o verificador (~95 MiB) NÃO é guardado por ele, mas é servido corretamente.
import { spawn } from 'node:child_process'
import puppeteer from 'puppeteer-core'
const PORT = 4182
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' })
await new Promise((res, rej) => { server.stdout.on('data', (d) => String(d).includes('Local') && res()); setTimeout(() => rej(new Error('x')), 20000) })
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true })
try {
  const p = await b.newPage()
  await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' })
  await p.evaluate(() => navigator.serviceWorker.ready)
  await p.reload({ waitUntil: 'networkidle0' })
  const r = await p.evaluate(async () => {
    const ctrl = !!navigator.serviceWorker.controller
    const m = await (await fetch('/verifier/manifest.json', { cache: 'no-store' })).json()
    const w = await fetch('/verifier/stockfish-19-single.wasm', { cache: 'no-store' })
    const len = Number(w.headers.get('content-length')); await w.body.cancel()
    const cached = []
    for (const k of await caches.keys()) for (const q of await (await caches.open(k)).keys()) cached.push(q.url)
    return { ctrl, engine: m.engineId, len, cacheCount: cached.length, verifierCached: cached.filter((u) => u.includes('verifier')) }
  })
  console.log(JSON.stringify(r))
  console.log(r.ctrl && r.cacheCount === 13 && r.verifierCached.length === 0 && r.len === 99169054 ? 'OK SW ativo, 13 arquivos em cache, verificador fora do cache do SW' : 'FAIL')
} finally { await b.close(); server.kill() }
