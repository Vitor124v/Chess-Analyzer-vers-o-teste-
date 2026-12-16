// Etapa 4.0 — monta o conjunto normalizado e o relatório de auditoria dos dados a partir de bench/etapa4/sources/.
// Uso: node --experimental-strip-types bench/etapa4/tools/build.ts [--check]
//   (sem flag) grava pool/ e audit/audit.json; --check só refaz tudo em memória e confere que é idêntico ao gravado.
// Determinístico: mesma fonte → mesmos bytes. Não usa motor, rede ou relógio.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CRITERIA, replay, sha256, splitGames, toNormalizedPgn, type PoolGame, type Rejected } from './pool.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BENCH = join(ROOT, '..')

export const SOURCES = [
  {
    source: 'brianerdelyi-ChessPGN', license: 'CC0-1.0',
    files: [
      { file: 'My Memorable 60.pgn', prefix: 'fischer60', featured: 'Fischer', book: 'Fischer, Bobby. My 60 Memorable Games. Simon & Schuster, 1969' },
      { file: 'Life and Games of Mikhail Tal.pgn', prefix: 'tal', featured: 'Tal', book: 'Tal, Mikhail. The Life and Games of Mikhail Tal. RHM, 1976' },
    ],
  },
] as const

type Included = PoolGame & { prefix: string; featuredSide: 'white' | 'black' | 'none' }

export interface BuildResult {
  files: Record<string, string>
  included: Included[]
  rejected: Rejected[]
}

const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]
  return { n: s.length, min: s[0], p25: q(0.25), median: q(0.5), p75: q(0.75), max: s[s.length - 1], mean: Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10 }
}
const count = <T>(xs: T[], f: (x: T) => string) => {
  const m: Record<string, number> = {}
  for (const x of xs) m[f(x)] = (m[f(x)] ?? 0) + 1
  return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])))
}

export function build(): BuildResult {
  const rejected: Rejected[] = []
  const parsed: Included[] = []
  const sourceHashes: Record<string, string> = {}
  for (const src of SOURCES) {
    for (const f of src.files) {
      const path = join(ROOT, 'sources', src.source, f.file)
      const bytes = readFileSync(path)
      sourceHashes[`${src.source}/${f.file}`] = sha256(bytes)
      const raws = splitGames(bytes.toString('latin1'), src.source, f.file)
      for (const raw of raws) {
        const r = replay(raw)
        if (!r.ok) { rejected.push({ source: src.source, sourceFile: f.file, indexInFile: raw.indexInFile, reason: r.reason, detail: r.detail, headers: raw.tags }); continue }
        const id = `${f.prefix}-${String(raw.indexInFile).padStart(3, '0')}`
        const w = r.game.headers.White ?? '', b = r.game.headers.Black ?? ''
        parsed.push({ ...r.game, id, prefix: f.prefix, featuredSide: w.includes(f.featured) ? 'white' : b.includes(f.featured) ? 'black' : 'none' })
      }
    }
  }
  // Partidas do bench/ (as 5 já usadas): só leitura, para detectar repetição.
  const legacy = readdirSync(join(BENCH, 'games')).filter((x) => x.endsWith('.pgn')).sort().map((f) => {
    const raws = splitGames(readFileSync(join(BENCH, 'games', f), 'utf8'), 'bench/games', f)
    const r = replay(raws[0])
    if (!r.ok) throw new Error(`partida legada ${f} não reproduzida: ${r.reason}`)
    return { file: f, sha: r.game.movesSha256, fens4: new Set(r.game.fens4), plies: r.game.plies }
  })
  const legacySha = new Map(legacy.map((l) => [l.sha, l.file]))
  const seen = new Map<string, string>()
  const included: Included[] = []
  for (const g of parsed.sort((a, b) => a.id.localeCompare(b.id))) {
    const rej = (reason: string, detail: string) => rejected.push({ source: g.source, sourceFile: g.sourceFile, indexInFile: g.indexInFile, reason, detail, headers: g.headers })
    if (!(CRITERIA.results as readonly string[]).includes(g.headers.Result)) { rej('resultado-indefinido', g.headers.Result); continue }
    if (g.plies < CRITERIA.minPlies) { rej('curta-demais', `${g.plies} meios-lances < ${CRITERIA.minPlies}`); continue }
    if (g.plies > CRITERIA.maxPlies) { rej('longa-demais', `${g.plies} meios-lances > ${CRITERIA.maxPlies}`); continue }
    const lg = legacySha.get(g.movesSha256)
    if (lg) { rej('repetida-do-bench-legado', `mesmos lances que bench/games/${lg}`); continue }
    const dup = seen.get(g.movesSha256)
    if (dup) { rej('repetida-no-conjunto', `mesmos lances que ${dup}`); continue }
    seen.set(g.movesSha256, g.id)
    included.push(g)
  }
  rejected.sort((a, b) => a.source.localeCompare(b.source) || a.sourceFile.localeCompare(b.sourceFile) || a.indexInFile - b.indexInFile)

  const files: Record<string, string> = {}
  for (const f of SOURCES.flatMap((s) => s.files)) {
    files[`pool/pgn/${f.prefix}.pgn`] = included.filter((g) => g.prefix === f.prefix).map(toNormalizedPgn).join('\n')
  }
  files['pool/pool.json'] = `${JSON.stringify({
    criteria: CRITERIA, sourceSha256: sourceHashes,
    games: included.map((g) => ({
      id: g.id, source: g.source, sourceFile: g.sourceFile, indexInFile: g.indexInFile, headers: g.headers, plies: g.plies,
      boardEnd: g.boardEnd, featuredSide: g.featuredSide, malformedHeaderLines: g.malformedLines, movesSha256: g.movesSha256, finalFen: g.finalFen,
    })),
  }, null, 1)}\n`
  files['pool/excluded.json'] = `${JSON.stringify(rejected, null, 1)}\n`

  // ---- auditoria ----
  const year = (g: PoolGame) => /^\d{4}/.exec(g.headers.Date ?? '')?.[0] ?? 'desconhecido'
  const allFens = included.flatMap((g) => g.fens4)
  const legacyFens = new Set(legacy.flatMap((l) => [...l.fens4]))
  const uniq = new Set(allFens)
  const opponents = new Set<string>()
  for (const g of included) {
    const feat = SOURCES.flatMap((s) => s.files).find((f) => f.prefix === g.prefix)!.featured
    for (const n of [g.headers.White, g.headers.Black]) if (n && !n.includes(feat)) opponents.add(n)
  }
  const audit = {
    version: 'etapa4-audit-v1',
    criteria: CRITERIA,
    sources: Object.fromEntries(SOURCES.map((s) => [s.source, { license: s.license, files: s.files.map((f) => f.file) }])),
    sourceSha256: sourceHashes,
    totals: {
      gamesInSources: included.length + rejected.length,
      included: included.length,
      excluded: rejected.length,
      excludedByReason: count(rejected, (r) => r.reason),
      pliesTotal: included.reduce((a, g) => a + g.plies, 0),
      positionsTotalWithStart: allFens.length,
      positionsUnique4Fields: uniq.size,
      positionsSharedWithLegacy5: [...uniq].filter((f) => legacyFens.has(f)).length,
    },
    plies: stats(included.map((g) => g.plies)),
    bySource: count(included, (g) => g.prefix),
    byDecade: count(included, (g) => (year(g) === 'desconhecido' ? year(g) : `${year(g).slice(0, 3)}0s`)),
    byYear: count(included, year),
    results: count(included, (g) => g.headers.Result),
    boardEnd: count(included, (g) => g.boardEnd),
    ecoFamily: count(included, (g) => (g.headers.ECO ? g.headers.ECO[0] : 'sem ECO')),
    firstMove: count(included, (g) => g.san[0]),
    featuredColor: count(included, (g) => `${g.prefix}:${g.featuredSide}`),
    distinctOpponents: opponents.size,
    eloAvailable: count(included, (g) => ([g.headers.WhiteElo, g.headers.BlackElo].some((e) => e && e !== '?') ? 'com Elo' : 'sem Elo')),
    missingHeaders: count(included, (g) => ['Event', 'Site', 'Date', 'ECO'].filter((k) => !g.headers[k] || g.headers[k] === '?').join(',') || 'completo'),
    plyCountTag: {
      present: included.filter((g) => g.plyCountTag !== null).length,
      mismatches: included.filter((g) => g.plyCountTag !== null && g.plyCountTag !== g.plies).map((g) => ({ id: g.id, tag: g.plyCountTag, lidos: g.plies })),
    },
    malformedHeaderGames: included.filter((g) => g.malformedLines.length > 0).map((g) => ({ id: g.id, indexInFile: g.indexInFile, malformedLines: g.malformedLines, white: g.headers.White, black: g.headers.Black, date: g.headers.Date, status: 'incluida' })),
    legacy5: legacy.map((l) => ({ file: l.file, plies: l.plies, movesSha256: l.sha })),
  }
  files['audit/audit.json'] = `${JSON.stringify(audit, null, 1)}\n`
  return { files, included, rejected }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = build()
  const check = process.argv.includes('--check')
  let bad = 0
  for (const [rel, text] of Object.entries(r.files)) {
    const p = join(ROOT, rel)
    if (check) {
      const same = existsSync(p) && readFileSync(p, 'utf8') === text
      if (!same) { console.log(`DIFERE: ${rel}`); bad++ }
    } else {
      mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text)
    }
  }
  console.log(check ? (bad === 0 ? `ok: ${Object.keys(r.files).length} arquivos reproduzidos idênticos` : `${bad} diferença(s)`) : `gravado: ${r.included.length} partidas incluídas, ${r.rejected.length} excluídas`)
  process.exit(bad === 0 ? 0 : 1)
}
