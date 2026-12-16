// Pós-build do SITE (não do APK): copia o verificador para dist/verifier/ DEPOIS de gen-sw,
// então ele não entra no cache offline automático (o precache continua com os mesmos arquivos).
// Uso: node scripts/copy-verifier.mjs [pasta-dist]
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { VERIFIER_FILES, VERIFIER_SRC, buildManifest } from './verifier-assets.mjs'

const dist = resolve(process.argv[2] ?? 'dist')
if (!existsSync(dist)) throw new Error(`Pasta ${dist} não existe: rode "npm run build" antes.`)
if (!existsSync(VERIFIER_SRC)) throw new Error('Pacote "stockfish" não encontrado em node_modules (npm ci).')
const out = join(dist, 'verifier')
mkdirSync(out, { recursive: true })
for (const f of VERIFIER_FILES) copyFileSync(join(VERIFIER_SRC, f), join(out, f))
const manifest = buildManifest()
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(`[copy-verifier] ${manifest.files.map((f) => `${f.name} ${f.size} B`).join(', ')} -> ${out}`)
