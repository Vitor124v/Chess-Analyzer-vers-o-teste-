import { useMemo } from 'react'
import { MOVE_CLASSES, evidenceCounts, type GameAnalysis } from '../core/analysis/index.ts'
import { CLASS_LABEL, CLASS_SYMBOL, playerName } from './labels.ts'

export function Summary({ analysis, headers, bookPlies = 0 }: { analysis: GameAnalysis; headers: Record<string, string>; bookPlies?: number }) {
  const { summary } = analysis
  // Com livro: lances de teoria saem das contagens por classe e aparecem na linha "Livro" (a precisão média não muda).
  const counts = useMemo(() => {
    if (bookPlies <= 0) return summary.counts
    const out = { w: { ...summary.counts.w }, b: { ...summary.counts.b } }
    for (const m of analysis.moves) if (m.ply <= bookPlies) out[m.color][m.classification] -= 1
    return out
  }, [analysis.moves, bookPlies, summary.counts])
  const bookCount = { w: analysis.moves.filter((m) => m.ply <= bookPlies && m.color === 'w').length, b: analysis.moves.filter((m) => m.ply <= bookPlies && m.color === 'b').length }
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
          {MOVE_CLASSES.flatMap((cls) => [
            <tr key={cls} className={`cls-${cls}`}>
              <td className="num">{counts.w[cls]}</td>
              <td className="cname">
                <span className="sym">{CLASS_SYMBOL[cls]}</span> {CLASS_LABEL[cls]}
              </td>
              <td className="num">{counts.b[cls]}</td>
            </tr>,
            ...(cls === 'good' && bookPlies > 0
              ? [<tr key="book" className="cls-book">
                  <td className="num">{bookCount.w}</td>
                  <td className="cname"><span className="sym">📖</span> Livro</td>
                  <td className="num">{bookCount.b}</td>
                </tr>]
              : []),
          ])}
        </tbody>
      </table>
      <p className="small">
        {unknown > 0
          ? 'Esta análise foi salva sem o registro das profundidades: a estabilidade das classes não pode ser avaliada.'
          : provisional === 0
            ? 'Nenhuma classe provisória.'
            : `${provisional} de ${analysis.moves.length} lances têm classe provisória (marcados com ~): a classe mudou entre as últimas profundidades da busca e uma análise mais profunda pode alterá-la.`}
      </p>
      {bookPlies > 0 && (
        <p className="muted small">
          Livro: lances até a posição de abertura catalogada mais profunda (base Lichess, domínio público). Não é o mesmo
          “livro” do chess.com. A identificação de aberturas ainda não passou por auditoria independente. Os lances de livro
          não entram nas contagens por classe, mas entram na precisão média.
        </p>
      )}
      <p className="muted small">
        Provado = decorre das regras do jogo · Calculado = valor do Stockfish · Heurístico = interpretação do app.
      </p>
      <p className="muted small">
        {analysis.engine} · profundidade {analysis.depth}{(() => { const n = analysis.positions.filter((p) => p.depth >= 20).length; return n > 0 ? ` (${n} posições reanalisadas em profundidade ${Math.max(...analysis.positions.map((p) => p.depth))})` : '' })()}. A precisão de cada lance e a
        classificação seguem a chance de vitória estimada pelo motor; a nota da partida é a média simples
        da precisão dos lances.
      </p>
    </section>
  )
}
