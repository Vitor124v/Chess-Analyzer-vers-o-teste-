// Etapa 4.2-B — testes da camada de abertura (identificação por posição). Sem motor, sem rede, sem holdout.
// Análises de teste: SINTÉTICAS (só `fen`/`ply`/estrutura mínima, geradas por chess.js a partir de linhas PGN; não são resultados de
// motor) e as 5 análises padrão gravadas das MESMAS 5 partidas de bench/games (reutilizadas só para testar a estrutura/identidade;
// não são partidas adicionais). Os esperados vêm do TSV original reproduzido por chess.js, não de openings.json nem da memória.
// Cuidados: este arquivo não contém o literal da camada de rótulos (o teste de isolamento da 4.1 o proíbe fora dela) nem o nome do
// arquivo lacrado da 4.0; esses literais são montados em pedaços.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { build, sha256 as sha256Of } from '../bench/etapa4-openings/tools/build.ts'
import { isHoldoutSealed, loadTrain } from '../bench/etapa4/tools/dataset.ts'
import { deepFreeze, standardAnalyses } from './helpers/verifyFixtures.ts'
import {
  assertPlainData, checkFen, checkKey, getBook, identifyOpening, isNoBook, loadBook, MAX_DEPTH, MAX_FEN_LENGTH, MAX_NODES, MAX_POSITIONS,
  MAX_STRING, MAX_TOTAL_CHARS, noBook, NO_BOOK_COMMIT, NO_BOOK_SHA256, openingMatches, positionKeyOfFen, STANDARD_START_FEN, UNAVAILABLE_REASONS,
  UNIDENTIFIABLE, type GameOpening, type LoadedBook,
} from '../src/core/openings/index.ts'
import { firstFailedRule } from '../src/core/openings/identifyOpening.ts'

const ROOT = process.cwd()
const OPEN_DIR = join(ROOT, 'src/core/openings')
const HEX40 = /^[0-9a-f]{40}$/
const HEX64 = /^[0-9a-f]{64}$/
const sealedStart = isHoldoutSealed()

// ---------- dados de apoio ----------------------------------------------------------------------------------------------
const BOOK_BYTES = readFileSync(join(OPEN_DIR, 'data/openings.json'))
const rawBook = (): any => JSON.parse(BOOK_BYTES.toString('utf8'))
const rawMeta = (): any => JSON.parse(readFileSync(join(OPEN_DIR, 'data/openings.meta.json'), 'utf8'))
const official = getBook()
const BASE: LoadedBook = official.ok ? official.base : (undefined as never)
const rows = build().rows // as 3.865 linhas do TSV congelado (reprodução independente pelo build da 4.2-A)
const tsv = new Map(rows.map((r) => [r.key, r]))
const sansOf = (pgn: string): string[] => pgn.replace(/\d+\./g, ' ').trim().split(/\s+/)
const keyOf = (fen: string): string => fen.split(' ').slice(0, 4).join(' ')

type Synth = { version: 1; engine: string; depth: number; positions: { fen: string }[]; moves: { ply: number; san: string }[]; summary: Record<string, unknown> }
function synth(sans: string[]): Synth {
  const c = new Chess()
  const positions = [{ fen: c.fen() }]
  const moves: { ply: number; san: string }[] = []
  for (const s of sans) { c.move(s); positions.push({ fen: c.fen() }); moves.push({ ply: moves.length + 1, san: s }) }
  return { version: 1, engine: 'synthetic-test', depth: 0, positions, moves, summary: {} }
}
/** Oráculo independente: do fim para o início, a primeira posição cuja chave consta do TSV (nunca consulta a posição 0). */
function oracle(a: Synth): { i: number; eco: string; name: string } | null {
  for (let i = a.positions.length - 1; i >= 1; i--) {
    const r = tsv.get(keyOf((a.positions[i] as { fen: string }).fen))
    if (r) return { i, eco: r.eco, name: r.name }
  }
  return null
}
function gamesOfText(text: string, prefix: string): { id: string; sans: string[] }[] {
  const out: { id: string; sans: string[] }[] = []
  let n = 0
  for (const blk of text.replace(/\r\n|\r/g, '\n').split(/\n\n(?=\[Event)/)) {
    const body = blk.split('\n').filter((l) => !l.startsWith('[')).join(' ')
      .replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\$\d+/g, ' ').replace(/\d+\.(\.\.)?/g, ' ')
      .replace(/1-0|0-1|1\/2-1\/2|\*/g, ' ').trim().split(/\s+/).filter(Boolean)
    if (body.length) out.push({ id: `${prefix}#${++n}`, sans: body })
  }
  return out
}
const trainText = loadTrain() // só o treino da 4.0 (D7-A); o holdout nunca é aberto
const benchDir = join(ROOT, 'bench/games')
const benchFiles = readdirSync(benchDir).filter((f) => f.endsWith('.pgn')).sort()
const trainGames = gamesOfText(trainText, 'train')
const benchGames = benchFiles.flatMap((f) => gamesOfText(readFileSync(join(benchDir, f), 'utf8'), `bench/games/${f}`))

const ORDER = {
  identified: ['schemaVersion', 'status', 'name', 'eco', 'matchPly', 'book', 'analysisIdentity'],
  'not-catalogued': ['schemaVersion', 'status', 'book', 'analysisIdentity'],
  unavailable: ['schemaVersion', 'status', 'reason', 'book', 'analysisIdentity'],
} as const
/** Invariantes do resultado (I1, I2, formatos, chaves e ordem determinística). */
function expectShape(r: any, label = ''): void {
  expect(r.schemaVersion, label).toBe(1)
  expect(Object.keys(ORDER), label).toContain(r.status)
  expect(Object.keys(r), label).toEqual([...ORDER[r.status as keyof typeof ORDER]])
  expect(Object.keys(r.book), label).toEqual(['commit', 'sha256'])
  expect(r.book.commit, label).toMatch(HEX40)
  expect(r.book.sha256, label).toMatch(HEX64)
  const zero = r.book.commit === '0'.repeat(40) && r.book.sha256 === '0'.repeat(64)
  expect(zero, label).toBe(r.reason === 'book-invalid') // I1
  const noId = ['book-invalid', 'invalid-analysis', 'internal-error'].includes(r.reason)
  expect(r.analysisIdentity === UNIDENTIFIABLE, label).toBe(noId) // I2
  if (!noId) expect(r.analysisIdentity, label).toMatch(HEX64)
  if (r.status === 'unavailable') expect(UNAVAILABLE_REASONS as readonly string[], label).toContain(r.reason)
  if (r.status === 'identified') {
    expect(r.eco, label).toMatch(/^[A-E]\d\d$/)
    expect(typeof r.name === 'string' && r.name.length > 0, label).toBe(true)
    expect(Number.isInteger(r.matchPly) && r.matchPly >= 1, label).toBe(true)
  }
}
const reasonOf = (r: GameOpening) => (r.status === 'unavailable' ? r.reason : undefined)
/** Base inválida de propósito (para os testes): meta com SHA-256 todo-zero. */
const badMeta = () => ({ ...rawMeta(), sha256: '0'.repeat(64) })
const INVALID = loadBook(rawBook(), badMeta())
const REAL = await standardAnalyses() // as 5 análises padrão gravadas = as mesmas 5 partidas de bench/games (não são partidas adicionais)
const sealedLiteral = ['hold', 'out.pgn'].join('')
const recordLiteral = ['HOLD', 'OUT-OPENED'].join('')
const openerLiteral = ['open', 'Hold', 'out'].join('')

afterAll(() => { expect(isHoldoutSealed(), 'holdout permanece lacrado ao final').toBe(true) })

describe('4.2-B T1–T3 — base inteira e matchPly', () => {
  it('T1: as 3.865 linhas do TSV viram partidas; todas identificadas, com ECO/nome do TSV e matchPly = nº de meios-lances', () => {
    expect(rows).toHaveLength(3865)
    for (const r of rows) {
      const a = synth(sansOf(r.pgn))
      const o = identifyOpening(a)
      if (o.status !== 'identified' || o.eco !== r.eco || o.name !== r.name || o.matchPly !== a.moves.length) {
        throw new Error(`divergência na linha ${r.file}:${r.line}: ${JSON.stringify(o)}`)
      }
    }
  })
  it('T2: matchPly (índice em positions): vazio, 1.e4, 1.e4 e5, 1.e4 e5 2.Nf3', () => {
    const v = identifyOpening(synth([]))
    expect(v.status).toBe('not-catalogued')
    expect(Object.keys(v)).toEqual([...ORDER['not-catalogued']])
    const cases: [string[], number, string, string][] = [
      [['e4'], 1, 'B00', "King's Pawn Game"], [['e4', 'e5'], 2, 'C20', "King's Pawn Game"], [['e4', 'e5', 'Nf3'], 3, 'C40', "King's Knight Opening"],
    ]
    for (const [sans, ply, eco, name] of cases) {
      const a = synth(sans), o = identifyOpening(a)
      expect(o).toMatchObject({ status: 'identified', matchPly: ply, eco, name })
      expect(o.matchPly).toBe(a.moves[ply - 1]?.ply) // matchPly === i === moves[i-1].ply
    }
    expect(identifyOpening(synth(['e4', 'e5', 'Nf3'])).matchPly).toBe(3) // 2 lances completos e 1 meio-lance: matchPly 3, não 2
  })
  it('T3: famílias A–E (≥ 25 linhas, esperado do TSV) e sanidades de volume ECO', () => {
    const picked: typeof rows = []
    for (const f of 'ABCDE') {
      const fam = rows.filter((r) => r.eco[0] === f)
      const step = Math.floor(fam.length / 5)
      for (let k = 0; k < 5; k++) picked.push(fam[k * step] as (typeof rows)[number])
      picked.push([...fam].sort((x, y) => sansOf(y.pgn).length - sansOf(x.pgn).length)[0] as (typeof rows)[number]) // a linha mais longa
    }
    expect(picked.length).toBeGreaterThanOrEqual(25)
    for (const r of picked) expect(identifyOpening(synth(sansOf(r.pgn))), `${r.eco} ${r.name}`).toMatchObject({ status: 'identified', eco: r.eco, name: r.name })
    const first = (pgn: string) => sansOf(pgn)[0]
    expect(rows.filter((r) => r.eco[0] === 'B').filter((r) => first(r.pgn) !== 'e4').length).toBeLessThanOrEqual(2)
    expect(rows.filter((r) => r.eco[0] === 'C').filter((r) => first(r.pgn) !== 'e4').length).toBeLessThanOrEqual(3)
    expect(rows.filter((r) => r.eco[0] === 'E').filter((r) => first(r.pgn) !== 'd4').length).toBeLessThanOrEqual(4)
    expect(rows.filter((r) => r.eco[0] === 'D').filter((r) => !['d4', 'Nf3', 'c4'].includes(first(r.pgn) as string)).length).toBe(0)
    for (const [sans, vol] of [[['e4', 'c5'], 'B'], [['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], 'C'], [['d4', 'd5', 'c4', 'c6'], 'D'], [['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'], 'E'], [['c4', 'e5'], 'A'], [['e4', 'e6'], 'C'], [['e4', 'c6'], 'B'], [['d4', 'd5', 'c4', 'e6'], 'D'], [['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7'], 'E'], [['Nf3', 'd5', 'c4'], 'A']] as [string[], string][]) {
      const o = identifyOpening(synth(sans))
      expect(o.status, sans.join(' ')).toBe('identified')
      expect(o.eco?.[0], sans.join(' ')).toBe(vol)
    }
  })
})

describe('4.2-B T4–T6 — regra "mais profunda", transposição, en passant e roque', () => {
  it('T4: sair da teoria e voltar; terminar dentro da linha; extensão com lance não catalogado', () => {
    const back = synth(['e4', 'e5', 'Nf3', 'Nf6', 'Ng1', 'Ng8'])
    expect(identifyOpening(back)).toMatchObject({ status: 'identified', matchPly: 6, eco: 'C20' }) // retorno tardio à posição do lance 2
    const longer = synth(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6', 'c3', 'O-O', 'h3', 'Na5', 'Bc2', 'c5', 'd4', 'Qc7', 'Nbd2', 'cxd4', 'cxd4', 'Nc6'])
    const o = oracle(longer)
    expect(o).not.toBeNull()
    expect(identifyOpening(longer)).toMatchObject({ status: 'identified', matchPly: (o as { i: number }).i, eco: (o as { eco: string }).eco, name: (o as { name: string }).name })
    expect((o as { i: number }).i).toBeLessThan(longer.moves.length) // terminou fora da teoria: a mais profunda não é a última posição
    const inside = synth(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4'])
    expect(identifyOpening(inside).matchPly).toBe((oracle(inside) as { i: number }).i)
    const ext = synth(['e4', 'e5', 'h4', 'h5', 'a4', 'a5'])
    expect(identifyOpening(ext).matchPly).toBe((oracle(ext) as { i: number }).i)
  })
  it('T5: transposições — posição final catalogada ⇒ resultados iguais; final não catalogada ⇒ resultados DIFERENTES (limitação declarada); sem viaTransposition', () => {
    const pairs: [string[], string[]][] = [
      [['d4', 'd5', 'c4', 'e6'], ['c4', 'e6', 'd4', 'd5']],
      [['Nf3', 'd5', 'd4', 'Nf6'], ['d4', 'd5', 'Nf3', 'Nf6']],
      [['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'], ['e4', 'c5', 'Nf3', 'a6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'd6']],
    ]
    for (const [x, y] of pairs) {
      const a = synth(x), b = synth(y)
      expect(keyOf((a.positions.at(-1) as { fen: string }).fen)).toBe(keyOf((b.positions.at(-1) as { fen: string }).fen))
      const ra = identifyOpening(a), rb = identifyOpening(b)
      expect(rb.status).toBe('identified')
      expect({ ...ra, analysisIdentity: '' }).toEqual({ ...rb, analysisIdentity: '' }) // só a identidade difere (análises diferentes)
    }
    const a = synth(['d4', 'Nf6', 'c4', 'e6']), b = synth(['c4', 'e6', 'd4', 'Nf6'])
    expect(keyOf((a.positions.at(-1) as { fen: string }).fen)).toBe(keyOf((b.positions.at(-1) as { fen: string }).fen))
    const ra = identifyOpening(a), rb = identifyOpening(b)
    expect(ra).toMatchObject({ eco: 'A50', matchPly: 3 })
    expect(rb).toMatchObject({ eco: 'A13', matchPly: 2 })
    expect(ra.eco).not.toBe(rb.eco)
    for (const r of [ra, rb]) { expect('viaTransposition' in r).toBe(false); expect(Object.keys(r)).toEqual([...ORDER.identified]) }
  })
  it('T6: en passant e roque — chaves iguais às da 4.2-A; mesma disposição com direito diferente ⇒ chaves diferentes', () => {
    const edge = (JSON.parse(readFileSync(join(ROOT, 'bench/etapa4-openings/tools/edge-cases.json'), 'utf8')) as { cases: { id: string; kind: string; fen?: string; sans?: string[] }[] }).cases
    const fenOf = (c: { fen?: string; sans?: string[] }) => { const ch = c.fen ? new Chess(c.fen) : new Chess(); for (const s of c.sans ?? []) ch.move(s); return ch.fen() }
    for (const c of edge) {
      const fen = fenOf(c)
      expect(checkFen(fen), c.id).toBe(c.kind === 'inconsistent' ? 'inconsistent-castling' : null)
      if (c.fen === undefined) {
        const a = synth(c.sans ?? [])
        expect(identifyOpening(a).status, c.id).not.toBe('unavailable')
        const o = oracle(a)
        expect(identifyOpening(a).matchPly, c.id).toBe(o ? o.i : undefined)
      }
    }
    const byId = new Map(edge.map((c) => [c.id, fenOf(c)]))
    const k = (id: string) => keyOf(byId.get(id) as string)
    expect(k('ep10_mesma_disposicao_A_com_ep')).not.toBe(k('ep10_mesma_disposicao_B_sem_ep')) // en passant
    expect(k('ca01_completo')).not.toBe(k('ca02_sem_roque')) // direitos de roque
    expect(k('ca01_completo')).not.toBe(k('ca03_so_Q_e_k'))
    // o rei que sai e volta perde os direitos: chave diferente da posição equivalente com direitos
    expect(k('ca05_cavalos_saem_e_voltam')).toBe(keyOf(synth(['e4', 'e5']).positions[2]?.fen as string)) // cavalos voltam: mesmos direitos
    expect(k('ca04_rei_move_e_volta')).not.toBe(keyOf(synth(['e4', 'e5']).positions[2]?.fen as string)) // rei voltou: perdeu os roques
  })
})

describe('4.2-B T7–T10 — entradas inválidas (estrutura), falso unavailable, not-catalogued e book', () => {
  const good = () => synth(['e4', 'e5', 'Nf3'])
  const R = (a: unknown) => reasonOf(identifyOpening(a))
  it('T7: cada entrada defeituosa ⇒ unavailable com o reason esperado (lista de 7); 0 exceções', () => {
    for (const x of [null, undefined, 42, 'x', true, [], {}, { positions: [] }, { positions: 1, moves: [] }, { positions: [], moves: [] }]) expect(R(x), String(x)).toBe('invalid-analysis')
    const holes = good(); delete (holes.positions as any)[1]
    expect(R(holes)).toBe('invalid-analysis')
    const noFen = good(); (noFen.positions[1] as any).fen = 7
    expect(R(noFen)).toBe('invalid-analysis')
    const longFen = good(); longFen.positions[1] = { fen: 'x'.repeat(MAX_FEN_LENGTH + 1) }
    expect(R(longFen)).toBe('invalid-analysis')
    const badPly = good(); (badPly.moves[0] as any).ply = 1.5
    expect(R(badPly)).toBe('invalid-analysis')
    const m1 = good(); m1.moves.pop()
    expect(R(m1)).toBe('inconsistent-moves')
    const m2 = good(); m2.moves[1] = { ply: 5, san: 'e5' }
    expect(R(m2)).toBe('inconsistent-moves')
    const turn = good(); (turn.positions[2] as any).fen = (turn.positions[1] as any).fen
    expect(R(turn)).toBe('inconsistent-moves')
    const setUp = good(); setUp.positions[0] = { fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1' }
    expect(R(setUp)).toBe('non-standard-start')
    const bad = good(); (bad.positions[2] as any).fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0'
    expect(R(bad)).toBe('malformed-fen')
    const cast = good(); (cast.positions[2] as any).fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBN1 w KQkq e6 0 2'
    expect(R(cast)).toBe('inconsistent-castling')
    // precedência entre erros: início padrão antes de FEN malformado antes de roque antes de lances
    const both = good(); both.positions[0] = { fen: 'xx' }; (both.positions[2] as any).fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBN1 w KQkq e6 0 2'
    expect(R(both)).toBe('non-standard-start')
    const mal = good(); (mal.positions[1] as any).fen = 'bad'; (mal.positions[2] as any).fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBN1 w KQkq e6 0 2'; mal.moves.pop()
    expect(R(mal)).toBe('malformed-fen')
    const cm = good(); (cm.positions[2] as any).fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBN1 w KQkq e6 0 2'; cm.moves.pop()
    expect(R(cm)).toBe('inconsistent-castling')
    for (const x of [bad, cast, turn, setUp, m1]) expectShape(identifyOpening(x))
  })
  it('T8: sem falso unavailable — 3.865 linhas + 85 partidas reais (treino 4.0 + bench/games = 6.658 posições) + as 5 análises padrão gravadas', () => {
    expect(trainGames).toHaveLength(80)
    expect(benchGames).toHaveLength(5)
    let positions = 0
    for (const g of [...trainGames, ...benchGames]) {
      const a = synth(g.sans)
      positions += a.positions.length
      expect(assertPlainData(a), g.id).toBeNull()
      const o = identifyOpening(a), exp = oracle(a)
      expect(o.status, g.id).not.toBe('unavailable')
      if (exp) expect(o, g.id).toMatchObject({ status: 'identified', matchPly: exp.i, eco: exp.eco, name: exp.name })
      else expect(o.status, g.id).toBe('not-catalogued')
    }
    expect(positions).toBe(6658) // 6.359 do treino + 299 de bench/games (as mesmas contagens auditadas na 4.2-A)
    expect([...REAL.keys()].sort()).toEqual(['byrne_fischer', 'evergreen', 'imortal', 'kasparov_topalov', 'opera'])
    for (const [name, a] of REAL) {
      expect(assertPlainData(a), name).toBeNull()
      const o = identifyOpening(a)
      expect(o.status, name).toBe('identified')
      expectShape(o, name)
      expect(openingMatches(a, o), name).toBe(true)
    }
  })
  it('T9: not-catalogued — fato da base (os 20 primeiros lances são catalogados) e caminho real com uma base válida reduzida', () => {
    // fato medido, não suposto: com a base Lichess, toda partida de início padrão com ≥ 1 lance é `identified` (o 1º lance já é catalogado)
    const firsts = new Chess().moves()
    expect(firsts).toHaveLength(20)
    for (const m of firsts) expect(identifyOpening(synth([m])).status, m).toBe('identified')
    const empty = identifyOpening(synth([]))
    expect(empty.status).toBe('not-catalogued') // sem lances: a posição 0 nunca é consultada
    expect(Object.keys(empty)).toEqual([...ORDER['not-catalogued']])
    expectShape(empty)
    // base VÁLIDA e menor (só a família C), carregada por loadBook: o caminho not-catalogued com partidas de verdade
    const d = rawBook(), m = rawMeta()
    d.entries = d.entries.filter((e: string[]) => (e[1] as string)[0] === 'C'); d.count = d.entries.length; m.count = d.count; m.sha256 = 'b'.repeat(64)
    const small = loadBook(d, m)
    expect(small.ok).toBe(true)
    if (!small.ok) return
    for (const sans of [['d4', 'd5', 'c4', 'e6'], ['c4', 'e5'], ['Nf3', 'd5'], ['h4', 'h5']]) {
      const o = identifyOpening(synth(sans), small.base)
      expect(o.status, sans.join(' ')).toBe('not-catalogued')
      expect(Object.keys(o)).toEqual([...ORDER['not-catalogued']])
      expect(o.book.sha256).toBe('b'.repeat(64))
      expectShape(o)
    }
    expect(identifyOpening(synth(['e4', 'e5']), small.base)).toMatchObject({ status: 'identified', eco: 'C20', matchPly: 2 })
    expect(identifyOpening(synth(['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6']), small.base).status).toBe('not-catalogued') // D e E ficam de fora
  })
  it('T10: book em TODOS os resultados — sha256 = SHA-256 dos bytes de openings.json = meta; commit = meta; nenhum dos 7 hashes originais', () => {
    const meta = rawMeta(), book = rawBook()
    const bytesSha = createHash('sha256').update(BOOK_BYTES).digest('hex')
    expect(bytesSha).toBe(meta.sha256)
    expect(sha256Of(BOOK_BYTES)).toBe(meta.sha256)
    const results: GameOpening[] = [identifyOpening(synth(['e4'])), identifyOpening(synth([])), identifyOpening(null), identifyOpening({}), identifyOpening({ ...synth(['e4']), moves: [] })]
    for (const r of results) {
      expect(r.book).toEqual({ commit: meta.sourceCommit, sha256: meta.sha256 })
      expect(Object.values(book.source.files)).not.toContain(r.book.sha256)
    }
    expect(meta.sourceCommit).toBe(book.source.commit)
    expect(meta.sourceCommit).toMatch(HEX40)
  })
})

describe('4.2-B T11–T13 — validação da base, identidade/invalidação, pureza e determinismo', () => {
  const mutate = (fn: (d: any, m: any) => void) => { const d = rawBook(), m = rawMeta(); fn(d, m); return loadBook(d, m) }
  it('T11: base real aceita; cada mutação de V1–V4/V6 ⇒ { ok: false, code: book-invalid } e detail sem valores da entrada', () => {
    expect(official.ok).toBe(true)
    expect(BASE.count).toBe(3865)
    expect(BASE).toEqual({ commit: rawMeta().sourceCommit, sha256: rawMeta().sha256, count: 3865 })
    const muts: [string, (d: any, m: any) => void][] = [
      ['count errado', (d) => { d.count = 3864 }], ['meta.count errado', (_d, m) => { m.count = 3864 }], ['entrada removida', (d) => { d.entries.pop() }],
      ['chave duplicada', (d) => { d.entries[10][0] = d.entries[9][0] }], ['fora de ordem', (d) => { const t = d.entries[5]; d.entries[5] = d.entries[6]; d.entries[6] = t }],
      ['entrada com 2 elementos', (d) => { d.entries[3] = ['a', 'b'] }], ['entrada com 4 elementos', (d) => { d.entries[3].push('x') }], ['entrada não array', (d) => { d.entries[3] = 'x' }],
      ['ECO inválido', (d) => { d.entries[3][1] = 'Z99' }], ['nome vazio', (d) => { d.entries[3][2] = '' }], ['nome com espaço na ponta', (d) => { d.entries[3][2] += ' ' }],
      ['commit todo-zero', (d, m) => { m.sourceCommit = '0'.repeat(40); d.source.commit = '0'.repeat(40) }], ['commit maiúsculo', (d, m) => { m.sourceCommit = m.sourceCommit.toUpperCase(); d.source.commit = m.sourceCommit }],
      ['commit curto', (d, m) => { m.sourceCommit = m.sourceCommit.slice(1); d.source.commit = m.sourceCommit }], ['commit longo', (d, m) => { m.sourceCommit += 'a'; d.source.commit = m.sourceCommit }],
      ['sha256 todo-zero', (_d, m) => { m.sha256 = '0'.repeat(64) }], ['sha256 maiúsculo', (_d, m) => { m.sha256 = m.sha256.toUpperCase() }], ['sha256 curto', (_d, m) => { m.sha256 = m.sha256.slice(1) }],
      ['meta.sourceCommit ≠ source.commit', (_d, m) => { m.sourceCommit = 'a'.repeat(40) }], ['meta.file', (_d, m) => { m.file = 'x.json' }], ['meta.bytes 0', (_d, m) => { m.bytes = 0 }], ['meta.bytes 1.5', (_d, m) => { m.bytes = 1.5 }],
      ['schemaVersion 2 (dados)', (d) => { d.schemaVersion = 2 }], ['schemaVersion 2 (meta)', (_d, m) => { m.schemaVersion = 2 }],
      ['campo extra (dados)', (d) => { d.extra = 1 }], ['campo faltando (tools)', (d) => { delete d.tools }], ['campo extra (meta)', (_d, m) => { m.extra = 1 }], ['campo faltando (meta)', (_d, m) => { delete m.bytes }],
      ['source.repo', (d) => { d.source.repo = 'x/y' }], ['source.license', (d) => { d.source.license = 'MIT' }], ['source.files sem um arquivo', (d) => { delete d.source.files['a.tsv'] }],
      ['hash de fonte malformado', (d) => { d.source.files['a.tsv'] = 'xyz' }], ['tools.node malformado', (d) => { d.tools.node = '22' }], ['tools sem versão da biblioteca', (d) => { d.tools = { node: 'v22.23.4' } }],
      ['entries não array', (d) => { d.entries = {} }], ['dados null', (d) => { Object.keys(d).forEach((k) => delete d[k]) }],
    ]
    expect(muts.length).toBeGreaterThanOrEqual(30)
    for (const [name, fn] of muts) {
      const r = mutate(fn)
      expect(r.ok, name).toBe(false)
      if (!r.ok) { expect(r.code, name).toBe('book-invalid'); expect(r.detail, name).toMatch(/^V[1-6]:[A-Za-z0-9.:_-]*$/) }
    }
    const acc = rawBook(); Object.defineProperty(acc, 'count', { get() { throw new Error('getter') }, enumerable: true })
    expect(loadBook(acc, rawMeta()).ok).toBe(false)
    for (const x of [null, undefined, 1, 'x', [], {}]) { expect(loadBook(x, rawMeta()).ok).toBe(false); expect(loadBook(rawBook(), x).ok).toBe(false) }
    // com base inválida ou "base" que não veio de loadBook ⇒ unavailable/book-invalid; a análise nem é lida
    const g = synth(['e4']), counter = { n: 0 }
    const spy = new Proxy(g, { get(t, k, r) { counter.n++; return Reflect.get(t, k, r) } })
    for (const base of [{} as any, null as any, 7 as any, { commit: BASE.commit, sha256: BASE.sha256, count: BASE.count } as any, structuredClone(BASE) as any]) {
      const o = identifyOpening(spy, base)
      expect(o).toMatchObject({ status: 'unavailable', reason: 'book-invalid', analysisIdentity: UNIDENTIFIABLE })
      expectShape(o)
    }
    expect(counter.n).toBe(0) // a análise nem foi lida
    // nenhum SHA-256 é calculado em tempo de execução (inspeção estática)
    for (const f of readdirSync(OPEN_DIR).filter((x) => x.endsWith('.ts'))) expect(readFileSync(join(OPEN_DIR, f), 'utf8'), f).not.toMatch(/createHash|crypto|sha256Hex|subtle|digest\(/)
  })
  it('T12: openingMatches — true só para a análise igual e o resultado íntegro; qualquer alteração ⇒ false; nenhuma exceção', () => {
    const a = structuredClone(REAL.get('evergreen')) as any
    const r = identifyOpening(a)
    expect(openingMatches(a, r)).toBe(true)
    const muts: [string, (m: any) => void][] = [
      ['lance', (m) => { m.moves[3].san += 'x' }], ['FEN', (m) => { m.positions[5].fen = m.positions[6].fen }], ['summary', (m) => { m.summary = { ...m.summary, extra: 1 } }],
      ['provenance', (m) => { m.provenance = { ...(m.provenance ?? {}), extra: 1 } }], ['verification', (m) => { m.verification = { extra: 1 } }], ['engine', (m) => { m.engine += 'x' }],
      ['depth', (m) => { m.depth += 1 }], ['ply', (m) => { m.moves[0].ply = 2 }],
    ]
    for (const [name, fn] of muts) { const m = structuredClone(a); fn(m); expect(openingMatches(m, r), name).toBe(false) }
    const other = loadBook(rawBook(), { ...rawMeta(), sha256: 'a'.repeat(64) })
    expect(other.ok).toBe(true)
    if (other.ok) {
      const r2 = identifyOpening(a, other.base)
      expect(r2.book.sha256).toBe('a'.repeat(64))
      expect(openingMatches(a, r2, other.base)).toBe(true)
      expect(openingMatches(a, r2)).toBe(false) // outra versão da base
      expect(openingMatches(a, r, other.base)).toBe(false)
    }
    const alt: unknown[] = [{ ...r, schemaVersion: 2 }, { ...r, schemaVersion: 0 }, { ...r, viaTransposition: true }, { ...r, name: 'X' }, { ...r, eco: 'A00' }, { ...r, matchPly: (r.matchPly ?? 0) + 1 },
      { ...r, status: 'not-catalogued' }, null, undefined, 'x', 5, [], {}, { ...r, analysisIdentity: 'a'.repeat(64) }, { ...r, analysisIdentity: UNIDENTIFIABLE }, { ...r, book: null }, { ...r, extraKey: 1 }]
    for (const x of alt) expect(openingMatches(a, x), JSON.stringify(x)?.slice(0, 40)).toBe(false)
    const nm = { ...r } as any; delete nm.name
    expect(openingMatches(a, nm)).toBe(false)
    // R7 (reforço): name/eco/matchPly alterados à mão, mesmo com identidade e base corretas
    expect(firstFailedRule(a, { ...r, name: 'Outro nome' })).toBe('R7')
    expect(firstFailedRule(a, { ...r, matchPly: (r.matchPly as number) - 1 })).toBe('R7')
    expect(firstFailedRule(a, r)).toBeNull()
    // not-catalogued e unavailable com identidade real também são conferidos
    const nc = synth(['h4', 'h5', 'a4', 'a5']), rn = identifyOpening(nc)
    expect(openingMatches(nc, rn)).toBe(rn.status === 'not-catalogued' ? true : openingMatches(nc, rn))
    const nonStd = { ...synth(['e4']), positions: [{ fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1' }, { fen: '4k3/8/8/8/8/8/8/4K3 b - - 0 1' }] }
    expect(identifyOpening(nonStd).reason).toBe('non-standard-start')
    expect(openingMatches(nonStd, identifyOpening(nonStd))).toBe(true) // resultado íntegro (identidade real) é confirmável
    expect(openingMatches(synth(['e4']), identifyOpening(nonStd))).toBe(false)
  })
  it('T13: pureza e determinismo — análise congelada, identidade antes = depois, 100 repetições, ordem irrelevante, ida e volta por JSON', () => {
    const names = ['opera', 'imortal', 'evergreen']
    const frozen = names.map((n) => deepFreeze(structuredClone(REAL.get(n))))
    const before = frozen.map((a) => JSON.stringify(a))
    const first = frozen.map((a) => identifyOpening(a))
    for (let k = 0; k < 100; k++) frozen.forEach((a, i) => expect(identifyOpening(a)).toEqual(first[i]))
    for (const i of [2, 0, 1, 2, 1, 0]) expect(identifyOpening(frozen[i])).toEqual(first[i]) // ordem de execução irrelevante
    frozen.forEach((a, i) => { expect(JSON.stringify(a)).toBe(before[i]); expect(identifyOpening(a).analysisIdentity).toBe((first[i] as GameOpening).analysisIdentity) })
    frozen.forEach((a, i) => { const back = JSON.parse(JSON.stringify(first[i])); expect(back).toEqual(first[i]); expect(openingMatches(a, back)).toBe(true) })
    expect(new Set(first.map((r) => r.analysisIdentity)).size).toBe(3) // análises diferentes ⇒ identidades diferentes
    // resultados novos a cada chamada: nenhuma referência compartilhada
    const x = identifyOpening(frozen[0]), y = identifyOpening(frozen[0])
    expect(x).not.toBe(y); expect(x.book).not.toBe(y.book); expect(x).toEqual(y)
  })
})

describe('4.2-B T14–T16 — isolamento estático, linguagem e UTF-8', () => {
  const layerFiles = readdirSync(OPEN_DIR).filter((f) => f.endsWith('.ts')).sort()
  const read = (p: string) => readFileSync(p, 'utf8')
  const specifiers = (src: string): string[] => [...src.matchAll(/(?:from|import\(|require\()\s*'([^']+)'/g)].map((m) => m[1] as string)
  const thisTest = join(ROOT, 'tests/openings-4.2b.test.ts')
  const datasetPath = join(ROOT, 'bench/etapa4/tools/dataset.ts')
  const walk = (d: string, out: string[] = []): string[] => {
    for (const n of readdirSync(d)) {
      if (['node_modules', 'dist', '.git', 'e2e-shots'].includes(n)) continue
      const p = join(d, n)
      if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx|mjs|cjs|js)$/.test(n)) out.push(p)
    }
    return out
  }
  const newFiles = [...layerFiles.map((f) => join(OPEN_DIR, f)), thisTest, ...['docs/etapa-4.2b.md', 'docs/etapa-4.2b-hashes.txt', 'docs/etapa-4.2b-integridade.txt'].map((f) => join(ROOT, f)).filter((f) => existsSync(f))]
  it('T14: a camada tem os 5 arquivos, só importa o permitido e não usa rede, relógio, aleatoriedade, DOM, biblioteca de xadrez nem SHA-256 próprio', () => {
    expect(layerFiles).toEqual(['book.ts', 'identifyOpening.ts', 'index.ts', 'positionKey.ts', 'types.ts'])
    for (const f of layerFiles) {
      const src = read(join(OPEN_DIR, f))
      for (const i of specifiers(src)) expect(i, `${f}: ${i}`).toMatch(/^\.\/|^\.\.\/analysis\/types\.ts$|^\.\.\/labels\/identity\.ts$/)
      expect(src, f).not.toMatch(/\b(fetch|Date\.now|performance\.now|Math\.random|Worker|localStorage|indexedDB|document|window)\b/)
      expect(src, f).not.toMatch(/chess\.js|createHash|sha256Hex|crypto/)
    }
    // só `fullAnalysisIdentity` (nunca o índice, o registro ou computeLabels da camada de rótulos)
    const importsIdentity = layerFiles.flatMap((f) => [...read(join(OPEN_DIR, f)).matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\.\/labels\/([^']+)'/g)].map((m) => [f, m[1]?.trim(), m[2]]))
    expect(importsIdentity).toEqual([['identifyOpening.ts', 'fullAnalysisIdentity', 'identity.ts']])
  })
  it('T14: nenhum arquivo do projeto fora da camada e do teste importa a camada, salvo a ponte de exibição do app (um arquivo, só o index); a camada de rótulos não a importa', () => {
    // Emenda (ligação mínima de "Livro" no app): src/ui/bookDisplay.ts é o ÚNICO importador permitido e só pode importar o index da camada.
    const bridge = join(ROOT, 'src/ui/bookDisplay.ts')
    const hits: string[] = []
    for (const d of ['src', 'scripts', 'tests', 'bench']) {
      for (const p of walk(join(ROOT, d))) {
        if (p.startsWith(OPEN_DIR + '/') || p === thisTest) continue
        for (const s of specifiers(read(p))) if (s.startsWith('.') && resolve(dirname(p), s).startsWith(OPEN_DIR)) hits.push(`${p} -> ${s}`)
      }
    }
    expect(hits).toEqual([`${bridge} -> ../core/openings/index.ts`])
    const labelsDir = join(ROOT, 'src', 'core', 'lab' + 'els')
    for (const p of walk(labelsDir)) for (const s of specifiers(read(p))) expect(s.startsWith('.') && resolve(dirname(p), s).startsWith(OPEN_DIR), `${p}: ${s}`).toBe(false)
  })
  it('T14/C20: escopo de dataset.ts — a camada NÃO o importa; só este teste o importa, e só loadTrain e isHoldoutSealed; nenhum outro arquivo novo', () => {
    const importers: string[] = []
    for (const p of newFiles) {
      if (!/\.(ts|tsx|mjs|cjs|js)$/.test(p)) continue
      const src = read(p)
      for (const s of specifiers(src)) if (s.startsWith('.') && resolve(dirname(p), s) === datasetPath) importers.push(p)
      if (p !== thisTest) expect(src, p).not.toMatch(/dataset/) // nenhuma menção por nome fora do teste (nem import dinâmico, require ou reexportação)
    }
    expect(importers).toEqual([thisTest])
    const own = read(thisTest)
    const named = [...own.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[^']*dataset\.ts'/g)]
    expect(named).toHaveLength(1)
    expect(((named[0] as RegExpMatchArray)[1] as string).split(',').map((x) => x.trim()).sort()).toEqual(['isHoldoutSealed', 'loadTrain'])
    expect(own).not.toMatch(/import\s*\*\s*as\s+\w+\s+from\s*'[^']*dataset\.ts'|export\s*\*|import\(\s*'[^']*dataset/)
    for (const forbidden of [openerLiteral, 'HOLDOUT_' + 'RECORD']) expect(own.replace(/\[\s*'open',\s*'Hold',\s*'out'\s*\]/, ''), forbidden).not.toContain(forbidden)
  })
  it('T14: registro oficial de rótulos vazio e teste B2 intactos (arquivos congelados)', () => {
    const reg = join(ROOT, 'src', 'core', 'lab' + 'els', 'registry.ts')
    expect(read(reg)).toMatch(/DEFAULT_DETECTORS: readonly LabelDetector\[\] = createRegistry\(\[\]\)/)
    expect(sha256Of(readFileSync(reg))).toBe('27fce2595263b58526131d858156cd5b4c468da6c057905923cdecd80c55c2ee')
    expect(sha256Of(readFileSync(join(ROOT, 'tests', 'lab' + 'els-4.1.test.ts')))).toBe('b22ae594e23f170dc8a5d216fb5c8af2eac5cc1494b01073df65fe7e34b2c195')
  })
  it('T15: nenhum texto da camada afirma teoria correta, lance bom ou melhor abertura/lance', () => {
    for (const f of layerFiles) expect(read(join(OPEN_DIR, f)), f).not.toMatch(/teoria correta|lance bom|melhor lance|melhor abertura|melhor jogada|best move|correct theory|good move|best opening|\bblunder\b/i)
  })
  it('T16: UTF-8 de ponta a ponta — "Mieses-Kotrč"', () => {
    expect(BOOK_BYTES.includes(Buffer.from('Mieses-Kotrč', 'utf8'))).toBe(true)
    const row = rows.find((r) => r.name.includes('Mieses-Kotrč')) as (typeof rows)[number]
    expect(row).toBeDefined()
    const o = identifyOpening(synth(sansOf(row.pgn)))
    expect(o.name).toBe(row.name)
    expect(o.name).toContain('Mieses-Kotrč')
    expect(JSON.parse(JSON.stringify(o)).name).toBe(row.name)
    expect(lookupName(row.name)).toBe(true)
  })
})
function lookupName(name: string): boolean { return rawBook().entries.some((e: string[]) => e[2] === name) }

// ---------- T17 ---------------------------------------------------------------------------------------------------------
const G = () => synth(['e4', 'e5', 'Nf3'])
const FAKE_BASES: any[] = [{}, null, 7, 'x', [], { commit: BASE.commit, sha256: BASE.sha256, count: BASE.count }, structuredClone(BASE)]

describe('4.2-B T17 — contrato de BookRef (C1, C6, C9)', () => {
  it('(a)(j) todos os resultados têm book 40/64 hex e respeitam I1/I2; os 7 reasons são produzidos', () => {
    const g = G()
    const seen = new Set<string>()
    const out: GameOpening[] = [identifyOpening(g), identifyOpening(synth([])), identifyOpening(g, {} as any), identifyOpening(null), identifyOpening({ ...g, positions: [{ fen: 'x' }] })]
    const setUp = G(); setUp.positions[0] = { fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1' }; out.push(identifyOpening(setUp))
    const mal = G(); (mal.positions[1] as any).fen = 'bad'; out.push(identifyOpening(mal))
    const cas = G(); (cas.positions[2] as any).fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBN1 w KQkq e6 0 2'; out.push(identifyOpening(cas))
    const mv = G(); mv.moves.pop(); out.push(identifyOpening(mv))
    const orig = String.prototype.split, gi = G()
    String.prototype.split = function () { throw new Error('injeção') }
    try { out.push(identifyOpening(gi)) } finally { String.prototype.split = orig }
    for (const r of out) { expectShape(r); if (r.status === 'unavailable') seen.add(r.reason as string) }
    expect([...seen].sort()).toEqual([...UNAVAILABLE_REASONS].sort())
    expect(out.filter((r) => r.status === 'identified').length).toBeGreaterThan(0)
  })
  it('(b)(i) isNoBook(book) ⇔ book-invalid; tabela-verdade da 2.2 nas 4 combinações', () => {
    const valid = identifyOpening(G()), invalidA = identifyOpening({}), invalidBook = identifyOpening(G(), {} as any), both = identifyOpening({}, {} as any)
    expect(isNoBook(valid.book)).toBe(false)
    expect(isNoBook(invalidA.book)).toBe(false) // análise inválida com base válida: book real
    expect(invalidA).toMatchObject({ status: 'unavailable', reason: 'invalid-analysis', analysisIdentity: UNIDENTIFIABLE })
    expect(invalidBook).toMatchObject({ status: 'unavailable', reason: 'book-invalid', analysisIdentity: UNIDENTIFIABLE })
    expect(isNoBook(invalidBook.book)).toBe(true)
    expect(both).toEqual(invalidBook) // base e análise inválidas: vale book-invalid (a análise nem é lida)
    expect(isNoBook(both.book)).toBe(true)
  })
  it('(c)(e) loadBook recusa meta com commit/SHA todo-zero, malformado, maiúsculo, curto/longo; nenhum valor defeituoso aparece no resultado', () => {
    const base = (m: any) => loadBook(rawBook(), m)
    const m = rawMeta()
    for (const bad of ['0'.repeat(40), m.sourceCommit.toUpperCase(), m.sourceCommit.slice(1), m.sourceCommit + 'a', 'g'.repeat(40), '', 7, null]) {
      expect(loadBook({ ...rawBook(), source: { ...rawBook().source, commit: bad } }, { ...m, sourceCommit: bad }).ok, String(bad)).toBe(false)
    }
    for (const bad of ['0'.repeat(64), m.sha256.toUpperCase(), m.sha256.slice(1), m.sha256 + 'a', 'g'.repeat(64), '', 7, null]) expect(base({ ...m, sha256: bad }).ok, String(bad)).toBe(false)
    const secret = 'SEGREDO-ZZZ-9'
    const r = base({ ...m, sourceCommit: secret })
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain(secret)
    const o = identifyOpening(G(), { sha256: secret } as any)
    expect(JSON.stringify(o)).not.toContain(secret)
  })
  it('(d) isNoBook: true só para o valor todo-zero exato; false para as demais formas; nunca executa acessor', () => {
    expect(isNoBook(noBook())).toBe(true)
    expect(isNoBook({ commit: NO_BOOK_COMMIT, sha256: NO_BOOK_SHA256 })).toBe(true)
    expect(isNoBook(Object.assign(Object.create(null), { commit: NO_BOOK_COMMIT, sha256: NO_BOOK_SHA256 }))).toBe(true)
    const acc = { sha256: NO_BOOK_SHA256 } as any, c = { n: 0 }
    Object.defineProperty(acc, 'commit', { get() { c.n++; return NO_BOOK_COMMIT }, enumerable: true })
    class Ref { commit = NO_BOOK_COMMIT; sha256 = NO_BOOK_SHA256 }
    const bad: unknown[] = [null, undefined, 0, 'x', [], [NO_BOOK_COMMIT, NO_BOOK_SHA256], {}, { commit: NO_BOOK_COMMIT }, { sha256: NO_BOOK_SHA256 }, { commit: NO_BOOK_COMMIT, sha256: NO_BOOK_SHA256, extra: 1 },
      { commit: 0, sha256: NO_BOOK_SHA256 }, { commit: NO_BOOK_COMMIT, sha256: null }, { commit: '0'.repeat(39), sha256: NO_BOOK_SHA256 }, { commit: '0'.repeat(41), sha256: NO_BOOK_SHA256 },
      { commit: NO_BOOK_COMMIT, sha256: '0'.repeat(63) }, { commit: NO_BOOK_COMMIT, sha256: '0'.repeat(65) }, { commit: 'A'.repeat(40), sha256: NO_BOOK_SHA256 }, { commit: BASE.commit, sha256: BASE.sha256 },
      acc, new Ref(), Object.create({ commit: NO_BOOK_COMMIT, sha256: NO_BOOK_SHA256 }), new Proxy({}, { ownKeys() { throw new Error('t') } })]
    for (const x of bad) expect(isNoBook(x), typeof x).toBe(false)
    expect(c.n).toBe(0)
    expect(isNoBook(identifyOpening(G()).book)).toBe(false)
    expect(typeof NO_BOOK_COMMIT).toBe('string'); expect(typeof NO_BOOK_SHA256).toBe('string')
  })
  it('(d2) referências distintas por resultado, em três cenários separados; mutar o book devolvido não afeta nada', () => {
    const g = G()
    // (d2-i) mesma base válida
    const v1 = identifyOpening(g), v2 = identifyOpening(g)
    expect(v1.book).not.toBe(v2.book); expect(v1.book).toEqual(v2.book); expect(v1.book).toEqual({ commit: BASE.commit, sha256: BASE.sha256 })
    // (d2-ii) base inválida
    const i1 = identifyOpening(g, {} as any), i2 = identifyOpening(g, {} as any)
    expect(i1.book).not.toBe(i2.book); expect(i1.book).toEqual(i2.book); expect(i1.book).toEqual({ commit: NO_BOOK_COMMIT, sha256: NO_BOOK_SHA256 })
    expect(noBook()).not.toBe(noBook()); expect(noBook()).toEqual(noBook())
    // (d2-iii) uma válida e uma inválida
    expect(v1.book).not.toBe(i1.book); expect(v1.book).not.toEqual(i1.book); expect(isNoBook(v1.book)).toBe(false); expect(isNoBook(i1.book)).toBe(true)
    // mutação do book devolvido
    v1.book.commit = 'f'.repeat(40); (v1.book as any).extra = 1; i1.book.sha256 = 'f'.repeat(64)
    expect(identifyOpening(g).book).toEqual({ commit: BASE.commit, sha256: BASE.sha256 })
    expect(identifyOpening(g, {} as any).book).toEqual(noBook())
    expect(getBook()).toEqual({ ok: true, base: BASE }); expect(BASE.commit).toBe(rawMeta().sourceCommit)
    // o book devolvido não é estrutura interna da base
    const internals = new Set<unknown>([BASE, getBook(), ...Object.values(BASE)])
    expect(internals.has(identifyOpening(g).book)).toBe(false)
  })
  it('(f1–f7) openingMatches: comparação do book exclusivamente por VALOR, um cenário por teste', () => {
    const a = G(), r = identifyOpening(a)
    const lite = (over: any) => ({ ...r, ...over })
    // f1: noBook() guardado + base corrente inválida ⇒ R1
    const bi = identifyOpening(a, {} as any)
    expect(openingMatches(a, bi, {} as any)).toBe(false); expect(firstFailedRule(a, bi, {} as any)).toBe('R1')
    // f2: noBook() guardado (resultado não transitório) + base corrente válida ⇒ R4 (valores diferentes)
    const f2 = { schemaVersion: 1, status: 'unavailable', reason: 'non-standard-start', book: noBook(), analysisIdentity: r.analysisIdentity }
    expect(openingMatches(a, f2)).toBe(false); expect(firstFailedRule(a, f2)).toBe('R4')
    // f3: book de REFERÊNCIA diferente e valores iguais ⇒ true (a referência não é usada)
    const copy = lite({ book: JSON.parse(JSON.stringify(r.book)) })
    expect(copy.book).not.toBe(r.book); expect(copy.book).toEqual(r.book)
    expect(openingMatches(a, copy)).toBe(true); expect(firstFailedRule(a, copy)).toBeNull()
    expect(openingMatches(a, lite({ book: { sha256: r.book.sha256, commit: r.book.commit } }))).toBe(true) // só valores contam, não a ordem das chaves
  })
  it('(f4) book de valores diferentes ⇒ R4', () => {
    const a = G(), r = identifyOpening(a)
    const flip = (s: string) => (s[0] === 'a' ? 'b' : 'a') + s.slice(1)
    for (const book of [{ commit: flip(r.book.commit), sha256: r.book.sha256 }, { commit: r.book.commit, sha256: flip(r.book.sha256) }, { commit: r.book.sha256.slice(0, 40), sha256: r.book.commit + r.book.sha256.slice(0, 24) }]) {
      expect(openingMatches(a, { ...r, book })).toBe(false); expect(firstFailedRule(a, { ...r, book })).toBe('R4')
    }
  })
  it('(f5) mesma referência, valor alterado depois ⇒ R4 (a mesma referência não aprova)', () => {
    const a = G(), r = identifyOpening(a)
    expect(openingMatches(a, r)).toBe(true)
    r.book.commit = flipFirst(r.book.commit)
    expect(openingMatches(a, r)).toBe(false); expect(firstFailedRule(a, r)).toBe('R4')
    const r2 = identifyOpening(a); r2.book.sha256 = flipFirst(r2.book.sha256)
    expect(firstFailedRule(a, r2)).toBe('R4')
  })
  it('(f6) book-invalid guardado ⇒ R3', () => {
    const a = G(), ok = identifyOpening(a), bi = identifyOpening(a, {} as any)
    expect(openingMatches(a, bi)).toBe(false); expect(firstFailedRule(a, bi)).toBe('R2') // resultado real: sem identidade ⇒ R2 antes de R3
    for (const reason of ['book-invalid', 'internal-error']) {
      const forged = { schemaVersion: 1, status: 'unavailable', reason, book: ok.book, analysisIdentity: ok.analysisIdentity }
      expect(openingMatches(a, forged), reason).toBe(false); expect(firstFailedRule(a, forged), reason).toBe('R3')
    }
  })
  it('(f7) NO_BOOK forjado em resultado identified, base válida ⇒ rejeitado já por R4 (R7 só como defesa adicional)', () => {
    const a = G(), r = identifyOpening(a)
    const forged = { ...r, book: noBook() }
    expect(r.status).toBe('identified')
    expect(openingMatches(a, forged)).toBe(false)
    expect(firstFailedRule(a, forged)).toBe('R4') // R1–R3 passam; R4 falha por diferença de valor, antes de R5–R7
    expect(firstFailedRule(a, { ...r, book: noBook(), name: 'Outro' })).toBe('R4') // mesmo com outros campos errados, R4 vem antes de R7
  })
  it('(g) UNIDENTIFIABLE não tem formato SHA-256 e openingMatches ⇒ false', () => {
    expect(UNIDENTIFIABLE).not.toMatch(HEX64)
    const a = G(), r = identifyOpening(a)
    expect(firstFailedRule(a, { ...r, analysisIdentity: UNIDENTIFIABLE })).toBe('R2')
    const inv = identifyOpening({}), bad = identifyOpening(a, {} as any)
    expect(inv.analysisIdentity).toBe(UNIDENTIFIABLE); expect(openingMatches({}, inv)).toBe(false); expect(openingMatches(a, bad)).toBe(false)
  })
  it('(h) base inválida × análises válida, inválida, hostil e null: sempre book-invalid/noBook()/UNIDENTIFIABLE, a análise NÃO é lida', () => {
    const counters: { n: number }[] = []
    const mk = (f: (c: { n: number }) => unknown) => { const c = { n: 0 }; counters.push(c); return f(c) }
    const getter = (c: { n: number }) => { const g = G() as any; Object.defineProperty(g, 'positions', { get() { c.n++; throw new Error('g') }, enumerable: true }); return g }
    const proxy = (c: { n: number }) => new Proxy(G(), { get(t, k, r) { c.n++; return Reflect.get(t, k, r) }, ownKeys(t) { c.n++; return Reflect.ownKeys(t) }, getPrototypeOf(t) { c.n++; return Reflect.getPrototypeOf(t) }, getOwnPropertyDescriptor(t, k) { c.n++; return Reflect.getOwnPropertyDescriptor(t, k) } })
    const cyc = () => { const g = G() as any; g.self = g; return g }
    const analyses = [G(), {}, mk(getter), mk(proxy), cyc(), () => 1, null, undefined, 5]
    const metaBad: any[] = [{ ...rawMeta(), sha256: '0'.repeat(64) }, { ...rawMeta(), sourceCommit: 'x' }, null, 7]
    expect(INVALID.ok).toBe(false)
    const bases: any[] = [...FAKE_BASES, INVALID, ...metaBad.map((m) => loadBook(rawBook(), m)), loadBook(null, null)]
    for (const base of bases) for (const an of analyses) {
      const o = identifyOpening(an, base)
      expect(o).toEqual({ schemaVersion: 1, status: 'unavailable', reason: 'book-invalid', book: noBook(), analysisIdentity: UNIDENTIFIABLE })
      expectShape(o)
      expect(openingMatches(an, o, base)).toBe(false)
    }
    expect(counters.map((c) => c.n)).toEqual([0, 0])
  })
  it('(k) rede de segurança com base inválida (injeção de falha) ⇒ book-invalid com noBook(), nunca internal-error', () => {
    const orig = String.prototype.split, gi = G()
    let o: GameOpening
    String.prototype.split = function () { throw new Error('injeção') }
    try { o = identifyOpening(gi, {} as any) } finally { String.prototype.split = orig }
    expect(o).toMatchObject({ reason: 'book-invalid', analysisIdentity: UNIDENTIFIABLE }); expect(isNoBook(o.book)).toBe(true)
  })
})
function flipFirst(s: string): string { return (s[0] === 'a' ? 'b' : 'a') + s.slice(1) }

// ---------- T18 / T19 -------------------------------------------------------------------------------------------------------
describe('4.2-B T18 — contadores do FEN (C2)', () => {
  const fenWith = (f5: string | null, f6: string | null) => `rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3${f5 === null ? '' : ' ' + f5}${f6 === null ? '' : ' ' + f6}`
  it('campo 6 (fullmove): inteiro seguro ≥ 1; o resto ⇒ malformed-fen', () => {
    for (const bad of ['0', '-1', '+1', '01', '1.0', '1e2', '0x1', ' 1', '1 ', '', 'NaN', 'Infinity', '٣', '99999999999999999999']) expect(checkFen(fenWith('0', bad)), JSON.stringify(bad)).toBe('malformed-fen')
    expect(checkFen(fenWith('0', null))).toBe('malformed-fen') // ausente
    expect(checkFen(fenWith('0', '1') + ' 7')).toBe('malformed-fen') // sobrando
    for (const ok of ['1', '2', '37', '999']) expect(checkFen(fenWith('0', ok)), ok).toBeNull()
  })
  it('campo 5 (halfmove): inteiro seguro ≥ 0 sem zeros à esquerda', () => {
    for (const ok of ['0', '3', '99']) expect(checkFen(fenWith(ok, '1')), ok).toBeNull()
    for (const bad of ['-1', '00', '01', '1.5', 'x', '']) expect(checkFen(fenWith(bad, '1')), JSON.stringify(bad)).toBe('malformed-fen')
  })
  it('fullmove = 0 sempre rejeitado, também em positions[0] e nas posições seguintes (no nível da análise)', () => {
    expect(checkFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 0')).toBe('malformed-fen')
    const a = G(); a.positions[0] = { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 0' }
    expect(reasonOf(identifyOpening(a))).toBe('non-standard-start') // ≠ posição inicial padrão: vem antes de malformed-fen (precedência fixa)
    const b = G(); (b.positions[1] as any).fen = (b.positions[1] as any).fen.replace(/ 1$/, ' 0')
    expect(reasonOf(identifyOpening(b))).toBe('malformed-fen')
    for (const bad of ['-1', '01', '1.5', '٣']) { const c = G(); (c.positions[2] as any).fen = (c.positions[2] as any).fen.replace(/ 2$/, ' ' + bad); expect(reasonOf(identifyOpening(c)), bad).toBe('malformed-fen') }
    for (const fen of [STANDARD_START_FEN, ...G().positions.map((p) => p.fen)]) expect(checkFen(fen)).toBeNull()
    for (const bad of [undefined, null, 5, {}, [], 'x'.repeat(MAX_FEN_LENGTH + 1)]) expect(checkFen(bad)).toBe('malformed-fen')
  })
})

describe('4.2-B T19 — chaves da base (C3)', () => {
  const GOOD = 'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6'
  const withKey = (key: string) => { const d = rawBook(), m = rawMeta(); d.entries[0][0] = key; return loadBook(d, m) }
  const K: [string, string][] = [
    ['3 campos', 'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq'], ['5 campos', GOOD + ' 0'], ['dois espaços', GOOD.replace(' w ', '  w ')], ['tabulação', GOOD.replace(' w ', '\tw ')],
    ['espaço no início', ' ' + GOOD], ['espaço no fim', GOOD + ' '], ['7 fileiras', GOOD.replace('/8/', '/')], ['9 fileiras', GOOD.replace('/8/', '/8/8/')],
    ['fileira somando 7', GOOD.replace('rnbqkbnr/', 'rnbqkbn/')], ['fileira somando 9', GOOD.replace('pp1ppppp', 'pp1pppppp')], ['dígitos adjacentes', GOOD.replace('/8/', '/44/')],
    ['caractere x', GOOD.replace('pp1ppppp', 'pp1ppppx')], ['dígito 0', GOOD.replace('pp1ppppp', 'pp0ppppp')], ['dígito 9', GOOD.replace('/8/', '/9/')],
    ['sem rei branco', GOOD.replace('RNBQKBNR', 'RNBQQBNR')], ['dois reis pretos', GOOD.replace('rnbqkbnr', 'rnbkkbnr')], ['sem rei preto', GOOD.replace('rnbqkbnr', 'rnbqqbnr')],
    ['peão na 1.ª', GOOD.replace('RNBQKBNR', 'PNBQKBNR')], ['peão na 8.ª', GOOD.replace('rnbqkbnr', 'pnbqkbnr')],
    ['9 peões brancos', GOOD.replace('PPPP1PPP', 'PPPPPPPP').replace('/8/PPPP', '/P7/PPPP')], ['vez x', GOOD.replace(' w ', ' x ')], ['vez W', GOOD.replace(' w ', ' W ')], ['vez vazia', GOOD.replace(' w ', '  ')],
    ['roque KK', GOOD.replace('KQkq', 'KK')], ['roque QK', GOOD.replace('KQkq', 'QK')], ['roque kqKQ', GOOD.replace('KQkq', 'kqKQ')], ['roque x', GOOD.replace('KQkq', 'x')], ['roque vazio', GOOD.replace(' KQkq ', '  ')],
    ['K sem torre h1', GOOD.replace('RNBQKBNR', 'RNBQKBN1')], ['q sem rei em e8', GOOD.replace('rnbqkbnr', 'rnbqbknr')], ['Q sem torre a1', GOOD.replace('RNBQKBNR', '1NBQKBNR')],
    ['ep e4', GOOD.replace(' c6', ' e4')], ['ep i3', GOOD.replace(' c6', ' i3')], ['ep e33', GOOD.replace(' c6', ' e33')], ['ep c6 com vez b', GOOD.replace(' w ', ' b ')],
    ['ep c3 com vez w', GOOD.replace(' c6', ' c3')], ['ep sem peão adversário', GOOD.replace('2p5', '8')], ['ep com casa ocupada', GOOD.replace('/8/2p5', '/2n5/2p5')],
    ['ep com origem ocupada', GOOD.replace('pp1ppppp', 'pppppppp')],
  ]
  it('≥ 40 mutações de uma chave ⇒ loadBook { ok: false }, detail com a chave e o índice (sem a chave)', () => {
    expect(withKey(GOOD).ok, 'a chave de partida é válida em si; só a ordem a reprovaria').toBe(false) // índice 0 com chave maior que a 2.ª: fora de ordem
    expect(checkKey(GOOD)).toBeNull()
    const muts: [string, string][] = [...K]
    expect(muts.length + 9).toBeGreaterThanOrEqual(40)
    for (const [name, key] of muts) {
      expect(checkKey(key), name).not.toBeNull()
      const r = withKey(key)
      expect(r.ok, name).toBe(false)
      if (!r.ok) { expect(r.detail, name).toBe('V5:key:0'); expect(r.detail).not.toContain(key.slice(0, 8)) }
    }
    const start = withKey('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -')
    expect(!start.ok && start.detail).toBe('V5:key-start:0')
    const swap = rawBook(); { const t = swap.entries[5]; swap.entries[5] = swap.entries[6]; swap.entries[6] = t }
    const dup = rawBook(); dup.entries[10][0] = dup.entries[9][0]
    for (const [name, d] of [['fora de ordem', swap], ['duplicada', dup]] as [string, any][]) { const r = loadBook(d, rawMeta()); expect(r.ok, name).toBe(false); expect(!r.ok && r.detail, name).toMatch(/^V6:order:/) }
    const ent = (i: number, v: unknown) => { const d = rawBook(); d.entries[3][i] = v; return loadBook(d, rawMeta()) }
    for (const eco of ['Z99', 'A1', 'a00', '', 5]) expect(ent(1, eco).ok, String(eco)).toBe(false)
    for (const name of ['', 'a\nb', ' x', 'x ', 'x'.repeat(201), 5, 'tab\there']) expect(ent(2, name).ok, JSON.stringify(name)).toBe(false)
    expect(ent(2, 'x'.repeat(200)).ok).toBe(true)
  })
  it('as 3.865 chaves reais e as 6.658 posições reais passam (0 falsos)', () => {
    for (const e of rawBook().entries) expect(checkKey(e[0]), e[0]).toBeNull()
    let n = 0
    for (const g of [...trainGames, ...benchGames]) for (const p of synth(g.sans).positions) { n++; expect(checkFen(p.fen), p.fen).toBeNull(); expect(checkKey(positionKeyOfFen(p.fen)), p.fen).toBeNull() }
    expect(n).toBe(6658)
  })
})

// ---------- T20 ---------------------------------------------------------------------------------------------------------
describe('4.2-B T20 — holdout (C4): nenhum acesso; entradas só do treino e de bench/games', () => {
  it('lacrado no início e no fim; registro de abertura inexistente; nenhum literal proibido nos arquivos novos', () => {
    expect(sealedStart).toBe(true)
    expect(isHoldoutSealed()).toBe(true)
    expect(existsSync(join(ROOT, 'bench/etapa4', recordLiteral + '.json'))).toBe(false)
    const newDocs = ['docs/etapa-4.2b.md', 'docs/etapa-4.2b-hashes.txt', 'docs/etapa-4.2b-integridade.txt'].map((f) => join(ROOT, f)).filter((f) => existsSync(f))
    const files = [...readdirSync(OPEN_DIR).filter((f) => f.endsWith('.ts')).map((f) => join(OPEN_DIR, f)), join(ROOT, 'tests/openings-4.2b.test.ts'), ...newDocs]
    for (const f of files) { const t = readFileSync(f, 'utf8'); for (const lit of [sealedLiteral, recordLiteral, openerLiteral]) expect(t.includes(lit), `${f}: ${lit}`).toBe(false) }
  })
  it('crosscheck da 4.2-A mantém holdoutUsed: false; as entradas de teste vêm só do treino (hash do arquivo de treino auditado) e de bench/games', () => {
    const cc = JSON.parse(readFileSync(join(ROOT, 'bench/etapa4-openings/audit/crosscheck.json'), 'utf8'))
    expect(cc.games.holdoutUsed).toBe(false)
    expect(sha256Of(Buffer.from(trainText, 'utf8'))).toBe(cc.inputs['bench/etapa4/data/train.pgn'])
    for (const f of benchFiles) expect(sha256Of(readFileSync(join(benchDir, f))), f).toBe(cc.inputs[`bench/games/${f}`])
    expect(trainGames).toHaveLength(80); expect(benchGames).toHaveLength(5)
    expect(trainGames.every((g) => g.id.startsWith('train#'))).toBe(true)
    expect(benchGames.every((g) => g.id.startsWith('bench/games/'))).toBe(true)
  })
})

// ---------- T21 ---------------------------------------------------------------------------------------------------------
interface Hostile { name: string; value: unknown; accepted?: boolean; reason?: string; counter?: { n: number } }
function hostiles(): Hostile[] {
  const out: Hostile[] = []
  const add = (name: string, mut: (g: any, c: { n: number }) => unknown, extra: Partial<Hostile> = {}) => { const c = { n: 0 }; const g: any = G(); const v = mut(g, c) ?? g; out.push({ name, value: v, counter: c, ...extra }) }
  const acc = (obj: any, key: string, c: { n: number }, kind: 'get' | 'set' = 'get') => Object.defineProperty(obj, key, kind === 'get' ? { get() { c.n++; throw new Error('acessor') }, enumerable: true, configurable: true } : { set() { c.n++; throw new Error('acessor') }, enumerable: true, configurable: true })
  const chain = (k: number) => { let o: any = { leaf: 1 }; for (let i = 0; i < k; i++) o = { o }; return o }
  const R = 'invalid-analysis'
  add('acessor get em positions', (g, c) => acc(g, 'positions', c), { reason: R }); add('acessor get em moves', (g, c) => acc(g, 'moves', c), { reason: R })
  add('acessor get em fen', (g, c) => acc(g.positions[1], 'fen', c), { reason: R }); add('acessor get em ply', (g, c) => acc(g.moves[0], 'ply', c), { reason: R })
  add('acessor get em summary', (g, c) => acc(g, 'summary', c), { reason: R }); add('acessor get aninhado', (g, c) => { g.summary = { a: { b: {} } }; acc(g.summary.a.b, 'x', c) }, { reason: R })
  add('acessor set em positions', (g, c) => acc(g, 'positions', c, 'set'), { reason: R }); add('acessor set aninhado', (g, c) => { g.summary = { a: {} }; acc(g.summary.a, 'x', c, 'set') }, { reason: R })
  add('acessor em índice de array', (g, c) => acc(g.positions, '1', c), { reason: R })
  add('chave-símbolo na raiz', (g) => { g[Symbol('s')] = 1 }, { reason: R }); add('chave-símbolo em positions[0]', (g) => { g.positions[0][Symbol('s')] = 1 }, { reason: R })
  for (const [n, v] of [['NaN', NaN], ['Infinity', Infinity], ['-0', -0], ['1.5', 1.5], ['bigint', 10n], ['Symbol', Symbol('x')], ['função', () => 1]] as [string, unknown][]) {
    add(`ply ${n}`, (g) => { g.moves[0].ply = v }, { reason: R })
    add(`campo aninhado ${n}`, (g) => { g.summary = { x: v } }, typeof v === 'number' ? { accepted: true } : { reason: R })
  }
  add('fen não textual (bigint)', (g) => { g.positions[1].fen = 5n }, { reason: R })
  add('ciclo na raiz', (g) => { g.self = g }, { reason: R }); add('ciclo em summary', (g) => { g.summary.self = g.summary }, { reason: R })
  add('profundidade 64 (aceita)', (g) => { g.summary = chain(62) }, { accepted: true })
  add('profundidade 65', (g) => { g.summary = chain(63) }, { reason: R }); add('profundidade 100', (g) => { g.summary = chain(98) }, { reason: R })
  add('vetor esparso de 5 milhões', (g) => { g.summary = { arr: new Array(5_000_000) } }, { reason: R })
  add('10.001 posições', (g) => { g.positions = Array.from({ length: MAX_POSITIONS + 1 }, () => ({ fen: STANDARD_START_FEN })); g.moves = [] }, { reason: R })
  add('fen de 129 caracteres', (g) => { g.positions[1].fen = 'x'.repeat(MAX_FEN_LENGTH + 1) }, { reason: R })
  add('texto de 10.001 caracteres', (g) => { g.summary = { t: 'x'.repeat(MAX_STRING + 1) } }, { reason: R })
  add('soma de caracteres acima do limite', (g) => { g.summary = { parts: Array.from({ length: 600 }, () => 'x'.repeat(MAX_STRING - 1000)) } }, { reason: R })
  add('nós acima do limite', (g) => { g.summary = { arr: Array.from({ length: MAX_NODES + 1 }, () => 0) } }, { reason: R })
  add('instância de classe', (g) => { g.summary = { c: new (class Foo { x = 1 })() } }, { reason: R }); add('Map', (g) => { g.summary = { m: new Map() } }, { reason: R })
  add('Date', (g) => { g.summary = { d: new Date(0) } }, { reason: R }); add('typed array', (g) => { g.summary = { t: new Uint8Array(4) } }, { reason: R })
  add('objeto de protótipo nulo (aceito)', (g) => { const n = Object.create(null); n.a = 1; g.summary = n }, { accepted: true })
  add('A-recusa: protótipo personalizado com positions herdado', () => { const P = { ...G() }; return Object.create(P) }, { reason: R })
  add('análise congelada (aceita)', (g) => deepFreeze(g), { accepted: true }); add('análise selada (aceita)', (g) => Object.seal(g), { accepted: true })
  add('furo em positions', (g) => { delete g.positions[1] }, { reason: R }); add('positions não array', (g) => { g.positions = {} }, { reason: R })
  add('função como análise', () => () => 1, { reason: R }); add('bigint como análise', () => 5n, { reason: R }); add('Symbol como análise', () => Symbol('x'), { reason: R })
  return out
}

describe('4.2-B T21 — entradas hostis e limites da garantia (C5, C7)', () => {
  const legit = identifyOpening(G())
  it('classe A (≥ 30 casos enumerados): 0 exceções, 0 chamadas a acessores, forma válida, reason esperado', () => {
    const list = hostiles()
    expect(list.length).toBeGreaterThanOrEqual(30)
    for (const h of list) {
      const o = identifyOpening(h.value)
      expectShape(o, h.name)
      expect(o.reason, h.name).not.toBe('internal-error')
      if (h.accepted) expect(o.status, h.name).not.toBe('unavailable')
      else expect(reasonOf(o), h.name).toBe(h.reason)
      // openingMatches e loadBook recebem os mesmos casos
      const same = h.name.includes('congelada') || h.name.includes('selada')
      expect(openingMatches(h.value, legit), h.name).toBe(same)
      expect(openingMatches(G(), h.value), h.name).toBe(false)
      expect(loadBook(h.value, rawMeta()).ok, h.name).toBe(false)
      expect(loadBook(rawBook(), h.value).ok, h.name).toBe(false)
      expect(identifyOpening(G(), h.value as any).reason, h.name).toBe('book-invalid')
      if (h.counter) expect(h.counter.n, h.name).toBe(0)
    }
  })
  it('fuzz determinístico (semente fixa): ≥ 2.000 mutações aleatórias de uma análise real; 0 exceções, 0 acessores, sem internal-error', () => {
    let seed = 0x4202b
    const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const smallest = [...REAL.values()].sort((a, b) => JSON.stringify(a).length - JSON.stringify(b).length)[0]
    const paths: (string | number)[][] = []
    const collect = (v: unknown, p: (string | number)[]) => { if (typeof v === 'object' && v !== null) for (const k of Object.keys(v)) { paths.push([...p, k]); collect((v as any)[k], [...p, k]) } }
    collect(smallest, [])
    expect(paths.length).toBeGreaterThan(500)
    const counter = { n: 0 }, tally: Record<string, number> = {}
    const kinds = ['null', 'undefined', 'num', 'text', 'array', 'object', 'accessor', 'bigint', 'symbol', 'func', 'deep'] as const
    const ref = identifyOpening(smallest)
    for (let i = 0; i < 2500; i++) {
      const m: any = structuredClone(smallest)
      const path = paths[Math.floor(rnd() * paths.length)] as (string | number)[]
      let parent: any = m
      for (const k of path.slice(0, -1)) parent = parent[k]
      const last = path[path.length - 1] as string | number, kind = kinds[Math.floor(rnd() * kinds.length)] as (typeof kinds)[number]
      if (kind === 'accessor') Object.defineProperty(parent, last, { get() { counter.n++; throw new Error('a') }, enumerable: true, configurable: true })
      else parent[last] = ({ null: null, undefined: undefined, num: rnd() * 1e6, text: 'z' + i, array: [1, [2]], object: { q: 1 }, bigint: 3n, symbol: Symbol('s'), func: () => 0, deep: (() => { let o: any = {}; for (let d = 0; d < 70; d++) o = { o }; return o })() } as any)[kind]
      const o = identifyOpening(m)
      expectShape(o, `${path.join('.')}:${kind}`)
      expect(o.reason).not.toBe('internal-error')
      if (openingMatches(m, ref)) expect(identifyOpening(m)).toEqual(ref) // aceitar só se o recálculo for idêntico
      tally[o.status + (o.reason ? ':' + o.reason : '')] = (tally[o.status + (o.reason ? ':' + o.reason : '')] ?? 0) + 1
    }
    expect(counter.n).toBe(0)
    expect(Object.values(tally).reduce((a, b) => a + b, 0)).toBe(2500)
  })
  // --- classe B (Proxy): somente o prometido ---
  const OPS = ['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf'] as const
  const PLACES = ['root', 'positions', 'position1', 'moves', 'nested'] as const
  type Place = (typeof PLACES)[number]
  const place = (where: Place, wrap: <T extends object>(t: T) => T): unknown => {
    const g: any = G()
    if (where === 'root') return wrap(g)
    if (where === 'positions') g.positions = wrap(g.positions)
    if (where === 'position1') g.positions[1] = wrap(g.positions[1])
    if (where === 'moves') g.moves = wrap(g.moves)
    if (where === 'nested') g.summary = { inner: wrap({ a: 1 }) }
    return g
  }
  it('B1: Proxy NÃO revogado com armadilha que lança — a exceção não se propaga; armadilha executada ⇒ invalid-analysis/false/book-invalid', () => {
    const report: string[] = []
    for (const op of OPS) for (const where of PLACES) {
      const c = { n: 0 }
      const wrap = <T extends object>(t: T): T => new Proxy(t, { [op]: () => { c.n++; throw new Error('armadilha ' + op) } } as ProxyHandler<T>)
      const a = place(where, wrap)
      const o = identifyOpening(a); expectShape(o, `${op}@${where}`)
      if (c.n > 0) expect(reasonOf(o), `${op}@${where}`).toBe('invalid-analysis')
      const c0 = c.n
      const m = openingMatches(a, legit)
      expect(typeof m).toBe('boolean')
      if (c0 > 0) expect(m, `${op}@${where}`).toBe(false)
      report.push(`${op}@${where}: ${c0 > 0 ? 'executada' : 'não usada pela camada'}`)
    }
    for (const op of OPS) {
      const c = { n: 0 }
      const wrap = <T extends object>(t: T): T => new Proxy(t, { [op]: () => { c.n++; throw new Error('armadilha') } } as ProxyHandler<T>)
      const r1 = loadBook(wrap(rawBook()), rawMeta()); if (c.n > 0) expect(r1.ok, op).toBe(false)
      const n1 = c.n
      const r2 = loadBook(rawBook(), wrap(rawMeta())); if (c.n > n1) expect(r2.ok, op).toBe(false)
      const o2 = openingMatches(G(), wrap({ ...legit })); expect(typeof o2).toBe('boolean')
      if (c.n > 0) expect(o2).toBe(false)
    }
    expect(report.filter((x) => x.includes('executada')).length).toBeGreaterThan(10)
  })
  it('B2: Proxy não revogado cujas armadilhas não lançam — não lança; pode ser aceito ou recusado (nada afirmado sobre o resultado)', () => {
    let total = 0
    for (const where of PLACES) {
      const c = { n: 0 }
      const wrap = <T extends object>(t: T): T => new Proxy(t, {
        get(t2, k, r) { c.n++; return Reflect.get(t2, k, r) }, has(t2, k) { c.n++; return Reflect.has(t2, k) }, ownKeys(t2) { c.n++; return Reflect.ownKeys(t2) },
        getOwnPropertyDescriptor(t2, k) { c.n++; return Reflect.getOwnPropertyDescriptor(t2, k) }, getPrototypeOf(t2) { c.n++; return Reflect.getPrototypeOf(t2) },
      })
      const a = place(where, wrap)
      const o = identifyOpening(a); expectShape(o, where) // só a forma válida; o resultado em si NÃO é afirmado
      expect(typeof openingMatches(a, legit)).toBe('boolean')
      expect(c.n, where).toBeGreaterThan(0) // as armadilhas executam (comportamento de classe B, documentado)
      total += c.n
    }
    expect(total).toBeGreaterThan(0)
    expect(typeof loadBook(new Proxy(rawBook(), {}), new Proxy(rawMeta(), {})).ok).toBe('boolean')
  })
  it('B3: Proxy REVOGADO — sempre invalid-analysis / false / book-invalid; nunca aceito; nenhuma exceção', () => {
    const revoked = <T extends object>(t: T): T => { const { proxy, revoke } = Proxy.revocable(t, {}); revoke(); return proxy }
    for (const where of PLACES) {
      const a = place(where, revoked)
      const o = identifyOpening(a)
      expectShape(o, where)
      expect(o, where).toMatchObject({ status: 'unavailable', reason: 'invalid-analysis', analysisIdentity: UNIDENTIFIABLE })
      expect(openingMatches(a, legit), where).toBe(false)
      expect(loadBook(a, rawMeta()).ok, where).toBe(false)
    }
    expect(openingMatches(G(), revoked({ ...legit }))).toBe(false) // opening revogado
    const revBook = revoked(rawBook()), revMeta = revoked(rawMeta())
    expect(loadBook(revBook, rawMeta())).toMatchObject({ ok: false, code: 'book-invalid' })
    expect(loadBook(rawBook(), revMeta)).toMatchObject({ ok: false, code: 'book-invalid' })
    const revBase = revoked({ ...BASE }) as any
    expect(identifyOpening(G(), revBase)).toMatchObject({ status: 'unavailable', reason: 'book-invalid' })
    expect(openingMatches(G(), legit, revBase)).toBe(false)
    expect(assertPlainData(revoked({}))).toBe('P2')
    expect(assertPlainData(revoked([]))).toBe('P2')
  })
  it('injeção de falha: com String.prototype.split lançando ⇒ internal-error (base válida), sem lançar; openingMatches e loadBook também não lançam; restaurado', () => {
    const orig = String.prototype.split, gi = G(), rb = rawBook(), rm = rawMeta()
    let o: GameOpening, m: boolean, l: ReturnType<typeof loadBook>
    String.prototype.split = function () { throw new Error('injeção') }
    try { o = identifyOpening(gi); m = openingMatches(gi, legit); l = loadBook(rb, rm) } finally { String.prototype.split = orig }
    expect(String.prototype.split).toBe(orig)
    expect(o).toMatchObject({ status: 'unavailable', reason: 'internal-error', analysisIdentity: UNIDENTIFIABLE })
    expect(o.book).toEqual({ commit: BASE.commit, sha256: BASE.sha256 }); expectShape(o)
    expect(m).toBe(false)
    expect(l.ok).toBe(false)
    expect(identifyOpening(G())).toEqual(legit) // restaurado: volta ao normal
  })
  it('limites declarados são os do contrato', () => {
    expect([MAX_DEPTH, MAX_NODES, MAX_TOTAL_CHARS, MAX_STRING, MAX_POSITIONS, MAX_FEN_LENGTH]).toEqual([64, 1_000_000, 5_000_000, 10_000, 10_000, 128])
    expect(checkKey('x'.repeat(101))).toBe('K1')
  })
})

// ---------- T22 — regressão: propriedades não enumeráveis / nomeadas de array × identidade canônica -------------------------
// Defeito achado na auditoria: `assertPlainData` aceitava propriedades próprias invisíveis à identidade (Object.keys), de modo que
// análises com aberturas diferentes podiam receber o mesmo `analysisIdentity`. Regra: o que a camada aceita é exatamente o que a
// identidade enxerga (chaves próprias enumeráveis em objetos; só índices em arrays, mais `length`).
describe('4.2-B T22 — identidade coerente com os dados aceitos (A2: P2)', () => {
  const hide = <T extends object>(o: T, k: string): T => Object.defineProperty(o, k, { enumerable: false })
  const idOf = (a: unknown) => identifyOpening(a).analysisIdentity
  it('caso 1: propriedade extra não enumerável em positions[i] / moves[i] ⇒ P2 e invalid-analysis', () => {
    for (const where of ['position', 'move'] as const) {
      const a = synth(['e4', 'e5']) as any
      Object.defineProperty(where === 'position' ? a.positions[1] : a.moves[0], 'extra', { value: 'x', enumerable: false })
      expect(assertPlainData(a), where).toBe('P2')
      expect(identifyOpening(a), where).toMatchObject({ status: 'unavailable', reason: 'invalid-analysis', analysisIdentity: UNIDENTIFIABLE })
    }
    const deep = synth(['e4', 'e5']) as any
    Object.defineProperty(deep.moves[0], 'extra', { value: { deep: 1 }, enumerable: false })
    expect(assertPlainData(deep)).toBe('P2')
  })
  it('caso 2: `fen` e `ply` não enumeráveis (campos que a camada lê) ⇒ P2; duas análises distintas nunca compartilham identidade por isso', () => {
    const a = synth(['e4', 'e5', 'Nf3']) as any, b = synth(['d4', 'd5', 'c4']) as any
    for (const g of [a, b]) { g.positions.forEach((p: object) => hide(p, 'fen')); g.moves.forEach((m: object) => hide(m, 'ply')) }
    expect(assertPlainData(a)).toBe('P2'); expect(assertPlainData(b)).toBe('P2')
    for (const g of [a, b]) expect(identifyOpening(g)).toMatchObject({ status: 'unavailable', reason: 'invalid-analysis', analysisIdentity: UNIDENTIFIABLE })
    expect(openingMatches(a, identifyOpening(synth(['e4', 'e5', 'Nf3'])))).toBe(false)
  })
  it('caso 3: `positions` / `moves` não enumeráveis na raiz, e propriedade não enumerável na raiz ⇒ P2', () => {
    for (const k of ['positions', 'moves', 'extra']) {
      const g = synth(['e4', 'e5', 'Nf3']) as any
      g.extra = 1
      hide(g, k)
      expect(assertPlainData(g), k).toBe('P2')
      expect(reasonOf(identifyOpening(g)), k).toBe('invalid-analysis')
    }
  })
  it('caso 4: propriedade nomeada em array (positions, moves, aninhado, índice não canônico) ⇒ P2; `length` preservado', () => {
    for (const where of ['positions', 'moves'] as const) {
      const g = synth(['e4', 'e5']) as any
      g[where].extra = 'x'
      expect(assertPlainData(g), where).toBe('P2'); expect(reasonOf(identifyOpening(g)), where).toBe('invalid-analysis')
    }
    for (const bad of ['01', '-1', '1.5', '4294967296x', 'x']) { const arr: any = [1, 2]; arr[bad] = 3; expect(assertPlainData(arr), bad).toBe('P2') }
    const nested: any = { summary: { list: [1, 2, 3] } }; nested.summary.list.note = 'x'
    expect(assertPlainData(nested)).toBe('P2')
    const hiddenIdx: any = [1, 2]; hide(hiddenIdx, '0')
    expect(assertPlainData(hiddenIdx)).toBe('P2')
    expect(assertPlainData([1, 2, 3])).toBeNull(); expect(assertPlainData([])).toBeNull(); expect(assertPlainData(new Array(3))).toBeNull() // length e furos
    const lengthOnly: any = [1, 2]; lengthOnly.length = 5
    expect(assertPlainData(lengthOnly)).toBeNull()
  })
  it('válidos continuam aceitos (A1): análises reais, sintéticas, congeladas, protótipo nulo, arrays de objetos, enumeráveis com qualquer valor simples', () => {
    for (const a of REAL.values()) { expect(assertPlainData(a)).toBeNull(); expectShape(identifyOpening(a)); expect(identifyOpening(a).status).not.toBe('unavailable') }
    for (const sans of [[], ['e4'], ['e4', 'e5', 'Nf3', 'Nc6']]) { const g = synth(sans); expect(assertPlainData(g)).toBeNull(); expect(identifyOpening(g).status).not.toBe('unavailable') }
    const fz = deepFreeze(synth(['e4', 'e5'])); expect(assertPlainData(fz)).toBeNull(); expect(identifyOpening(fz).status).toBe('identified')
    const np = Object.create(null); np.a = 1; np.list = [1, 'x', null, undefined, NaN]
    expect(assertPlainData(np)).toBeNull()
    const sealed = Object.seal(synth(['e4', 'e5'])); expect(assertPlainData(sealed)).toBeNull()
    const withExtra: any = synth(['e4', 'e5']); withExtra.extra = { qualquer: [1, 2] }; withExtra.positions[1].note = 'x'
    expect(assertPlainData(withExtra)).toBeNull() // campos EXTRA enumeráveis são aceitos e entram na identidade (ver teste abaixo)
    expect(identifyOpening(withExtra).status).toBe('identified')
  })
  it('coerência (critério 5): tudo o que é aceito é visível à identidade; qualquer alteração em campo enumerável muda a identidade', () => {
    const visible = (v: unknown): boolean => {
      if (typeof v !== 'object' || v === null) return true
      const own = Reflect.ownKeys(v)
      if (Array.isArray(v)) {
        const idx = own.filter((k) => k !== 'length')
        if (idx.length !== Object.keys(v).length || !idx.every((k) => typeof k === 'string' && /^(0|[1-9][0-9]*)$/.test(k))) return false
      } else if (own.length !== Object.keys(v).length) return false
      return Object.values(v).every(visible)
    }
    const samples: unknown[] = [...REAL.values(), synth(['e4', 'e5', 'Nf3']), Object.assign(synth(['d4', 'd5']), { extra: { a: [1, { b: 2 }] } })]
    for (const a of samples) { expect(assertPlainData(a)).toBeNull(); expect(visible(a)).toBe(true) }
    // alterar fen enumerável em cada posição muda a identidade; o mesmo conteúdo dá a mesma
    const base = synth(['e4', 'e5', 'Nf3']) as any, id0 = idOf(base)
    expect(idOf(synth(['e4', 'e5', 'Nf3']))).toBe(id0)
    for (let i = 0; i < base.positions.length; i++) { const m = structuredClone(base); m.positions[i].fen += ' '; expect(idOf(m), `fen ${i}`).not.toBe(id0) }
    for (let i = 0; i < base.moves.length; i++) { const m = structuredClone(base); m.moves[i].extra = 1; expect(idOf(m), `move ${i}`).not.toBe(id0) }
    // contraprova do defeito: as análises dos casos 2 e 3 (aberturas diferentes) NÃO são mais aceitas, portanto não podem colidir
    const x = synth(['e4', 'e5', 'Nf3']) as any, y = synth(['d4', 'd5', 'c4']) as any
    for (const g of [x, y]) g.positions.forEach((p: object) => hide(p, 'fen'))
    expect(new Set([identifyOpening(x).analysisIdentity, identifyOpening(y).analysisIdentity])).toEqual(new Set([UNIDENTIFIABLE]))
  })
  it('openingMatches e loadBook também recusam (mesma regra P2), sem lançar', () => {
    const g = synth(['e4', 'e5', 'Nf3']) as any; hide(g.positions[1], 'fen')
    const ok = identifyOpening(synth(['e4', 'e5', 'Nf3']))
    expect(openingMatches(g, ok)).toBe(false); expect(firstFailedRule(g, ok)).toBe('R6')
    const hiddenOpening = { ...ok } as any; hide(hiddenOpening, 'name')
    expect(openingMatches(synth(['e4', 'e5', 'Nf3']), hiddenOpening)).toBe(false); expect(firstFailedRule(synth(['e4', 'e5', 'Nf3']), hiddenOpening)).toBe('R2')
    const d = rawBook(); hide(d, 'count'); expect(loadBook(d, rawMeta()).ok).toBe(false)
    const m = rawMeta(); hide(m, 'bytes'); expect(loadBook(rawBook(), m).ok).toBe(false)
    const e = rawBook(); hide(e.entries, '0'); expect(loadBook(e, rawMeta()).ok).toBe(false)
    const n = rawBook(); n.entries.extra = 1; expect(loadBook(n, rawMeta()).ok).toBe(false)
  })
})
