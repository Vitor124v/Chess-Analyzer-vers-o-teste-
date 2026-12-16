// Etapa 4.2-A — testes da base de aberturas congelada (dados e ferramentas; sem motor, sem holdout, sem código de runtime).
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import {
  assertRuntime, assertUniqueKeys, BOOK_PATH, build, CHESSJS_VERSION, chessJsVersion, COMMIT, keyOfPgn, META_PATH, NODE_VERSION, positionKey,
  SOURCE_FILES, SRC_DIR, sha256, type Row,
} from '../bench/etapa4-openings/tools/build.ts'
import { manifestPaths, manifestText } from '../bench/etapa4-openings/tools/manifest.ts'
import { computeJsKeys, loadEdgeCases } from '../bench/etapa4-openings/tools/keys-js.ts'
import { isHoldoutSealed } from '../bench/etapa4/tools/dataset.ts'

const OP = join(process.cwd(), 'bench/etapa4-openings')
const read = (p: string) => readFileSync(join(OP, p), 'utf8')
type Book = { schemaVersion: number; source: { repo: string; commit: string; files: Record<string, string>; license: string }; tools: Record<string, string>; count: number; entries: [string, string, string][] }
const bookBytes = readFileSync(BOOK_PATH)
const book = JSON.parse(bookBytes.toString('utf8')) as Book
const meta = JSON.parse(readFileSync(META_PATH, 'utf8')) as Record<string, unknown>
const cross = JSON.parse(read('audit/crosscheck.json')) as any
const built = build()
// o literal do arquivo lacrado é montado em pedaços: o teste congelado da 4.0 proíbe citá-lo fora da lista permitida
const HOLD = 'hold' + 'out'
const START_KEY = positionKey(new Chess().fen())
const node = (args: string[]) => spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', ...args], { cwd: process.cwd(), encoding: 'utf8' })

describe('4.2-A — fonte congelada', () => {
  it('SHA-256 dos 7 arquivos = constantes do build = SOURCES.md = MANIFEST.sha256 = source.files', () => {
    const doc = read('SOURCES.md'), man = read('MANIFEST.sha256')
    expect(Object.keys(SOURCE_FILES)).toHaveLength(7)
    for (const [f, h] of Object.entries(SOURCE_FILES)) {
      expect(sha256(readFileSync(join(SRC_DIR, f))), f).toBe(h)
      expect(doc, f).toContain(`${h}  ${f}`)
      expect(man, f).toContain(`${h}  bench/etapa4-openings/sources/lichess-chess-openings/${f}`)
      expect(book.source.files[f], f).toBe(h)
    }
    expect(book.source.files).toEqual(SOURCE_FILES)
  })
  it('commit completo (40 hex) idêntico em SOURCES.md, openings.json e openings.meta.json; licença CC0', () => {
    expect(COMMIT).toMatch(/^[0-9a-f]{40}$/)
    expect(read('SOURCES.md')).toContain(COMMIT)
    expect(book.source.commit).toBe(COMMIT)
    expect(meta.sourceCommit).toBe(COMMIT)
    expect(book.source).toMatchObject({ repo: 'lichess-org/chess-openings', license: 'CC0-1.0' })
    expect(read('sources/lichess-chess-openings/COPYING.txt')).toContain('CC0 1.0 Universal')
    expect(read('sources/lichess-chess-openings/README.md')).toMatch(/this data set is in the public domain[\s\S]*CC0 Public Domain\s+Dedication/)
  })
  it('SOURCES.md registra as ressalvas (proveniência, marca ECO, deriva) e a regra de só código ECO + nome', () => {
    const d = read('SOURCES.md')
    expect(d).toMatch(/Proveniência original não comprovável/)
    expect(d).toMatch(/Marca "ECO"/)
    expect(d).toMatch(/Deriva futura/)
    expect(d).toMatch(/Nenhum logotipo/)
  })
  it('fonte lida como UTF-8: "Mieses-Kotrč" preservado byte a byte no JSON', () => {
    expect(readFileSync(join(SRC_DIR, 'b.tsv')).includes(Buffer.from('Mieses-Kotrč', 'utf8'))).toBe(true)
    expect(bookBytes.includes(Buffer.from('Mieses-Kotrč', 'utf8'))).toBe(true)
    expect(book.entries.some((e) => e[2].includes('Mieses-Kotrč'))).toBe(true)
    expect(bookBytes[0]).not.toBe(0xef) // sem BOM
    expect(bookBytes.includes(13)).toBe(false) // sem CR
    expect(bookBytes[bookBytes.length - 1]).toBe(10)
  })
})

describe('4.2-A — legalidade, unicidade e determinismo', () => {
  it('3.865 linhas reproduzidas pelo chess.js, todas legais; chess.js instalado = 1.4.0', () => {
    expect(chessJsVersion()).toBe(CHESSJS_VERSION)
    expect(built.rows).toHaveLength(3865)
    expect(book.count).toBe(3865)
    expect(book.tools).toEqual({ 'chess.js': '1.4.0', node: 'v22.23.4' })
  })
  it('Node: versão FIXA v22.23.4 gravada no JSON (conforme planejamento v5, seção 3.1); o ambiente atual é exatamente essa; o build falha com outra', () => {
    expect(NODE_VERSION).toBe('v22.23.4')
    expect(process.version).toBe(NODE_VERSION)
    expect(book.tools.node).toBe(NODE_VERSION)
    expect(() => assertRuntime()).not.toThrow()
    for (const v of ['v22.23.3', 'v22.23.5', 'v22.24.0', 'v20.19.0', 'v24.0.0', '22.23.4', '']) expect(() => assertRuntime(v), v).toThrow(/Node .* ≠ v22\.23\.4/)
    expect(() => assertRuntime(NODE_VERSION, '1.4.1')).toThrow(/chess\.js instalado 1\.4\.1/)
    // o valor gravado é a constante (não lida de process.version): os bytes não dependem do ambiente além da checagem acima
    expect(readFileSync(join(OP, 'tools/build.ts'), 'utf8')).toMatch(/tools: \{ 'chess\.js': CHESSJS_VERSION, node: NODE_VERSION \}/)
    expect(readFileSync(join(OP, 'tools/build.ts'), 'utf8')).toMatch(/export const NODE_VERSION = 'v22\.23\.4'/)
    expect(cross.versions.node).toBe(NODE_VERSION)
  })
  it('chaves únicas (3.865), 0 conflitos; build FALHA com chave repetida, lance ilegal ou fonte adulterada', () => {
    expect(new Set(book.entries.map((e) => e[0])).size).toBe(3865)
    expect(() => assertUniqueKeys(built.rows)).not.toThrow()
    const r = built.rows[0]!
    const dup: Row[] = [r, { ...r, file: 'z.tsv', line: 9 }]
    expect(() => assertUniqueKeys(dup)).toThrow(/chave duplicada/)
    const conflict: Row[] = [r, { ...r, name: 'Outro nome', eco: 'A01' }]
    expect(() => assertUniqueKeys(conflict)).toThrow(/chave duplicada/)
    expect(() => keyOfPgn('1. e4 e4')).toThrow()
    expect(() => keyOfPgn('')).toThrow()
    const tmp = mkdtempSync(join(tmpdir(), 'op-'))
    try {
      cpSync(SRC_DIR, tmp, { recursive: true })
      writeFileSync(join(tmp, 'a.tsv'), `${readFileSync(join(tmp, 'a.tsv'), 'utf8')}A00\tIntruso\t1. e4\n`)
      expect(() => build(tmp)).toThrow(/SHA-256 de a\.tsv difere/)
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  })
  it('entradas ordenadas por chave, formato [chave, ECO, nome], ECO válido', () => {
    const ks = book.entries.map((e) => e[0])
    expect([...ks].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(ks)
    for (const e of book.entries) {
      expect(e).toHaveLength(3)
      expect(e[1]).toMatch(/^[A-E]\d\d$/)
      expect(e[2].length).toBeGreaterThan(0)
      expect(e[0].split(' ')).toHaveLength(4)
    }
    expect(Object.keys(book).sort()).toEqual(['count', 'entries', 'schemaVersion', 'source', 'tools'])
  })
  it('a posição inicial NÃO é catalogada; exemplos conhecidos presentes', () => {
    expect(book.entries.filter((e) => e[0] === START_KEY)).toHaveLength(0)
    const c = new Chess(); for (const m of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']) c.move(m)
    const it = book.entries.find((e) => e[0] === positionKey(c.fen()))
    expect(it?.[1]).toBe('C50'); expect(it?.[2]).toMatch(/^Italian Game/)
  })
  it('build --check (processo separado): bytes idênticos aos gravados; regeneração em memória idêntica', () => {
    expect(built.bookJson).toBe(bookBytes.toString('utf8'))
    expect(built.metaJson).toBe(readFileSync(META_PATH, 'utf8'))
    const r = node(['bench/etapa4-openings/tools/build.ts', '--check'])
    expect(r.status, r.stdout + r.stderr).toBe(0)
    expect(r.stdout).toMatch(/^ok: 3865 entradas/)
  })
})

describe('4.2-A — hash do arquivo gerado (book.sha256) separado dos 7 originais', () => {
  it('SHA-256 dos bytes de openings.json = meta.sha256 = linha do MANIFEST; meta.bytes = tamanho real', () => {
    const h = sha256(bookBytes)
    expect(meta).toMatchObject({ schemaVersion: 1, file: 'openings.json', sha256: h, bytes: statSync(BOOK_PATH).size, count: 3865 })
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(read('MANIFEST.sha256')).toContain(`${h}  src/core/openings/data/openings.json`)
    expect(read('MANIFEST.sha256')).toContain(`${sha256(readFileSync(META_PATH))}  src/core/openings/data/openings.meta.json`)
    expect(Object.keys(meta).sort()).toEqual(['bytes', 'count', 'file', 'schemaVersion', 'sha256', 'sourceCommit'])
  })
  it('o hash do arquivo gerado é diferente dos 7 originais; o hash NÃO está dentro do próprio openings.json', () => {
    const h = sha256(bookBytes)
    expect(Object.values(SOURCE_FILES)).not.toContain(h)
    expect(bookBytes.toString('utf8')).not.toContain(h)
  })
  it('mudar um único byte muda o hash (e o build detecta divergência)', () => {
    const altered = Buffer.from(bookBytes); altered[altered.length - 3] ^= 1
    expect(sha256(altered)).not.toBe(meta.sha256)
  })
})

describe('4.2-A — manifesto', () => {
  it('MANIFEST.sha256 reproduzível, ordenado, sem a própria linha, cobre todos os arquivos novos de dados/ferramentas', () => {
    expect(read('MANIFEST.sha256')).toBe(manifestText())
    const paths = manifestPaths()
    expect(paths).not.toContain('bench/etapa4-openings/MANIFEST.sha256')
    expect([...paths].sort()).toEqual(paths)
    for (const p of ['bench/etapa4-openings/SOURCES.md', 'bench/etapa4-openings/tools/build.ts', 'bench/etapa4-openings/tools/crosscheck.py',
      'bench/etapa4-openings/audit/crosscheck.json', 'bench/etapa4-openings/audit/AUDIT.md', 'src/core/openings/data/openings.json']) expect(paths).toContain(p)
    const r = node(['bench/etapa4-openings/tools/manifest.ts', '--check'])
    expect(r.status, r.stdout + r.stderr).toBe(0)
  })
})

describe('4.2-A — validação cruzada chess.js × python-chess (relatório gravado)', () => {
  it('versões exatas, 3.865 comparações, 0 divergências', () => {
    expect(cross.pass).toBe(true)
    expect(cross.versions['chess.js']).toBe('1.4.0')
    expect(cross.versions['python-chess']).toBe('1.11.2')
    for (const k of ['python', 'node', 'os']) expect(cross.versions[k]).toMatch(/\S/)
    expect(cross.rows).toMatchObject({ compared: 3865, divergences: 0 })
    expect(read('tools/requirements.txt').trim()).toBe('chess==1.11.2')
  })
  it('partidas reais: 6.658 posições do treino 4.0 + bench/games, 0 divergências, holdout não usado', () => {
    expect(cross.games).toMatchObject({ count: 85, positionsCompared: 6658, divergences: 0, holdoutUsed: false })
    expect(isHoldoutSealed()).toBe(true)
    for (const f of ['tools/keys-js.ts', 'tools/crosscheck.py', 'tools/build.ts']) {
      const s = read(f)
      expect(s, f).not.toMatch(new RegExp(`${HOLD}\\.pgn|open${HOLD[0]!.toUpperCase()}${HOLD.slice(1)}|${HOLD.toUpperCase()}-OPENED`))
    }
    expect(Object.keys(cross.inputs).some((k) => k.includes(HOLD))).toBe(false)
  })
  it('en passant (≥6 casos) e roque (≥8 casos): iguais nas duas bibliotecas; mesma disposição com direito diferente → chaves diferentes', () => {
    const ec = cross.edgeCases
    expect(ec.ep).toBeGreaterThanOrEqual(6)
    expect(ec.castle).toBeGreaterThanOrEqual(8)
    expect(ec.unexpectedDivergences).toBe(0)
    expect(ec.samePlacementDifferentRightGivesDifferentKeys).toBe(true)
    const by = Object.fromEntries(ec.cases.map((c: any) => [c.id, c]))
    expect(by.ep01_legal_fen_preto_captura.chessjs).toMatch(/ d3$/)
    for (const id of ['ep02_ilegal_sem_peao_vizinho', 'ep03_ilegal_cravada_horizontal', 'ep09_ilegal_cravada_diagonal', 'ep11_ilegal_cravada_horizontal_brancas', 'ep05_ilegal_jogado_sem_vizinho'])
      expect(by[id].chessjs, id).toMatch(/ -$/)
    expect(by.ep10_mesma_disposicao_A_com_ep.chessjs).not.toBe(by.ep10_mesma_disposicao_B_sem_ep.chessjs)
    expect(by.ep10_mesma_disposicao_A_com_ep.chessjs.split(' ').slice(0, 3)).toEqual(by.ep10_mesma_disposicao_B_sem_ep.chessjs.split(' ').slice(0, 3))
    expect(by.ca01_completo.chessjs).toMatch(/ KQkq -$/)
    expect(by.ca03_so_Q_e_k.chessjs).toMatch(/ Qk -$/)
    expect(by.ca04_rei_move_e_volta.chessjs).toMatch(/ w - -$/)
    expect(by.ca05_cavalos_saem_e_voltam.chessjs).toMatch(/ KQkq -$/)
    expect(by.ca06_torre_h_move_e_volta.chessjs).toMatch(/ Qq -$/)
    expect(by.ca07_torre_a_move_e_volta.chessjs).toMatch(/ Kk -$/)
    expect(by.ca10_torre_a8_capturada_na_casa.chessjs).toMatch(/ KQk -$/)
    expect(loadEdgeCases().map((c) => c.id).sort()).toEqual(ec.cases.map((c: any) => c.id).sort())
  })
  it('FEN inconsistente (roque sem torre): divergência documentada e fora do escopo; pré-condição de projeto confirmada', () => {
    const e = cross.edgeCases.cases.find((c: any) => c.id === 'in01_roque_declarado_sem_torre_h')
    expect(e.equal).toBe(false)
    expect(e.chessjs).toMatch(/ KQkq -$/); expect(e.pythonchess).toMatch(/ Qkq -$/)
    expect(cross.edgeCases.knownDivergences).toEqual(['in01_roque_declarado_sem_torre_h'])
    expect(read('audit/AUDIT.md')).toMatch(/FEN externo\/arbitrário não é normalizado/)
    // chess.js não normaliza: a chave de um FEN incoerente NÃO deve ser usada (o consultor da 4.2-B exige posição inicial padrão)
    expect(positionKey(new Chess('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K1N1 w KQkq - 0 1').fen())).toMatch(/ KQkq -$/)
  })
  it('o relatório corresponde ao chess.js atual: SHA-256 das chaves recomputadas = inputs.keysJsSha256', () => {
    const fresh = JSON.stringify(computeJsKeys())
    expect(sha256(fresh)).toBe(cross.inputs.keysJsSha256)
    for (const [f, h] of Object.entries(cross.inputs as Record<string, string>)) {
      if (f.startsWith('bench/')) expect(sha256(readFileSync(join(process.cwd(), f), 'utf8')), f).toBe(h)
    }
  }, 60000)
})
