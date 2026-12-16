// Etapa 4.0 — gera audit/AUDIT.md a partir dos JSONs (audit, split, power, excluded). Determinístico.
// Uso: node --experimental-strip-types bench/etapa4/tools/report.ts [--check]
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const J = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'))
const audit = J('audit/audit.json'), split = J('split/split.json'), power = J('audit/power.json'), excluded = J('pool/excluded.json')
const tbl = (rows: string[][]) => `${rows[0].join(' | ')}\n${rows[0].map(() => '---').join(' | ')}\n${rows.slice(1).map((r) => r.join(' | ')).join('\n')}`
const obj = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${k}: ${v}`).join('; ')

export function render(): string {
  const t = audit.totals, p = audit.plies
  const L: string[] = []
  L.push('# Etapa 4.0 — Relatório de auditoria dos dados', '', '> Gerado por `bench/etapa4/tools/report.ts` a partir de `audit/audit.json`, `split/split.json`, `audit/power.json` e `pool/excluded.json`. Não edite à mão. **Nenhum motor foi usado: esta auditoria só lê e valida lances.**', '')
  L.push('## 1. Resultado da leitura e validação', '')
  L.push(`- Partidas encontradas nas fontes: **${t.gamesInSources}**. Incluídas: **${t.included}**. Excluídas: **${t.excluded}** (${obj(t.excludedByReason)}).`)
  L.push(`- Cada lance das partidas incluídas foi validado pelas regras (chess.js); o resultado da etiqueta foi conferido com o texto e, nos mates, com a posição final.`)
  L.push(`- Meios-lances: **${t.pliesTotal}**. Posições (com a inicial, contando repetições): **${t.positionsTotalWithStart}**; posições distintas (4 primeiros campos do FEN): **${t.positionsUnique4Fields}**; posições distintas que também aparecem nas 5 partidas já usadas em \`bench/games\`: **${t.positionsSharedWithLegacy5}** (aberturas).`)
  L.push(`- Conferência extra: ${audit.plyCountTag.present} partidas trazem a etiqueta PlyCount da fonte; **${audit.plyCountTag.mismatches.length} divergências** com o número de lances lidos. (Isso detecta lances perdidos ou sobrando; **não** detecta um lance mal transcrito que ainda seja legal.)`)
  L.push(`- Meios-lances por partida: mínimo ${p.min}, quartis ${p.p25}/${p.median}/${p.p75}, máximo ${p.max}, média ${p.mean}.`, '')
  L.push('### Partidas excluídas (nenhuma foi "consertada")', '')
  L.push(tbl([['Fonte/arquivo', 'Nº no arquivo', 'Motivo', 'Detalhe', 'Jogadores / data'], ...excluded.map((e: any) => [`${e.source}/${e.sourceFile}`, String(e.indexInFile), e.reason, e.detail, `${e.headers.White} × ${e.headers.Black} (${e.headers.Date})`])]), '')
  L.push('## 2. Diversidade (o que o conjunto tem e o que NÃO tem)', '')
  L.push(`- Por coleção: ${obj(audit.bySource)} (duas coleções, cada uma centrada em um jogador: Fischer e Tal).`)
  L.push(`- Por década: ${obj(audit.byDecade)}. Anos: ${Object.keys(audit.byYear).sort()[0]}–${Object.keys(audit.byYear).sort().at(-1)}. **Nenhuma partida posterior a 1967.**`)
  L.push(`- Adversários distintos: ${audit.distinctOpponents}. **Elo disponível: ${obj(audit.eloAvailable)}** — o nível dos jogadores não pode ser quantificado.`)
  L.push(`- Resultados: ${obj(audit.results)}. Empates: ${Math.round((100 * audit.results['1/2-1/2']) / t.included)}% (proporção baixa: as coleções são seleções de partidas escolhidas em livros, não amostras aleatórias de partidas jogadas).`)
  L.push(`- Fim detectado pelas regras: ${obj(audit.boardEnd)} (o restante terminou por abandono/acordo/tempo, que as regras não provam).`)
  L.push(`- Famílias ECO: ${obj(audit.ecoFamily)}. Primeiro lance: ${obj(audit.firstMove)}.`)
  L.push(`- Cor do jogador da coleção: ${obj(audit.featuredColor)}.`)
  L.push(`- Etiquetas faltantes: ${obj(audit.missingHeaders)}.`)
  L.push(`- Partidas incluídas com linha de cabeçalho malformada na fonte (registrada, **não reparada**): ${audit.malformedHeaderGames.map((g: any) => `${g.id} (${g.white} × ${g.black}, ${g.date}; linha \`${g.malformedLines.join(' / ')}\`)`).join('; ') || 'nenhuma'}.`, '')
  L.push('## 3. Divisão proposta (PROPOSTA; só vale após aprovação)', '')
  const s = (k: 'train' | 'holdout') => split[k]
  L.push(tbl([
    ['', 'Treino', 'Holdout'],
    ['Partidas', String(s('train').games), String(s('holdout').games)],
    ['Meios-lances', String(s('train').plies), String(s('holdout').plies)],
    ['Por coleção', obj(s('train').bySource), obj(s('holdout').bySource)],
    ['Resultados', obj(s('train').results), obj(s('holdout').results)],
    ['Anos', `${s('train').years.min}–${s('train').years.max}`, `${s('holdout').years.min}–${s('holdout').years.max}`],
    ['Mediana de meios-lances', String(s('train').pliesMedian), String(s('holdout').pliesMedian)],
    ['SHA-256 do PGN', `\`${s('train').pgnSha256}\``, `\`${s('holdout').pgnSha256}\``],
  ]), '')
  L.push(`Posições distintas: treino ${split.positionOverlap4Fields.trainUnique}, holdout ${split.positionOverlap4Fields.holdoutUnique}, **compartilhadas entre os dois: ${split.positionOverlap4Fields.shared}** (aberturas comuns; vazamento entre treino e holdout é pequeno, mas existe e fica declarado). O equilíbrio acima foi apenas **reportado**: a regra não permite re-sortear.`, '')
  L.push(`Compromisso do holdout (SHA-256 da lista \`id:hash-dos-lances\`): \`${split.holdoutCommitmentSha256}\`.`, '')
  L.push('## 4. Precisão estatística esperada (matemática; premissas NÃO medidas)', '')
  L.push(`Fórmula: ${power.formula}; m = ${power.meanPliesPerGame} meios-lances/partida. ρ (correlação entre lances da mesma partida) é desconhecido: cenários 0 (otimista, irreal), 0,02, 0,05 e 0,10.`, '')
  L.push('Metade da largura do intervalo de 95% (em pontos percentuais) para uma proporção de ~75% (ex.: concordância de classe entre profundidades):', '')
  L.push(tbl([['Partidas', 'Meios-lances', 'ρ=0', 'ρ=0,02', 'ρ=0,05', 'ρ=0,10'], ...power.agreement.map((a: any) => [String(a.games), String(a.plies), ...['0', '0.02', '0.05', '0.1'].map((r) => `±${a.halfWidthPp['0.75'][r]}`)])]), '')
  L.push(`Para comparação, os números das 5 partidas já usadas (294 lances, 74,8% de concordância d16×d24) têm incerteza de ±${power.legacy5AgreementHalfWidthPp['0']} a ±${power.legacy5AgreementHalfWidthPp['0.1']} pontos (ρ de 0 a 0,10): **o "75%" histórico é pouco preciso**.`, '')
  L.push('Rótulos raros — **revisado**: os eventos de uma mesma partida são correlacionados (mesmo jogador, mesma estrutura, mesma sequência tática), então contar cada lance como observação independente é otimista demais. Três cenários de precisão (metade da largura, pontos percentuais, para uma precisão de 80%): *independente* (otimista, irreal), *agrupado* (ρ=0,3 entre eventos da mesma partida) e *pior caso* (eventos da mesma partida contam como um só; unidade efetiva = nº de partidas com ao menos 1 evento). Taxas ilustrativas, vindas das 5 partidas famosas; **não são taxas da população**.', '')
  const rates = ['0.005', '0.01', '0.024', '0.05']
  const pct = (r: string) => `${Number(r) * 100}%`
  L.push(tbl([['Partidas', ...rates.map((r) => `eventos @${pct(r)}`), ...rates.map((r) => `partidas c/ evento @${pct(r)}`)], ...power.rare.map((a: any) => [String(a.games), ...rates.map((r) => String(a.expectedCount[r])), ...rates.map((r) => String(a.expectedGamesWithEvent[r]))])]), '')
  for (const [k, name] of [['independent', 'independente (otimista)'], ['clustered', 'agrupado ρ=0,3'], ['worstCase', 'pior caso (1 por partida)']] as const) {
    L.push(`Precisão ± (pp) — ${name}:`, '')
    L.push(tbl([['Partidas', ...rates.map((r) => `@${pct(r)}`)], ...power.rare.map((a: any) => [String(a.games), ...rates.map((r) => `±${a.precisionHalfWidthPpAtP80[k][r]}`)])]), '')
  }
  L.push('Se um rótulo raro **não** aparecer nenhuma vez (regra dos três): limite superior de 95% da taxa. Em lances (supõe independência) e em partidas (limite honesto quando os eventos se agrupam):', '')
  L.push(tbl([['Partidas', ...rates.map((r) => `lances @${pct(r)}`), 'partidas'], ...power.rare.map((a: any) => [String(a.games), ...rates.map((r) => `${a.upper95IfZeroEventsPlyLevelPct[r]}%`), `${a.upper95IfZeroEventsGameLevelPct['0.01']}%`])]), '')
  L.push('## 5. Custo estimado de gerar referências d24 (extrapolação, NÃO medida em escala)', '')
  L.push('Base: 285 posições medidas na etapa 3.0 (Stockfish completo, d24, um processo): média 10,4 s/posição, ~0,53 GiB cada processo. Treino (~5.591 posições): ~16 h; holdout (~5.865): ~17 h; tudo: ~32 h de um processo — dividido em processos paralelos conforme a memória disponível. A referência do holdout só será gerada na abertura do holdout.', '')
  return `${L.join('\n')}\n`
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = render(), p = join(ROOT, 'audit/AUDIT.md')
  if (process.argv.includes('--check')) {
    const same = existsSync(p) && readFileSync(p, 'utf8') === text
    console.log(same ? 'ok: AUDIT.md idêntico' : 'DIFERE: audit/AUDIT.md'); process.exit(same ? 0 : 1)
  }
  writeFileSync(p, text); console.log('AUDIT.md gravado')
}
