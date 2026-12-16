import { Chess } from 'chess.js'
import type { Color } from '../pgn/index.ts'

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

/** Saldo de material (P1 N3 B3 R5 Q9) do ponto de vista de `color`. */
export function materialBalance(chess: Chess, color: Color): number {
  let total = 0
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue
      total += sq.color === color ? VALUES[sq.type] : -VALUES[sq.type]
    }
  }
  return total
}

function applyUci(chess: Chess, uci: string): boolean {
  try {
    const promotion = uci.length > 4 ? uci[4] : undefined
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion })
    return true
  } catch {
    return false
  }
}

/** Quantos plies da variante do motor avaliar após o lance jogado. */
const MAX_PV_PLIES = 6
export const SACRIFICE_THRESHOLD = 3

/**
 * Detecta entrega de material: joga o lance e a variante principal do motor
 * (na posição seguinte) e compara o saldo de material de quem moveu antes e
 * depois. Se perdeu ≥ 3 pontos e a variante segue valendo, é um sacrifício.
 * A variante vem do motor; nada é estimado aqui além da contagem de peças.
 */
export function detectSacrifice(
  fenBefore: string,
  uci: string,
  pvAfter: string[],
  mover: Color,
): boolean {
  const chess = new Chess(fenBefore)
  const before = materialBalance(chess, mover)
  if (!applyUci(chess, uci)) return false

  let best = materialBalance(chess, mover)
  let plies = 1 // o lance jogado
  if (chess.isCheckmate()) return false
  for (const m of pvAfter.slice(0, MAX_PV_PLIES)) {
    if (!applyUci(chess, m)) break
    plies++
    if (chess.isCheckmate()) {
      best = materialBalance(chess, mover)
      break
    }
    // Só considera posições em que quem moveu acabou de jogar (plies ímpar):
    // as trocas e recapturas dele já contam, mas uma captura pendente do
    // adversário não é contada. É a leitura conservadora de um sacrifício.
    if (plies % 2 === 1) best = materialBalance(chess, mover)
  }
  return before - best >= SACRIFICE_THRESHOLD
}
