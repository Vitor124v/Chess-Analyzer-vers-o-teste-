// Etapa 3.1 — validação ÚNICA da configuração decidida no treino: P2, Dv=22 (docs/etapa-3.1-decisao.md).
// Nada aqui escolhe ou ajusta configuração: ela é constante e os critérios são os mesmos do treino.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { BENCH_DIR } from './lib/reference.ts'
import { VALIDATION_GAMES } from './measure.ts'
import { runSelection, type SelOpts } from './train-selection.ts'

export const FIXED = { dv: 22, policy: 'P2' } as const
export const VALIDATION_OPTS: SelOpts = {
  filter: (n) => VALIDATION_GAMES.includes(n), dvs: [FIXED.dv], policies: [FIXED.policy],
}
export const ALL_OPTS: SelOpts = { filter: () => true, dvs: [FIXED.dv], policies: [FIXED.policy] }

export async function runValidation() {
  const sha = (f: string) => createHash('sha256').update(readFileSync(`${BENCH_DIR}../docs/${f}`)).digest('hex')
  const perGame = Object.fromEntries(await Promise.all(VALIDATION_GAMES.map(async (g) =>
    [g, (await runSelection({ ...VALIDATION_OPTS, filter: (n) => n === g })).results[0]] as const)))
  return {
    config: FIXED,
    decisionSha256: sha('etapa-3.1-decisao.md'),
    protocolSha256: sha('etapa-3.1-protocolo.md'),
    validation: (await runSelection(VALIDATION_OPTS)).results[0],
    validationPerGame: perGame,
    allFiveGames: (await runSelection(ALL_OPTS)).results[0],
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = `${BENCH_DIR}expected/validation-3.1.json`
  if (existsSync(file) && !process.argv.includes('--force')) {
    console.error('Validação já executada: o resultado é único e não é refeito (use --force só para auditoria).')
    process.exit(1)
  }
  const out = await runValidation()
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n')
  console.log(JSON.stringify(out, null, 1))
}
