// Etapa 3.5 — Chrome real, ponta a ponta: instala o verificador pela interface, analisa a partida de exemplo (padrão),
// recusa arquivo adulterado (análise padrão intacta), reinstala, DESLIGA A REDE e verifica a partida (motor completo real,
// carregado do Cache Storage), confere selos/divergências, requisições (só mesmo domínio) e layout a 360 px (página inteira).
// Uso: node scripts/verifier-review-browser.mjs [pasta-das-capturas]
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const shots = process.argv[2] ?? 'e2e-shots'
mkdirSync(shots, { recursive: true })
const PORT = 4183
const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome'
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' })
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => String(d).includes('Local') && res())
  server.on('exit', () => rej(new Error('vite terminou')))
  setTimeout(() => rej(new Error('vite não subiu')), 30000)
})
const problems = []
const check = (c, m) => { console.log(c ? 'OK  ' : 'FAIL', m); if (!c) problems.push(m) }
const browser = await puppeteer.launch({ executablePath: chromePath, args: ['--no-sandbox'], headless: true })
try {
  const page = await browser.newPage()
  const logs = [], origins = new Set()
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/favicon|404/.test(m.text()) && logs.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`))
  page.on('request', (r) => { const u = new URL(r.url()); if (!['data:', 'blob:'].includes(u.protocol)) origins.add(u.origin) })
  await page.setViewport({ width: 360, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const cdp = await page.createCDPSession()
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' })
  const click = async (text, sel = 'button') => {
    for (const el of await page.$$(sel)) if ((await el.evaluate((n) => n.textContent)).includes(text)) return el.click()
    throw new Error(`botão "${text}" não encontrado`)
  }
  const waitText = (sel, t, ms = 60000) => page.waitForFunction((s, x) => document.querySelector(s)?.textContent.includes(x), { timeout: ms, polling: 100 }, sel, t)
  // B4 (360 px) na PÁGINA INTEIRA: (1) a viewport é mesmo 360 px (em emulação móvel ela cresce sozinha quando algo estoura,
  // então `innerWidth` precisa ser exatamente 360); (2) a largura do documento não passa de 360; (3) nenhum elemento sai da
  // tela; (4) tentar rolar para a direita não move a página; (5) botões da área do verificador com ≥ 44 px de altura.
  const layout = () => page.evaluate(() => {
    window.scrollTo(200, 0)
    const out = {
      innerW: innerWidth, docScrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth, scrolledX: window.scrollX,
      wide: [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > 360.5 || r.left < -0.5) }).map((e) => `${e.className?.toString?.() || e.tagName}:${Math.round(e.getBoundingClientRect().left)}-${Math.round(e.getBoundingClientRect().right)}`).slice(0, 8),
      small: [...document.querySelectorAll('.verify button')].filter((b) => b.getBoundingClientRect().height < 43.5).map((b) => b.textContent),
    }
    window.scrollTo(0, 0)
    return out
  })
  const checkWidth = async (what) => {
    const l = await layout()
    check(l.innerW === 360 && l.docScrollW <= 360 && l.bodyScrollW <= 360 && l.scrolledX === 0 && l.wide.length === 0 && l.small.length === 0,
      `B4 360 px, página inteira, ${what}: viewport ${l.innerW}, documento ${l.docScrollW}, rolagem horizontal ${l.scrolledX}, fora da tela ${JSON.stringify(l.wide)}, botões pequenos ${JSON.stringify(l.small)}`)
  }
  const stdJson = () => page.evaluate(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('chess-analyzer'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
    const names = [...db.objectStoreNames]; const tx = db.transaction(names[0]); const all = await new Promise((res) => { const r = tx.objectStore(names[0]).getAll(); r.onsuccess = () => res(r.result) })
    return all.map((g) => JSON.stringify({ m: g.analysis.moves, p: g.analysis.positions, v: g.analysis.verification?.status ?? null }))
  })
  const cachesNow = () => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('chess-analyzer-verifier-')).length)

  // 1) instala pela interface
  await click('Verificador', 'button.tab')
  await waitText('.vstate', 'Não instalado')
  await click('Baixar verificador')
  await waitText('.vstate', 'Instalado e pronto', 120000)
  check((await cachesNow()) === 1, 'verificador instalado pela interface (cache confirmado)')

  // 2) análise padrão
  await click('Analisar', 'button.tab')
  await click('Usar partida de exemplo'); await click('Analisar partida')
  await page.waitForSelector('.review', { timeout: 180000 })
  const nMoves = (await page.$$('.move-cell:not(.empty)')).length
  check(nMoves === 33, `análise padrão (Lite) concluída: ${nMoves} lances`)
  await waitText('.verify', 'Serão verificados', 20000)
  const preview = await page.$eval('.verify', (e) => e.textContent)
  check(/Verificado significa reanalisado com um motor mais forte e mais fundo; não significa certo/.test(preview), 'frase fixa de limite presente antes de verificar')
  console.log('     ', preview.match(/Serão verificados[^.]*\./)?.[0])
  await checkWidth('revisão padrão, antes de verificar')
  await page.screenshot({ path: `${shots}/revisao-1-pronta-360.png` })
  const stdBefore = (await stdJson())[0]

  // 3) arquivo adulterado: recusado, análise padrão intacta
  await page.evaluate(async () => {
    const c = await caches.open((await caches.keys()).find((k) => k.startsWith('chess-analyzer-verifier-')))
    const b = await (await c.match('verifier/stockfish-19-single.wasm')).blob()
    const x = new Uint8Array(await b.slice(1000, 1001).arrayBuffer())[0]
    await c.put('verifier/stockfish-19-single.wasm', new Response(new Blob([b.slice(0, 1000), new Uint8Array([x ^ 0xff]), b.slice(1001)]), { headers: { 'Content-Type': 'application/wasm', 'Content-Length': String(b.size) } }))
  })
  await click('Verificar lances duvidosos')
  await page.waitForSelector('.verify [role="alert"]', { timeout: 120000 })
  const alertTxt = await page.$eval('.verify [role="alert"]', (e) => e.textContent)
  check(/análise padrão não foi alterada/.test(alertTxt) && !/Verificação completa/.test(await page.$eval('.verify', (e) => e.textContent)), `adulterado: recusado com aviso ("${alertTxt.slice(0, 90)}…")`)
  check((await cachesNow()) === 0 && (await stdJson())[0] === stdBefore, 'adulterado: instalação apagada e análise padrão idêntica no histórico')
  await checkWidth('erro de arquivo adulterado')
  await page.screenshot({ path: `${shots}/revisao-2-adulterado-360.png` })

  // 4) reinstala (rede ligada), depois DESLIGA a rede
  await click('Abrir a aba Verificador')
  await checkWidth('aba Verificador')
  await waitText('.vstate', 'Não instalado')
  await click('Baixar verificador'); await waitText('.vstate', 'Instalado e pronto', 120000)
  await click('Histórico', 'button.tab'); await page.waitForSelector('.history-open'); await page.click('.history-open')
  await page.waitForSelector('.review'); await waitText('.verify', 'Serão verificados', 20000)
  await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
  const reqsBefore = [...origins]
  const t0 = Date.now()
  await click('Verificar lances duvidosos')
  await waitText('.verify', 'Verificação completa', 900000)
  const secs = (Date.now() - t0) / 1000
  check(true, `OFFLINE: verificação completa em ${secs.toFixed(0)} s (motor completo real, Chrome headless Linux x86 — não é celular)`)
  const vtxt = await page.$eval('.verify', (e) => e.textContent)
  console.log('     ', vtxt.replace(/\s+/g, ' ').slice(0, 600))
  check(/mistura, não substitui/.test(vtxt) && /Verificação concluída/.test(vtxt), 'resumo misto rotulado e mensagem de conclusão')
  check(JSON.stringify([...origins]) === JSON.stringify(reqsBefore) && [...origins].every((o) => o === `http://localhost:${PORT}`), `requisições só ao mesmo domínio: ${[...origins].join(', ')}`)
  const stdAfter = (await stdJson())[0]
  const [a, b] = [JSON.parse(stdBefore), JSON.parse(stdAfter)]
  check(a.m === undefined ? false : JSON.stringify(a.m) === JSON.stringify(b.m) && JSON.stringify(a.p) === JSON.stringify(b.p) && b.v === 'complete', 'histórico: moves/positions padrão idênticos e verificação guardada como "complete"')
  await checkWidth('verificação completa')
  await page.screenshot({ path: `${shots}/revisao-3-verificada-360.png` })

  // 5) alternância e selos
  await click('Verificada', 'button[aria-pressed]')
  const badges = await page.$$eval('.vbadge', (e) => e.length)
  check(badges > 0, `visão Verificada: ${badges} selos ✓ na lista`)
  await page.$$eval('.vbadge', (e) => e[0].closest('button').click())
  const card = await page.$eval('.movecard', (e) => e.textContent)
  check(/Verificado \(Stockfish completo, profundidade 22\)/.test(card), 'cartão do lance verificado mostra o selo com a profundidade')
  console.log('     ', card.replace(/\s+/g, ' ').slice(0, 300))
  await checkWidth('visão Verificada com cartão do lance')
  await page.screenshot({ path: `${shots}/revisao-4-selo-360.png` })
  await click('Padrão', 'button[aria-pressed]')
  check((await page.$$('.vbadge')).length === 0, 'volta à visão Padrão com um toque (sem selos)')

  // 6) persiste após recarregar
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await page.reload({ waitUntil: 'networkidle0' })
  await click('Histórico', 'button.tab'); await page.waitForSelector('.history-open'); await page.click('.history-open')
  await page.waitForSelector('.review'); await waitText('.verify', 'Verificação completa', 20000)
  check(true, 'após recarregar: a verificação completa continua na partida salva')
  await page.setViewport({ width: 1280, height: 800 })
  await page.screenshot({ path: `${shots}/revisao-5-desktop.png` })
  check(logs.length === 0, `sem erros/avisos no console ${logs.length ? JSON.stringify(logs) : ''}`)
} finally {
  await browser.close(); server.kill()
}
if (problems.length) { console.log(`\n${problems.length} falha(s)`); process.exit(1) }
console.log('\nTudo ok')
