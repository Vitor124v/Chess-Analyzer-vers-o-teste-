// Profundidade automática: mede a velocidade do aparelho em poucas posições e escolhe a maior profundidade
// (de 20 a 22) que deve terminar dentro do orçamento de tempo. Nunca escolhe menos que 20.
export const AUTO_MIN_DEPTH = 20
export const AUTO_MAX_DEPTH = 22
/** Quanto o tempo por posição cresce a cada nível de profundidade (estimativa prudente, medida em partidas reais). */
export const GROWTH_PER_DEPTH = 1.6
export const AUTO_BUDGET_MS = 4 * 60 * 1000

/** msAt16 = tempo médio por posição medido em profundidade 16; positions = posições a analisar. */
/** Tempo estimado (ms) para analisar `positions` posições em profundidade `depth`, dado o tempo medido em profundidade 16. */
export function estimateMs(msAt16: number, positions: number, depth: number): number {
  return msAt16 * Math.pow(GROWTH_PER_DEPTH, depth - 16) * positions
}

export function pickDepth(msAt16: number, positions: number, budgetMs = AUTO_BUDGET_MS): number {
  if (!Number.isFinite(msAt16) || msAt16 <= 0 || positions <= 0) return AUTO_MIN_DEPTH
  let best = AUTO_MIN_DEPTH
  for (let d = AUTO_MIN_DEPTH + 1; d <= AUTO_MAX_DEPTH; d++) {
    const est = estimateMs(msAt16, positions, d)
    if (est <= budgetMs) best = d
    else break
  }
  return best
}

/** Posições de amostra espalhadas pela partida (meio-jogo pesa mais que a abertura). */
export function samplePositions(fens: readonly string[], n = 3): string[] {
  if (fens.length <= n) return [...fens]
  const out: string[] = []
  for (let i = 1; i <= n; i++) out.push(fens[Math.floor((fens.length * i) / (n + 1))])
  return out
}
