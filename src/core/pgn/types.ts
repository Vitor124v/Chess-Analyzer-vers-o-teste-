export type Color = 'w' | 'b'

export interface ParsedMove {
  /** Índice do lance na partida, começando em 1 (meio-lance / ply). */
  ply: number
  /** Número do lance no PGN (1, 1, 2, 2, ...). */
  moveNumber: number
  color: Color
  san: string
  /** Notação UCI, ex.: "e2e4", "e7e8q". */
  uci: string
  from: string
  to: string
  piece: string
  captured?: string
  promotion?: string
  /** FEN antes do lance. */
  fenBefore: string
  /** FEN depois do lance. */
  fenAfter: string
  /** Comentário `{...}` do PGN associado ao lance, se houver. */
  comment?: string
}

export interface ParsedGame {
  headers: Record<string, string>
  /** FEN da posição inicial (padrão ou a do cabeçalho FEN). */
  startFen: string
  moves: ParsedMove[]
  /** Resultado do cabeçalho "Result" (ou "*" se ausente). */
  result: string
}
