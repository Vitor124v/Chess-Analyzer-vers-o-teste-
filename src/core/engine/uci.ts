/** Pontuação como o motor reporta: do ponto de vista de quem joga a vez. */
export type Score =
  | { type: 'cp'; value: number }
  | { type: 'mate'; value: number }

export interface InfoLine {
  depth: number
  seldepth?: number
  multipv: number
  score: Score
  /** Vitória/empate/derrota em permilagem (só com UCI_ShowWDL ligado). */
  wdl?: { win: number; draw: number; loss: number }
  nodes?: number
  nps?: number
  timeMs?: number
  /** Variante principal em UCI. */
  pv: string[]
}

/**
 * Interpreta uma linha "info ...". Retorna null para linhas sem pontuação
 * (ex.: "info string ...", "info currmove ...") — elas não carregam análise.
 */
export function parseInfoLine(line: string): InfoLine | null {
  if (!line.startsWith('info ')) return null
  const tokens = line.trim().split(/\s+/)

  const info: Partial<InfoLine> & { multipv: number; pv: string[] } = {
    multipv: 1,
    pv: [],
  }

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i]
    switch (t) {
      case 'depth':
        info.depth = Number(tokens[++i])
        break
      case 'seldepth':
        info.seldepth = Number(tokens[++i])
        break
      case 'multipv':
        info.multipv = Number(tokens[++i])
        break
      case 'nodes':
        info.nodes = Number(tokens[++i])
        break
      case 'nps':
        info.nps = Number(tokens[++i])
        break
      case 'time':
        info.timeMs = Number(tokens[++i])
        break
      case 'score': {
        const kind = tokens[++i]
        const value = Number(tokens[++i])
        if ((kind === 'cp' || kind === 'mate') && Number.isFinite(value)) {
          info.score = { type: kind, value }
        }
        // "lowerbound"/"upperbound" indicam pontuação parcial (janela de aspiração).
        if (tokens[i + 1] === 'lowerbound' || tokens[i + 1] === 'upperbound') {
          return null
        }
        break
      }
      case 'wdl': {
        const win = Number(tokens[++i])
        const draw = Number(tokens[++i])
        const loss = Number(tokens[++i])
        info.wdl = { win, draw, loss }
        break
      }
      case 'pv':
        info.pv = tokens.slice(i + 1)
        i = tokens.length
        break
      case 'string':
        return null
    }
  }

  if (info.depth === undefined || !info.score || info.pv.length === 0) {
    return null
  }
  return info as InfoLine
}

export interface BestMove {
  move: string | null
  ponder?: string
}

/** Interpreta "bestmove e2e4 ponder e7e5". "(none)" vira move = null. */
export function parseBestMove(line: string): BestMove | null {
  const m = /^bestmove\s+(\S+)(?:\s+ponder\s+(\S+))?/.exec(line.trim())
  if (!m) return null
  const move = m[1] === '(none)' || m[1] === '0000' ? null : m[1]
  return m[2] ? { move, ponder: m[2] } : { move }
}

/** Converte a pontuação para a perspectiva das brancas, dado o FEN analisado. */
export function scoreToWhite(score: Score, fen: string): Score {
  const sideToMove = fen.split(' ')[1]
  return sideToMove === 'b' ? { ...score, value: -score.value } : score
}
