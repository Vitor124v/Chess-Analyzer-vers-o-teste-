import { baseClass, isSevereClass } from '../analysis/baseClass.ts'
import { moveEvidence } from '../analysis/evidence.ts'
import type { GameAnalysis } from '../analysis/types.ts'
import type { SelectedMove, SelectionPolicy, SelectionReason } from './types.ts'

const PRIORITY: Record<SelectionReason, 1 | 2 | 3 | 4> = {
  'severe-unstable': 1, 'severe-stable': 2, unstable: 3, inaccuracy: 4,
}

/**
 * Escolhe os lances a verificar. Regras (as medidas em docs/etapa-3.1*.md):
 *  - lances provados (xeque-mate) nunca são verificados;
 *  - P1: classe-base erro/capivarada (mesmo estável) ou confiança provisória/desconhecida;
 *  - P2: P1 mais classe-base imprecisão.
 * Ordem: grupo 1, 2, 3, 4; dentro de cada grupo, do primeiro ao último lance.
 */
export function selectMoves(analysis: GameAnalysis, policy: SelectionPolicy): SelectedMove[] {
  const out: SelectedMove[] = []
  analysis.moves.forEach((m, index) => {
    const ev = moveEvidence(m, analysis.positions[index], analysis.positions[index + 1])
    if (ev.level === 'proven') return
    const cls = baseClass(m)
    const unstable = ev.confidence !== 'firm'
    const severe = isSevereClass(cls)
    let reason: SelectionReason | null = null
    if (severe) reason = unstable ? 'severe-unstable' : 'severe-stable'
    else if (unstable) reason = 'unstable'
    else if (policy === 'P2' && cls === 'inaccuracy') reason = 'inaccuracy'
    if (reason) out.push({ index, ply: m.ply, reason, priority: PRIORITY[reason] })
  })
  return out.sort((a, b) => a.priority - b.priority || a.index - b.index)
}

/** Posições únicas (por FEN) que a seleção exige: antes e depois de cada lance escolhido. */
export function positionsNeeded(analysis: GameAnalysis, selection: SelectedMove[]): string[] {
  const seen = new Set<string>()
  for (const s of selection) {
    seen.add(analysis.positions[s.index].fen)
    seen.add(analysis.positions[s.index + 1].fen)
  }
  return [...seen]
}
