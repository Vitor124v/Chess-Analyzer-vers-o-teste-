import { useMemo } from 'react'
import { MOVE_CLASSES, evidenceCounts, type GameAnalysis } from '../core/analysis/index.ts'
import { CLASS_LABEL, CLASS_SYMBOL, playerName } from './labels.ts'

export function Summary({ analysis, headers }: { analysis: GameAnalysis; headers: Record<string, string> }) {
  const { summary } = analysis
  const ev = useMemo(() => evidenceCounts(analysis), [analysis])
  const provisional = ev.w.provisional + ev.b.provisional
  const unknown = ev.w.unknown + ev.b.unknown
  return (
    <section className="summary" aria-label="Resumo da partida">
      <div className="acc-row">
        {(['w', 'b'] as const).map((c) => (
          <div className={`acc acc-${c}`} key={c}>
            <span className="acc-name">{playerName(headers, c)}</span>
            <span className="acc-value">{summary.accuracy[c].toFixed(1)}</span>
            <span className="acc-label">precisão média</span>
          </div>
        ))}
      </div>
      <table className="counts">
        <tbody>
          {MOVE_CLASSES.map((cls) => (
            <tr key={cls} className={`cls-${cls}`}>
              <td className="num">{summary.counts.w[cls]}</td>
              <td className="cname">
                <span className="sym">{CLASS_SYMBOL[cls]}</span> {CLASS_LABEL[cls]}
              </td>
              <td className="num">{summary.counts.b[cls]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small">
        {unknown > 0
          ? 'Esta análise foi salva sem o registro das profundidades: a estabilidade das classes não pode ser avaliada.'
          : provisional === 0
            ? 'Nenhuma classe provisória.'
            : `${provisional} de ${analysis.moves.length} lances têm classe provisória (marcados com ~): a classe mudou entre as últimas profundidades da busca e uma análise mais profunda pode alterá-la.`}
      </p>
      <p className="muted small">
        Provado = decorre das regras do jogo · Calculado = valor do Stockfish · Heurístico = interpretação do app.
      </p>
      <p className="muted small">
        {analysis.engine} · profundidade {analysis.depth}. A precisão de cada lance e a
        classificação seguem a chance de vitória estimada pelo motor; a nota da partida é a média simples
        da precisão dos lances.
      </p>
    </section>
  )
}
