// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { VerifierInstaller, manifestVersion } from '../src/core/verifier/index.ts'
import { VerifierPanel } from '../src/ui/VerifierPanel.tsx'
import { VerifierController } from '../src/ui/verifierController.ts'
import { FakeCaches, FakeLocks, fakeFetch, makeServed, type Faults, type Served } from './helpers/fakeWeb.ts'

// Testes da interface (Etapa 3.4): o painel REAL (React + DOM do jsdom) ligado ao VerifierInstaller REAL da 3.3,
// com Cache Storage, rede e Web Locks FALSOS. O comportamento da tela em tela pequena e no Chrome de verdade
// está em scripts/verifier-ui-browser.mjs.
const BASE = 'https://app.example/chess/'
const WASM = 'verifier/stockfish-19-single.wasm'
afterEach(cleanup)

function setup(o: { faults?: Faults; locks?: FakeLocks; caches?: FakeCaches; served?: Served; seed?: number } = {}) {
  const caches = o.caches ?? new FakeCaches(), served = o.served ?? makeServed(o.seed ?? 1)
  const installer = new VerifierInstaller({
    fetch: fakeFetch(served, [], o.faults), caches: caches as unknown as CacheStorage, baseUrl: BASE, now: () => 1_700_000_000_000,
    locks: o.locks as never,
  })
  const controller = new VerifierController(installer)
  const ui = render(createElement(VerifierPanel, { controller }))
  const user = userEvent.setup()
  return { caches, served, installer, controller, ui, user }
}
const label = () => document.querySelector('.vstate')!.textContent
const btn = (name: RegExp) => screen.queryByRole('button', { name })
const enabled = (name: RegExp) => { const b = btn(name) as HTMLButtonElement | null; return !!b && !b.disabled }

describe('painel do verificador (DOM real + instalador real)', () => {
  it('1. estado inicial sem verificador: "Não instalado", só oferece baixar', async () => {
    const { caches } = setup()
    await waitFor(() => expect(label()).toContain('Não instalado'))
    expect(enabled(/Baixar verificador completo/)).toBe(true)
    expect(btn(/Verificar integridade/)).toBeNull()
    expect(btn(/Remover/)).toBeNull()
    expect(caches.stores.size).toBe(0)
    expect(document.body.textContent).toMatch(/95 MiB/)
  })

  it('2. instalação concluída: só mostra "Instalado e pronto" depois de a infraestrutura confirmar', async () => {
    const { caches, served, installer, user } = setup()
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(label()).toContain('Instalado e pronto'))
    expect(screen.getByText(/Verificador instalado e confirmado/)).toBeTruthy()
    // a verdade está no Cache Storage / instalador, não só na tela
    expect(await installer.status()).toMatchObject({ state: 'installed', version: manifestVersion(served.manifest) })
    expect([...caches.stores.keys()]).toHaveLength(1)
    expect(caches.stores.values().next().value!.entries.has('verifier/meta.json')).toBe(true)
    expect(document.body.textContent).toContain(manifestVersion(served.manifest))
    expect(enabled(/Verificar integridade/)).toBe(true)
    expect(enabled(/Remover/)).toBe(true)
    expect(btn(/Baixar/)).toBeNull()
  })

  it('3. estados durante o download: preparando → baixando (progresso crescente) → validando → instalado; nada de "pronto" antes', async () => {
    const { controller, caches, user } = setup()
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    const seen: string[] = [], pcts: number[] = []
    let readyTooEarly = false
    controller.subscribe(() => {
      const s = controller.getState()
      const tag = s.op === 'idle' ? `idle:${s.status?.state}` : s.op
      if (seen.at(-1) !== tag) seen.push(tag)
      if (s.op === 'downloading' && s.progress) pcts.push(s.progress.received / s.progress.total)
      if (s.op !== 'idle' && document.querySelector('.vstate')!.textContent!.includes('pronto')) readyTooEarly = true
      if (s.op === 'downloading') expect([...caches.stores.values()].every((c) => !c.entries.has('verifier/meta.json'))).toBe(true) // marcador só no fim
    })
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(label()).toContain('Instalado e pronto'))
    expect(seen).toEqual(['preparing', 'downloading', 'finalizing', 'idle:installed'])
    expect(pcts.length).toBeGreaterThan(3)
    expect([...pcts].sort((a, b) => a - b)).toEqual(pcts)
    expect(pcts.at(-1)).toBeCloseTo(1, 5)
    expect(readyTooEarly).toBe(false)
  })

  it('3b. durante o download há barra de progresso com valor real, rótulo "Baixando" e botão Cancelar', async () => {
    let atMid: { value: number | null; text: string; label: string } | null = null
    const holder: { c?: VerifierController } = {}
    const { controller, user } = setup({ faults: { onWasmBytes: (n) => { if (n > 250_000 && !atMid) { const p = document.querySelector('progress'); atMid = { value: p ? (p as HTMLProgressElement).value : null, text: document.querySelector('.progress-wrap')?.textContent ?? '', label: label()! } } } } })
    holder.c = controller
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(label()).toContain('Instalado e pronto'))
    expect(atMid).not.toBeNull()
    expect(atMid!.label).toContain('Baixando')
    expect(atMid!.value).toBeGreaterThan(0)
    expect(atMid!.text).toMatch(/MiB \(\d+%\)/)
  })

  it('4. cancelar a instalação: mensagem de cancelado, nada instalado, sem caches', async () => {
    const holder: { click?: () => void } = {}
    const { caches, user } = setup({ faults: { onWasmBytes: (n) => { if (n > 200_000) holder.click?.() } } })
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    holder.click = () => { holder.click = undefined; btn(/Cancelar/)!.click() }
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(screen.getByText(/Cancelado\. Nada foi instalado/)).toBeTruthy())
    expect(label()).toContain('Não instalado')
    expect(caches.stores.size).toBe(0)
    expect(enabled(/Baixar/)).toBe(true)
    expect(document.body.textContent).not.toContain('instalado e confirmado')
  })

  it('4b. cancelar uma ATUALIZAÇÃO preserva a instalação que já funcionava', async () => {
    const caches = new FakeCaches()
    const first = setup({ caches, seed: 1 })
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await first.user.click(btn(/Baixar/)!)
    await waitFor(() => expect(label()).toContain('Instalado e pronto'))
    const name = [...caches.stores.keys()][0]
    cleanup()
    const holder: { click?: () => void } = {}
    const second = setup({ caches, seed: 2, faults: { onWasmBytes: (n) => { if (n > 200_000) holder.click?.() } } })
    await waitFor(() => expect(label()).toContain('Instalado e pronto'))
    // o painel só oferece "Baixar" quando não há instalação; a atualização é exercitada pelo controlador (mesma ação)
    holder.click = () => { holder.click = undefined; second.controller.cancel() }
    await second.controller.install()
    expect(second.controller.getState().notice?.text).toMatch(/Cancelado\. A versão que já estava instalada continua valendo/)
    expect([...caches.stores.keys()]).toEqual([name])
    expect(await second.installer.currentCacheName()).toBe(name)
  })

  it('5. falha no download (rede cai no meio): erro visível, nada instalado, sem órfãos', async () => {
    const { caches, user } = setup({ faults: { networkErrorAt: 200_000 } })
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/download falhou/i)
    expect(label()).toContain('Não instalado')
    expect(document.body.textContent).not.toMatch(/instalado e confirmado|Instalado e pronto/)
    expect(caches.stores.size).toBe(0)
    expect(enabled(/Baixar/)).toBe(true) // pode tentar de novo
  })

  it('5b. site sem verificador (HTTP 404 no manifesto): mensagem clara, sem sucesso', async () => {
    const { caches, user } = setup({ faults: { status: { 'manifest.json': 404 } } })
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/não oferece o verificador/)
    expect(caches.stores.size).toBe(0)
  })

  it('6. falha na validação de integridade (SHA-256 errado no download): descartado, erro, nada instalado', async () => {
    const { caches, user } = setup({ faults: { flipByte: true } })
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/SHA-256/)
    expect(label()).toContain('Não instalado')
    expect(caches.stores.size).toBe(0)
  })

  it('6b. espaço insuficiente: erro claro, nada instalado', async () => {
    const caches = new FakeCaches(), served = makeServed(1)
    const installer = new VerifierInstaller({ fetch: fakeFetch(served, []), caches: caches as unknown as CacheStorage, baseUrl: BASE, storage: { estimate: async () => ({ quota: 1_000_000, usage: 0 }) } })
    const controller = new VerifierController(installer)
    render(createElement(VerifierPanel, { controller }))
    const user = userEvent.setup()
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    expect((await screen.findByRole('alert')).textContent).toMatch(/Falta espaço/)
    expect(caches.stores.size).toBe(0)
  })

  it('7. instalado e íntegro: "Verificar integridade" mostra resultado íntegro', async () => {
    const { user } = setup()
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(enabled(/Verificar integridade/)).toBe(true))
    await user.click(btn(/Verificar integridade/)!)
    await waitFor(() => expect(screen.getByText(/Íntegro: tamanho e SHA-256/)).toBeTruthy())
    expect(document.body.textContent).toMatch(/Última verificação.*íntegro/)
    expect(label()).toContain('Instalado e pronto')
  })

  it('8. tamanho incorreto no armazenamento: estado "Instalação inválida", oferece reinstalar e remover', async () => {
    const { caches, user, controller } = setup()
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(label()).toContain('Instalado e pronto'))
    const e = [...caches.stores.values()][0].entries.get(WASM)!
    e.body = e.body.slice(0, e.body.length - 5)
    await user.click(btn(/Atualizar estado/)!)
    await waitFor(() => expect(label()).toContain('Instalação inválida'))
    expect(enabled(/Reinstalar/)).toBe(true)
    expect(enabled(/Remover/)).toBe(true)
    expect(btn(/Verificar integridade/)).toBeNull()
    expect(controller.getState().status?.state).toBe('corrupt')
    // reinstalar recupera
    await user.click(btn(/Reinstalar/)!)
    await waitFor(() => expect(label()).toContain('Instalado e pronto'))
    expect(caches.stores.size).toBe(1)
  })

  it('8b. conteúdo adulterado (mesmo tamanho): a verificação acusa "Instalação inválida" e a instalação deixa de existir', async () => {
    const { caches, user, installer } = setup()
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(enabled(/Verificar integridade/)).toBe(true))
    ;[...caches.stores.values()][0].entries.get(WASM)!.body[10] ^= 0xff
    await user.click(btn(/Verificar integridade/)!)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/Instalação inválida/)
    expect(label()).toContain('Não instalado')
    expect(caches.stores.size).toBe(0)
    expect((await installer.status()).state).toBe('not-installed')
    expect(document.body.textContent).not.toContain('Íntegro')
  })

  it('9a. verificar enquanto outra operação desta aba roda: o botão some e a chamada direta recebe aviso de ocupado, sem tocar no cache', async () => {
    const holder: { run?: () => void } = {}
    const { controller, caches, user } = setup({ faults: { onWasmBytes: (n) => { if (n > 150_000) holder.run?.() } } })
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    let verifyNotice = '', sawVerifyButton = true
    holder.run = () => {
      holder.run = undefined
      sawVerifyButton = !!btn(/Verificar integridade/)
      void controller.verify().then(() => { verifyNotice = controller.getState().notice?.text ?? '' })
    }
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(label()).toContain('Instalado e pronto'))
    expect(sawVerifyButton).toBe(false)
    expect(caches.stores.size).toBe(1)
    expect(verifyNotice).toMatch(/Já há uma operação em andamento nesta aba/)
  })

  it('9b. verificar enquanto OUTRA ABA instala/remove (Web Locks): "ocupado", nada é apagado', async () => {
    const locks = new FakeLocks()
    const { caches, user, installer } = setup({ locks })
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(enabled(/Verificar integridade/)).toBe(true))
    const name = [...caches.stores.keys()][0]
    const release = locks.hold('chess-analyzer-verifier', 'exclusive') // outra aba escrevendo
    await user.click(btn(/Verificar integridade/)!)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/outra operação.*em andamento/)
    expect(label()).toContain('Instalado e pronto') // o estado real não mudou
    expect([...caches.stores.keys()]).toEqual([name])
    release(); await Promise.resolve()
    await user.click(btn(/Verificar integridade/)!)
    await waitFor(() => expect(screen.getByText(/Íntegro/)).toBeTruthy())
    await installer.verifyIntegrity()
  })

  it('9c. outra aba lendo: remover é recusado como ocupado e a instalação permanece', async () => {
    const locks = new FakeLocks()
    const { caches, user } = setup({ locks })
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(enabled(/Remover/)).toBe(true))
    const release = locks.hold('chess-analyzer-verifier', 'shared')
    await user.click(btn(/Remover/)!)
    await user.click(btn(/Sim, remover/)!)
    expect((await screen.findByRole('alert')).textContent).toMatch(/outra operação/)
    expect(caches.stores.size).toBe(1)
    expect(label()).toContain('Instalado e pronto')
    release()
  })

  it('10. remoção: pede confirmação; "Manter" não apaga; "Sim" apaga só o verificador e preserva outros caches', async () => {
    const { caches, user } = setup()
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(enabled(/Remover/)).toBe(true))
    await caches.open('chess-analyzer-app-v1') // cache de outra funcionalidade
    await user.click(btn(/Remover/)!)
    const dlg = screen.getByRole('alertdialog')
    expect(within(dlg).getByText(/Análises, histórico e o resto do app não são tocados/)).toBeTruthy()
    expect(caches.stores.size).toBe(2) // nada foi apagado só por abrir a confirmação
    await user.click(btn(/Manter/)!)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(caches.stores.size).toBe(2)
    await user.click(btn(/Remover/)!)
    await user.click(btn(/Sim, remover/)!)
    await waitFor(() => expect(label()).toContain('Não instalado'))
    expect(screen.getByText(/Verificador removido/)).toBeTruthy()
    expect([...caches.stores.keys()]).toEqual(['chess-analyzer-app-v1'])
  })

  it('11. falha durante a remoção: erro, sem "removido", estado real mostrado', async () => {
    const { caches, user } = setup()
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await user.click(btn(/Baixar/)!)
    await waitFor(() => expect(enabled(/Remover/)).toBe(true))
    caches.deleteFails = true
    await user.click(btn(/Remover/)!)
    await user.click(btn(/Sim, remover/)!)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/Não foi possível remover/)
    expect(document.body.textContent).not.toContain('Verificador removido')
    expect(label()).toContain('Instalado e pronto') // dados continuam lá, e a tela diz a verdade
    expect(caches.stores.size).toBe(1)
    caches.deleteFails = false
    await user.click(btn(/Remover/)!)
    await user.click(btn(/Sim, remover/)!)
    await waitFor(() => expect(label()).toContain('Não instalado'))
  })

  it('12a. outra aba instalando (resto sem marcador): o estado diz "incompleta ou em andamento", não "instalado"', async () => {
    const caches = new FakeCaches()
    await caches.open('chess-analyzer-verifier-abc-1')
    setup({ caches })
    await waitFor(() => expect(label()).toContain('incompleta ou em andamento'))
    expect(document.body.textContent).not.toContain('Instalado e pronto')
  })

  it('13. navegador sem Cache Storage: aviso, instalação desabilitada', async () => {
    const served = makeServed(1)
    const installer = new VerifierInstaller({ fetch: fakeFetch(served, []), caches: undefined as unknown as CacheStorage, baseUrl: BASE })
    const controller = new VerifierController(installer)
    render(createElement(VerifierPanel, { controller }))
    await waitFor(() => expect(screen.getByText(/não consegue guardar o verificador/)).toBeTruthy())
    expect(enabled(/Baixar/)).toBe(false)
  })

  // ── Revisão 1 da 3.4: confirmação da remoção ──
  const installedUi = async (opts: Parameters<typeof setup>[0] = {}) => {
    const ctx = setup(opts)
    await waitFor(() => expect(enabled(/Baixar/)).toBe(true))
    await ctx.user.click(btn(/Baixar/)!)
    await waitFor(() => expect(enabled(/Remover/)).toBe(true))
    return ctx
  }
  const doRemove = async (user: ReturnType<typeof userEvent.setup>) => { await user.click(btn(/Remover/)!); await user.click(btn(/Sim, remover/)!) }
  const SUCCESS = /Verificador removido/

  it('R1. remoção normal com status() confirmando not-installed: sucesso, estado confirmado, outros caches preservados', async () => {
    const { caches, user, controller } = await installedUi()
    await caches.open('chess-analyzer-app-v1')
    await doRemove(user)
    await waitFor(() => expect(label()).toContain('Não instalado'))
    expect(screen.getByText(SUCCESS)).toBeTruthy()
    expect(controller.getState().statusUnconfirmed).toBe(false)
    expect(controller.getState().status).toEqual({ state: 'not-installed' })
    expect([...caches.stores.keys()]).toEqual(['chess-analyzer-app-v1'])
  })

  it('R2. remoção executada, mas a CONSULTA de estado falha: nada de sucesso, aviso de não confirmado, último estado marcado como não confirmado', async () => {
    const { caches, user, controller } = await installedUi()
    await caches.open('chess-analyzer-app-v1')
    caches.onDelete = () => { caches.keys = async () => { throw new Error('keys() indisponível') } } // a falha de consulta começa DEPOIS da exclusão
    let queries = 0
    const real = controller['installer'].status.bind(controller['installer'])
    controller['installer'].status = async () => { queries++; return real() }
    await doRemove(user)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/Não foi possível confirmar a remoção/)
    expect(alert.textContent).toMatch(/keys\(\) indisponível/) // detalhe técnico disponível
    expect(document.body.textContent).not.toMatch(SUCCESS)
    expect(label()).toContain('Estado não confirmado')
    expect(document.body.textContent).toMatch(/Último estado conhecido: Instalado e pronto \(não confirmado agora\)/)
    expect(label()).not.toContain('Instalado e pronto')
    expect(queries).toBe(1) // uma única consulta: não há segunda consulta para sobrescrever o resultado
    expect(controller.getState().statusUnconfirmed).toBe(true)
    // ações que dependem do estado ficam indisponíveis até confirmar de novo
    expect(btn(/Verificar integridade/)).toBeNull(); expect(btn(/Remover/)).toBeNull(); expect(btn(/Baixar/)).toBeNull()
    expect(caches.stores.has('chess-analyzer-app-v1')).toBe(true)
    // recuperação: com a consulta funcionando, "Atualizar estado" confirma de verdade
    delete (caches as unknown as { keys?: unknown }).keys
    await user.click(btn(/Atualizar estado/)!)
    await waitFor(() => expect(label()).toContain('Não instalado'))
    expect(controller.getState().statusUnconfirmed).toBe(false)
    expect(document.body.textContent).not.toMatch(/não confirmado|Não foi possível confirmar a remoção/)
    expect(controller.getState().notice).toBeNull()
  })

  it('R3. remoção "executada", mas a consulta mostra que ainda há dados (instalado / incompleto): erro, sem sucesso', async () => {
    const a = await installedUi()
    const realDelete = a.caches.delete.bind(a.caches)
    a.caches.delete = async () => true as never // a exclusão "responde ok" e não apaga nada
    await doRemove(a.user)
    expect((await screen.findByRole('alert')).textContent).toMatch(/ainda há dados do verificador/)
    expect(document.body.textContent).not.toMatch(SUCCESS)
    expect(label()).toContain('Instalado e pronto') // consulta confirmou: instalado (confirmação atual, não histórica)
    expect(a.controller.getState().statusUnconfirmed).toBe(false)
    a.caches.delete = realDelete
    cleanup()
    const b = await installedUi()
    const real2 = b.caches.delete.bind(b.caches)
    b.caches.delete = async (n: string) => { const r = await real2(n); await b.caches.open('chess-analyzer-verifier-resto-1'); return r }
    await doRemove(b.user)
    expect((await screen.findByRole('alert')).textContent).toMatch(/ainda há dados do verificador/)
    expect(document.body.textContent).not.toMatch(SUCCESS)
    expect(label()).toContain('incompleta ou em andamento')
  })

  it('R4. verificação TERMINA com sucesso e só a consulta de estado posterior falha: o resultado da verificação não vira confirmação do estado', async () => {
    const { caches, user, controller } = await installedUi()
    const inst = controller['installer']
    const realVerify = inst.verifyIntegrity.bind(inst), realStatus = inst.status.bind(inst)
    let verifyDone = false, verifyThrew = false, statusCallsAfter = 0
    inst.verifyIntegrity = async (o) => { try { await realVerify(o) } catch (e) { verifyThrew = true; throw e } verifyDone = true } // a verificação roda de verdade
    inst.status = async () => { if (verifyDone) { statusCallsAfter++; throw new Error('status() indisponível') } return realStatus() } // só a consulta POSTERIOR falha
    await user.click(btn(/Verificar integridade/)!)
    await waitFor(() => expect(controller.getState().op).toBe('idle'))
    expect(verifyDone).toBe(true)
    expect(verifyThrew).toBe(false)                              // a verificação não falhou
    expect(statusCallsAfter).toBe(1)                             // e a consulta posterior falhou (uma vez)
    const st = controller.getState()
    expect(st.statusUnconfirmed).toBe(true)
    expect(label()).toContain('Estado não confirmado')           // o estado atual NÃO é apresentado como confirmado
    expect(label()).not.toContain('Instalado e pronto')
    expect(btn(/Verificar integridade/)).toBeNull(); expect(btn(/Remover/)).toBeNull()
    // o resultado da verificação continua distinguível, como resultado da verificação (não como estado confirmado)
    expect(st.lastCheck?.result).toBe('ok')
    expect(screen.getByText(/Íntegro: tamanho e SHA-256/)).toBeTruthy()
    expect(document.body.textContent).toMatch(/Última verificação de integridade: íntegro/)
    expect(document.body.textContent).toMatch(/Último estado conhecido: Instalado e pronto \(não confirmado agora\)/)
    expect(caches.stores.size).toBe(1) // nada foi apagado
  })

  it('R6. refresh() com sucesso limpa o aviso antigo de falha de consulta e mostra o estado real confirmado', async () => {
    const { caches, user, controller } = await installedUi()
    const realKeys = caches.keys.bind(caches)
    caches.keys = async () => { throw new Error('keys() indisponível') }
    await user.click(btn(/Atualizar estado/)!)                   // 1) produz a falha de consulta
    await waitFor(() => expect(label()).toContain('Estado não confirmado'))
    expect(screen.getByText(/Não foi possível ler o estado do verificador agora/)).toBeTruthy()
    expect(controller.getState().notice?.kind).toBe('error')
    caches.keys = realKeys                                      // 2) a consulta se recupera
    await user.click(btn(/Atualizar estado/)!)                   // 3) confirma o estado real
    await waitFor(() => expect(label()).toContain('Instalado e pronto'))
    expect(controller.getState().statusUnconfirmed).toBe(false)
    expect(controller.getState().status).toMatchObject({ state: 'installed' })
    expect(controller.getState().notice).toBeNull()              // 4) aviso antigo sumiu
    expect(document.body.textContent).not.toMatch(/Não foi possível ler o estado|não confirmado/)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('R7. refresh() com sucesso NÃO apaga avisos que não são de falha de consulta (ex.: resultado de uma verificação)', async () => {
    const { user, controller } = await installedUi()
    await user.click(btn(/Verificar integridade/)!)
    await waitFor(() => expect(screen.getByText(/Íntegro: tamanho e SHA-256/)).toBeTruthy())
    await user.click(btn(/Atualizar estado/)!)
    await waitFor(() => expect(controller.getState().op).toBe('idle'))
    expect(screen.getByText(/Íntegro: tamanho e SHA-256/)).toBeTruthy()
  })

  it('R5. falha de exclusão (caches.delete rejeita) continua tratada: erro, estado real confirmado', async () => {
    const { caches, user, controller } = await installedUi()
    caches.deleteFails = true
    await doRemove(user)
    expect((await screen.findByRole('alert')).textContent).toMatch(/Não foi possível remover/)
    expect(document.body.textContent).not.toMatch(SUCCESS)
    expect(label()).toContain('Instalado e pronto')
    expect(controller.getState().statusUnconfirmed).toBe(false)
  })
})
