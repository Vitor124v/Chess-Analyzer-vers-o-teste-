// Pós-build: preenche dist/sw.js com a lista de arquivos a guardar para uso offline.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const files = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else files.push(relative(dist, p).split('\\').join('/'))
  }
}
walk(dist)

const list = files.filter((f) => f !== 'sw.js').sort()
const hash = createHash('sha256')
for (const f of list) hash.update(f).update(readFileSync(join(dist, f)))
const version = hash.digest('hex').slice(0, 10)

const urls = ['./', ...list.map((f) => `./${f}`)]
const swPath = join(dist, 'sw.js')
const sw = readFileSync(swPath, 'utf8')
  .replace("'__VERSION__'", JSON.stringify(version))
  .replace("'__PRECACHE__'", JSON.stringify(urls))
writeFileSync(swPath, sw)
console.log(`[gen-sw] ${urls.length} arquivos no cache offline (versão ${version})`)
