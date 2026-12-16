// Gera os ícones PNG do app (public/icon-*.png) a partir de um SVG simples, usando o Chrome.
import { writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const svg = (size, pad) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="#2f7d4f"/>
  <g transform="translate(${pad} ${pad}) scale(${(100 - 2 * pad) / 100})">
    <rect x="0" y="0" width="50" height="50" fill="#f0e6d2"/><rect x="50" y="50" width="50" height="50" fill="#f0e6d2"/>
    <rect x="50" y="0" width="50" height="50" fill="#b8a07a"/><rect x="0" y="50" width="50" height="50" fill="#b8a07a"/>
    <text x="50" y="76" font-size="86" text-anchor="middle" fill="#1b1b1b" font-family="'Segoe UI Symbol','DejaVu Sans','Noto Sans Symbols2',sans-serif">♞</text>
  </g></svg>`

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true })
try {
  const page = await browser.newPage()
  for (const [name, size, pad] of [['icon-192.png', 192, 0], ['icon-512.png', 512, 0], ['icon-maskable-512.png', 512, 12]]) {
    await page.setViewport({ width: size, height: size })
    await page.setContent(`<body style="margin:0">${svg(size, pad)}</body>`)
    writeFileSync(`public/${name}`, await page.screenshot({ type: 'png' }))
  }
} finally { await browser.close() }
console.log('ícones gerados')
