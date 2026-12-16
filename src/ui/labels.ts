import type { Confidence, EvidenceLevel, MoveClass, MoveEvidence } from '../core/analysis/index.ts'
import { STABILITY_WINDOW } from '../core/analysis/index.ts'

export const CLASS_LABEL: Record<MoveClass, string> = {
  brilliant: 'Brilhante',
  best: 'Melhor lance',
  excellent: 'Excelente',
  good: 'Bom',
  inaccuracy: 'Imprecisão',
  mistake: 'Erro',
  blunder: 'Capivarada',
}

/** Símbolo curto exibido ao lado do lance. */
export const CLASS_SYMBOL: Record<MoveClass, string> = {
  brilliant: '!!',
  best: '★',
  excellent: '!',
  good: '✓',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
}

export const CLASS_DESCRIPTION: Record<MoveClass, string> = {
  brilliant: 'Sacrifício de material que mantém a posição ganha ou boa.',
  best: 'O lance preferido do Stockfish nesta posição.',
  excellent: 'Perda de até 2 pontos percentuais de chance de vitória.',
  good: 'Perda de até 5 pontos percentuais.',
  inaccuracy: 'Perda de até 10 pontos percentuais.',
  mistake: 'Perda de até 20 pontos percentuais.',
  blunder: 'Perda de mais de 20 pontos percentuais.',
}

export function playerName(headers: Record<string, string>, color: 'w' | 'b'): string {
  const n = headers[color === 'w' ? 'White' : 'Black']
  return n && n !== '?' ? n : color === 'w' ? 'Brancas' : 'Pretas'
}

export const EVIDENCE_LABEL: Record<EvidenceLevel, string> = {
  proven: 'Provado',
  calculated: 'Calculado',
  heuristic: 'Heurístico',
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  firm: 'classe estável',
  provisional: 'classe provisória',
  unknown: 'estabilidade desconhecida',
}

/** Explica, em linguagem simples, de onde vem o resultado e o que ele não garante. */
export function evidenceText(ev: MoveEvidence, depth: number): string {
  if (ev.level === 'proven') return 'Xeque-mate: decorre das regras do jogo, sem depender do motor.'
  const calc = `Calculado pelo Stockfish na profundidade ${depth}.`
  const heur =
    ev.level === 'heuristic'
      ? '“Brilhante” é uma interpretação do app (sacrifício visto na variante do motor), não um cálculo do motor. '
      : ''
  if (ev.confidence === 'firm') {
    return `${heur}${calc} A classe foi a mesma nas últimas ${STABILITY_WINDOW} profundidades da busca: isso indica estabilidade, não certeza.`
  }
  if (ev.confidence === 'provisional') {
    const seq = ev.byDepth
      .map((d) => CLASS_LABEL[d.cls])
      .filter((c, i, a) => i === 0 || c !== a[i - 1])
      .join(' → ')
    return `${heur}${calc} A classe mudou nas últimas ${STABILITY_WINDOW} profundidades (${seq}): uma análise mais profunda pode alterá-la.`
  }
  return `${heur}${calc} Esta análise foi salva sem o registro das profundidades, então não dá para avaliar a estabilidade.`
}
