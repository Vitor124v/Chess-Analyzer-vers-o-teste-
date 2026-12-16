// Acesso aos dados da Etapa 4. O HOLDOUT está LACRADO: só pode ser lido depois que existir o registro de abertura
// bench/etapa4/HOLDOUT-OPENED.json (criado somente com autorização expressa do usuário, depois de a calibração ter sido
// congelada e registrada com hash — ver PROTOCOL.md, seção 8). Qualquer script de calibração deve usar loadTrain().
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const HOLDOUT_RECORD = join(ROOT, 'HOLDOUT-OPENED.json')

export function loadTrain(): string {
  return readFileSync(join(ROOT, 'data/train.pgn'), 'utf8')
}

export function isHoldoutSealed(): boolean {
  return !existsSync(HOLDOUT_RECORD)
}

export function openHoldout(): string {
  if (isHoldoutSealed()) throw new Error('Holdout lacrado: falta bench/etapa4/HOLDOUT-OPENED.json (exige autorização expressa do usuário).')
  const rec = JSON.parse(readFileSync(HOLDOUT_RECORD, 'utf8')) as Record<string, unknown>
  for (const k of ['authorizedBy', 'authorizationDate', 'calibrationFrozenSha256', 'protocolSha256']) {
    if (typeof rec[k] !== 'string' || rec[k] === '') throw new Error(`Registro de abertura incompleto: falta "${k}".`)
  }
  return readFileSync(join(ROOT, 'data/holdout.pgn'), 'utf8')
}
