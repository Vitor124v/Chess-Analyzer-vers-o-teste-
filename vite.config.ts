import react from '@vitejs/plugin-react'
import { createReadStream, statSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vitest/config'
import { VERIFIER_FILES, VERIFIER_SRC, buildManifest } from './scripts/verifier-assets.mjs'

// Só no servidor de desenvolvimento: serve /verifier/* direto de node_modules (no site publicado
// os mesmos arquivos vêm de dist/verifier/, copiados por scripts/copy-verifier.mjs).
function verifierDevServer(): Plugin {
  return {
    name: 'verifier-dev-server',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0]
        const m = /\/verifier\/(.+)$/.exec(path)
        if (!m) return next()
        if (m[1] === 'manifest.json') {
          res.setHeader('Content-Type', 'application/json')
          return res.end(JSON.stringify(buildManifest()))
        }
        if (!VERIFIER_FILES.includes(m[1])) return next()
        const file = join(VERIFIER_SRC, m[1])
        res.setHeader('Content-Type', m[1].endsWith('.wasm') ? 'application/wasm' : 'text/javascript')
        res.setHeader('Content-Length', String(statSync(file).size))
        createReadStream(file).pipe(res)
      })
    },
  }
}

// base './' deixa o build funcionar em qualquer pasta e dentro do Capacitor (Android).
export default defineConfig({
  base: './',
  // Todos os arquivos na mesma pasta: facilita enviar o site pelo celular (GitHub Pages).
  build: { assetsDir: '' },
  plugins: [react(), verifierDevServer()],
  test: { include: ['tests/**/*.test.ts'] },
})
