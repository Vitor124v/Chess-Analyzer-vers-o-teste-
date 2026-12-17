// Treinador por regras: transforma os números do motor em frases curtas. Nada aqui chama o motor nem altera a análise.
// Cada frase diz de onde vem: "calculado" (número do Stockfish na profundidade da análise) ou "regra" (interpretação do app, não provada).
import type { MoveClass } from '../core/analysis/index.ts'

export interface CoachMove {
  ply: number
  color: 'w' | 'b'
  san: string
  classification: MoveClass
  winPctLoss: number
  bestMoveSan: string | null
  playedBest: boolean
  moverWinPctBefore: number
  moverWinPctAfter: number
  sacrifice: boolean
}

export type CoachKind = 'calculated' | 'rule'
export interface CoachLine {
  kind: CoachKind
  text: string
}

const sideOf = (c: 'w' | 'b') => (c === 'w' ? 'das brancas' : 'das pretas')
const pct = (n: number) => `${Math.round(n)}%`
const pp = (n: number) => n.toFixed(1).replace('.', ',')

/** Frases do treinador para um lance. `book`: lance de livro. */
export function coachLines(m: CoachMove, book: boolean): CoachLine[] {
  const out: CoachLine[] = []
  const chance = `Chance de vitória ${sideOf(m.color)}: ${pct(m.moverWinPctBefore)} → ${pct(m.moverWinPctAfter)}.`
  if (book) {
    out.push({ kind: 'rule', text: `${m.san} é um lance de teoria da abertura. Não vale buscar erro aqui.` })
    return out
  }
  switch (m.classification) {
    case 'brilliant':
      out.push({ kind: 'calculated', text: `${m.san} foi o melhor lance do motor e entrega material de forma que a avaliação se mantém.` })
      break
    case 'best':
      out.push({ kind: 'calculated', text: `${m.san} foi o lance preferido pelo motor.` })
      break
    case 'excellent':
      out.push({ kind: 'calculated', text: `${m.san} ficou muito perto do melhor lance${m.bestMoveSan ? ` (${m.bestMoveSan})` : ''}.` })
      break
    case 'good':
      out.push({ kind: 'calculated', text: `${m.san} é razoável${m.bestMoveSan ? `; o motor preferia ${m.bestMoveSan}` : ''}. Perda: ${pp(m.winPctLoss)} p.p.` })
      break
    default: {
      const word = m.classification === 'inaccuracy' ? 'uma imprecisão' : m.classification === 'mistake' ? 'um erro' : 'um erro grave'
      out.push({
        kind: 'calculated',
        text: `${m.san} foi ${word}. ${m.bestMoveSan ? `O motor preferia ${m.bestMoveSan}. ` : ''}${chance} (−${pp(m.winPctLoss)} p.p.)`,
      })
      if (m.moverWinPctBefore >= 60 && m.moverWinPctAfter < 40) {
        out.push({ kind: 'rule', text: 'Aqui uma posição boa deixou de ser boa. Vale rever esta jogada com calma.' })
      } else if (m.moverWinPctBefore <= 40 && m.moverWinPctAfter < m.moverWinPctBefore) {
        out.push({ kind: 'rule', text: 'A posição já era difícil; o lance piorou a situação.' })
      }
    }
  }
  if (m.sacrifice && m.classification !== 'brilliant') {
    out.push({ kind: 'rule', text: 'A linha do motor mostra perda de material nesta sequência.' })
  }
  return out
}

export interface CriticalMoment {
  ply: number
  san: string
  color: 'w' | 'b'
  bestMoveSan: string | null
  loss: number
}

/** Até `limit` lances de maior perda (≥ `minLoss` p.p.), fora do livro, em ordem de jogo. */
export function criticalMoments(moves: readonly CoachMove[], bookPlies: number, limit = 5, minLoss = 5): CriticalMoment[] {
  return moves
    .filter((m) => m.ply > bookPlies && m.winPctLoss >= minLoss)
    .sort((a, b) => b.winPctLoss - a.winPctLoss || a.ply - b.ply)
    .slice(0, limit)
    .sort((a, b) => a.ply - b.ply)
    .map((m) => ({ ply: m.ply, san: m.san, color: m.color, bestMoveSan: m.bestMoveSan, loss: m.winPctLoss }))
}
