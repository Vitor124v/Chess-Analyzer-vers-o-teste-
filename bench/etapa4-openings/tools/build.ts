// Etapa 4.2-A — gera e confere a base de aberturas (src/core/openings/data/openings.json + openings.meta.json)
// a partir dos 7 arquivos congelados de lichess-org/chess-openings (CC0 1.0) no commit fixado.
// Uso: node --experimental-strip-types bench/etapa4-openings/tools/build.ts [--check]
//   (sem opção) grava os dois arquivos; --check regenera em memória e exige bytes idênticos aos gravados.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Chess } from 'chess.js'

const HERE = dirname(fileURLToPath(import.meta.url))
export const OPENINGS_DIR = join(HERE, '..')
export const SRC_DIR = join(OPENINGS_DIR, 'sources', 'lichess-chess-openings')
export const DATA_DIR = join(OPENINGS_DIR, '..', '..', 'src', 'core', 'openings', 'data')
export const BOOK_PATH = join(DATA_DIR, 'openings.json')
export const META_PATH = join(DATA_DIR, 'openings.meta.json')

export const REPO = 'lichess-org/chess-openings'
export const COMMIT = '48a8c0e733facfdc9a3723fe882e51ec28014074'
export const LICENSE_ID = 'CC0-1.0'
export const CHESSJS_VERSION = '1.4.0'
/** Versão FIXA do Node registrada em openings.json (valor constante, nunca lida do ambiente). O build exige que o runtime seja exatamente esta. */
export const NODE_VERSION = 'v22.23.4'
export const SCHEMA_VERSION = 1
/** SHA-256 dos 7 arquivos originais no commit fixado. Qualquer divergência interrompe o build. */
export const SOURCE_FILES: Record<string, string> = {
  'a.tsv': '3282e4c9155289a29224f9a85fba0decb46efa35c2fa5e39662d2ac48fb0f793',
  'b.tsv': '2744a3890879bd9dce79093147fe5b6c3a9d9d42a3388af698e67b6829be1c48',
  'c.tsv': '447bbd4b15d68067b150faf12bf66aa14b18582cf80d736aaa7c0081131806ef',
  'd.tsv': '1cf4057a8aece94f27bb3f278ad410ee2844831a642364eeceaafa091dbcceda',
  'e.tsv': '48c6f6645b031a5937c8386839debab0e2e48837251687ba1afb6369677f8546',
  'README.md': 'bf7f1a1dc5de97559d34371a46f9d4f83fdcba461feb33d7703479f1740d1a38',
  'COPYING.txt': 'a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499',
}
export const EXPECTED_COUNT = 3865

export const sha256 = (b: string | Uint8Array): string => createHash('sha256').update(b).digest('hex')

/** Chave de posição: 4 primeiros campos do FEN do chess.js (peças, vez, roques, en passant só se legal). */
export const positionKey = (fen: string): string => fen.split(' ').slice(0, 4).join(' ')

export type Row = { file: string; line: number; eco: string; name: string; pgn: string; key: string }

const HEADER = 'eco\tname\tpgn'
const ECO_RE = /^[A-E]\d\d$/

export function readSources(dir = SRC_DIR): Map<string, Buffer> {
  const out = new Map<string, Buffer>()
  for (const [f, h] of Object.entries(SOURCE_FILES)) {
    const p = join(dir, f)
    if (!existsSync(p)) throw new Error(`fonte ausente: ${f}`)
    const b = readFileSync(p)
    if (sha256(b) !== h) throw new Error(`SHA-256 de ${f} difere do commit fixado (${COMMIT})`)
    out.set(f, b)
  }
  return out
}

/** Reproduz o PGN da linha com o chess.js; lance ilegal ou token inesperado = erro (nada é "consertado"). */
export function keyOfPgn(pgn: string): string {
  const c = new Chess()
  const toks = pgn.replace(/\d+\./g, ' ').trim().split(/\s+/)
  if (toks.length === 1 && toks[0] === '') throw new Error('PGN vazio')
  for (const t of toks) c.move(t) // lança em lance ilegal
  return positionKey(c.fen())
}

export function parseRows(sources: Map<string, Buffer>): Row[] {
  const rows: Row[] = []
  for (const f of ['a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv']) {
    const buf = sources.get(f)!
    if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) throw new Error(`${f}: BOM inesperado`)
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
    if (text.includes('\r')) throw new Error(`${f}: CR inesperado`)
    if (!text.endsWith('\n')) throw new Error(`${f}: falta quebra de linha final`)
    const lines = text.slice(0, -1).split('\n')
    if (lines[0] !== HEADER) throw new Error(`${f}: cabeçalho inesperado`)
    lines.slice(1).forEach((l, i) => {
      const cols = l.split('\t')
      if (cols.length !== 3) throw new Error(`${f}:${i + 2}: esperadas 3 colunas`)
      const [eco, name, pgn] = cols as [string, string, string]
      if (!ECO_RE.test(eco)) throw new Error(`${f}:${i + 2}: ECO inválido "${eco}"`)
      if (!eco.startsWith(f[0]!.toUpperCase())) throw new Error(`${f}:${i + 2}: ECO fora do arquivo`)
      if (name === '' || name !== name.trim()) throw new Error(`${f}:${i + 2}: nome vazio/com espaços nas pontas`)
      rows.push({ file: f, line: i + 2, eco, name, pgn, key: keyOfPgn(pgn) })
    })
  }
  return rows
}

/** Falha se duas linhas tiverem a mesma chave (mesmo com conteúdo igual) — nada é descartado em silêncio. */
export function assertUniqueKeys(rows: Row[]): void {
  const seen = new Map<string, Row>()
  for (const r of rows) {
    const prev = seen.get(r.key)
    if (prev) throw new Error(`chave duplicada: ${prev.file}:${prev.line} e ${r.file}:${r.line} ("${r.key}")`)
    seen.set(r.key, r)
  }
}

export type BuildResult = { rows: Row[]; entries: [string, string, string][]; bookJson: string; metaJson: string; bytes: number; sha256: string }

/** Falha se o Node em uso (ou o chess.js instalado) não for exatamente o fixado: a base só é gerada/conferida no ambiente aprovado. */
export function assertRuntime(nodeVersion: string = process.version, chessJs: string = chessJsVersion()): void {
  if (nodeVersion !== NODE_VERSION) throw new Error(`Node ${nodeVersion} ≠ ${NODE_VERSION} (versão fixada no planejamento v5)`)
  if (chessJs !== CHESSJS_VERSION) throw new Error(`chess.js instalado ${chessJs} ≠ ${CHESSJS_VERSION}`)
}

export function build(dir = SRC_DIR): BuildResult {
  assertRuntime()
  const sources = readSources(dir)
  const rows = parseRows(sources)
  assertUniqueKeys(rows)
  if (rows.length !== EXPECTED_COUNT) throw new Error(`esperadas ${EXPECTED_COUNT} linhas, lidas ${rows.length}`)
  const entries = rows.map((r): [string, string, string] => [r.key, r.eco, r.name]).sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
  const head = {
    schemaVersion: SCHEMA_VERSION,
    source: { repo: REPO, commit: COMMIT, files: SOURCE_FILES, license: LICENSE_ID },
    tools: { 'chess.js': CHESSJS_VERSION, node: NODE_VERSION },
    count: entries.length,
  }
  const hs = JSON.stringify(head)
  // uma entrada por linha (diff legível); UTF-8 direto, sem BOM, "\n"
  const bookJson = `${hs.slice(0, -1)},"entries":[\n${entries.map((e) => JSON.stringify(e)).join(',\n')}\n]}\n`
  const bytes = Buffer.byteLength(bookJson, 'utf8')
  const hash = sha256(Buffer.from(bookJson, 'utf8'))
  const meta = { schemaVersion: SCHEMA_VERSION, file: 'openings.json', bytes, sha256: hash, sourceCommit: COMMIT, count: entries.length }
  return { rows, entries, bookJson, metaJson: `${JSON.stringify(meta, null, 2)}\n`, bytes, sha256: hash }
}

export function chessJsVersion(): string {
  const p = join(HERE, '..', '..', '..', 'node_modules', 'chess.js', 'package.json')
  return (JSON.parse(readFileSync(p, 'utf8')) as { version: string }).version
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let r: BuildResult
  try { r = build() } catch (e) { console.error(`ERRO: ${(e as Error).message}`); process.exit(1) }
  if (process.argv.includes('--check')) {
    const ok = existsSync(BOOK_PATH) && existsSync(META_PATH) && readFileSync(BOOK_PATH, 'utf8') === r.bookJson && readFileSync(META_PATH, 'utf8') === r.metaJson
    console.log(ok ? `ok: ${r.entries.length} entradas, ${r.bytes} bytes, sha256 ${r.sha256}` : 'DIFERE: openings.json/openings.meta.json não são reproduzíveis'); process.exit(ok ? 0 : 1)
  }
  writeFileSync(BOOK_PATH, r.bookJson); writeFileSync(META_PATH, r.metaJson)
  console.log(`gravado: ${r.entries.length} entradas, ${r.bytes} bytes, sha256 ${r.sha256}`)
}
