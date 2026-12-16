import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { analyzeAll, refIterations, refLookup } from '../bench/measure.ts'
import { BENCH_DIR, loadManifest } from '../bench/lib/reference.ts'
import { baseClass, isSevereClass, type GameAnalysis } from '../src/core/analysis/index.ts'
import {
  VERIFIER_DEPTH, VERIFIER_POLICY, VerifierSameEngineError, attachVerification, mixedSummary,
  positionsNeeded, selectMoves, verifyGame, type GameVerification,
} from '../src/core/verification/index.ts'
import { deepFreeze, fullRef, fullId, replayVerifier, standardAnalyses } from './helpers/verifyFixtures.ts'
import { StockfishEngine } from '../src/core/engine/index.ts'
import { ReplayTransport } from '../bench/lib/replay.ts'
import { GameStore } from '../src/core/storage/index.ts'
import { IDBFactory } from 'fake-indexeddb'

const snap = JSON.parse(readFileSync(`${BENCH_DIR}expected/validation-3.1.json`, 'utf8'))
const std = await standardAnalyses()
const truthA = await analyzeAll(refLookup(fullRef), loadManifest('full').maxDepth, fullId, refIterations(fullRef))

const strip = (v: GameVerification) => ({ ...v, finishedAt: 0, cost: { ...v.cost, ms: 0, perPosition: Object.fromEntries(Object.entries(v.cost.perPosition).map(([k, p]) => [k, { nodes: p.nodes }])) } })

describe('T1: seleção', () => {
  it('a configuração padrão é a decidida na etapa 3.1 (P2, Dv22)', () => {
    expect(VERIFIER_POLICY).toBe('P2')
    expect(VERIFIER_DEPTH).toBe(22)
  })
  it('reproduz as contagens medidas no bench (treino 43/50, validação 57, 5 partidas 107)', () => {
    const count = (names: string[], p: 'P1' | 'P2') => names.reduce((s, n) => s + selectMoves(std.get(n)!, p).length, 0)
    const train = ['opera', 'imortal', 'evergreen'], val = ['byrne_fischer', 'kasparov_topalov']
    expect(count(train, 'P1')).toBe(43)
    expect(count(train, 'P2')).toBe(50)
    expect(count(val, 'P2')).toBe(snap.validation.selected)
    expect(count([...train, ...val], 'P2')).toBe(snap.allFiveGames.selected)
  })
  it('ordem de prioridade, sem repetição, sem lances provados, P1 ⊂ P2', () => {
    for (const [, g] of std) {
      const p2 = selectMoves(g, 'P2'), p1 = selectMoves(g, 'P1')
      expect(new Set(p2.map((s) => s.index)).size).toBe(p2.length)
      for (let i = 1; i < p2.length; i++) {
        const a = p2[i - 1], b = p2[i]
        expect(a.priority < b.priority || (a.priority === b.priority && a.index < b.index)).toBe(true)
      }
      for (const s of p2) {
        expect(g.positions[s.index + 1].terminal).not.toBe('checkmate')
        if (s.reason === 'inaccuracy') expect(baseClass(g.moves[s.index])).toBe('inaccuracy')
        if (s.reason.startsWith('severe')) expect(isSevereClass(baseClass(g.moves[s.index]))).toBe(true)
      }
      expect(p2.filter((s) => s.reason !== 'inaccuracy')).toEqual(p1)
    }
  })
  it('posições necessárias são únicas por FEN', () => {
    const g = std.get('opera')!
    const need = positionsNeeded(g, selectMoves(g, 'P2'))
    expect(new Set(need).size).toBe(need.length)
  })
})

describe('T2: modelo e pipeline (motor completo gravado, Dv22)', () => {
  it('não altera a análise padrão: congelada, mesmas referências e mesmo JSON', async () => {
    const g = structuredClone(std.get('kasparov_topalov')!)
    const before = JSON.stringify(g)
    deepFreeze(g)
    const v = await verifyGame(g, replayVerifier(), { clock: () => 0 })
    const out = attachVerification(g, v)
    expect(out.moves).toBe(g.moves)
    expect(out.positions).toBe(g.positions)
    expect(out.summary).toBe(g.summary)
    expect(JSON.stringify({ ...out, verification: undefined })).toBe(before)
    expect(g.verification).toBeUndefined()
  })

  it('reproduz pelo código de produção as medições do bench (5 partidas): concordância, trocas, nós', async () => {
    let selected = 0, agree = 0, flipsFinal = 0, introduced = 0, fixed = 0, nodes = 0
    const seen = new Set<string>()
    for (const [name, g] of std) {
      const v = await verifyGame(g, replayVerifier(), { clock: () => 0 })
      expect(v.status).toBe('complete')
      expect(v.moves).toHaveLength(v.selection.length)
      const t = truthA.get(name)!
      const byIdx = new Map(v.moves.map((m) => [m.index, m]))
      g.moves.forEach((m, i) => {
        const vm = byIdx.get(i)
        const final = vm ? vm.baseClassification : baseClass(m)
        const truthC = baseClass(t.moves[i])
        const fs = isSevereClass(baseClass(m)) !== isSevereClass(truthC)
        const fv = isSevereClass(final) !== isSevereClass(truthC)
        if (fv) flipsFinal++
        if (fv && !fs) introduced++
        if (fs && !fv) fixed++
        if (vm) { selected++; if (vm.baseClassification === truthC) agree++ }
      })
      for (const [fen, p] of Object.entries(v.cost.perPosition)) if (!seen.has(fen)) { seen.add(fen); nodes += p.nodes }
    }
    const s = snap.allFiveGames
    expect(selected).toBe(s.selected)
    expect(agree).toBe(s.selectedAgree.verified)
    expect(flipsFinal).toBe(s.finalFlips.verified)
    expect(introduced).toBe(s.finalFlips.introducedByVerifier)
    expect(fixed).toBe(s.finalFlips.fixedByVerifier)
    expect(nodes).toBe(s.nodesVerifier)
  })

  it('divergência e troca de erro marcadas; Brilhante é heurístico (classificação ≠ classe-base só nele)', async () => {
    for (const [, g] of std) {
      const v = await verifyGame(g, replayVerifier(), { clock: () => 0 })
      for (const m of v.moves) {
        expect(m.diverges).toBe(m.classification !== m.standardClassification)
        const to = isSevereClass(m.baseClassification), from = isSevereClass(m.standardBaseClassification)
        expect(m.severeChange).toBe(to === from ? 'none' : to ? 'to-severe' : 'from-severe')
        if (m.classification !== m.baseClassification) expect(m.classification).toBe('brilliant')
        expect(m.standardClassification).toBe(g.moves[m.index].classification)
      }
    }
  })

  it('registra origem, custo e memória (amostrador injetado; null se não houver)', async () => {
    const g = std.get('opera')!
    let t = 0
    const samples = [100, 400, 250]
    let k = 0
    const v = await verifyGame(g, replayVerifier(), {
      clock: () => (t += 10), memorySampler: () => samples[k++ % 3], memorySource: 'teste',
    })
    expect(v.provenance).toMatchObject({ engineId: fullId, depth: 22, policy: 'P2', threads: 1, hashReset: 'per-position' })
    expect(v.cost.positions).toBe(Object.keys(v.cost.perPosition).length)
    expect(v.cost.nodes).toBe(Object.values(v.cost.perPosition).reduce((s, p) => s + p.nodes, 0))
    expect(v.cost.ms).toBe(v.cost.positions * 10)
    expect(v.cost.peakMemoryBytes).toBe(400)
    expect(v.cost.memorySource).toBe('teste')
    const none = await verifyGame(g, replayVerifier(), { clock: () => 0 })
    expect(none.cost.peakMemoryBytes).toBeNull()
    expect(none.cost.memorySource).toBeNull()
  })

  it('recusa verificar com o mesmo motor da análise padrão', async () => {
    const g = std.get('opera')!
    const same = new StockfishEngine(new ReplayTransport(refLookup(fullRef), g.provenance!.engineId!, refIterations(fullRef)))
    await expect(verifyGame(g, same)).rejects.toBeInstanceOf(VerifierSameEngineError)
  })
})

describe('cancelamento seguro, retomada e falha', () => {
  it('cancelar mantém só lances completos, a padrão intacta, e retomar chega ao mesmo resultado', async () => {
    const g = deepFreeze(structuredClone(std.get('imortal')!))
    const ac = new AbortController()
    const part = await verifyGame(g, replayVerifier(), {
      signal: ac.signal, clock: () => 0,
      onProgress: (p) => { if (p.positionsDone >= 6) ac.abort() },
    })
    expect(part.status).toBe('cancelled')
    expect(part.moves.length).toBeGreaterThan(0)
    expect(part.moves.length).toBeLessThan(part.selection.length)
    for (const m of part.moves) {
      expect(part.positions[g.positions[m.index].fen]).toBeDefined()
      expect(part.positions[g.positions[m.index + 1].fen]).toBeDefined()
    }
    const full = await verifyGame(g, replayVerifier(), { clock: () => 0 })
    const resumed = await verifyGame(g, replayVerifier(), { clock: () => 0, previous: part })
    expect(resumed.status).toBe('complete')
    expect(strip(resumed)).toEqual(strip(full))
    // o que já estava pronto não foi refeito
    for (const m of part.moves) expect(resumed.moves.find((x) => x.index === m.index)).toEqual(m)
  })

  it('retomada com configuração diferente é ignorada (nada é misturado)', async () => {
    const g = std.get('opera')!
    const part = await verifyGame(g, replayVerifier(), { clock: () => 0, depth: 18 })
    const r = await verifyGame(g, replayVerifier(), { clock: () => 0, previous: part })
    expect(r.provenance.depth).toBe(22)
    expect(r.moves.every((m) => r.positions[g.positions[m.index].fen].depth >= 22)).toBe(true)
  })

  it('falha do motor: devolve o parcial com status failed e mensagem; análise padrão intacta', async () => {
    const g = deepFreeze(structuredClone(std.get('opera')!))
    const ok = refLookup(fullRef)
    let calls = 0
    const engine = replayVerifier((fen, d) => (++calls > 6 ? null : ok(fen, d)))
    const v = await verifyGame(g, engine, { clock: () => 0 })
    expect(v.status).toBe('failed')
    expect(v.error).toMatch(/Sem dado real|motor/i)
    expect(v.moves.length).toBeGreaterThan(0)
    expect(v.moves.length).toBeLessThan(v.selection.length)
  })
})

describe('resumo misto e armazenamento', () => {
  it('o resumo padrão nunca muda; o misto é separado e rotulável', async () => {
    const g = std.get('kasparov_topalov')!
    expect(mixedSummary(g)).toBeNull()
    const out = attachVerification(g, await verifyGame(g, replayVerifier(), { clock: () => 0 }))
    const s = mixedSummary(out)!
    expect(s.standard).toBe(g.summary)
    expect(s.verifiedMoves).toBe(out.verification!.moves.length)
    const total = (c: typeof s.mixed.counts.w) => Object.values(c).reduce((a, b) => a + b, 0)
    expect(total(s.mixed.counts.w) + total(s.mixed.counts.b)).toBe(g.moves.length)
  })

  it('a verificação é salva e lida do IndexedDB sem perder nada; análises sem ela continuam válidas', async () => {
    const g = std.get('opera')!
    const withV: GameAnalysis = attachVerification(g, await verifyGame(g, replayVerifier(), { clock: () => 0 }))
    const store = new GameStore(new IDBFactory())
    await store.save({ id: 'a', createdAt: 1, headers: {}, pgn: '', analysis: withV })
    await store.save({ id: 'b', createdAt: 2, headers: {}, pgn: '', analysis: g })
    expect((await store.get('a'))!.analysis).toEqual(withV)
    expect((await store.get('b'))!.analysis.verification).toBeUndefined()
  })
})

// ---- Correção pós-revisão: retomada só da MESMA partida (e da mesma análise padrão) ----
import { createHash } from 'node:crypto'
import { analyzeGame } from '../src/core/analysis/index.ts'
import { loadGames } from '../bench/lib/reference.ts'
import { gameIdentity, sha256Hex, standardIdentity } from '../src/core/verification/index.ts'
import { liteId, liteRef } from './helpers/verifyFixtures.ts'
import type { Lookup } from '../bench/lib/replay.ts'

const games = new Map(loadGames().map((g) => [g.name, g.game]))
async function analyzeTruncated(name: string, n: number, depth = 16): Promise<GameAnalysis> {
  const g = games.get(name)!
  const e = new StockfishEngine(new ReplayTransport(refLookup(liteRef), liteId, refIterations(liteRef)))
  return analyzeGame({ ...g, moves: g.moves.slice(0, n) }, e, { depth })
}
/** Verificador de reprodução que conta quantas posições foram de fato pesquisadas. */
function counting() {
  const base = refLookup(fullRef)
  const searched: string[] = []
  const lookup: Lookup = (fen, d) => { searched.push(fen); return base(fen, d) }
  return { engine: replayVerifier(lookup), searched }
}
async function partial(g: GameAnalysis, stopAt: number) {
  const ac = new AbortController()
  return verifyGame(g, replayVerifier(), {
    signal: ac.signal, clock: () => 0, onProgress: (p) => { if (p.positionsDone >= stopAt) ac.abort() },
  })
}

describe('retomada só da mesma partida', () => {
  it('SHA-256 próprio confere com o node:crypto', () => {
    for (const s of ['', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'ação ♞ '.repeat(100)]) {
      expect(sha256Hex(s)).toBe(createHash('sha256').update(s).digest('hex'))
    }
  })

  it('a identidade é estável (cópia, IndexedDB) e distingue partidas, inclusive com o mesmo nº de lances', async () => {
    const a = await analyzeTruncated('byrne_fischer', 30)
    const b = await analyzeTruncated('opera', 30)
    expect(a.moves).toHaveLength(b.moves.length)
    expect(gameIdentity(a)).toBe(gameIdentity(structuredClone(a)))
    expect(gameIdentity(a)).not.toBe(gameIdentity(b))
    const store = new GameStore(new IDBFactory())
    await store.save({ id: 'x', createdAt: 1, headers: {}, pgn: '', analysis: a })
    const back = (await store.get('x'))!.analysis
    expect(gameIdentity(back)).toBe(gameIdentity(a))
    expect(standardIdentity(back)).toBe(standardIdentity(a))
  })

  it('o registro guarda a identidade da partida e da análise padrão', async () => {
    const a = await analyzeTruncated('byrne_fischer', 30)
    const v = await verifyGame(a, replayVerifier(), { clock: () => 0 })
    expect(v.gameId).toBe(gameIdentity(a))
    expect(v.standardId).toBe(standardIdentity(a))
  })

  it('retomar a MESMA partida: idêntico à execução contínua e sem repetir posições concluídas', async () => {
    const g = await analyzeTruncated('opera', 33)
    const part = await partial(g, 8)
    expect(part.status).toBe('cancelled')
    const done = Object.keys(part.positions).filter((f) => part.cost.perPosition[f])
    const c = counting()
    const resumed = await verifyGame(g, c.engine, { clock: () => 0, previous: part })
    const full = await verifyGame(g, replayVerifier(), { clock: () => 0 })
    expect(strip(resumed)).toEqual(strip(full))
    expect(c.searched.some((f) => done.includes(f))).toBe(false)
    expect(c.searched.length + done.length).toBe(Object.keys(full.cost.perPosition).length)
  })

  it('B retomada com verificação parcial de A (mesmo nº de lances, mesma configuração): nada de A entra em B', async () => {
    const A = await analyzeTruncated('byrne_fischer', 30)
    const B = await analyzeTruncated('opera', 30)
    expect(A.moves.length).toBe(B.moves.length)
    const partA = await partial(A, 10)
    expect(partA.status).toBe('cancelled')
    expect(partA.moves.length).toBeGreaterThan(0)
    expect(partA.provenance).toEqual((await verifyGame(B, replayVerifier(), { clock: () => 0 })).provenance)

    const c = counting()
    const vB = await verifyGame(B, c.engine, { clock: () => 0, previous: partA })
    const cleanB = await verifyGame(B, replayVerifier(), { clock: () => 0 })
    // resultado idêntico ao de uma verificação limpa de B
    expect(strip(vB)).toEqual(strip(cleanB))
    expect(vB.gameId).toBe(gameIdentity(B))
    // nenhuma posição de A que não esteja em B, e nenhum lance herdado pelo índice
    const fensB = new Set(B.positions.map((p) => p.fen))
    for (const fen of Object.keys(vB.positions)) expect(fensB.has(fen)).toBe(true)
    const onlyA = Object.keys(partA.positions).filter((f) => !fensB.has(f))
    expect(onlyA.length).toBeGreaterThan(0)
    for (const f of onlyA) expect(vB.positions[f]).toBeUndefined()
    for (const m of vB.moves) {
      expect(B.moves[m.index].uci).toBe(m.uci)
      expect(B.positions[m.index].fen in vB.positions).toBe(true)
    }
    // nada foi “pulado”: todas as posições de B foram pesquisadas agora (exceto as terminais)
    expect(c.searched.length).toBe(Object.keys(cleanB.cost.perPosition).length)
  })

  it('mesma partida com outra análise padrão (d12 em vez de d16): retomada ignorada', async () => {
    const g16 = await analyzeTruncated('kasparov_topalov', 30, 16)
    const g12 = await analyzeTruncated('kasparov_topalov', 30, 12)
    expect(gameIdentity(g12)).toBe(gameIdentity(g16))
    expect(standardIdentity(g12)).not.toBe(standardIdentity(g16))
    const part = await partial(g16, 6)
    const r = await verifyGame(g12, replayVerifier(), { clock: () => 0, previous: part })
    const clean = await verifyGame(g12, replayVerifier(), { clock: () => 0 })
    expect(strip(r)).toEqual(strip(clean))
  })

  it('registro adulterado (mesmos ids, lance de outro índice/UCI): o lance inconsistente é descartado', async () => {
    const g = await analyzeTruncated('opera', 33)
    const part = await partial(g, 8)
    const bad = structuredClone(part)
    bad.moves[0] = { ...bad.moves[0], uci: 'a2a3' }
    const r = await verifyGame(g, replayVerifier(), { clock: () => 0, previous: bad })
    const clean = await verifyGame(g, replayVerifier(), { clock: () => 0 })
    // o lance adulterado foi refeito (volta ao fim da lista); o conteúdo, ordenado por índice, é o mesmo
    const byIdx = (v: GameVerification) => ({ ...strip(v), moves: [...v.moves].sort((a, b) => a.index - b.index) })
    expect(byIdx(r)).toEqual(byIdx(clean))
    expect(r.moves.find((m) => m.index === part.moves[0].index)!.uci).toBe(part.moves[0].uci)
  })
})
