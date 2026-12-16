// Etapa 4.0 — leitura, normalização e auditoria do conjunto de partidas (SOMENTE dados; nenhum motor é usado aqui).
// Regras: só os lances (fatos) entram no conjunto normalizado; comentários, variantes e anotações das fontes são
// descartados; cada lance é validado pelas regras (chess.js); nada é inventado ou corrigido em silêncio — tudo que
// não passa é registrado como "excluída" com o motivo.
import { createHash } from 'node:crypto'
import { Chess } from 'chess.js'

export const sha256 = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex')

/** Critérios de inclusão/exclusão (protocolo, seção 3). Alterá-los depois de ver resultados é proibido. */
export const CRITERIA = {
  version: 'etapa4-criteria-v1',
  minPlies: 20,
  maxPlies: 240,
  results: ['1-0', '0-1', '1/2-1/2'],
} as const

export interface RawGame {
  source: string
  sourceFile: string
  indexInFile: number
  tags: Record<string, string>
  movetext: string
  /** Linhas de cabeçalho malformadas (ex.: `vent "X"]`, etiqueta truncada): registradas, nunca reparadas nem tratadas como lances. */
  malformedLines: string[]
}

export interface PoolGame {
  id: string
  source: string
  sourceFile: string
  indexInFile: number
  headers: Record<string, string>
  san: string[]
  uci: string[]
  plies: number
  finalFen: string
  /** Fim detectado pelas regras no último lance (nulo: terminou por abandono/acordo/tempo, o que as regras não provam). */
  boardEnd: 'checkmate' | 'stalemate' | 'insufficient-material' | 'none'
  movesSha256: string
  /** Valor da etiqueta PlyCount da fonte (nulo se não há); serve só para conferir a leitura, não é usado como dado. */
  plyCountTag: number | null
  /** FENs (4 primeiros campos) de todas as posições da partida, incluindo a inicial. */
  fens4: string[]
  /** Linhas de cabeçalho malformadas na fonte para esta partida (vazio se nenhuma). Registradas, nunca reparadas. */
  malformedLines: string[]
}

export interface Rejected {
  source: string
  sourceFile: string
  indexInFile: number
  reason: string
  detail: string
  headers: Record<string, string>
}

/** Separa as partidas de um arquivo PGN (tolerante a CR solto, tags faltando e comentários). */
export function splitGames(text: string, source: string, sourceFile: string): RawGame[] {
  const lines = text.replace(/\r\n|\r/g, '\n').split('\n')
  const games: RawGame[] = []
  let tags: Record<string, string> = {}
  let move: string[] = []
  let open = false
  let malformed: string[] = []
  const closed = () => /(1-0|0-1|1\/2-1\/2|\*)\s*$/.test(stripNoise(move.join(' ')))
  const flush = () => {
    if (open) games.push({ source, sourceFile, indexInFile: games.length + 1, tags, movetext: move.join(' '), malformedLines: malformed })
    tags = {}; move = []; open = false; malformed = []
  }
  // Linha que parece etiqueta com o início truncado, ex.: `vent "Curacao Candidates"]`.
  const looksLikeBrokenTag = (l: string) => /^\s*\[?\w*\s*"[^"]*"\s*\]\s*$/.test(l)
  for (const line of lines) {
    if (line.trim() === '') continue
    // Partida já terminou (resultado visto): QUALQUER linha não vazia seguinte pertence a uma nova partida.
    if (open && move.length > 0 && closed()) flush()
    const m = /^\s*\[(\w+)\s+"(.*)"\s*\]\s*$/.exec(line)
    if (m) { tags[m[1]] = m[2]; open = true }
    else if (move.length === 0 && looksLikeBrokenTag(line)) { malformed.push(line.trim()); open = true }
    else { move.push(line.trim()); open = true }
  }
  flush()
  return games
}

/** Remove comentários {…}, ;… , variantes (…), NAGs ($n) — deixando só texto de lances. */
export function stripNoise(s: string): string {
  let out = '', depthParen = 0, inBrace = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (inBrace) { if (c === '}') inBrace = false; continue }
    if (c === '{') { inBrace = true; continue }
    if (c === '(') { depthParen++; continue }
    if (c === ')') { if (depthParen > 0) depthParen--; continue }
    if (depthParen > 0) continue
    out += c
  }
  return out.replace(/\$\d+/g, ' ')
}

export function sanTokens(movetext: string): { tokens: string[]; result: string | null } {
  const clean = stripNoise(movetext).replace(/\d+\s*\.(\s*\.\.)?/g, ' ').replace(/\s+/g, ' ').trim()
  const parts = clean === '' ? [] : clean.split(' ')
  let result: string | null = null
  const tokens: string[] = []
  for (const p of parts) {
    if (p === '1-0' || p === '0-1' || p === '1/2-1/2' || p === '*') { result = p; continue }
    tokens.push(p.replace(/[!?]+$/g, '').replace(/^0-0-0$/, 'O-O-O').replace(/^0-0$/, 'O-O'))
  }
  return { tokens, result }
}

export type ParseOutcome = { ok: true; game: Omit<PoolGame, 'id'> } | { ok: false; reason: string; detail: string }

export function replay(raw: RawGame): ParseOutcome {
  if (raw.tags.FEN || raw.tags.SetUp === '1') return { ok: false, reason: 'posicao-inicial-nao-padrao', detail: 'tem FEN/SetUp' }
  if (raw.tags.Variant && raw.tags.Variant !== 'Standard') return { ok: false, reason: 'variante', detail: raw.tags.Variant }
  const { tokens, result } = sanTokens(raw.movetext)
  if (tokens.length === 0) return { ok: false, reason: 'sem-lances', detail: '' }
  const chess = new Chess()
  const san: string[] = [], uci: string[] = [], fens4 = [chess.fen().split(' ').slice(0, 4).join(' ')]
  for (let i = 0; i < tokens.length; i++) {
    try {
      const mv = chess.move(tokens[i])
      san.push(mv.san); uci.push(mv.from + mv.to + (mv.promotion ?? ''))
      fens4.push(chess.fen().split(' ').slice(0, 4).join(' '))
    } catch {
      return { ok: false, reason: 'lance-ilegal-ou-ilegivel', detail: `lance ${i + 1} (${tokens[i]})` }
    }
  }
  if (result === null) return { ok: false, reason: 'sem-resultado', detail: '' }
  const headerResult = raw.tags.Result ?? null
  if (headerResult !== null && headerResult !== result) return { ok: false, reason: 'resultado-diverge', detail: `tag ${headerResult} x texto ${result}` }
  const boardEnd = chess.isCheckmate() ? 'checkmate' : chess.isStalemate() ? 'stalemate' : chess.isInsufficientMaterial() ? 'insufficient-material' : 'none'
  if (boardEnd === 'checkmate') {
    const expected = chess.turn() === 'b' ? '1-0' : '0-1'
    if (result !== expected) return { ok: false, reason: 'resultado-incompativel-com-mate', detail: `${result} x mate esperado ${expected}` }
  }
  const keep = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'ECO', 'WhiteElo', 'BlackElo']
  const headers: Record<string, string> = { Result: result }
  for (const k of keep) if (raw.tags[k] !== undefined) headers[k] = raw.tags[k]
  return {
    ok: true,
    game: {
      source: raw.source, sourceFile: raw.sourceFile, indexInFile: raw.indexInFile, headers, san, uci, plies: san.length,
      finalFen: chess.fen(), boardEnd, movesSha256: sha256(uci.join(' ')), fens4, malformedLines: raw.malformedLines,
      plyCountTag: /^\d+$/.test(raw.tags.PlyCount ?? '') ? Number(raw.tags.PlyCount) : null,
    },
  }
}

/** PGN normalizado e determinístico: etiquetas básicas + lances, sem comentários. */
export function toNormalizedPgn(g: PoolGame): string {
  const h = g.headers
  const tag = (k: string, v: string | undefined) => `[${k} "${(v ?? '?').replace(/"/g, "'")}"]`
  const out = [tag('Event', h.Event), tag('Site', h.Site), tag('Date', h.Date), tag('Round', h.Round), tag('White', h.White), tag('Black', h.Black), tag('Result', h.Result)]
  if (h.ECO) out.push(tag('ECO', h.ECO))
  if (h.WhiteElo && h.WhiteElo !== '?') out.push(tag('WhiteElo', h.WhiteElo))
  if (h.BlackElo && h.BlackElo !== '?') out.push(tag('BlackElo', h.BlackElo))
  out.push(tag('PoolId', g.id), tag('PlyCount', String(g.plies)))
  const words: string[] = []
  g.san.forEach((s, i) => { if (i % 2 === 0) words.push(`${i / 2 + 1}.`); words.push(s) })
  words.push(g.headers.Result)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    if (cur.length + w.length + 1 > 80) { lines.push(cur); cur = w } else cur = cur === '' ? w : `${cur} ${w}`
  }
  if (cur) lines.push(cur)
  return `${out.join('\n')}\n\n${lines.join('\n')}\n`
}

export function slug(s: string): string { return s.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() }
