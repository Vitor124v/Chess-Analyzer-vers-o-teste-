// Teste de ponta a ponta no Chrome real: roda o build com o Worker do Stockfish de verdade.
// Uso: npm run build && node scripts/e2e.mjs [pasta-das-capturas]
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const shots = process.argv[2] ?? 'e2e-shots'
mkdirSync(shots, { recursive: true })
const PORT = 4179
const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome'

// Node direto (sem npx) para que server.kill() encerre o Vite de verdade.
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' })
server.stderr.on('data', (d) => process.stderr.write(d))
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => String(d).includes('Local') && res())
  server.on('exit', () => rej(new Error('vite preview terminou')))
  setTimeout(() => rej(new Error('vite preview não subiu')), 20000)
})

const problems = []
const check = (cond, msg) => { console.log(cond ? 'OK  ' : 'FAIL', msg); if (!cond) problems.push(msg) }
const browser = await puppeteer.launch({ executablePath: chromePath, args: ['--no-sandbox'], headless: true })
try {
  const page = await browser.newPage()
  const logs = []
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`))
  await page.setViewport({ width: 1280, height: 900 })
  const url = `http://localhost:${PORT}/`
  await page.goto(url, { waitUntil: 'networkidle0' })

  const clickText = async (sel, text) => {
    const els = await page.$$(sel)
    for (const el of els) if ((await el.evaluate((n) => n.textContent)).includes(text)) return el.click()
    throw new Error(`não achei ${sel} com "${text}"`)
  }

  await clickText('button', 'Usar partida de exemplo')
  await page.select('select', '12')
  await page.screenshot({ path: `${shots}/1-analisar.png` })
  await clickText('button', 'Analisar partida')
  await page.waitForSelector('.review', { timeout: 120000 })
  await new Promise((r) => setTimeout(r, 400))

  const info = await page.evaluate(() => ({
    cells: document.querySelectorAll('.move-cell:not(.empty)').length,
    pieces: document.querySelectorAll('.board cg-board piece').length,
    allPieces: [...document.querySelectorAll('.board piece')].map((n) => `${n.className}@${n.parentElement?.tagName}`).filter((c) => !c.endsWith('@CG-BOARD')),
    acc: [...document.querySelectorAll('.acc-value')].map((n) => n.textContent),
    title: document.querySelector('.review-title h2')?.textContent,
    brilliant: [...document.querySelectorAll('.move-cell.cls-brilliant .san')].map((n) => n.textContent),
  }))
  console.log(info)
  check(info.cells === 33, '33 lances na lista')
  check(info.pieces === 32, '32 peças no tabuleiro inicial')
  check(info.acc.length === 2 && info.acc.every((a) => Number(a) > 0), 'precisões exibidas')
  check(info.brilliant.join() === 'Qb8+', 'Qb8+ marcado como brilhante')

  await page.keyboard.press('End')
  await new Promise((r) => setTimeout(r, 400))
  const end = await page.evaluate(() => ({
    label: document.querySelector('.evalbar-label')?.textContent,
    card: document.querySelector('.movecard-title')?.textContent,
    pieces: document.querySelectorAll('.board cg-board piece').length,
  }))
  console.log(end)
  check(end.label === '#', 'fim: xeque-mate (#) na barra de avaliação')
  check(/Rd8#/.test(end.card ?? ''), 'cartão do último lance mostra Rd8#')
  const ev = await page.evaluate(() => ({
    levels: [...document.querySelectorAll('.evidence .ev')].map((n) => n.textContent),
    text: document.querySelector('.evidence')?.textContent ?? '',
    summary: [...document.querySelectorAll('.summary p')].map((n) => n.textContent).join(' | '),
  }))
  check(ev.levels[0] === 'Provado' && /regras do jogo/.test(ev.text), 'xeque-mate rotulado como Provado (regras do jogo)')
  check(/Provado = decorre das regras/.test(ev.summary) && /classe provisória|Nenhuma classe provisória/.test(ev.summary), 'resumo mostra a legenda e a contagem de classes provisórias')
  check(end.pieces < 32, 'peças mudaram ao navegar')
  await page.screenshot({ path: `${shots}/2-revisao-fim.png` })
  // um lance calculado mostra o selo "Calculado" e a confiança da classe
  await page.keyboard.press('ArrowLeft')
  await new Promise((r) => setTimeout(r, 300))
  const calc = await page.evaluate(() => [...document.querySelectorAll('.evidence .ev')].map((n) => n.textContent))
  check(calc[0] === 'Calculado' && /classe (estável|provisória)/.test(calc[1] ?? ''), 'lance calculado mostra selo e confiança')

  await page.keyboard.press('Home')
  for (let i = 0; i < 18; i++) await page.keyboard.press('ArrowRight')
  await new Promise((r) => setTimeout(r, 400))
  await page.screenshot({ path: `${shots}/3-revisao-lance18.png` })

  // histórico persiste após recarregar
  await page.reload({ waitUntil: 'networkidle0' })
  await clickText('button.tab', 'Histórico')
  await page.waitForSelector('.history li', { timeout: 5000 })
  check((await page.$$('.history li')).length === 1, 'histórico tem 1 partida após recarregar')
  await page.click('.history-open')
  await page.waitForSelector('.review')
  check((await page.$$('.move-cell:not(.empty)')).length === 33, 'partida salva reabre com análise')

  // celular
  await page.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 })
  // O modo celular recarrega a página: reabre a partida pelo histórico.
  await page.waitForSelector('button.tab')
  await clickText('button.tab', 'Histórico')
  await page.waitForSelector('.history-open')
  await page.click('.history-open')
  await page.waitForSelector('.review .board cg-board piece')
  await new Promise((r) => setTimeout(r, 400))
  const boardW = await page.$eval('.board', (n) => n.getBoundingClientRect().width)
  check(boardW >= 280, `tabuleiro com largura útil no celular (${Math.round(boardW)}px)`)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  check(!overflow, 'sem rolagem horizontal no celular (390px)')
  await page.screenshot({ path: `${shots}/4-celular.png`, fullPage: true })

  // instalável + offline: manifest válido, service worker ativo, e análise com a rede desligada
  await page.setViewport({ width: 1280, height: 900 })
  await page.goto(url, { waitUntil: 'networkidle0' })
  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    const m = await (await fetch('./manifest.webmanifest')).json()
    return { active: reg.active?.state, name: m.name, icons: m.icons.length, display: m.display }
  })
  console.log(sw)
  check(sw.active === 'activated' && sw.display === 'standalone' && sw.icons === 3, 'service worker ativo e manifest válido')
  await page.reload({ waitUntil: 'networkidle0' }) // agora a página é controlada pelo service worker
  await page.setOfflineMode(true)
  await page.reload({ waitUntil: 'load' })
  await clickText('button', 'Usar partida de exemplo')
  await page.select('select', '12')
  await clickText('button', 'Analisar partida')
  await page.waitForSelector('.review', { timeout: 120000 })
  check((await page.$$('.move-cell:not(.empty)')).length === 33, 'OFFLINE: abre o app e analisa a partida sem internet')
  await page.setOfflineMode(false)

  check(logs.length === 0, `sem erros/avisos no console ${logs.length ? JSON.stringify(logs) : ''}`)
} finally {
  await browser.close()
  server.kill()
}
if (problems.length) { console.error(`\n${problems.length} falha(s)`); process.exit(1) }
console.log('\nTudo certo.')
