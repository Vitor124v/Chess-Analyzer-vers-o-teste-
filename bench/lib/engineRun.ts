// Busca real com o Stockfish em um processo Node novo por posição ("a frio":
// memória vazia, sem influência de posições anteriores). Grava cada iteração.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import type { RefIter } from './reference.ts'

export type EngineVariant = 'lite-single' | 'single'

export interface SearchResult {
  engineId: string
  /** Pico de memória residente do processo Node que roda o motor (KiB), lido de /proc; null fora do Linux. */
  peakRssKb: number | null
  iters: RefIter[]
  bestMove: string | null
  complete: boolean
  ms: number
}

export function enginePath(variant: EngineVariant = 'lite-single'): string {
  return createRequire(import.meta.url)('stockfish').findEngine(variant)
}

function peakRss(pid: number | undefined): number | null {
  try {
    const m = /VmHWM:\s+(\d+) kB/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))
    return m ? Number(m[1]) : null
  } catch { return null }
}

export function searchIterations(
  fen: string,
  depth: number,
  { hashMb = 32, maxMs = 180_000, variant = 'lite-single' as EngineVariant } = {},
): Promise<SearchResult> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [enginePath(variant)], { stdio: 'pipe' })
    const iters: RefIter[] = []
    let engineId = ''
    const t0 = Date.now()
    const finish = (bestMove: string | null, complete: boolean) => {
      clearTimeout(timer)
      const rss = peakRss(child.pid)
      child.kill()
      resolve({ engineId, peakRssKb: rss, iters, bestMove, complete, ms: Date.now() - t0 })
    }
    const timer = setTimeout(() => finish(null, false), maxMs)
    createInterface({ input: child.stdout }).on('line', (l) => {
      if (l.startsWith('id name ')) engineId = l.slice(8).trim()
      else if (l === 'readyok') child.stdin.write(`position fen ${fen}\ngo depth ${depth}\n`)
      else if (l.startsWith('info depth') && / score (cp|mate) /.test(l) && !/(lower|upper)bound/.test(l)) {
        const sc = /score (cp|mate) (-?\d+)/.exec(l)!
        const d = Number(/depth (\d+)/.exec(l)![1])
        if (d === 0) return // "info depth 0 score mate 0": posição já terminada, sem busca
        iters.push({
          d,
          t: sc[1] as 'cp' | 'mate',
          v: Number(sc[2]),
          n: Number(/nodes (\d+)/.exec(l)?.[1] ?? 0),
          pv: (/ pv (.*)$/.exec(l)?.[1] ?? '').split(' ').slice(0, 8),
        })
      } else if (l.startsWith('bestmove')) finish(l.split(' ')[1] ?? null, true)
    })
    child.stdin.write(`uci\nsetoption name Hash value ${hashMb}\nisready\n`)
  })
}
