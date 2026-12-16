// @vitest-environment jsdom
import { createElement, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { GameAnalysis } from '../src/core/analysis/index.ts'
import { StockfishEngine } from '../src/core/engine/index.ts'
import { selectMoves, positionsNeeded, verifyGame } from '../src/core/verification/index.ts'
import { VerifierInstaller } from '../src/core/verifier/index.ts'
import { Review } from '../src/ui/Review.tsx'
import { VerifierController } from '../src/ui/verifierController.ts'
import { FakeCaches, FakeLocks, fakeFetch, makeServed, type Served } from './helpers/fakeWeb.ts'

// No ambiente jsdom `import.meta.url` do bench/lib/reference.ts vira http://localhost:3000/bench: traduz-se de volta
// para a pasta real do projeto (só durante este arquivo de teste; o bench/ não é alterado).
vi.mock('node:url', async (orig) => {
  const actual = await orig<typeof import('node:url')>()
  const fileURLToPath = (u: string | URL) => {
    const t = String(u)
    return t.startsWith('http://localhost:3000/') ? `${process.cwd()}/${new globalThis.URL(t).pathname.slice(1).replace(/\/?$/, '/')}` : actual.fileURLToPath(t)
  }
  return { ...actual, fileURLToPath }
})
const { loadGames } = await import('../bench/lib/reference.ts')
const { ReplayTransport } = await import('../bench/lib/replay.ts')
const { refIterations, refLookup } = await import('../bench/measure.ts')
const { deepFreeze, fullRef, standardAnalyses } = await import('./helpers/verifyFixtures.ts')

// Etapa 3.5: o uso do verificador na revisão (React + jsdom), com o instalador REAL da 3.3 (Cache Storage/rede falsos),
// o pipeline REAL de verificação (verifyGame) e o motor completo REPRODUZIDO a partir das iterações reais gravadas.
const BASE = 'https://app.example/chess/'
afterEach(cleanup)
const std = await standardAnalyses()
const game = loadGames().find((g) => g.name === 'opera')!.game
const standard = deepFreeze(structuredClone(std.get('opera')!))
const selection = selectMoves(standard, 'P2')

beforeAll(() => {
  // jsdom não tem URL.createObjectURL; o motor de reprodução não usa o endereço.
  ;(URL as unknown as { createObjectURL: () => string }).createObjectURL = () => 'blob:fake'
  Element.prototype.scrollIntoView = () => undefined
  ;(URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => undefined
})

interface Ctx { served: Served; caches: FakeCaches; installer: VerifierInstaller; panel: VerifierController; engines: StockfishEngine[]; analyses: GameAnalysis[] }
async function mkInstalled(install = true, locks?: FakeLocks): Promise<Ctx> {
  const caches = new FakeCaches(), served = makeServed(1)
  const installer = new VerifierInstaller({ fetch: fakeFetch(served, []), caches: caches as unknown as CacheStorage, baseUrl: BASE, locks: locks as never })
  if (install) await installer.install()
  return { served, caches, installer, panel: new VerifierController(installer), engines: [], analyses: [] }
}
const replayEngine = (id: string, hook?: (nth: number) => void | Promise<void>) => {
  const e = new StockfishEngine(new ReplayTransport(refLookup(fullRef), id, refIterations(fullRef)))
  if (hook) {
    const real = e.analyze.bind(e); let n = 0
    e.analyze = (async (...a: Parameters<typeof real>) => { await hook(++n); return real(...a) }) as typeof e.analyze
  }
  return e
}

/** Faz o papel do App: guarda a análise atual e a atualiza quando a verificação chega. */
function Host(p: { ctx: Ctx; createEngine: () => StockfishEngine; onOpen?: () => void }) {
  const [analysis, setAnalysis] = useState<GameAnalysis>(standard)
  return createElement(Review, {
    game, analysis, onClose: () => undefined,
    verifier: { installer: p.ctx.installer, panel: p.ctx.panel, createEngine: p.createEngine },
    onAnalysisChange: (a: GameAnalysis) => { p.ctx.analyses.push(a); setAnalysis(a) }, onOpenVerifier: p.onOpen,
  })
}
const mount = (ctx: Ctx, createEngine?: () => StockfishEngine, onOpen?: () => void) =>
  render(createElement(Host, { ctx, createEngine: createEngine ?? (() => replayEngine(ctx.served.manifest.engineId)), onOpen }))
const btn = (re: RegExp) => screen.queryByRole('button', { name: re }) as HTMLButtonElement | null
const section = () => document.querySelector('.verify')!.textContent!
const cell = (ply: number) => document.querySelectorAll('.move-cell:not(.empty)')[ply - 1] as HTMLButtonElement

describe('uso do verificador na revisão', () => {
  it('A1. sem verificador instalado: botão desabilitado, motivo claro, atalho para a aba Verificador, nenhum motor carregado', async () => {
    const ctx = await mkInstalled(false); let opened = 0, created = 0
    mount(ctx, () => { created++; return replayEngine('x') }, () => { opened++ })
    await waitFor(() => expect(section()).toMatch(/não está instalado/))
    expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(true)
    await userEvent.setup().click(btn(/Abrir a aba Verificador/)!)
    expect(opened).toBe(1); expect(created).toBe(0)
  })

  it('A2. instalado e confirmado: mostra os números exatos da seleção P2/d22 e NÃO promete tempo antes de medir', async () => {
    const ctx = await mkInstalled(); mount(ctx)
    await waitFor(() => expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false))
    const need = positionsNeeded(standard, selection).length
    expect(section()).toContain(`Serão verificados ${selection.length} lances (${need} posições; política P2, profundidade 22)`)
    expect(section()).not.toMatch(/estimativa|restantes/)
    expect(section()).toMatch(/Verificado significa reanalisado com um motor mais forte e mais fundo; não significa certo/)
  })

  it('A3/A4. verificação completa: resultado anexado, análise padrão IDÊNTICA, selo e resumo misto rotulado, custo e memória honestos', async () => {
    const ctx = await mkInstalled(); mount(ctx)
    await waitFor(() => expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false))
    const before = JSON.stringify({ m: standard.moves, p: standard.positions })
    await userEvent.setup().click(btn(/Verificar lances duvidosos/)!)
    await waitFor(() => expect(screen.getByTestId('gv-status').textContent).toMatch(/Verificação completa/))
    const out = ctx.analyses.at(-1)!
    expect(out.verification?.status).toBe('complete')
    expect(out.verification!.moves).toHaveLength(selection.length)
    expect(JSON.stringify({ m: out.moves, p: out.positions })).toBe(before) // padrão byte a byte
    expect(out.moves).toBe(standard.moves)                                    // mesma referência: nem copiado
    expect(section()).toMatch(/uma mistura, não substitui o número padrão/)
    expect(section()).toMatch(/memória não medida neste navegador/)
    expect(btn(/Verificar lances duvidosos/)).toBeNull()                      // completa: não oferece de novo
    expect(section()).toMatch(/Verificação concluída/)
  })

  it('A5. alternância Padrão | Verificada: selo, "Padrão: X → Verificada: Y", lance não verificado avisa; Brilhante segue heurístico', async () => {
    const ctx = await mkInstalled(); mount(ctx); const user = userEvent.setup()
    await waitFor(() => expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false))
    await user.click(btn(/Verificar lances duvidosos/)!)
    await waitFor(() => expect(btn(/^Verificada$/)).not.toBeNull())
    const v = ctx.analyses.at(-1)!.verification!
    const div = v.moves.find((m) => m.diverges)!
    const notVerified = standard.moves.findIndex((_, i) => !v.moves.some((m) => m.index === i))
    // visão padrão: nenhum selo
    fireEvent.click(cell(div.ply))
    expect(document.querySelector('.movecard')!.textContent).not.toMatch(/Verificado \(Stockfish completo/)
    expect(document.querySelectorAll('.vbadge')).toHaveLength(0)
    // visão verificada
    await user.click(btn(/^Verificada$/)!)
    expect(btn(/^Verificada$/)!.getAttribute('aria-pressed')).toBe('true')
    const card = document.querySelector('.movecard')!.textContent!
    expect(card).toMatch(/Verificado \(Stockfish completo, profundidade 22\)/)
    expect(card).toMatch(/Padrão: .+ → Verificada: .+/)
    expect(document.querySelectorAll('.vbadge')).toHaveLength(v.moves.length)
    fireEvent.click(cell(notVerified + 1))
    expect(document.querySelector('.movecard')!.textContent).toMatch(/não foi reverificado: vale a classe padrão/)
    // Brilhante: nunca vira "Provado"/"Calculado" por causa da verificação
    const brilliant = v.moves.find((m) => m.classification === 'brilliant')
    if (brilliant) { fireEvent.click(cell(brilliant.ply)); expect(document.querySelector('.movecard')!.textContent).toMatch(/Heurístico/) }
    // volta ao padrão a um toque
    await user.click(btn(/^Padrão$/)!)
    expect(document.querySelectorAll('.vbadge')).toHaveLength(0)
  })

  it('A3. cancelar no meio guarda o parcial rotulado, mantém o padrão e RETOMAR completa sem refazer posições', async () => {
    const ctx = await mkInstalled(); const user = userEvent.setup()
    let calls = 0, cancelled = false
    mount(ctx, () => replayEngine(ctx.served.manifest.engineId, (n) => { calls++; if (n === 4 && !cancelled) { cancelled = true; btn(/^Cancelar$/)!.click() } }))
    await waitFor(() => expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false))
    await user.click(btn(/Verificar lances duvidosos/)!)
    await waitFor(() => expect(screen.getByTestId('gv-status').textContent).toMatch(/Verificação parcial/))
    const part = ctx.analyses.at(-1)!.verification!
    expect(part.status).toBe('cancelled')
    expect(part.moves.length).toBeGreaterThan(0); expect(part.moves.length).toBeLessThan(selection.length)
    expect(JSON.stringify(ctx.analyses.at(-1)!.moves)).toBe(JSON.stringify(standard.moves))
    expect(section()).toMatch(/Verificação cancelada\. O que já ficou pronto foi guardado como parcial/)
    expect(btn(/Retomar verificação/)).not.toBeNull()
    const callsAtCancel = calls
    await user.click(btn(/Retomar verificação/)!)
    await waitFor(() => expect(screen.getByTestId('gv-status').textContent).toMatch(/Verificação completa/))
    const total = positionsNeeded(standard, selection).length
    expect(calls - callsAtCancel).toBeLessThan(total) // não refez o que já estava pronto (calls do 2º motor contam do início dele)
    expect(ctx.analyses.at(-1)!.verification!.moves).toHaveLength(selection.length)
  })

  it('A7. erro no meio: alerta, parcial guardado, nada de "completa", padrão intacto', async () => {
    const ctx = await mkInstalled()
    mount(ctx, () => replayEngine(ctx.served.manifest.engineId, (n) => { if (n === 5) throw new Error('motor caiu') }))
    await waitFor(() => expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false))
    await userEvent.setup().click(btn(/Verificar lances duvidosos/)!)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/interrompida por um erro/)
    expect(alert.textContent).toMatch(/motor caiu/)
    expect(alert.textContent).toMatch(/análise padrão não foi alterada/)
    expect(ctx.analyses.at(-1)!.verification!.status).toBe('failed')
    expect(section()).not.toMatch(/Verificação completa/)
    expect(JSON.stringify(ctx.analyses.at(-1)!.positions)).toBe(JSON.stringify(standard.positions))
  })

  it('A7. motor que não inicia: alerta, nenhuma verificação anexada, padrão intacto', async () => {
    const ctx = await mkInstalled()
    mount(ctx, () => { throw new Error('sem memória para o .wasm') })
    await waitFor(() => expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false))
    await userEvent.setup().click(btn(/Verificar lances duvidosos/)!)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/sem memória/)
    expect(ctx.analyses).toHaveLength(0)
    expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false) // pode tentar de novo
  })

  it('A8. outra aba instalando/removendo (Web Locks): carregamento recusado, mostrado como "ocupado", cache intacto', async () => {
    const locks = new FakeLocks(); const ctx = await mkInstalled(true, locks); mount(ctx)
    await waitFor(() => expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false))
    const release = locks.hold('chess-analyzer-verifier', 'exclusive')
    await userEvent.setup().click(btn(/Verificar lances duvidosos/)!)
    expect((await screen.findByRole('alert')).textContent).toMatch(/ocupado/)
    expect(ctx.caches.stores.size).toBe(1); expect(ctx.analyses).toHaveLength(0)
    release()
  })

  it('A6. nenhum termo de garantia na área do verificador (fora da frase fixa de negação)', async () => {
    const ctx = await mkInstalled(); mount(ctx); const user = userEvent.setup()
    await waitFor(() => expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false))
    const check = () => {
      const txt = [...document.querySelectorAll('.verify, .gv-seal, .vbadge')].map((e) => e.textContent).join(' ').replace('não significa certo', '')
      const hit = txt.match(/garantid|correto|corretamente|certeza|verdade absoluta|infal|comprovad|definitiv/i); expect(hit ? txt.slice(Math.max(0, hit.index! - 40), hit.index! + 40) : null).toBeNull(); void (/garantid|correto|corretamente|certeza|verdade absoluta|infal|comprovad|definitiv/i)
    }
    check()
    await user.click(btn(/Verificar lances duvidosos/)!)
    await waitFor(() => expect(btn(/^Verificada$/)).not.toBeNull())
    check()
    await user.click(btn(/^Verificada$/)!)
    for (const m of ctx.analyses.at(-1)!.verification!.moves.slice(0, 6)) { fireEvent.click(cell(m.ply)); check() }
  })

  it('sair da revisão no meio cancela e libera o motor (sem motor órfão)', async () => {
    const ctx = await mkInstalled(); let terminated = 0, started = false
    const ui = mount(ctx, () => {
      const e = replayEngine(ctx.served.manifest.engineId, async (n) => { if (n === 2) { started = true; await new Promise((r) => setTimeout(r, 30)) } })
      const t = e.terminate.bind(e); e.terminate = () => { terminated++; t() }
      return e
    })
    await waitFor(() => expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false))
    await userEvent.setup().click(btn(/Verificar lances duvidosos/)!)
    await waitFor(() => expect(started).toBe(true))
    ui.unmount()
    await waitFor(() => expect(terminated).toBe(1))
  })

  it('resultado igual ao de chamar verifyGame diretamente (a interface não muda o cálculo)', async () => {
    const ctx = await mkInstalled(); mount(ctx)
    await waitFor(() => expect(btn(/Verificar lances duvidosos/)!.disabled).toBe(false))
    await userEvent.setup().click(btn(/Verificar lances duvidosos/)!)
    await waitFor(() => expect(screen.getByTestId('gv-status').textContent).toMatch(/Verificação completa/))
    const direct = await verifyGame(standard, replayEngine(ctx.served.manifest.engineId))
    const ui = ctx.analyses.at(-1)!.verification!
    expect(ui.moves.map((m) => [m.index, m.classification, m.accuracy])).toEqual(direct.moves.map((m) => [m.index, m.classification, m.accuracy]))
    expect(ui.positions).toEqual(direct.positions)
    void act
  })
})
