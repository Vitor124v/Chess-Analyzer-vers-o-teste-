// Etapa 4.0 — divisão determinística treino/holdout (regra pré-registrada em PROTOCOL.md, seção 4).
// Regra: dentro de cada fonte (estrato), ordenar as partidas por SHA-256("etapa4-split-v1|" + id) crescente;
// a primeira metade (arredondada para cima) vai para o TREINO, o resto para o HOLDOUT. Sem sorteio, sem escolha manual,
// sem "re-rolar" se o equilíbrio parecer ruim (o equilíbrio é só reportado).
// Uso: node --experimental-strip-types bench/etapa4/tools/split.ts [--check]
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from './build.ts'
import { sha256, toNormalizedPgn } from './pool.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const SPLIT_SALT = 'etapa4-split-v1|'

export function computeFiles(): Record<string, string> {
  const { included } = build()
  const strata = new Map<string, typeof included>()
  for (const g of included) strata.set(g.prefix, [...(strata.get(g.prefix) ?? []), g])
  const train: typeof included = [], holdout: typeof included = []
  for (const [, games] of [...strata.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const ranked = games.map((g) => ({ g, rank: sha256(SPLIT_SALT + g.id) })).sort((a, b) => a.rank.localeCompare(b.rank))
    const nTrain = Math.ceil(ranked.length / 2)
    ranked.forEach((x, i) => (i < nTrain ? train : holdout).push(x.g))
  }
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id)
  train.sort(byId); holdout.sort(byId)
  const set = (gs: typeof included) => gs.map((g) => ({ id: g.id, movesSha256: g.movesSha256, plies: g.plies }))
  const fens = (gs: typeof included) => new Set(gs.flatMap((g) => g.fens4))
  const ft = fens(train), fh = fens(holdout)
  const summary = (gs: typeof included) => ({
    games: gs.length, plies: gs.reduce((a, g) => a + g.plies, 0),
    bySource: Object.fromEntries([...new Set(gs.map((g) => g.prefix))].sort().map((p) => [p, gs.filter((g) => g.prefix === p).length])),
    results: Object.fromEntries(['1-0', '0-1', '1/2-1/2'].map((r) => [r, gs.filter((g) => g.headers.Result === r).length])),
    years: { min: gs.map((g) => g.headers.Date?.slice(0, 4) ?? '').filter((y) => /^\d{4}$/.test(y)).sort()[0], max: gs.map((g) => g.headers.Date?.slice(0, 4) ?? '').filter((y) => /^\d{4}$/.test(y)).sort().at(-1) },
    pliesMedian: [...gs.map((g) => g.plies)].sort((a, b) => a - b)[Math.floor(gs.length / 2)],
  })
  const trainPgn = train.map(toNormalizedPgn).join('\n'), holdoutPgn = holdout.map(toNormalizedPgn).join('\n')
  const split = {
    version: 'etapa4-split-v1', status: 'PROPOSTA — aguarda aprovação do usuário para ser fixada', salt: SPLIT_SALT,
    rule: 'por fonte, ordenar por SHA-256(salt+id) crescente; primeira metade (teto) = treino; restante = holdout',
    train: { ...summary(train), pgnSha256: sha256(trainPgn), members: set(train) },
    holdout: { ...summary(holdout), pgnSha256: sha256(holdoutPgn), members: set(holdout) },
    positionOverlap4Fields: { trainUnique: ft.size, holdoutUnique: fh.size, shared: [...ft].filter((f) => fh.has(f)).length },
    holdoutCommitmentSha256: sha256(set(holdout).map((g) => `${g.id}:${g.movesSha256}`).join('\n')),
  }
  return { 'data/train.pgn': trainPgn, 'data/holdout.pgn': holdoutPgn, 'split/split.json': `${JSON.stringify(split, null, 1)}\n` }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const files = computeFiles()
  const check = process.argv.includes('--check')
  let bad = 0
  for (const [rel, text] of Object.entries(files)) {
    const p = join(ROOT, rel)
    if (check) { if (!(existsSync(p) && readFileSync(p, 'utf8') === text)) { console.log(`DIFERE: ${rel}`); bad++ } }
    else { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text) }
  }
  console.log(check ? (bad === 0 ? 'ok: divisão reproduzida idêntica' : `${bad} diferença(s)`) : 'divisão gravada')
  process.exit(bad === 0 ? 0 : 1)
}
