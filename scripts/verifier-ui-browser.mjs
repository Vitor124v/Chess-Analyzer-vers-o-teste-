// Chrome real: a aba "Verificador" do app de verdade (Vite dev server + download real de ~95 MiB), em tela de celular
// (360×640) e de desktop. Confere estados, progresso, cancelamento, verificação, remoção com confirmação, layout
// (sem rolagem horizontal, alvos de toque ≥ 44 px) e que a aba de análise continua funcionando.
// Uso: node scripts/verifier-ui-browser.mjs [pasta-das-capturas]
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const shots = process.argv[2] ?? 'e2e-shots'
mkdirSync(shots, { recursive: true })
const PORT = 4182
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
  const logs = []
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/favicon|404/.test(m.text()) && logs.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`))
  await page.setViewport({ width: 360, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' })
  const label = () => page.$eval('.vstate', (e) => e.textContent)
  const waitLabel = (t, ms = 60000) => page.waitForFunction((x) => document.querySelector('.vstate')?.textContent.includes(x), { timeout: ms, polling: 50 }, t)
  const click = async (text) => {
    for (const el of await page.$$('button')) if ((await el.evaluate((n) => n.textContent)).includes(text)) return el.click()
    throw new Error(`botão "${text}" não encontrado`)
  }
  const layout = () => page.evaluate(() => {
    const small = [...document.querySelectorAll('.verifier button')].filter((b) => b.getBoundingClientRect().height < 43.5).map((b) => b.textContent)
    const over = [...document.querySelectorAll('.verifier *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).map((e) => e.className || e.tagName)
    return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, small, over }
  })
  const cachesNow = () => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('chess-analyzer-verifier-')).length)

  await click('Verificador')
  await waitLabel('Não instalado')
  let l = await layout()
  check(l.scrollW <= l.innerW && l.small.length === 0 && l.over.length === 0, `celular 360 px, não instalado: sem rolagem horizontal, botões ≥ 44 px (${JSON.stringify(l)})`)
  await page.screenshot({ path: `${shots}/verificador-1-nao-instalado-360.png` })

  // Cancelar no meio do download real
  await click('Baixar verificador')
  await page.waitForFunction(() => { const p = document.querySelector('.verifier progress'); return p && p.value > 8 }, { timeout: 60000, polling: 50 })
  const mid = await page.evaluate(() => ({ label: document.querySelector('.vstate').textContent, txt: document.querySelector('.progress-wrap').textContent, v: document.querySelector('.verifier progress').value }))
  check(mid.label.includes('Baixando') && /MiB \(\d+%\)/.test(mid.txt), `durante o download: "${mid.label}", ${mid.txt}`)
  l = await layout()
  check(l.scrollW <= l.innerW && l.over.length === 0, 'celular, durante o download: sem rolagem horizontal')
  await page.screenshot({ path: `${shots}/verificador-2-baixando-360.png` })
  await click('Cancelar')
  await page.waitForFunction(() => document.querySelector('.vnotice')?.textContent.includes('Cancelado'), { timeout: 30000, polling: 50 })
  check((await label()).includes('Não instalado') && (await cachesNow()) === 0, 'cancelar no meio: "Cancelado. Nada foi instalado", nenhum cache restante')

  // Instalação completa
  const t0 = Date.now()
  await click('Baixar verificador')
  await waitLabel('Instalado e pronto', 90000)
  const inst = await page.evaluate(() => document.querySelector('.verifier').textContent)
  check(/Verificador instalado e confirmado/.test(inst) && /Stockfish 19 WASM/.test(inst) && (await cachesNow()) === 1, `instalado em ${((Date.now() - t0) / 1000).toFixed(1)} s; só aparece "pronto" com o cache confirmado`)
  l = await layout()
  check(l.scrollW <= l.innerW && l.small.length === 0 && l.over.length === 0, `celular, instalado: sem rolagem horizontal, botões ≥ 44 px (${JSON.stringify(l)})`)
  await page.screenshot({ path: `${shots}/verificador-3-instalado-360.png` })

  // Verificação de integridade
  await click('Verificar integridade')
  await page.waitForFunction(() => document.querySelector('.vnotice')?.textContent.includes('Íntegro'), { timeout: 60000, polling: 50 })
  check(true, 'verificação de integridade: resultado "Íntegro"')

  // Recarregar a página: o estado vem do armazenamento, não da memória da tela
  await page.reload({ waitUntil: 'networkidle0' })
  await click('Verificador')
  await waitLabel('Instalado e pronto')
  check(true, 'após recarregar a página: continua "Instalado e pronto" (estado lido do armazenamento)')

  // Remoção com confirmação
  await click('Remover…')
  const dlg = await page.$eval('.vconfirm', (e) => e.textContent)
  check(/Remover o verificador completo/.test(dlg) && (await cachesNow()) === 1, 'remover pede confirmação e nada foi apagado ainda')
  await page.screenshot({ path: `${shots}/verificador-4-confirmar-360.png` })
  await click('Manter')
  check((await cachesNow()) === 1 && (await label()).includes('Instalado e pronto'), '"Manter" preserva a instalação')
  await click('Remover…'); await click('Sim, remover')
  await waitLabel('Não instalado')
  check((await cachesNow()) === 0 && (await page.$eval('.vnotice', (e) => e.textContent)).includes('removido'), 'confirmando: removido, nenhum cache do verificador restante')

  // Desktop
  await page.setViewport({ width: 1280, height: 800 })
  l = await layout()
  check(l.scrollW <= l.innerW, 'desktop 1280 px: sem rolagem horizontal')
  await page.screenshot({ path: `${shots}/verificador-5-desktop.png` })

  // A aba de análise continua funcionando
  await click('Analisar')
  const hasAnalyze = await page.evaluate(() => /Usar partida de exemplo/.test(document.body.textContent))
  check(hasAnalyze, 'aba "Analisar" continua presente e funcional (a análise ponta a ponta é coberta por scripts/e2e.mjs)')
  check(logs.length === 0, `sem erros/avisos no console ${logs.length ? JSON.stringify(logs) : ''}`)
} finally {
  await browser.close()
  server.kill()
}
if (problems.length) { console.log(`\n${problems.length} falha(s)`); process.exit(1) }
console.log('\nTudo ok')
