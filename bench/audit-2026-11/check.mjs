import { GAMES, expand } from './games.mjs'
let total = 0
for (const g of Object.keys(GAMES)) { try { const m = expand(g); total += m.length; console.log(g, 'OK', m.length, 'lances') } catch (e) { console.log(g, 'ERRO', e.message.slice(0, 120)) } }
console.log('total de lances', total)
