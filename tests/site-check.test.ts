import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo .mjs de script, sem declarações
import { checkSite } from '../scripts/check-site.mjs'

function fixture(o: { precache?: string[]; swIgnores?: boolean; tamper?: boolean; noManifest?: boolean } = {}) {
  const dist = mkdtempSync(join(tmpdir(), 'site-'))
  mkdirSync(join(dist, 'verifier'))
  writeFileSync(join(dist, 'index.html'), '<html></html>')
  const list = o.precache ?? Array.from({ length: 13 }, (_, i) => `./f${i}`)
  writeFileSync(join(dist, 'sw.js'), `const PRECACHE = ${JSON.stringify(list)}\n${o.swIgnores === false ? '' : "if (u.includes('/verifier/')) return"}`.replace("'/verifier/'", "'/verifier/'"))
  const js = Buffer.from('js'), wasm = Buffer.from('wasm-bytes')
  writeFileSync(join(dist, 'verifier', 'stockfish-19-single.js'), js)
  writeFileSync(join(dist, 'verifier', 'stockfish-19-single.wasm'), o.tamper ? Buffer.from('wasm-byteX') : wasm)
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
  if (!o.noManifest) {
    writeFileSync(join(dist, 'verifier', 'manifest.json'), JSON.stringify({
      format: 1, engineId: 'Stockfish 19 WASM',
      files: [{ name: 'stockfish-19-single.js', size: js.length, sha256: sha(js) }, { name: 'stockfish-19-single.wasm', size: wasm.length, sha256: sha(wasm) }],
    }))
  }
  return dist
}

describe('scripts/check-site.mjs (confere o site antes de publicar)', () => {
  it('site correto: sem problemas', () => { expect(checkSite(fixture())).toEqual([]) })
  it('arquivo adulterado (mesmo tamanho): SHA-256 não confere', () => {
    expect(checkSite(fixture({ tamper: true })).join()).toMatch(/SHA-256/)
  })
  it('verificador no cache offline automático ou contagem diferente de 13: reprovado', () => {
    expect(checkSite(fixture({ precache: [...Array(12).fill('./a'), './verifier/stockfish-19-single.wasm'] })).join()).toMatch(/cache offline/)
    expect(checkSite(fixture({ precache: ['./a'] })).join()).toMatch(/esperado 13/)
  })
  it('sw.js que não ignora /verifier/ ou manifesto ausente: reprovado', () => {
    expect(checkSite(fixture({ swIgnores: false })).join()).toMatch(/ignora/)
    expect(checkSite(fixture({ noManifest: true })).join()).toMatch(/manifest/)
  })
})
