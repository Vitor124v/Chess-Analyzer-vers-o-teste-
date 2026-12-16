// Confere o site gerado (dist/) ANTES de publicar: o verificador está completo e íntegro, e o cache offline
// automático NÃO o inclui. Uso: node scripts/check-site.mjs [pasta-dist]
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const MAX_FILE_BYTES = 100 * 1024 * 1024 // abaixo do limite de 100 MiB por arquivo do GitHub
export const MAX_SITE_BYTES = 900 * 1024 * 1024 // abaixo do limite de ~1 GB do site publicado (Pages)

const size = (dir) => readdirSync(dir).reduce((s, n) => {
  const p = join(dir, n)
  return s + (statSync(p).isDirectory() ? size(p) : statSync(p).size)
}, 0)

/** Devolve a lista de problemas (vazia = tudo certo). */
export function checkSite(dist) {
  const problems = []
  const need = (cond, msg) => { if (!cond) problems.push(msg) }
  need(existsSync(join(dist, 'index.html')), 'dist/index.html não existe')
  need(existsSync(join(dist, 'sw.js')), 'dist/sw.js não existe')
  const mPath = join(dist, 'verifier', 'manifest.json')
  if (!existsSync(mPath)) { problems.push('dist/verifier/manifest.json não existe (rode "npm run build:site")'); return problems }
  const manifest = JSON.parse(readFileSync(mPath, 'utf8'))
  need(manifest.format === 1, 'manifesto com formato desconhecido')
  need(manifest.engineId === 'Stockfish 19 WASM', `engineId inesperado: ${manifest.engineId}`)
  for (const name of ['stockfish-19-single.js', 'stockfish-19-single.wasm']) {
    const f = manifest.files?.find((x) => x.name === name)
    const p = join(dist, 'verifier', name)
    if (!f || !existsSync(p)) { problems.push(`${name}: ausente no manifesto ou em dist/verifier/`); continue }
    const bytes = readFileSync(p)
    need(bytes.length === f.size, `${name}: tamanho ${bytes.length} ≠ manifesto ${f.size}`)
    need(createHash('sha256').update(bytes).digest('hex') === f.sha256, `${name}: SHA-256 ≠ manifesto`)
    need(bytes.length < MAX_FILE_BYTES, `${name}: ${bytes.length} B passa do limite de arquivo (${MAX_FILE_BYTES} B)`)
  }
  need(size(dist) < MAX_SITE_BYTES, 'site maior que o limite de publicação')
  // O cache offline automático não pode conter o verificador (ele tem cache próprio, com conferência).
  if (existsSync(join(dist, 'sw.js'))) {
    const sw = readFileSync(join(dist, 'sw.js'), 'utf8')
    need(!/const PRECACHE = '__PRECACHE__'/.test(sw), 'sw.js sem a lista de arquivos preenchida (gen-sw não rodou)')
    const m = /const PRECACHE = (\[.*?\])\n/s.exec(sw)
    need(!!m, 'não achei a lista PRECACHE no sw.js')
    if (m) {
      const list = JSON.parse(m[1])
      need(!list.some((u) => u.includes('verifier')), 'o verificador está no cache offline automático')
      need(list.length === 13, `cache offline automático com ${list.length} arquivos (esperado 13)`)
    }
    need(sw.includes("'/verifier/'"), 'sw.js não ignora /verifier/')
  }
  return problems
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dist = resolve(process.argv[2] ?? 'dist')
  const problems = checkSite(dist)
  if (problems.length) { console.error('FALHOU:\n- ' + problems.join('\n- ')); process.exit(1) }
  console.log(`[check-site] ${dist}: verificador íntegro, fora do cache offline, limites respeitados.`)
}
