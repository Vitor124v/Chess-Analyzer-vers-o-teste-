// Etapa 4.0 — testes dos DADOS e do protocolo (sem motor). Garantem: reprodutibilidade, legalidade, critérios de
// inclusão, divisão pela regra pré-registrada, holdout lacrado e manifesto de hashes.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { splitPgnGames, parsePgn } from '../src/core/pgn/index.ts'
import { build, SOURCES } from '../bench/etapa4/tools/build.ts'
import { CRITERIA, replay, sha256, splitGames } from '../bench/etapa4/tools/pool.ts'
import { computeFiles, SPLIT_SALT } from '../bench/etapa4/tools/split.ts'
import { render } from '../bench/etapa4/tools/report.ts'
import { manifestText } from '../bench/etapa4/tools/manifest.ts'
import { isHoldoutSealed, loadTrain, openHoldout } from '../bench/etapa4/tools/dataset.ts'

const E4 = join(process.cwd(), 'bench/etapa4')
const read = (p: string) => readFileSync(join(E4, p), 'utf8')
const built = build()
const split = JSON.parse(read('split/split.json'))

describe('Etapa 4.0 — dados', () => {
  it('arquivos originais intactos: SHA-256 iguais aos documentados em SOURCES.md', () => {
    const doc = read('SOURCES.md')
    for (const src of SOURCES) {
      for (const f of ['LICENSE', 'README.md', ...src.files.map((x) => x.file)]) {
        const h = sha256(readFileSync(join(E4, 'sources', src.source, f)))
        expect(doc, `${f}`).toContain(h)
      }
    }
  })

  it('reprodutível: refazer a partir de sources/ gera arquivos idênticos aos gravados', () => {
    for (const [rel, text] of Object.entries(built.files)) expect(read(rel), rel).toBe(text)
    for (const [rel, text] of Object.entries(computeFiles())) expect(read(rel), rel).toBe(text)
    expect(read('audit/AUDIT.md')).toBe(render())
  })

  it('manifesto SHA-256 confere com todos os arquivos de bench/etapa4/', () => {
    expect(read('MANIFEST.sha256')).toBe(manifestText())
  })

  it('totais corrigidos: 161 lidas, 159 incluídas, 2 excluídas com motivo', () => {
    expect(built.included.length).toBe(159)
    expect(built.rejected.map((r) => r.reason).sort()).toEqual(['repetida-no-conjunto', 'repetida-no-conjunto'])
  })

  it('critérios de inclusão: tamanho, resultado definido, sem repetidas e sem as 5 partidas legadas', () => {
    const legacy = readdirSync(join(process.cwd(), 'bench/games')).filter((f) => f.endsWith('.pgn')).map((f) => {
      const g = parsePgn(readFileSync(join(process.cwd(), 'bench/games', f), 'utf8'))
      return sha256(g.moves.map((m) => m.uci).join(' '))
    })
    const seen = new Set<string>()
    for (const g of built.included) {
      expect(g.plies).toBeGreaterThanOrEqual(CRITERIA.minPlies)
      expect(g.plies).toBeLessThanOrEqual(CRITERIA.maxPlies)
      expect(CRITERIA.results as readonly string[]).toContain(g.headers.Result)
      expect(seen.has(g.movesSha256), g.id).toBe(false)
      seen.add(g.movesSha256)
      expect(legacy).not.toContain(g.movesSha256)
    }
  })

  it('PGNs normalizados: só lances (sem comentários/variantes), relidos pelo analisador do app com os mesmos lances', () => {
    for (const f of ['pool/pgn/fischer60.pgn', 'pool/pgn/tal.pgn', 'data/train.pgn', 'data/holdout.pgn']) {
      const text = read(f)
      const movetext = text.split('\n').filter((l) => !l.startsWith('[')).join('\n')
      expect(movetext, f).not.toMatch(/[{}();$]/)
      expect(text, f).not.toMatch(/[{}]/)
      for (const raw of splitPgnGames(text)) {
        const g = parsePgn(raw)
        const id = /\[PoolId "([^"]+)"\]/.exec(raw)![1]
        const ref = built.included.find((x) => x.id === id)!
        expect(g.moves.map((m) => m.uci), id).toEqual(ref.uci)
        expect(g.result).toBe(ref.headers.Result)
      }
    }
  })
})

describe('Etapa 4.0 — divisão e lacre do holdout', () => {
  it('regra pré-registrada refeita de forma independente: mesma divisão', () => {
    const byStratum = new Map<string, string[]>()
    for (const g of built.included) byStratum.set(g.prefix, [...(byStratum.get(g.prefix) ?? []), g.id])
    const train: string[] = [], holdout: string[] = []
    for (const ids of byStratum.values()) {
      const ranked = ids.map((id) => ({ id, r: sha256(SPLIT_SALT + id) })).sort((a, b) => (a.r < b.r ? -1 : 1))
      ranked.forEach((x, i) => (i < Math.ceil(ids.length / 2) ? train : holdout).push(x.id))
    }
    expect(split.train.members.map((g: { id: string }) => g.id)).toEqual(train.sort())
    expect(split.holdout.members.map((g: { id: string }) => g.id)).toEqual(holdout.sort())
  })

  it('treino e holdout são disjuntos e juntos formam exatamente o conjunto (80 + 79 = 159)', () => {
    const t = new Set(split.train.members.map((g: { id: string }) => g.id)), h = new Set(split.holdout.members.map((g: { id: string }) => g.id))
    expect(t.size).toBe(80); expect(h.size).toBe(79)
    for (const id of t) expect(h.has(id as string)).toBe(false)
    expect(new Set([...t, ...h])).toEqual(new Set(built.included.map((g) => g.id)))
    const hashes = (s: { members: { movesSha256: string }[] }) => new Set(s.members.map((g) => g.movesSha256))
    for (const x of hashes(split.train)) expect(hashes(split.holdout).has(x)).toBe(false)
  })

  it('compromisso do holdout e hashes dos PGNs batem com os arquivos', () => {
    expect(sha256(read('data/holdout.pgn'))).toBe(split.holdout.pgnSha256)
    expect(sha256(read('data/train.pgn'))).toBe(split.train.pgnSha256)
    const commit = sha256(split.holdout.members.map((g: { id: string; movesSha256: string }) => `${g.id}:${g.movesSha256}`).join('\n'))
    expect(commit).toBe(split.holdoutCommitmentSha256)
  })

  it('holdout LACRADO: sem registro de abertura, openHoldout() falha e loadTrain() só entrega o treino', () => {
    expect(existsSync(join(E4, 'HOLDOUT-OPENED.json'))).toBe(false)
    expect(isHoldoutSealed()).toBe(true)
    expect(() => openHoldout()).toThrow(/lacrado/)
    expect(loadTrain()).toBe(read('data/train.pgn'))
    expect(loadTrain()).not.toContain('PoolId "' + split.holdout.members[0].id + '"')
  })

  it('nenhum código fora da lista permitida referencia data/holdout.pgn', () => {
    const allowed = new Set(['bench/etapa4/tools/dataset.ts', 'bench/etapa4/tools/split.ts', 'bench/etapa4/tools/manifest.ts', 'tests/etapa4-data.test.ts'])
    const hits: string[] = []
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        if (['node_modules', 'dist', '.git', 'audit-2026-11'].includes(n)) continue
        const p = join(dir, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(ts|tsx|mjs|js|json)$/.test(n) && !p.includes('/etapa4/data/') && !p.includes('etapa4/split/') && !p.includes('etapa4/audit/') && !p.includes('etapa4/pool/')) {
          const rel = p.slice(process.cwd().length + 1)
          if (/holdout\.pgn/.test(readFileSync(p, 'utf8')) && !allowed.has(rel)) hits.push(rel)
        }
      }
    }
    for (const d of ['src', 'tests', 'scripts', 'bench']) walk(join(process.cwd(), d))
    expect(hits).toEqual([])
  })

  it('nenhuma ferramenta da Etapa 4.0 usa motor, rede ou relógio (só lê e valida lances)', () => {
    for (const f of readdirSync(join(E4, 'tools'))) {
      const code = readFileSync(join(E4, 'tools', f), 'utf8')
      expect(code, f).not.toMatch(/from '[^']*(engine|worker|verifier)[^']*'|new Worker|fetch\(|Date\.now|new Date|performance\.now/i)
    }
  })
})

describe('Etapa 4.0 — regressão: cabeçalho malformado após partida encerrada', () => {
  const g1 = '[White "A"]\n[Black "B"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0\n\n'
  it('sintético: linha malformada após resultado inicia nova partida e não vira lance da anterior', () => {
    const txt = `${g1}vent "X"]\n[Site "Y"]\n[Result "1/2-1/2"]\n[White "C"]\n[Black "D"]\n\n1. d4 d5 1/2-1/2\n`
    const gs = splitGames(txt, 's', 'f')
    expect(gs).toHaveLength(2)
    expect(gs[0].tags.White).toBe('A'); expect(gs[0].movetext).not.toContain('vent')
    expect(gs[1].malformedLines).toEqual(['vent "X"]']); expect(gs[1].tags.White).toBe('C')
    expect(replay(gs[0]).ok).toBe(true); expect(replay(gs[1]).ok).toBe(true)
  })
  it('real: Tal × Parma (1961-09-23) é registro próprio, 57 lances, PlyCount confere', () => {
    const p = built.included.find((g) => g.headers.White === 'Mikhail Tal' && g.headers.Black === 'Bruno Parma')!
    expect(p).toBeTruthy(); expect(p.plies).toBe(57); expect(p.plyCountTag).toBe(57); expect(p.headers.Date).toBe('1961.09.23')
    expect(p.malformedLines).toEqual([])
    expect(p.san.at(-1)).toBe('Qxf5')
  })
  it('real: Tal × Fischer (1962-05-06) é registro separado, sinalizado (sem Event, linha malformada registrada)', () => {
    const f = built.included.find((g) => g.headers.Date === '1962.05.06' && g.headers.Black === 'Robert James Fischer')!
    expect(f).toBeTruthy(); expect(f.plies).toBe(115); expect(f.headers.Event).toBeUndefined()
    expect(f.malformedLines).toEqual(['vent "Curacao Candidates"]'])
    expect(f.id).not.toBe(built.included.find((g) => g.headers.Black === 'Bruno Parma')!.id)
  })
  it('nenhuma partida da fonte desaparece sem registro (incluídas + excluídas = lidas)', () => {
    expect(built.included.length + built.rejected.length).toBe(161)
  })
})
