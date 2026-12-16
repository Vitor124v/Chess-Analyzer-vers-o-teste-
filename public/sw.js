// Service worker: deixa o app funcionar offline depois da primeira visita.
// A lista __PRECACHE__ e a versão são preenchidas no build por scripts/gen-sw.mjs.
const VERSION = '__VERSION__'
const CACHE = `chess-analyzer-${VERSION}`
const PRECACHE = '__PRECACHE__'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(Array.isArray(PRECACHE) ? PRECACHE : [])).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  // O verificador (~95 MiB, opcional) tem cache próprio, gerido pelo app (download único, com
  // conferência de tamanho e SHA-256). O service worker NUNCA o guarda nem o intercepta.
  if (url.pathname.includes('/verifier/')) return

  // Páginas: tenta a rede (versão nova) e cai para o cache se estiver offline.
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match('./index.html')))
    return
  }
  // Demais arquivos (nomes com hash, motor): cache primeiro.
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return res
        }),
    ),
  )
})
