import type { Chess, Color, PieceSymbol, Square } from 'chess.js'

export type { Color, PieceSymbol, Square }

/**
 * Tudo que o treinador afirma vem de um Finding. `verified` = confirmado por lances legais simulados
 * com chess.js sobre a variante do Stockfish já guardada (ou por geometria exata do tabuleiro).
 * `rule` = interpretação do app (não provada): sempre apresentada como tal.
 */
export type Evidence = 'verified' | 'rule'

export type FindingId =
  | 'mate' | 'mate-threat' | 'hanging' | 'material-gain' | 'material-loss' | 'fork' | 'pin' | 'skewer'
  | 'discovered' | 'sacrifice' | 'real-threat' | 'apparent-threat' | 'check'
  | 'develops' | 'castles' | 'center' | 'king-safety' | 'pawn-structure' | 'open-file' | 'phase' | 'advantage'

export interface Finding {
  id: FindingId
  evidence: Evidence
  /** Números e casas que sustentam a frase; o texto só usa estes campos. */
  facts: Record<string, string | number | boolean | string[]>
  /** Casas para destacar no tabuleiro (ex.: peças envolvidas). */
  squares?: Square[]
  /** Seta from→to para mostrar a ideia. */
  arrow?: { from: Square; to: Square }
}

export interface LineSim {
  /** Lances UCI efetivamente legais, em ordem (para na primeira ilegalidade). */
  uci: string[]
  san: string[]
  /** Material (peões=1, cav/bis=3, torre=5, dama=9) do ponto de vista de quem fez o 1º lance, depois de cada lance. */
  materialAfter: number[]
  material0: number
  ended: 'mate' | 'stalemate' | 'end' | 'illegal'
  finalFen: string
}

export interface MoveContext {
  index: number
  ply: number
  mover: Color
  playedUci: string
  playedSan: string
  classification: string
  winPctLoss: number
  bestUci: string | null
  bestSan: string | null
  playedBest: boolean
  bookMove: boolean
  /** Posição antes e depois do lance jogado (chess.js). */
  before: Chess
  after: Chess
  /** Variante a partir da posição antes: o melhor lance e a continuação do motor. */
  bestLine: LineSim | null
  /** Lance jogado + a variante do motor para a resposta. */
  playedLine: LineSim
  moverWinBefore: number
  moverWinAfter: number
  scoreAfterMate?: number
  scoreBeforeMate?: number
  sacrificeFlag: boolean
  depth: number
}

export type Detector = (ctx: MoveContext) => Finding[]

export interface Explanation {
  ply: number
  /** Classe mostrada pelo app (inalterada). */
  classification: string
  headline: string
  sections: { key: 'why' | 'idea' | 'consequence' | 'threats' | 'missed' | 'alternative' | 'improve'; title: string; text: string }[]
  /** Tudo que sustenta o texto, em ordem; cada item mostra se foi verificado. */
  findings: Finding[]
  bestContinuation: { san: string[]; startsFrom: 'before' } | null
  arrows: { from: Square; to: Square; kind: 'played' | 'best' | 'idea' }[]
  highlights: Square[]
  /** true quando nada específico pôde ser confirmado: o texto é neutro por honestidade. */
  neutral: boolean
}
