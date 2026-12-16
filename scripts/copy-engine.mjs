// Copia o Stockfish (lite, single-thread) de node_modules para public/,
// de onde o Web Worker o carrega. Roda em postinstall, predev e prebuild.
// Licença do motor: GPLv3 (o Copying.txt é copiado junto).
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = join(root, 'node_modules', 'stockfish', 'bin')
const outDir = join(root, 'public')

// Os nomes originais são mantidos: o .js procura o .wasm pelo nome ao lado dele.
const files = [
  ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.js'],
  ['stockfish-19-lite-single.wasm', 'stockfish-19-lite-single.wasm'],
]

if (!existsSync(srcDir)) {
  console.warn('[copy-engine] pacote "stockfish" não encontrado; pulando.')
  process.exit(0)
}

mkdirSync(outDir, { recursive: true })
for (const [from, to] of files) {
  copyFileSync(join(srcDir, from), join(outDir, to))
}
copyFileSync(
  join(root, 'node_modules', 'stockfish', 'Copying.txt'),
  join(outDir, 'COPYING-stockfish-GPLv3.txt'),
)
console.log('[copy-engine] motor copiado para public/')
