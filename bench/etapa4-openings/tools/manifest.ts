// Etapa 4.2-A — manifesto SHA-256 (formato sha256sum, ordenado, LF, SEM a própria linha) de bench/etapa4-openings/
// (exceto MANIFEST.sha256) e dos dois arquivos gerados em src/core/openings/data/. Caminhos relativos à raiz do projeto.
// Uso: node --experimental-strip-types bench/etapa4-openings/tools/manifest.ts [--check]
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DATA_DIR, OPENINGS_DIR, sha256 } from './build.ts'

export const PROJECT = join(OPENINGS_DIR, '..', '..')
export const MANIFEST_PATH = join(OPENINGS_DIR, 'MANIFEST.sha256')
const walk = (d: string): string[] => readdirSync(d).sort().flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]))

export function manifestPaths(): string[] {
  return [...walk(OPENINGS_DIR), join(DATA_DIR, 'openings.json'), join(DATA_DIR, 'openings.meta.json')]
    .map((p) => relative(PROJECT, p).split(sep).join('/'))
    .filter((r) => r !== 'bench/etapa4-openings/MANIFEST.sha256').sort()
}

export function manifestText(): string {
  return `${manifestPaths().map((r) => `${sha256(readFileSync(join(PROJECT, r)))}  ${r}`).join('\n')}\n`
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = manifestText()
  if (process.argv.includes('--check')) {
    const same = existsSync(MANIFEST_PATH) && readFileSync(MANIFEST_PATH, 'utf8') === text
    console.log(same ? 'ok: manifesto confere' : 'DIFERE: MANIFEST.sha256'); process.exit(same ? 0 : 1)
  }
  writeFileSync(MANIFEST_PATH, text); console.log(`manifesto gravado: ${text.trim().split('\n').length} arquivos`)
}
