import type { Score } from '../engine/index.ts'

// Origem de cada fórmula deste arquivo (detalhes e limites em docs/FORMULAS.md):
//  - cpToWinPct e a fórmula de moveAccuracy: PUBLICADAS pelo Lichess em
//    https://lichess.org/page/accuracy (página lida em 2026-11-10). As constantes são as de lá.
//  - tratamento de mate (0/100) e limitação de moveAccuracy a 0–100: decisões DESTE projeto.
//  - NÃO há aqui a "precisão da partida" do Lichess (janelas, pesos de volatilidade, média
//    harmônica): ver summarize() em analyzeGame.ts, que usa média simples.

/**
 * Converte centipeões em chance de vitória (0–100) para quem joga a vez.
 * Fórmula publicada pelo Lichess: 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1).
 */
export function cpToWinPct(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)
}

/** Chance de vitória (0–100) de quem joga a vez, dada a pontuação do motor. */
export function scoreToWinPct(score: Score): number {
  if (score.type === 'cp') return cpToWinPct(score.value)
  // Decisão deste projeto: mate vale 100 ou 0, sem gradação pela distância do mate.
  // mate > 0: quem joga dá mate; mate < 0: leva mate.
  return score.value > 0 ? 100 : 0
}

/**
 * Precisão do lance (0–100) a partir da perda de chance de vitória (pontos percentuais).
 * Fórmula publicada pelo Lichess: 103.1668 * exp(-0.04354 * perda) - 3.1669.
 * A limitação ao intervalo 0–100 é decisão deste projeto.
 */
export function moveAccuracy(winPctLoss: number): number {
  const acc = 103.1668 * Math.exp(-0.04354 * winPctLoss) - 3.1669
  return Math.min(100, Math.max(0, acc))
}
