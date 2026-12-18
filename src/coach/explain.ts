// Motor de explicações: monta o texto a partir dos Findings (fatos verificados). Nenhuma frase é escolhida só pela classe do lance;
// quando nada específico é confirmado, o texto é neutro e diz isso.
import { Chess } from 'chess.js'
import type { Explanation, Finding, MoveContext, PieceSymbol } from './types.ts'
import { a, agree, cap1, de, other, sideDe, sideName, the, uciParts } from './chessUtil.ts'
import { makeView, runTactics, type LineView } from './patterns.ts'
import { strategicFindings } from './strategy.ts'

const f1 = (n: number) => n.toFixed(1).replace('.', ',')
const pl = (n: number, one: string, many: string) => (n === 1 ? one : many)
type Facts = Record<string, string | number | boolean | string[]>
const of = (fs: Finding[], id: Finding['id'], line?: string) => fs.filter((x) => x.id === id && (!line || x.facts.line === line))
const T = (x: unknown) => x as PieceSymbol

/** "12. Bxf6 gxf6 13. Qd2" a partir de uma posição. */
export function lineText(fen: string, sans: readonly string[]): string {
  const c = new Chess(fen)
  let n = Number(fen.split(' ')[5] ?? '1')
  let white = c.turn() === 'w'
  const out: string[] = []
  sans.forEach((s, i) => {
    out.push(white ? `${n}. ${s}` : i === 0 ? `${n}... ${s}` : s)
    if (!white) n++
    white = !white
  })
  return out.join(' ')
}

function capText(xs: string[]): string {
  const shown = xs.slice(0, 4).map((x) => {
    const [by, piece, square, san] = x.split(':')
    return `${by === 'mover' ? 'captura' : 'o adversário captura'} ${the(T(piece))} em ${square} (${san})`
  })
  const rest = xs.length - shown.length
  return shown.join('; ') + (rest > 0 ? `; e mais ${rest} captura${rest > 1 ? 's' : ''}` : '')
}

export function explain(ctx: MoveContext): Explanation {
  const played: LineView | null = makeView('played', ctx.before.fen(), ctx.playedLine.uci)
  const best: LineView | null = !ctx.playedBest && ctx.bestUci ? makeView('best', ctx.before.fen(), ctx.bestLine?.uci ?? [ctx.bestUci]) : null
  const pf = [...runTactics(played), ...strategicFindings(ctx)]
  const bf = runTactics(best)
  const all = [...pf, ...bf]
  const negative = ['inaccuracy', 'mistake', 'blunder'].includes(ctx.classification)
  const positive = ['brilliant', 'best', 'excellent'].includes(ctx.classification)
  const me = sideName(ctx.mover)
  const m = uciParts(ctx.playedUci)
  const moved = ctx.before.get(m.from)
  const victim = ctx.before.get(m.to)
  const sections: Explanation['sections'] = []
  const push = (key: Explanation['sections'][number]['key'], title: string, text: string) => { if (text) sections.push({ key, title, text }) }
  let neutral = false

  const hang = negative ? of(pf, 'hanging')[0] : undefined
  const mates = of(pf, 'mate', 'played')
  const mateAgainst = mates.find((x) => x.facts.by === 'opponent')
  const mateFor = mates.find((x) => x.facts.by === 'mover')
  const lossP = of(pf, 'material-loss', 'played')[0]
  const gainP = of(pf, 'material-gain', 'played')[0]
  const bestMate = of(bf, 'mate', 'best').find((x) => x.facts.by === 'mover')
  const bestGain = of(bf, 'material-gain', 'best')[0]
  const n = (x: Finding | undefined, k: string) => Number(x ? (x.facts as Facts)[k] : NaN)
  const pts = (k: number) => `${k} ponto${k > 1 ? 's' : ''}`

  // ---- Por quê
  const why: string[] = []
  if (ctx.bookMove) {
    why.push(`${ctx.playedSan} faz parte da teoria desta abertura; não há o que corrigir aqui.`)
  } else if (negative) {
    if (hang) why.push(`Depois de ${ctx.playedSan}, o adversário captura ${the(T(hang.facts.piece))} em ${hang.facts.square} com ${hang.facts.reply}${hang.facts.defended ? ' e vence a troca' : ', e a peça estava sem defesa'}.`)
    if (mateAgainst) why.push(`Na linha do motor, ${sideName(other(ctx.mover))} dão xeque-mate em ${n(mateAgainst, 'moves')} lance${n(mateAgainst, 'moves') > 1 ? 's' : ''}.`)
    if (!hang && lossP) why.push(`A sequência do motor custa ${pts(n(lossP, 'amount'))} de material ${sideDe(ctx.mover)}: ${capText(lossP.facts.captured as string[])}.`)
    if (!why.length && bestMate) why.push(`Havia xeque-mate em ${n(bestMate, 'moves')} com ${ctx.bestSan}, e ${ctx.playedSan} deixou isso passar.`)
    if (!why.length && bestGain) why.push(`Com ${ctx.bestSan}, o motor mostra ganho de ${pts(n(bestGain, 'amount'))} de material; ${ctx.playedSan} não tem isso.`)
    if (!why.length) {
      neutral = true
      why.push(`${ctx.playedSan} reduziu a chance de vitória ${sideDe(ctx.mover)} de ${Math.round(ctx.moverWinBefore)}% para ${Math.round(ctx.moverWinAfter)}% (−${f1(ctx.winPctLoss)} p.p.). Não consegui confirmar um padrão tático específico por trás da perda; a diferença vem da avaliação do motor.`)
    }
  } else if (positive) {
    if (mateFor) why.push(`Leva a xeque-mate em ${n(mateFor, 'moves')} lance${n(mateFor, 'moves') > 1 ? 's' : ''} na linha do motor.`)
    else if (gainP) why.push(`Na linha do motor, ${me} ganham ${pts(n(gainP, 'amount'))} de material: ${capText(gainP.facts.captured as string[])}.`)
    else if (ctx.classification === 'excellent') why.push(`${ctx.playedSan} fica muito perto do melhor lance do motor${ctx.bestSan ? ` (${ctx.bestSan})` : ''}.`)
    else why.push(`${ctx.playedSan} é o lance que o Stockfish prefere aqui.`)
    const d = ctx.moverWinAfter - ctx.moverWinBefore
    if (!mateFor && !gainP) {
      if (d >= 3) why.push(`A posição ${sideDe(ctx.mover)} melhora: de ${Math.round(ctx.moverWinBefore)}% para ${Math.round(ctx.moverWinAfter)}% de chance de vitória.`)
      else if (d <= -3) why.push(`Mesmo sendo o melhor, a posição ${sideDe(ctx.mover)} já estava difícil e cai um pouco (${Math.round(ctx.moverWinBefore)}% → ${Math.round(ctx.moverWinAfter)}%).`)
      else why.push(`Mantém a avaliação estável (${Math.round(ctx.moverWinAfter)}%).`)
    }
    if (ctx.classification === 'brilliant') why.push('O lance entrega material e o motor confirma que a avaliação se mantém.')
  } else {
    why.push(`${ctx.playedSan} é um lance razoável${ctx.bestSan ? `; o motor preferia ${ctx.bestSan}` : ''}. Perda: ${f1(ctx.winPctLoss)} p.p.`)
  }
  push('why', 'Por que', why.join(' '))

  // ---- Ideia do lance (táticas primeiro, depois o resto; no máximo 3 frases)
  const ideas: string[] = []
  const first = (id: Finding['id']) => of(pf, id)[0]
  const castles = first('castles')
  const dev = first('develops')
  const ctr = first('center')
  const openF = first('open-file')
  for (const x of of(pf, 'fork', 'played')) ideas.push(`Garfo: ${the(T(x.facts.forker))} em ${x.facts.from} ataca ${(x.facts.targets as string[]).map((t) => { const [p, s] = t.split(':'); return `${the(T(p))} em ${s}` }).join(' e ')}.`)
  for (const x of of(pf, 'discovered', 'played')) ideas.push(`Ataque descoberto: ${the(T(x.facts.slider))} em ${x.facts.from} passa a atacar ${x.facts.check ? 'o rei' : `${the(T(x.facts.target))} em ${x.facts.at}`}.`)
  for (const x of of(pf, 'pin', 'played')) {
    const pinned = T(x.facts.pinned)
    const tied = isFemPiece(pinned) ? 'presa' : 'preso'
    ideas.push(`Cravada: ${the(pinned)} em ${x.facts.x} fica ${tied}${x.facts.absolute ? ' ao rei (não pode sair sem expô-lo)' : ` diante ${de(T(x.facts.behind))} em ${x.facts.y}`}.`)
  }
  for (const x of of(pf, 'skewer', 'played')) ideas.push(`Espeto: se ${the(T(x.facts.pinned))} em ${x.facts.x} sair, ${the(T(x.facts.behind))} em ${x.facts.y} fica exposto.`)
  if (of(pf, 'check', 'played').length && !mateFor) ideas.push('Dá xeque, forçando a resposta do adversário.')
  const sac = of(pf, 'sacrifice', 'played')[0]
  if (sac && negative) ideas.push(`Entrega material (até ${n(sac, 'dip')} pontos) e a linha do motor não mostra compensação suficiente.`)
  else if (sac) ideas.push(`Sacrifício: ${me} aceitam ficar até ${n(sac, 'dip')} pontos abaixo em material${sac.facts.recovers ? ', e a linha do motor recupera o material ou chega ao mate' : ''}.`)
  if (castles) ideas.push(`Roque ${castles.facts.side}: coloca o rei em segurança e conecta as torres.`)
  if (dev) ideas.push(`Desenvolve ${the(T(dev.facts.piece))} para ${dev.facts.to}${n(dev, 'undeveloped') > 0 ? `; ainda ${pl(n(dev, 'undeveloped'), 'resta', 'restam')} ${n(dev, 'undeveloped')} peça${n(dev, 'undeveloped') > 1 ? 's' : ''} menor${n(dev, 'undeveloped') > 1 ? 'es' : ''} por desenvolver` : ''}.`)
  if (ctr) ideas.push(`Ocupa o centro com o peão em ${ctr.facts.square}.`)
  if (openF) ideas.push(`${cap1(a(T(openF.facts.piece)))} vai para a coluna ${openF.facts.file}, que está ${openF.facts.state === 'open' ? 'aberta' : 'semiaberta'}.`)
  for (const x of of(pf, 'pawn-structure')) {
    const sqs = x.facts.squares as string[]
    const one = sqs.length === 1
    const adj = x.facts.kind === 'passed' ? 'passado' : x.facts.kind === 'isolated' ? 'isolado' : 'dobrado'
    const noun = `${one ? 'peão' : 'peões'} ${adj}${one ? '' : 's'}`
    ideas.push(x.facts.owner === 'mover' ? `Cria ${noun} em ${sqs.join(', ')}${adj === 'passado' ? ' (sem peões adversários à frente nem nas colunas vizinhas)' : ' (estrutura mais frágil)'}.` : `Deixa o adversário com ${noun} em ${sqs.join(', ')}${adj === 'passado' ? '' : ' (estrutura mais frágil para ele)'}.`)
  }
  if (!ideas.length && moved) ideas.push(`${cap1(victim ? `${the(moved.type)} captura ${the(victim.type)} em ${m.to}` : `${the(moved.type)} vai de ${m.from} para ${m.to}`)}.`)
  push('idea', 'Ideia do lance', ideas.slice(0, 3).join(' '))

  // ---- Consequências
  const cons: string[] = []
  if (ctx.playedLine.san.length > 1 && !ctx.bookMove) {
    const upto = Math.min(8, Math.max(4, n(lossP ?? gainP, 'plies') || 0))
    const mat = lossP ? `; saldo de material: −${n(lossP, 'amount')}` : gainP ? `; saldo de material: +${n(gainP, 'amount')}` : ''
    cons.push(`Linha do motor depois de ${ctx.playedSan}: ${lineText(ctx.before.fen(), ctx.playedLine.san.slice(0, upto))}${mat}.`)
  }
  if (ctx.moverWinAfter !== ctx.moverWinBefore && !ctx.bookMove) cons.push(`Chance de vitória ${sideDe(ctx.mover)}: ${Math.round(ctx.moverWinBefore)}% → ${Math.round(ctx.moverWinAfter)}%.`)
  push('consequence', 'Consequências', cons.join(' '))

  // ---- Ameaças
  const th: string[] = []
  for (const x of of(pf, 'apparent-threat')) th.push(`Ameaça aparente: ${the(T(x.facts.piece))} em ${x.facts.square} está ${agree(T(x.facts.piece), 'atacado')}, mas tem ${x.facts.defenders} defensor${n(x, 'defenders') > 1 ? 'es' : ''} e o motor não ${isFemPiece(x.facts.piece) ? 'a' : 'o'} captura.`)
  if (hang) th.push(`Ameaça real: ${the(T(hang.facts.piece))} em ${hang.facts.square} podia ser capturado por ${a(T(hang.facts.attacker))}, o que rende material ao adversário.`.replace('capturado', isFemPiece(hang.facts.piece) ? 'capturada' : 'capturado'))
  if (mateAgainst) th.push('Ameaça real: xeque-mate do adversário na linha do motor.')
  push('threats', 'Ameaças', th.join(' '))

  // ---- Oportunidade perdida e melhor alternativa
  if (!ctx.playedBest && ctx.bestSan && !ctx.bookMove) {
    const miss: string[] = []
    if (bestMate && !mateFor) miss.push(`Perdeu um xeque-mate em ${n(bestMate, 'moves')}.`)
    if (bestGain && !gainP) miss.push(`Perdeu a chance de ganhar ${pts(n(bestGain, 'amount'))} de material.`)
    for (const x of of(bf, 'fork', 'best')) if (!of(pf, 'fork').length) miss.push(`Havia um garfo com ${ctx.bestSan}: ${the(T(x.facts.forker))} em ${x.facts.from}.`)
    if (negative || ctx.classification === 'good') push('missed', 'Oportunidade perdida', miss.join(' '))

    const alt: string[] = [`O motor preferia ${ctx.bestSan}.`]
    const why2: string[] = []
    if (bestMate) why2.push(`leva a mate em ${n(bestMate, 'moves')}`)
    if (bestGain) why2.push(`ganha ${pts(n(bestGain, 'amount'))} de material`)
    for (const x of of(bf, 'pin', 'best')) why2.push(`cria uma cravada sobre ${the(T(x.facts.pinned))} em ${x.facts.x}`)
    for (const x of of(bf, 'discovered', 'best')) why2.push(`abre um ataque descoberto com ${the(T(x.facts.slider))}`)
    if (of(bf, 'check', 'best').length && !bestMate) why2.push('dá xeque')
    alt.push(why2.length ? `Ele ${why2.join(', ')}.` : 'Não consegui confirmar um motivo tático específico; a preferência vem da avaliação do motor.')
    if (ctx.bestLine && ctx.bestLine.san.length > 1) alt.push(`Linha: ${lineText(ctx.before.fen(), ctx.bestLine.san.slice(0, 5))}.`)
    push('alternative', 'Melhor alternativa', alt.join(' '))
  }

  // ---- Como melhorar (só quando há algo específico a dizer)
  let tip = ''
  if (!ctx.bookMove) {
    if (negative) {
      tip = hang ? 'Antes de mover, confira se a peça que sai (ou as que ficam) continua defendida e se alguma peça de menor valor a ataca.'
        : mateAgainst ? 'Antes de jogar, olhe todos os xeques e capturas do adversário depois do seu lance: aqui havia um mate.'
        : bestMate && !mateFor ? 'Procure sempre os xeques primeiro: uma sequência de xeques pode terminar em mate.'
        : bestGain && !gainP ? 'Liste capturas, garfos e ataques duplos antes de decidir: havia material a ganhar.'
        : 'Compare dois ou três lances candidatos e, para cada um, veja a melhor resposta do adversário.'
    } else if (castles) tip = 'Roque cedo costuma ser uma boa regra: rei seguro e torres em jogo.'
    else if (dev && n(dev, 'undeveloped') > 0) tip = 'Termine de desenvolver as peças menores antes de iniciar ataques.'
    else if (of(pf, 'fork', 'played').length || of(pf, 'discovered', 'played').length) tip = 'Treine procurar garfos e ataques descobertos: eles aparecem quando duas peças adversárias ficam em linha ou desprotegidas.'
  }
  push('improve', 'Como melhorar', tip)

  const arrows: Explanation['arrows'] = [{ from: m.from, to: m.to, kind: 'played' }]
  if (ctx.bestUci && !ctx.playedBest) { const b = uciParts(ctx.bestUci); arrows.push({ from: b.from, to: b.to, kind: 'best' }) }
  for (const x of pf) if (x.arrow && x.facts.line !== 'best') arrows.push({ ...x.arrow, kind: 'idea' })
  const highlights = [...new Set(all.filter((x) => ['hanging', 'fork', 'pin', 'discovered'].includes(x.id) && x.facts.line !== 'best').flatMap((x) => x.squares ?? []))]
  const headline = ctx.bookMove ? 'Lance de livro'
    : neutral ? 'Sem padrão tático confirmado'
    : negative ? (mateAgainst ? 'Permitiu xeque-mate' : hang ? 'Peça perdida' : 'Havia algo melhor')
    : positive ? (mateFor ? 'Caminho do mate' : gainP ? 'Ganho de material' : 'Boa decisão')
    : 'Lance razoável'
  return {
    ply: ctx.ply, classification: ctx.classification, headline, sections, findings: all, neutral, arrows, highlights,
    bestContinuation: ctx.bestLine && ctx.bestLine.san.length ? { san: ctx.bestLine.san, startsFrom: 'before' } : null,
  }
}

function isFemPiece(t: unknown) { return t === 'q' || t === 'r' }
