// Etapa 4.0 — manifesto SHA-256 de tudo em bench/etapa4/ (exceto o próprio MANIFEST.sha256).
// Uso: node --experimental-strip-types bench/etapa4/tools/manifest.ts [--check]
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sha256 } from './pool.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const walk = (d: string): string[] => readdirSync(d).sort().flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]))

export function manifestText(): string {
  return `${walk(ROOT).map((p) => relative(ROOT, p)).filter((r) => r !== 'MANIFEST.sha256')
    .map((r) => `${sha256(readFileSync(join(ROOT, r)))}  ${r}`).join('\n')}\n`
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const p = join(ROOT, 'MANIFEST.sha256'), text = manifestText()
  if (process.argv.includes('--check')) {
    const same = existsSync(p) && readFileSync(p, 'utf8') === text
    console.log(same ? 'ok: manifesto confere' : 'DIFERE: MANIFEST.sha256'); process.exit(same ? 0 : 1)
  }
  writeFileSync(p, text); console.log(`manifesto gravado: ${text.trim().split('\n').length} arquivos`)
}
