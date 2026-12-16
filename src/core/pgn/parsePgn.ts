import { Chess } from 'chess.js'
import type { ParsedGame, ParsedMove } from './types.ts'

export class PgnError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PgnError'
  }
}

/** Remove BOM e normaliza quebras de linha. */
function normalize(pgn: string): string {
  return pgn.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim()
}

/**
 * Divide um texto com várias partidas em PGNs individuais.
 * Uma nova partida começa em uma linha de cabeçalho `[Tag "..."]`
 * que vem depois de lances.
 */
export function splitPgnGames(text: string): string[] {
  const lines = normalize(text).split('\n')
  const games: string[] = []
  let current: string[] = []
  let sawMoves = false

  for (const line of lines) {
    const isHeader = /^\s*\[\w+\s+".*"\]\s*$/.test(line)
    const isBlank = line.trim() === ''
    if (isHeader && sawMoves) {
      games.push(current.join('\n').trim())
      current = []
      sawMoves = false
    }
    if (!isHeader && !isBlank) sawMoves = true
    current.push(line)
  }
  const last = current.join('\n').trim()
  if (last) games.push(last)
  return games
}

/**
 * Lê uma partida em PGN e devolve os lances com o FEN antes/depois de cada um.
 * Lança PgnError se o PGN for vazio, inválido ou tiver lance ilegal.
 */
export function parsePgn(pgn: string): ParsedGame {
  const text = normalize(pgn)
  if (!text) throw new PgnError('O PGN está vazio.')

  const chess = new Chess()
  try {
    chess.loadPgn(text)
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e)
    throw new PgnError(`PGN inválido: ${detail}`)
  }

  const headers: Record<string, string> = {}
  for (const [key, value] of Object.entries(chess.getHeaders())) {
    if (typeof value === 'string') headers[key] = value
  }

  const verbose = chess.history({ verbose: true })
  if (verbose.length === 0) {
    throw new PgnError('O PGN não contém nenhum lance.')
  }

  // Comentários vêm indexados por FEN (posição depois do lance).
  const comments = new Map<string, string>()
  for (const { fen, comment } of chess.getComments()) {
    comments.set(fen, comment)
  }

  const startFen = verbose[0].before
  const moves: ParsedMove[] = verbose.map((m, i) => {
    const move: ParsedMove = {
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      color: m.color,
      san: m.san,
      uci: `${m.from}${m.to}${m.promotion ?? ''}`,
      from: m.from,
      to: m.to,
      piece: m.piece,
      fenBefore: m.before,
      fenAfter: m.after,
    }
    if (m.captured) move.captured = m.captured
    if (m.promotion) move.promotion = m.promotion
    const comment = comments.get(m.after)
    if (comment) move.comment = comment
    return move
  })

  return {
    headers,
    startFen,
    moves,
    result: headers.Result ?? '*',
  }
}
