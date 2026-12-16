// Chrome real: baixa o verificador de verdade (~95 MiB) pelo instalador do app, confere SHA-256, guarda no
// Cache Storage, carrega o motor por blob:, reproduz a referência, funciona OFFLINE, recusa arquivo adulterado,
// cancela sem sobras, remove, e só fala com o próprio site. Mede tempo e memória (Chrome desktop, não celular).
// Uso: node scripts/verifier-browser.mjs
import { spawn } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const PORT = 4181
const DEPTH = 12
const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome'
const ref = readFileSync('bench/reference/d24-full.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
const sample = ref.filter((p) => p.iters.length && p.iters.some((i) => i.d === DEPTH)).sort((a, b) => (a.fen < b.fen ? -1 : 1)).filter((_, i) => i % 48 === 0)
const expected = Object.fromEntries(sample.map((p) => [p.fen, p.iters.find((i) => i.d === DEPTH)]))

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' })
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => String(d).includes('Local') && res())
  server.on('exit', () => rej(new Error('vite terminou')))
  setTimeout(() => rej(new Error('vite não subiu')), 30000)
})

const problems = []
const check = (c, m) => { console.log(c ? 'OK  ' : 'FAIL', m); if (!c) problems.push(m) }
const report = {}

// Soma da memória residente (MiB) de todos os processos do Chrome lançado por este teste.
function chromeRssMiB(rootPid) {
  const kids = new Map()
  for (const d of readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
    try {
      const st = readFileSync(`/proc/${d}/stat`, 'utf8')
      const ppid = Number(st.slice(st.lastIndexOf(')') + 2).split(' ')[1])
      ;(kids.get(ppid) ?? kids.set(ppid, []).get(ppid)).push(Number(d))
    } catch { /* processo sumiu */ }
  }
  let kb = 0
  const stack = [rootPid]
  while (stack.length) {
    const p = stack.pop()
    try { kb += Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${p}/status`, 'utf8'))?.[1] ?? 0) } catch { /* */ }
    stack.push(...(kids.get(p) ?? []))
  }
  return Math.round(kb / 1024)
}

const browser = await puppeteer.launch({ executablePath: chromePath, args: ['--no-sandbox'], headless: true })
const pid = browser.process().pid
let peak = 0
const sampler = setInterval(() => { peak = Math.max(peak, chromeRssMiB(pid)) }, 300)
try {
  const page = await browser.newPage()
  const requests = []
  page.on('request', (r) => requests.push(r.url()))
  const logs = []
  const failed = [] // respostas 404 e requisições que falharam, com a URL (o texto do console não a traz)
  page.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`))
  page.on('requestfailed', (r) => failed.push(`falhou ${r.url()}`))
  page.on('console', (m) => m.type() === 'warning' && logs.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`))
  await page.goto(`http://localhost:${PORT}/scripts/verifier-harness/index.html`)
  await page.waitForFunction('window.ready === true', { timeout: 30000 })
  report.rssBaselineMiB = chromeRssMiB(pid)

  const st0 = await page.evaluate(() => window.h.installer.status())
  check(st0.state === 'not-installed', 'começa não instalado')

  // 1) Instalação real
  const t0 = Date.now()
  const inst = await page.evaluate(async () => {
    const prog = []
    const st = await window.h.installer.install({ requestPersist: true, onProgress: (p) => prog.push(p) })
    const est = await navigator.storage.estimate()
    return { st, last: prog.filter((p) => p.phase === 'download').at(-1), n: prog.length, usage: est.usage, quota: est.quota }
  })
  report.installMs = Date.now() - t0
  report.rssAfterInstallMiB = chromeRssMiB(pid)
  check(inst.st.state === 'installed', `instalado (${(inst.st.totalBytes / 1048576).toFixed(1)} MiB em ${(report.installMs / 1000).toFixed(1)} s)`)
  check(inst.last.receivedBytes === inst.last.totalBytes, 'progresso chegou a 100% do manifesto')
  report.persisted = inst.st.persisted
  report.storageUsageMiB = Math.round(inst.usage / 1048576)
  console.log('   persist:', inst.st.persisted, '| uso de armazenamento:', report.storageUsageMiB, 'MiB')

  // 2) Carregar por blob: (com SHA-256 completo) e reproduzir a referência
  const load = await page.evaluate(async (expected, depth) => {
    const t0 = performance.now()
    const v = await window.h.loadVerifierEngine(window.h.installer, { verifyHash: true })
    const loadMs = Math.round(performance.now() - t0)
    const out = {}
    for (const fen of Object.keys(expected)) {
      const r = await v.engine.analyze(fen, { depth })
      const l = r.lines[0]
      out[fen] = { nodes: l.nodes, t: l.score.type, v: l.score.value, pv0: l.pv[0], d: l.depth }
    }
    const heap = performance.memory?.usedJSHeapSize
    v.dispose()
    return { id: v.engineId, loadMs, out, heap }
  }, expected, DEPTH)
  report.loadMs = load.loadMs
  check(load.id === 'Stockfish 19 WASM', `motor carregado por blob: identifica-se como ${load.id}`)
  let same = 0
  for (const [fen, e] of Object.entries(expected)) {
    const g = load.out[fen]
    // a referência guarda o valor do ponto de vista de quem joga (como o motor informa)
    if (g.nodes === e.n && g.t === e.t && g.v === e.v && g.pv0 === e.pv[0]) same++
    else console.log('   diferença', fen, g, e)
  }
  check(same === sample.length, `${same}/${sample.length} posições idênticas à referência do completo (valor, nós, variante) no Chrome, d${DEPTH}`)
  report.rssAfterEngineMiB = chromeRssMiB(pid)

  // 3) OFFLINE
  await page.setOfflineMode(true)
  const netDead = await page.evaluate(() => fetch('/verifier/manifest.json', { cache: 'no-store' }).then(() => false, () => true))
  check(netDead, 'rede realmente desligada (fetch falha)')
  const off = await page.evaluate(async (fen, depth) => {
    const v = await window.h.loadVerifierEngine(window.h.installer, { verifyHash: true })
    const r = await v.engine.analyze(fen, { depth })
    v.dispose()
    return { id: v.engineId, nodes: r.lines[0].nodes }
  }, sample[0].fen, DEPTH)
  check(off.id === 'Stockfish 19 WASM' && off.nodes === expected[sample[0].fen].n, 'OFFLINE: carrega do armazenamento e reproduz a referência')
  await page.setOfflineMode(false)

  // 3b) Reinstalar a MESMA versão e cancelar no meio: a instalação funcional anterior continua valendo
  const keep = await page.evaluate(async () => {
    const before = await window.h.installer.status()
    const nameBefore = await window.h.installer.currentCacheName()
    const ac = new AbortController()
    let code = 'ok'
    try { await window.h.installer.install({ signal: ac.signal, onProgress: (p) => { if (p.receivedBytes > 20 * 1048576) ac.abort() } }) } catch (e) { code = e.code }
    const after = await window.h.installer.status()
    const v = await window.h.loadVerifierEngine(window.h.installer, { verifyHash: true })
    v.dispose()
    return { code, same: after.state === 'installed' && after.version === before.version && (await window.h.installer.currentCacheName()) === nameBefore, caches: (await caches.keys()).length, loaded: v.engineId }
  })
  check(keep.code === 'cancelled' && keep.same && keep.caches === 1 && keep.loaded === 'Stockfish 19 WASM',
    'reinstalar a mesma versão e cancelar aos 20 MiB: a instalação anterior continua funcionando (mesmo cache, motor carrega)')

  // 3c) Duas instalações simultâneas entre abas (Web Locks reais do Chrome)
  const page2 = await browser.newPage()
  await page2.goto(`http://localhost:${PORT}/scripts/verifier-harness/index.html`)
  await page2.waitForFunction('window.ready === true', { timeout: 30000 })
  await page.evaluate(() => {
    window.__started = false
    window.__run = window.h.installer.install({ onProgress: (p) => { if (p.receivedBytes > 5 * 1048576) window.__started = true } }).then((s) => s.state, (e) => e.code)
  })
  await page.waitForFunction('window.__started === true', { timeout: 30000, polling: 50 }).catch(async (e) => { console.log('   __run =', await page.evaluate(() => Promise.race([window.__run, new Promise((r) => setTimeout(() => r('pendente'), 500))]))); throw e })
  const second = await page2.evaluate(() => window.h.installer.install().then(() => 'ok', (e) => e.code))
  const first = await page.evaluate(() => window.__run)
  const afterTabs = await page.evaluate(async () => ({ st: (await window.h.installer.status()).state, caches: (await caches.keys()).length }))
  check(second === 'busy' && first === 'installed' && afterTabs.st === 'installed' && afterTabs.caches === 1,
    `duas abas instalando ao mesmo tempo: a segunda recebeu "${second}", a primeira concluiu (${first}); um único cache`)
  await page2.close()

  // 3d) Revisão 3: cancelar na finalização, leituras × remoção/atualização, entre abas (Web Locks reais)
  const fin = await page.evaluate(async () => {
    const before = await window.h.installer.currentCacheName()
    const ac = new AbortController()
    let code = 'ok'
    try { await window.h.installer.install({ signal: ac.signal, onProgress: (p) => { if (p.phase === 'finalize') ac.abort() } }) } catch (e) { code = e.code }
    return { code, same: (await window.h.installer.currentCacheName()) === before, caches: (await caches.keys()).length, st: (await window.h.installer.status()).state }
  })
  check(fin.code === 'cancelled' && fin.same && fin.caches === 1 && fin.st === 'installed',
    'cancelar ao chegar em "finalize" (atualização): cancelado, a instalação anterior continua e não sobra cache')
  const rd = await page.evaluate(async () => {
    let rm, up
    await window.h.installer.verifyIntegrity({ onProgress: () => { rm ??= window.h.installer.remove().then(() => 'ok', (e) => e.code); up ??= window.h.installer.install().then(() => 'ok', (e) => e.code) } })
    return { rm: await rm, up: await up, caches: (await caches.keys()).length, st: (await window.h.installer.status()).state }
  })
  check(rd.rm === 'busy' && rd.up === 'busy' && rd.caches === 1 && rd.st === 'installed',
    `verifyIntegrity × remove/atualização no Chrome: ambas recusadas ("${rd.rm}", "${rd.up}"); um único cache, íntegro`)
  const tabB = await browser.newPage()
  await tabB.goto(`http://localhost:${PORT}/scripts/verifier-harness/index.html`)
  await tabB.waitForFunction('window.ready === true', { timeout: 30000 })
  // A segura uma leitura protegida aberta (determinístico: não depende da velocidade do SHA-256)
  await page.evaluate(() => {
    window.__reading = false
    window.__vr = window.h.installer.withRead(async (s) => { window.__reading = true; await new Promise((r) => { window.__release = r }); return s.name }).then(() => 'ok', (e) => e.code)
  })
  await page.waitForFunction('window.__reading === true', { timeout: 30000, polling: 20 })
  const tabs = await tabB.evaluate(async () => ({
    rm: await window.h.installer.remove().then(() => 'ok', (e) => e.code),
    up: await window.h.installer.install().then(() => 'ok', (e) => e.code),
    rd: await window.h.installer.verifyIntegrity().then(() => 'ok', (e) => e.code), // leitura compartilhada convive
  }))
  await page.evaluate(() => window.__release())
  const readA = await page.evaluate(() => window.__vr)
  const tabsAfter = await page.evaluate(async () => ({ caches: (await caches.keys()).length, st: (await window.h.installer.status()).state }))
  check(tabs.rm === 'busy' && tabs.up === 'busy' && tabs.rd === 'ok' && readA === 'ok' && tabsAfter.caches === 1 && tabsAfter.st === 'installed',
    `duas abas (Web Locks reais): com a aba A lendo, a aba B recebeu remove "${tabs.rm}", atualização "${tabs.up}" e leitura "${tabs.rd}"; A concluiu (${readA}); um único cache`)
  const afterRelease = await tabB.evaluate(() => window.h.installer.verifyIntegrity().then(() => 'ok', (e) => e.code))
  check(afterRelease === 'ok', 'com a leitura da aba A encerrada, a aba B volta a poder ler/escrever (lock liberado)')
  await tabB.close()
  const afterEngineRemove = await page.evaluate(async (fen, depth) => {
    const v = await window.h.loadVerifierEngine(window.h.installer, { verifyHash: true })
    // lock de leitura já foi solto: remover agora é permitido, e o motor já iniciado continua funcionando
    await window.h.installer.remove()
    const r = await v.engine.analyze(fen, { depth })
    v.dispose()
    return { nodes: r.lines[0].nodes, caches: (await caches.keys()).length, st: (await window.h.installer.status()).state }
  }, sample[0].fen, DEPTH)
  check(afterEngineRemove.nodes === expected[sample[0].fen].n && afterEngineRemove.caches === 0 && afterEngineRemove.st === 'not-installed',
    'remover DEPOIS de iniciar o motor: remoção conclui, nenhum cache recriado e o motor já iniciado ainda reproduz a referência')
  await page.evaluate(() => window.h.installer.install())

  // 4) Adulteração (mesmo tamanho): recusado, apagado e o motor nem é criado
  const bad = await page.evaluate(async () => {
    const names = await caches.keys()
    const c = await caches.open(names[0])
    const hit = await c.match('verifier/stockfish-19-single.wasm')
    const b = await hit.blob()
    const tampered = new Blob([b.slice(0, 1000), new Uint8Array([(await b.slice(1000, 1001).arrayBuffer().then((x) => new Uint8Array(x)[0])) ^ 0xff]), b.slice(1001)])
    await c.put('verifier/stockfish-19-single.wasm', new Response(tampered, { headers: { 'Content-Type': 'application/wasm', 'Content-Length': String(b.size) } }))
    const before = (await window.h.installer.status()).state
    let code = 'ok'
    try { await window.h.loadVerifierEngine(window.h.installer, { verifyHash: true }) } catch (e) { code = e.code }
    return { before, code, after: (await window.h.installer.status()).state, caches: (await caches.keys()).length }
  })
  check(bad.before === 'installed' && bad.code === 'corrupt' && bad.after === 'not-installed' && bad.caches === 0,
    `adulterado (mesmo tamanho): checagem barata não vê (${bad.before}); SHA-256 recusa (${bad.code}); instalação apagada`)

  // 5) Cancelar no meio de um download real: sem sobras
  const canc = await page.evaluate(async () => {
    const ac = new AbortController()
    let code = 'ok'
    try {
      await window.h.installer.install({ signal: ac.signal, onProgress: (p) => { if (p.receivedBytes > 20 * 1048576) ac.abort() } })
    } catch (e) { code = e.code }
    return { code, status: (await window.h.installer.status()).state, caches: (await caches.keys()).length }
  })
  check(canc.code === 'cancelled' && canc.status === 'not-installed' && canc.caches === 0, 'cancelar aos 20 MiB: cancelado, nada guardado')

  // 6) Reinstalar, remover e conferir que o espaço volta
  const re = await page.evaluate(async () => {
    await window.h.installer.install()
    const used = (await navigator.storage.estimate()).usage
    await window.h.installer.remove()
    // a estimativa do Chrome é aproximada e se atualiza com atraso: espera até 20 s
    let after = used
    for (let i = 0; i < 40 && after > used / 4; i++) { await new Promise((r) => setTimeout(r, 500)); after = (await navigator.storage.estimate()).usage }
    return { used, status: (await window.h.installer.status()).state, after, caches: (await caches.keys()).length }
  })
  check(re.status === 'not-installed' && re.caches === 0, 'reinstalar e remover: status "não instalado" e nenhum cache restante')
  console.log(`   estimativa de uso (informativa, aproximada e atrasada no Chrome): ${Math.round(re.used / 1048576)} MiB → ${Math.round(re.after / 1048576)} MiB`)
  report.usageAfterRemoveMiB = Math.round(re.after / 1048576)

  // 7) Só o próprio site
  const origins = new Set(requests.filter((u) => !u.startsWith('blob:') && !u.startsWith('data:')).map((u) => new URL(u).origin))
  check(origins.size === 1 && origins.has(`http://localhost:${PORT}`), `todas as requisições são do mesmo domínio (${[...origins].join(', ')})`)
  // Esperado: o favicon do harness (404), a consulta feita DE PROPÓSITO com a rede desligada e o download cancelado de propósito.
  const unexpected = failed.filter((f) => !f.includes('/favicon.ico') && !f.includes('/verifier/manifest.json') &&
    f !== `falhou http://localhost:${PORT}/verifier/stockfish-19-single.wasm`) // este = download cancelado de propósito
  check(unexpected.length === 0 && logs.length === 0, `sem falhas inesperadas de rede, erros ou avisos${unexpected.length || logs.length ? ': ' + [...unexpected, ...logs].join(' | ') : ''}`)
  report.rssPeakMiB = peak
  report.jsHeapAfterAnalysisMiB = load.heap ? Math.round(load.heap / 1048576) : null
} finally {
  clearInterval(sampler)
  await browser.close()
  server.kill()
}
console.log('\nMEDIÇÕES (Chrome headless no Linux x86; NÃO é celular):', JSON.stringify(report))
if (problems.length) { console.log(`\n${problems.length} falha(s)`); process.exit(1) }
console.log('\nTudo certo.')
