// Etapa 4.1 — camada de rótulos: esquema, registro VAZIO, pureza, validação e isolamento. Sem motor (usa análises
// reais gravadas via reprodução), sem tocar nos componentes congelados.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DETECTORS, LABELS_SCHEMA_VERSION, LabelOutputError, LabelRegistryError, computeLabels, createRegistry, fullAnalysisIdentity, canonicalEncode, labelsMatch,
  type LabelDetector,
} from '../src/core/labels/index.ts'
import { deepFreeze, standardAnalyses } from './helpers/verifyFixtures.ts'

import { standardIdentity as standardIdentityOf } from '../src/core/verification/hash.ts' // só nos testes, para provar que ela segue intacta
const namedAnalyses = [...(await standardAnalyses()).entries()]
const analyses = namedAnalyses.map(([, a]) => a)
const det = (id: string, f: LabelDetector['detect'], origin: LabelDetector['origin'] = 'heuristic'): LabelDetector => ({ id, version: '1', origin, description: id, detect: f })

describe('Etapa 4.1 — registro oficial vazio', () => {
  it('há 5 análises reais e o registro oficial não tem detectores', () => {
    expect(analyses).toHaveLength(5)
    expect(DEFAULT_DETECTORS).toHaveLength(0)
    expect(Object.isFrozen(DEFAULT_DETECTORS)).toBe(true)
  })
  it('computeLabels com o registro oficial: sem rótulos, esquema v1, identidade da análise', () => {
    for (const a of analyses) {
      const r = computeLabels(a)
      expect(r).toEqual({ schemaVersion: LABELS_SCHEMA_VERSION, detectors: [], analysisIdentity: fullAnalysisIdentity(a), labels: [] })
    }
  })
  it('determinístico e serializável (JSON ida e volta idêntico)', () => {
    const a = analyses[0]
    const r1 = computeLabels(a), r2 = computeLabels(a)
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2))
    expect(JSON.parse(JSON.stringify(r1))).toEqual(r1)
  })
  it('não altera a análise (congelada profundamente) nem a classificação padrão', () => {
    const a = structuredClone(analyses[1])
    const before = JSON.stringify(a)
    deepFreeze(a)
    const probe = det('probe', (x) => x.moves.slice(0, 2).map((m) => ({ id: 'probe', ply: m.ply, origin: 'heuristic' })))
    expect(() => computeLabels(a, [probe])).not.toThrow()
    expect(JSON.stringify(a)).toBe(before)
  })
  it('labelsMatch: aceita a própria análise e recusa outra partida', () => {
    const r = computeLabels(analyses[0])
    expect(labelsMatch(analyses[0], r)).toBe(true)
    expect(labelsMatch(analyses[1], r)).toBe(false)
    expect(labelsMatch(analyses[0], { ...r, schemaVersion: 1 as never })).toBe(false)
  })
})

describe('Etapa 4.1 — contrato do registro e dos detectores (usando detectores de teste, fora do código do app)', () => {
  const a = analyses[0]
  it('ordena por (ply, id), registra detectores e copia os rótulos', () => {
    const d1 = det('zeta', () => [{ id: 'zeta', ply: 3, origin: 'heuristic' }, { id: 'zeta', ply: 1, origin: 'heuristic' }])
    const d2 = det('alfa', () => [{ id: 'alfa', ply: 3, origin: 'heuristic', note: 'n' }])
    const r = computeLabels(a, [d1, d2])
    expect(r.labels.map((l) => `${l.ply}:${l.id}`)).toEqual(['1:zeta', '3:alfa', '3:zeta'])
    expect(r.detectors.map((d) => d.id)).toEqual(['zeta', 'alfa'])
  })
  it('recusa ids inválidos, duplicados, versão vazia e origem desconhecida', () => {
    expect(() => createRegistry([det('Ruim', () => [])])).toThrow(LabelRegistryError)
    expect(() => createRegistry([det('a_b', () => [])])).toThrow(LabelRegistryError)
    expect(() => createRegistry([det('x', () => []), det('x', () => [])])).toThrow(/duplicado/)
    expect(() => createRegistry([{ ...det('x', () => []), version: '' }])).toThrow(/versão/)
    expect(() => createRegistry([det('x', () => [], 'certeza' as never)])).toThrow(/origem/)
    expect(() => computeLabels(a, [det('Ruim', () => [])])).toThrow(LabelRegistryError)
  })
  it('recusa saída inválida: id/origem trocados, ply fora da partida ou não inteiro, duplicata', () => {
    const n = a.moves.length
    expect(() => computeLabels(a, [det('x', () => [{ id: 'y', ply: 1, origin: 'heuristic' }])])).toThrow(LabelOutputError)
    expect(() => computeLabels(a, [det('x', () => [{ id: 'x', ply: 1, origin: 'proven' }])])).toThrow(/origem/)
    expect(() => computeLabels(a, [det('x', () => [{ id: 'x', ply: 0, origin: 'heuristic' }])])).toThrow(/ply/)
    expect(() => computeLabels(a, [det('x', () => [{ id: 'x', ply: n + 1, origin: 'heuristic' }])])).toThrow(/ply/)
    expect(() => computeLabels(a, [det('x', () => [{ id: 'x', ply: 1.5, origin: 'heuristic' }])])).toThrow(/ply/)
    expect(() => computeLabels(a, [det('x', () => [{ id: 'x', ply: 2, origin: 'heuristic' }, { id: 'x', ply: 2, origin: 'heuristic' }])])).toThrow(/duplicado/)
  })
})

describe('Etapa 4.1 — isolamento', () => {
  const dir = join(process.cwd(), 'src/core/labels')
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'))
  it('a camada só importa tipos da análise e o SHA-256 da verificação; nada de motor, verificador, rede, relógio, DOM', () => {
    for (const f of files) {
      const src = readFileSync(join(dir, f), 'utf8')
      const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1])
      for (const i of imports) expect(i, `${f}: ${i}`).toMatch(/^\.\/|^\.\.\/analysis\/types\.ts$|^\.\.\/verification\/hash\.ts$/)
      expect(src, f).not.toMatch(/\b(fetch|Date\.now|performance\.now|Math\.random|Worker|localStorage|indexedDB|document|window)\b/)
    }
  })
  it('nenhum arquivo fora de src/core/labels e dos testes importa a camada (aditiva, não ligada ao app)', () => {
    const hits: string[] = []
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        if (n === 'node_modules' || n === 'dist' || n === '.git') continue
        const p = join(d, n)
        if (statSync(p).isDirectory()) { walk(p); continue }
        if (!/\.(ts|tsx|mjs|js)$/.test(n) || p.includes('src/core/labels') || p.includes('tests/labels-4.1')) continue
        if (/core\/labels/.test(readFileSync(p, 'utf8'))) hits.push(p)
      }
    }
    for (const d of ['src', 'scripts', 'tests', 'bench/etapa4']) walk(join(process.cwd(), d))
    expect(hits).toEqual([])
  })
})

describe('Etapa 4.1 (rev. 1) — identidade COMPLETA da análise', () => {
  const base = analyses[0]
  const mid = Math.floor(base.moves.length / 2)
  type Mut = (a: any) => void
  const rejects = (name: string, mut: Mut, idx?: number) => it(`labelsMatch rejeita rótulos antigos quando ${name} muda`, () => {
    const a = structuredClone(base)
    const labels = computeLabels(a)
    expect(labelsMatch(a, labels)).toBe(true)
    mut(a)
    expect(labelsMatch(a, labels), name).toBe(false)
    void idx
  })
  // Campos que standardIdentity IGNORA (apontados na auditoria) e outros que um detector pode consultar.
  rejects('moves[].sacrifice', (a) => { a.moves[mid].sacrifice = !a.moves[mid].sacrifice })
  rejects('moves[].accuracy', (a) => { a.moves[mid].accuracy += 0.001 })
  rejects('moves[].bestMoveUci', (a) => { a.moves[mid].bestMoveUci = a.moves[mid].bestMoveUci === 'a1a2' ? 'a1a3' : 'a1a2' })
  rejects('moves[].bestMoveSan', (a) => { a.moves[mid].bestMoveSan = 'Zz9' })
  rejects('moves[].moverWinPctBefore', (a) => { a.moves[mid].moverWinPctBefore += 0.001 })
  rejects('positions[].pv (alteração de um lance)', (a) => { const p = a.positions.find((x: any) => x.pv.length > 0); p.pv[0] = 'a1a2' === p.pv[0] ? 'a1a3' : 'a1a2' })
  rejects('positions[].pv (remoção de um lance)', (a) => { a.positions.find((x: any) => x.pv.length > 1).pv.pop() })
  rejects('positions[].score', (a) => { const p = a.positions.find((x: any) => x.score); p.score = { ...p.score, value: p.score.value + 1 } })
  rejects('positions[].nodes', (a) => { a.positions.find((x: any) => x.nodes !== undefined).nodes += 1 })
  rejects('positions[].drawClaim', (a) => { a.positions[mid].drawClaim = a.positions[mid].drawClaim === 'threefold' ? 'fifty-move' : 'threefold' })
  rejects('summary.accuracy', (a) => { a.summary.accuracy.white += 0.001 })
  rejects('summary.counts', (a) => { a.summary.counts.b[Object.keys(a.summary.counts.b)[0]] += 1 })
  rejects('engine', (a) => { a.engine += 'x' })
  rejects('depth', (a) => { a.depth += 1 })
  rejects('provenance', (a) => { a.provenance = { ...a.provenance, hashMb: (a.provenance?.hashMb ?? 0) + 1 } })
  rejects('verification (anexada depois)', (a) => { a.verification = { anything: 1 } })

  it('prova geral: alterar uma folha qualquer muda a identidade (todas as folhas das 5 análises reais)', () => {
    let leaves = 0, hashed = 0
    const sorted = [...analyses]
    sorted.forEach((orig) => {
      const enc0 = canonicalEncode(orig)
      const paths: (string | number)[][] = []
      const walk = (v: unknown, path: (string | number)[]) => {
        if (v !== null && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, [...path, Array.isArray(v) ? Number(k) : k])
        else paths.push(path)
      }
      walk(orig, [])
      const stride = 1
      paths.forEach((path, pi) => {
        if (pi % stride !== 0) return
        const a = structuredClone(orig) as any
        let o = a
        for (const k of path.slice(0, -1)) o = o[k]
        const last = path[path.length - 1], cur = o[last]
        o[last] = typeof cur === 'number' ? cur + 1 : typeof cur === 'string' ? `${cur}#` : typeof cur === 'boolean' ? !cur : 'x'
        expect(canonicalEncode(a), path.join('.')).not.toBe(enc0)
        if (pi % 1500 === 0) { expect(fullAnalysisIdentity(a), path.join('.')).not.toBe(fullAnalysisIdentity(orig)); hashed++ }
        leaves++
      })
    })
    expect(leaves).toBeGreaterThan(3000); expect(hashed).toBeGreaterThan(10)
  }, 120000)
  it('estrutural: acrescentar ou remover um campo/elemento também muda a identidade', () => {
    const id0 = fullAnalysisIdentity(base)
    const a1 = structuredClone(base) as any; a1.extra = 1
    const a2 = structuredClone(base) as any; a2.moves.pop()
    const a3 = structuredClone(base) as any; delete a3.moves[mid].sacrifice
    for (const a of [a1, a2, a3]) expect(fullAnalysisIdentity(a)).not.toBe(id0)
  })
  it('NaN, Infinity e -Infinity não colidem com strings (nem com as antigas "#NaN", "#Inf", "#-Inf", nem com "NaN" etc.)', () => {
    const cases: [number, string[]][] = [[NaN, ['#NaN', 'NaN', '"NaN"', 'null']], [Infinity, ['#Inf', 'Infinity', '"Infinity"', '1e999']], [-Infinity, ['#-Inf', '-Infinity', '"-Infinity"', '-1e999']]]
    for (const [n, strs] of cases) {
      for (const t of strs) {
        expect(canonicalEncode({ value: n }), String(n) + ' x ' + t).not.toBe(canonicalEncode({ value: t }))
        expect(fullAnalysisIdentity({ value: n }), String(n) + ' x ' + t).not.toBe(fullAnalysisIdentity({ value: t }))
        expect(canonicalEncode([n])).not.toBe(canonicalEncode([t]))
      }
    }
    expect(canonicalEncode({ value: NaN })).not.toBe(canonicalEncode({ value: '#NaN' }))
    expect(canonicalEncode({ value: Infinity })).not.toBe(canonicalEncode({ value: '#Inf' }))
    expect(canonicalEncode({ value: -Infinity })).not.toBe(canonicalEncode({ value: '#-Inf' }))
    // os três valores não finitos são distintos entre si, de null e de números finitos
    const enc = [NaN, Infinity, -Infinity, null, 0, 1].map((x) => canonicalEncode({ v: x }))
    expect(new Set(enc).size).toBe(enc.length)
    // uma string nunca pode ser lida como não finito: toda string codificada começa e termina por aspas
    for (const t of ['NaN', 'Infinity', '-Infinity', '#NaN', 'null', 'true', '0', '', '"', '\\"', '{}', '[]']) expect(canonicalEncode(t)).toMatch(/^".*"$/s)
  })
  it('zero negativo = zero positivo (o JSON perde o sinal), e a identidade sobrevive à ida e volta por JSON', () => {
    expect(canonicalEncode({ a: -0 })).toBe(canonicalEncode({ a: 0 }))
    expect(fullAnalysisIdentity({ a: -0, b: [-0] })).toBe(fullAnalysisIdentity({ a: 0, b: [0] }))
    const x = { score: { type: 'cp', value: -0 } }
    expect(fullAnalysisIdentity(JSON.parse(JSON.stringify(x)))).toBe(fullAnalysisIdentity(x))
    expect(canonicalEncode({ a: 0.1 })).not.toBe(canonicalEncode({ a: 0 })) // só o sinal do zero é ignorado
  })
  it('ordem das chaves, valores ausentes, null e estruturas aninhadas', () => {
    expect(canonicalEncode({ a: 1, b: { c: [1, { e: 2, d: 3 }], z: null } })).toBe(canonicalEncode({ b: { z: null, c: [1, { d: 3, e: 2 }] }, a: 1 }))
    expect(canonicalEncode({ a: 1, b: undefined })).toBe(canonicalEncode({ a: 1 })) // undefined = ausente
    expect(canonicalEncode({ a: null })).not.toBe(canonicalEncode({}))               // null ≠ ausente
    expect(canonicalEncode({ a: null })).not.toBe(canonicalEncode({ a: 'null' }))
    expect(canonicalEncode({ a: null })).not.toBe(canonicalEncode({ a: 0 }))
    expect(canonicalEncode({ a: [] })).not.toBe(canonicalEncode({ a: {} }))
    expect(canonicalEncode([1, 2])).not.toBe(canonicalEncode([2, 1]))                // a ordem do array importa
    expect(canonicalEncode({ a: { b: 1 } })).not.toBe(canonicalEncode({ 'a.b': 1 }))
    expect(canonicalEncode({ a: true })).not.toBe(canonicalEncode({ a: 'true' }))
    expect(canonicalEncode({ a: 1 })).not.toBe(canonicalEncode({ a: '1' }))
    expect(canonicalEncode({ a: 'x,"b":1' })).not.toBe(canonicalEncode({ a: 'x', b: 1 })) // strings com sintaxe não "vazam"
    expect(canonicalEncode({ 'a":1,"b': 2 })).not.toBe(canonicalEncode({ a: 1, b: 2 }))   // chaves com sintaxe também não
    expect(canonicalEncode([undefined])).toBe(canonicalEncode([null]))                // igual ao JSON.stringify
    expect(canonicalEncode(JSON.parse(JSON.stringify({ a: [undefined, 1] })))).toBe(canonicalEncode({ a: [undefined, 1] }))
    expect(() => canonicalEncode({ f: () => 1 })).toThrow(TypeError)
    expect(() => canonicalEncode({ f: 1n })).toThrow(TypeError)
    expect(() => canonicalEncode({ f: Symbol('x') })).toThrow(TypeError)
  })
  it('arrays esparsos: posição vazia ≠ array menor; vazia ≡ undefined ≡ null (como no JSON); todos os índices contam', () => {
    const e = canonicalEncode
    expect(e(Array(1))).toBe('[null]')
    expect(e(Array(1))).not.toBe(e([]))                          // o caso reproduzido pela auditoria
    expect(fullAnalysisIdentity(Array(1))).not.toBe(fullAnalysisIdentity([]))
    expect(e(Array(2))).toBe('[null,null]')                      // duas posições vazias
    expect(e(Array(2))).not.toBe(e(Array(1))); expect(e(Array(2))).not.toBe(e([]))
    // vazia com elementos antes e depois
    const hole: number[] = [1, 2, 3]; delete hole[1]
    expect(1 in hole).toBe(false)
    expect(e(hole)).toBe('[1,null,3]')
    expect(e(hole)).not.toBe(e([1, 3])); expect(e(hole)).not.toBe(e([1, 2, 3]))
    const trailing: number[] = [1, 2]; trailing.length = 4       // vazias no fim
    expect(e(trailing)).toBe('[1,2,null,null]'); expect(e(trailing)).not.toBe(e([1, 2]))
    const lead: number[] = []; lead[2] = 7                       // vazias no início e no meio
    expect(e(lead)).toBe('[null,null,7]')
    // undefined x vazia x null: equivalentes entre si, como JSON.stringify
    expect(e(Array(1))).toBe(e([undefined])); expect(e(Array(1))).toBe(e([null]))
    expect(e(hole)).toBe(e([1, undefined, 3])); expect(e(hole)).toBe(e([1, null, 3]))
    expect(e(hole)).toBe(e(JSON.parse(JSON.stringify(hole))))
    expect(fullAnalysisIdentity(Array(3))).toBe(fullAnalysisIdentity(JSON.parse(JSON.stringify(Array(3)))))
    // ...mas diferentes de 0, '' e false
    for (const v of [0, '', false]) expect(e(Array(1))).not.toBe(e([v]))
    // estruturas aninhadas com arrays esparsos
    const inner: unknown[] = [1]; inner[3] = 'x'
    const nested = { a: [Array(1), { b: inner }], c: { d: Array(2) } }
    expect(e(nested)).toBe('{"a":[[null],{"b":[1,null,null,"x"]}],"c":{"d":[null,null]}}')
    expect(e(nested)).not.toBe(e({ a: [[], { b: [1, 'x'] }], c: { d: [] } }))
    expect(e(nested)).toBe(e(JSON.parse(JSON.stringify(nested))))
    expect(fullAnalysisIdentity(nested)).not.toBe(fullAnalysisIdentity({ a: [[], { b: inner.filter(() => true) }], c: { d: [] } }))
    // a menor mudança estrutural sempre aparece
    expect(e([Array(1)])).not.toBe(e([[]]))
    expect(e({ k: Array(1) })).not.toBe(e({ k: [] }))
  })
  it('identidades FIXADAS: arrays densos e as 5 análises reais mantêm as identidades da revisão 2 (nenhuma mudou com a correção)', () => {
    const pinned: Record<string, string> = {
      byrne_fischer: 'f1ddf4e4cb44bbee9bbc1a2e78e7ab1628e78f12481e4dcc55602e52f087bc0b',
      evergreen: 'e985cf6bf85fce0c8dde0c207771ede02176d2a645e75244ddf22cd1d5d423df',
      imortal: '8549b5c500d17142bf2a3f728bc4df198a8cbe4f9b439d704766e1180a7ca531',
      kasparov_topalov: 'f866470fd12c21bc6dff0e215233380e27b3c49cbbaaf2dd4c510798faf7f539',
      opera: '490cae9ddfe47a1fa0aa3c58bad6fba530a53efaebf53c5ee07e8417d5d28c66',
    }
    for (const [name, a] of namedAnalyses) expect(fullAnalysisIdentity(a), name).toBe(pinned[name])
    expect(canonicalEncode([1, [2, 3], [], [[]]])).toBe('[1,[2,3],[],[[]]]')       // arrays densos: forma inalterada
    expect(canonicalEncode({ a: [1, undefined, null, 'x'] })).toBe('{"a":[1,null,null,"x"]}')
  })
  it('estável: cópia profunda e ida-e-volta por JSON dão a mesma identidade; computeLabels e labelsMatch concordam', () => {
    for (const a of analyses) {
      const id = fullAnalysisIdentity(a)
      expect(fullAnalysisIdentity(structuredClone(a))).toBe(id)
      expect(fullAnalysisIdentity(JSON.parse(JSON.stringify(a)))).toBe(id)
      expect(labelsMatch(JSON.parse(JSON.stringify(a)), computeLabels(a))).toBe(true)
    }
  })
  it('não usa nem altera standardIdentity (a identidade completa é independente; standardIdentity segue ignorando esses campos)', () => {
    const a = structuredClone(base) as any
    const s0 = standardIdentityOf(a)
    a.moves[mid].sacrifice = !a.moves[mid].sacrifice
    expect(standardIdentityOf(a)).toBe(s0) // comportamento atual e congelado: o motivo desta revisão
    expect(fullAnalysisIdentity(a)).not.toBe(fullAnalysisIdentity(base))
  })
})
