// Reconhecimento de padrões. Cada detector olha UMA variante (a jogada ou a melhor do motor) e só devolve o que pôde
// confirmar: por lances legais simulados (chess.js) sobre a variante do Stockfish, ou por geometria exata do tabuleiro.
import { Chess, type Square } from 'chess.js'
import type { Color, Finding, LineSim, PieceSymbol } from './types.ts'
import { VALUE, dirsOf, isSlider, other, pieces, rayHits, settledGain, simulate, uciParts } from './chessUtil.ts'

export interface LineView {
  name: 'played' | 'best'
  /** Posição antes do 1º lance da variante. */
  startFen: string
  mover: Color
  sim: LineSim
  /** Posição depois do 1º lance. */
  afterFirst: Chess
  before: Chess
}

export function makeView(name: 'played' | 'best', startFen: string, uci: readonly string[]): LineView | null {
  if (uci.length === 0) return null
  const sim = simulate(startFen, uci, 8)
  if (sim.uci.length === 0) return null
  const before = new Chess(startFen)
  const mover = before.turn()
  const afterFirst = new Chess(startFen)
  const f = uciParts(sim.uci[0])
  afterFirst.move({ from: f.from, to: f.to, promotion: f.promotion })
  return { name, startFen, mover, sim, afterFirst, before }
}

type D = (v: LineView) => Finding[]

/** Capturas feitas na variante: quem capturou, o quê, onde. */
export function captures(v: LineView) {
  const c = new Chess(v.startFen)
  const out: { i: number; by: 'mover' | 'opponent'; piece: PieceSymbol; attacker: PieceSymbol; square: Square; san: string }[] = []
  v.sim.uci.forEach((u, i) => {
    const { from, to, promotion } = uciParts(u)
    const victim = c.get(to)
    const att = c.get(from)
    const ep = !victim && att?.type === 'p' && from[0] !== to[0]
    const m = c.move({ from, to, promotion })
    if (victim || ep) out.push({ i, by: i % 2 === 0 ? 'mover' : 'opponent', piece: victim?.type ?? 'p', attacker: att?.type ?? 'p', square: to, san: m.san })
  })
  return out
}

export const mateD: D = (v) => {
  if (v.sim.ended !== 'mate') return []
  const byMover = v.sim.uci.length % 2 === 1
  return [{ id: 'mate', evidence: 'verified', facts: { line: v.name, by: byMover ? 'mover' : 'opponent', moves: Math.ceil(v.sim.uci.length / 2) } }]
}

export const materialD: D = (v) => {
  const { gain, plies } = settledGain(v.sim, v.startFen)
  if (Math.abs(gain) < 2 || plies === 0) return []
  const first = captures(v)
  return [{
    id: gain > 0 ? 'material-gain' : 'material-loss',
    evidence: 'verified',
    facts: { line: v.name, amount: Math.abs(gain), plies, captured: first.slice(0, plies).map((x) => `${x.by}:${x.piece}:${x.square}:${x.san}`) },
  }]
}

/** Peça do jogador que mexeu ficou à mercê e o adversário (na variante do motor) a capturou. */
export const hangingD: D = (v) => {
  if (v.name !== 'played' || v.sim.uci.length < 2) return []
  const cap = captures(v).find((x) => x.i === 1 && x.by === 'opponent')
  if (!cap || cap.piece === 'p') return []
  // só conta como peça à mercê se, depois da resposta, o jogador está pelo menos 2 pontos pior do que antes do lance (troca igual não conta)
  if (v.sim.materialAfter[1] - v.sim.material0 > -2) return []
  const c = v.afterFirst
  const defenders = c.attackers(cap.square, v.mover).length
  const attackers = c.attackers(cap.square, other(v.mover))
  const minAtt = Math.min(...attackers.map((s) => VALUE[c.get(s)!.type]))
  if (defenders > 0 && minAtt >= VALUE[cap.piece]) return []
  return [{ id: 'hanging', evidence: 'verified', facts: { piece: cap.piece, square: cap.square, defended: defenders > 0, reply: cap.san, attacker: cap.attacker }, squares: [cap.square] }]
}

export const forkD: D = (v) => {
  const m = uciParts(v.sim.uci[0])
  const c = v.afterFirst
  const me = c.get(m.to)
  if (!me || me.type === 'k') return []
  const targets: { square: Square; type: PieceSymbol }[] = []
  for (const p of pieces(c, other(v.mover))) {
    if (!c.attackers(p.square, v.mover).includes(m.to)) continue
    const hanging = c.attackers(p.square, p.color).length === 0
    if (p.type === 'k' || VALUE[p.type] > VALUE[me.type] || hanging) targets.push({ square: p.square, type: p.type })
  }
  if (targets.length < 2) return []
  const { gain } = settledGain(v.sim, v.startFen)
  if (gain < 2 && v.sim.ended !== 'mate') return []
  return [{ id: 'fork', evidence: 'verified', facts: { line: v.name, forker: me.type, from: m.to, targets: targets.map((t) => `${t.type}:${t.square}`), gain }, squares: [m.to, ...targets.map((t) => t.square)] }]
}

type Pin = { slider: Square; x: Square; y: Square; kind: 'pin' | 'skewer'; xt: PieceSymbol; yt: PieceSymbol; absolute: boolean }
function linePins(c: Chess, by: Color): Pin[] {
  const out: Pin[] = []
  for (const s of pieces(c, by)) {
    if (!isSlider(s.type)) continue
    for (const d of dirsOf(s.type)) {
      const [x, y] = rayHits(c, s.square, d)
      if (!x || !y || x.color === by || y.color === by) continue
      if (y.type === 'k' || VALUE[y.type] > VALUE[x.type]) {
        // peão só conta se cravado ao rei; cravada relativa só diante de torre ou dama
        if (x.type !== 'k' && (y.type === 'k' || (x.type !== 'p' && VALUE[y.type] >= 5))) out.push({ slider: s.square, x: x.square, y: y.square, kind: 'pin', xt: x.type, yt: y.type, absolute: y.type === 'k' })
      } else if ((x.type === 'k' || VALUE[x.type] > VALUE[y.type]) && VALUE[y.type] >= 3) {
        out.push({ slider: s.square, x: x.square, y: y.square, kind: 'skewer', xt: x.type, yt: y.type, absolute: x.type === 'k' })
      }
    }
  }
  return out
}
const pinKey = (p: Pin) => `${p.kind}${p.slider}${p.x}${p.y}`

/** Cravada/espeto criados pelo lance (existem depois e não existiam antes). */
export const pinD: D = (v) => {
  // se a peça que cravou é capturada na resposta, a cravada não vale nada
  const reply = v.sim.uci[1] ? uciParts(v.sim.uci[1]) : null
  const had = new Set(linePins(v.before, v.mover).map(pinKey))
  return linePins(v.afterFirst, v.mover)
    .filter((p) => !had.has(pinKey(p)) && !(reply && reply.to === p.slider))
    .map<Finding>((p) => ({ id: p.kind, evidence: 'verified', facts: { line: v.name, slider: p.slider, pinned: p.xt, behind: p.yt, absolute: p.absolute, x: p.x, y: p.y }, squares: [p.slider, p.x, p.y], arrow: { from: p.slider, to: p.x } }))
}

/** Ataque descoberto: o lance libera a linha de uma peça de longo alcance sobre uma peça adversária. */
export const discoveredD: D = (v) => {
  const m = uciParts(v.sim.uci[0])
  const out: Finding[] = []
  for (const s of pieces(v.afterFirst, v.mover)) {
    if (!isSlider(s.type) || s.square === m.to) continue
    for (const d of dirsOf(s.type)) {
      const [x] = rayHits(v.afterFirst, s.square, d)
      if (!x || x.color === v.mover) continue
      const [bx] = rayHits(v.before, s.square, d)
      if (!bx || bx.square !== m.from) continue
      if (x.type === 'k' || VALUE[x.type] >= 3) out.push({ id: 'discovered', evidence: 'verified', facts: { line: v.name, slider: s.type, from: s.square, target: x.type, at: x.square, check: x.type === 'k' }, squares: [s.square, x.square], arrow: { from: s.square, to: x.square } })
    }
  }
  return out
}

export const checkD: D = (v) => (v.afterFirst.inCheck() && v.sim.ended !== 'mate' ? [{ id: 'check', evidence: 'verified', facts: { line: v.name } }] : [])

/** Sacrifício: material do jogador cai ≥ 2 nos primeiros lances da variante do motor. */
export const sacrificeD: D = (v) => {
  const early = v.sim.materialAfter.slice(0, 3)
  const dip = v.sim.material0 - Math.min(...early, v.sim.material0)
  if (dip < 2) return []
  const { gain } = settledGain(v.sim, v.startFen)
  return [{ id: 'sacrifice', evidence: 'verified', facts: { line: v.name, dip, recovers: gain >= 0 || v.sim.ended === 'mate', mate: v.sim.ended === 'mate' } }]
}

/** Ameaça aparente: peça valiosa atacada mas defendida, e o motor não a captura. */
export const apparentD: D = (v) => {
  if (v.name !== 'played' || v.sim.uci.length < 2) return []
  const c = v.afterFirst
  const reply = uciParts(v.sim.uci[1])
  const out: Finding[] = []
  for (const p of pieces(c, v.mover)) {
    if (p.type === 'p' || p.type === 'k') continue
    const att = c.attackers(p.square, other(v.mover))
    if (att.length === 0 || reply.to === p.square) continue
    if (p.square !== uciParts(v.sim.uci[0]).to && VALUE[p.type] < 5) continue
    const def = c.attackers(p.square, v.mover)
    const minAtt = Math.min(...att.map((s) => VALUE[c.get(s)!.type]))
    if (def.length > 0 && minAtt >= VALUE[p.type]) out.push({ id: 'apparent-threat', evidence: 'verified', facts: { piece: p.type, square: p.square, defenders: def.length }, squares: [p.square] })
  }
  return out.slice(0, 1)
}

export const TACTICS: D[] = [mateD, materialD, hangingD, forkD, pinD, discoveredD, checkD, sacrificeD, apparentD]
export const runTactics = (v: LineView | null): Finding[] => (v ? TACTICS.flatMap((d) => d(v)) : [])
