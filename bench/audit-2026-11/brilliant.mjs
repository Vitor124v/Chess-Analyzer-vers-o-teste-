import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { GAMES, expand } from './games.mjs'
const require = createRequire('/home/claude/chess-analyzer/')
const { Chess } = require('chess.js')
const F = {}; for (const l of readFileSync(new URL('./iter.jsonl', import.meta.url), 'utf8').split('\n')) { if (!l) continue; const r = JSON.parse(l); if (r.k === 'f') F[r.key] = r.res }
const win = (t, v) => t === 'mate' ? (v > 0 ? 100 : 0) : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * v)) - 1)
const at = (fen, d) => F[fen].iters.filter((i) => i.d <= d).at(-1)
const side = (f) => f.split(' ')[1]
const ww = (f, d) => { const i = at(f, d); if (!i) return side(f) === 'w' ? 0 : 100; const w = win(i.t, i.v); return side(f) === 'w' ? w : 100 - w }
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const mat = (c, col) => c.board().flat().reduce((s, q) => q ? s + (q.color === col ? VAL[q.type] : -VAL[q.type]) : s, 0)
const ap = (c, u) => { try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return true } catch { return false } }
function sacrifice(before, uci, pv, mover) {   // mesma lógica do app (material.ts)
  const c = new Chess(before); const b0 = mat(c, mover); if (!ap(c, uci)) return false
  let best = mat(c, mover), plies = 1; if (c.isCheckmate()) return false
  for (const m of pv.slice(0, 6)) { if (!ap(c, m)) break; plies++; if (c.isCheckmate()) { best = mat(c, mover); break } if (plies % 2 === 1) best = mat(c, mover) }
  return b0 - best >= 3
}
const known = { 'opera:32': 'Qb8+ (Morphy)', 'imortal:35': '18.Bd6 / 17.Nd5 região', 'byrne_fischer:34': '17...Be6!! (Fischer)', 'kasparov_topalov:47': '24.Rxd4!! (Kasparov)', 'kasparov_topalov:49': '25.Re7+', 'evergreen:33': '17.Nf6+', 'evergreen:39': '20.Rxe7+', 'evergreen:41': '21.Qxd7+' }
const famous = [['opera',31,'16.Qb8+ (Morphy)'],['imortal',33,'17.Nd5 (Anderssen)'],['imortal',35,'18.Bd6 (Anderssen)'],['imortal',41,'21.Nxg7+'],['imortal',43,'22.Qf6+'],['evergreen',33,'17.Nf6+'],['evergreen',39,'20.Rxe7+'],['evergreen',41,'21.Qxd7+'],['byrne_fischer',34,'17...Be6!! (Fischer)'],['kasparov_topalov',47,'24.Rxd4!! (Kasparov)'],['kasparov_topalov',49,'25.Re7+'],['kasparov_topalov',51,'26.Qxd4+']]
for (const D of [16, 24]) {
  console.log(`\n== Lances famosos, d${D} ==`)
  let ok = 0
  for (const [g, ply, label] of famous) {
    const m = expand(g)[ply - 1]; const mover = m.color; const mo = (x) => (mover === 'w' ? x : 100 - x)
    const pv = at(m.after, D)?.pv ?? []; const sac = sacrifice(m.before, m.uci, pv, mover)
    const pb = at(m.before, D)?.pv?.[0] === m.uci
    const loss = pb ? 0 : Math.max(0, mo(ww(m.before, D)) - mo(ww(m.after, D))); const wa = mo(ww(m.after, D))
    const brill = sac && loss <= 2 && wa >= 50; if (brill) ok++
    const why = brill ? 'BRILHANTE' : !sac ? 'sacrifício não detectado' : loss > 2 ? `sacrifício, mas perda ${loss.toFixed(1)} pp` : `sacrifício, mas chance após = ${wa.toFixed(0)}% (<50%)`
    console.log(`${label.padEnd(24)} ${m.san.padEnd(6)} lance do motor: ${pb ? 'sim' : 'não'} | ${why}`)
  }
  console.log(`=> ${ok}/${famous.length} marcados Brilhante`)
}
// abertura: lances nos 12 primeiros lances que d24 marca como imprecisão+ (sem livro, o app acusa teoria)
console.log('\n== Possíveis falsos alarmes de abertura (plies ≤ 20 marcados Imprecisão ou pior em d24) ==')
for (const g of Object.keys(GAMES)) for (const m of expand(g)) if (m.ply <= 20) {
  const mo = (x) => (m.color === 'w' ? x : 100 - x); const pb = at(m.before, 24)?.pv?.[0] === m.uci
  const loss = pb ? 0 : Math.max(0, mo(ww(m.before, 24)) - mo(ww(m.after, 24)))
  if (loss > 5) console.log(`${g} ${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '...'} ${m.san} perda ${loss.toFixed(1)} pp`)
}
