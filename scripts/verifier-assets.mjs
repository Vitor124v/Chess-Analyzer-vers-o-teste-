// Arquivos do verificador (Stockfish 19 COMPLETO, thread única) e seu manifesto.
// O manifesto é gerado a partir dos arquivos REAIS (tamanho e SHA-256 calculados aqui, nunca digitados).
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const VERIFIER_SRC = join(root, 'node_modules', 'stockfish', 'bin')
export const VERIFIER_FILES = ['stockfish-19-single.js', 'stockfish-19-single.wasm']

export function buildManifest() {
  const pkg = JSON.parse(readFileSync(join(root, 'node_modules', 'stockfish', 'package.json'), 'utf8'))
  return {
    format: 1,
    description: 'Verificador opcional: Stockfish 19 completo, thread única (GPLv3). Baixado do próprio site, uma vez.',
    engineId: 'Stockfish 19 WASM',
    stockfishPackage: pkg.version,
    files: VERIFIER_FILES.map((name) => {
      const path = join(VERIFIER_SRC, name)
      return {
        name,
        size: statSync(path).size,
        sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
      }
    }),
  }
}
