# Etapa 4.0 — Relatório de auditoria dos dados

> Gerado por `bench/etapa4/tools/report.ts` a partir de `audit/audit.json`, `split/split.json`, `audit/power.json` e `pool/excluded.json`. Não edite à mão. **Nenhum motor foi usado: esta auditoria só lê e valida lances.**

## 1. Resultado da leitura e validação

- Partidas encontradas nas fontes: **161**. Incluídas: **159**. Excluídas: **2** (repetida-no-conjunto: 2).
- Cada lance das partidas incluídas foi validado pelas regras (chess.js); o resultado da etiqueta foi conferido com o texto e, nos mates, com a posição final.
- Meios-lances: **12895**. Posições (com a inicial, contando repetições): **13054**; posições distintas (4 primeiros campos do FEN): **11352**; posições distintas que também aparecem nas 5 partidas já usadas em `bench/games`: **24** (aberturas).
- Conferência extra: 99 partidas trazem a etiqueta PlyCount da fonte; **0 divergências** com o número de lances lidos. (Isso detecta lances perdidos ou sobrando; **não** detecta um lance mal transcrito que ainda seja legal.)
- Meios-lances por partida: mínimo 33, quartis 61/79/96, máximo 161, média 81.1.

### Partidas excluídas (nenhuma foi "consertada")

Fonte/arquivo | Nº no arquivo | Motivo | Detalhe | Jogadores / data
--- | --- | --- | --- | ---
brianerdelyi-ChessPGN/Life and Games of Mikhail Tal.pgn | 40 | repetida-no-conjunto | mesmos lances que fischer60-017 | Robert James Fischer × Mikhail Tal (1959.10.26)
brianerdelyi-ChessPGN/Life and Games of Mikhail Tal.pgn | 67 | repetida-no-conjunto | mesmos lances que fischer60-023 | Robert James Fischer × Mikhail Tal (1960.11.01)

## 2. Diversidade (o que o conjunto tem e o que NÃO tem)

- Por coleção: tal: 99; fischer60: 60 (duas coleções, cada uma centrada em um jogador: Fischer e Tal).
- Por década: 1960s: 91; 1950s: 65; 1940s: 3. Anos: 1949–1967. **Nenhuma partida posterior a 1967.**
- Adversários distintos: 99. **Elo disponível: sem Elo: 159** — o nível dos jogadores não pode ser quantificado.
- Resultados: 1-0: 94; 0-1: 46; 1/2-1/2: 19. Empates: 12% (proporção baixa: as coleções são seleções de partidas escolhidas em livros, não amostras aleatórias de partidas jogadas).
- Fim detectado pelas regras: none: 157; checkmate: 2 (o restante terminou por abandono/acordo/tempo, que as regras não provam).
- Famílias ECO: B: 58; C: 41; E: 29; A: 22; D: 9. Primeiro lance: e4: 99; d4: 42; c4: 14; Nf3: 4.
- Cor do jogador da coleção: tal:white: 62; fischer60:white: 37; tal:black: 37; fischer60:black: 23.
- Etiquetas faltantes: completo: 157; Event: 1; Event,Site: 1.
- Partidas incluídas com linha de cabeçalho malformada na fonte (registrada, **não reparada**): tal-076 (Mikhail Tal × Robert James Fischer, 1962.05.06; linha `vent "Curacao Candidates"]`).

## 3. Divisão proposta (PROPOSTA; só vale após aprovação)

 | Treino | Holdout
--- | --- | ---
Partidas | 80 | 79
Meios-lances | 6279 | 6616
Por coleção | fischer60: 30; tal: 50 | fischer60: 30; tal: 49
Resultados | 1-0: 45; 0-1: 26; 1/2-1/2: 9 | 1-0: 49; 0-1: 20; 1/2-1/2: 10
Anos | 1951–1967 | 1949–1966
Mediana de meios-lances | 78 | 81
SHA-256 do PGN | `f230335387b15601ab09438c37d7bbf3b7076ced6528f64241326c9b89ca7d22` | `f806a98ea6266c0d594aeb77e3e08be2d2da80aa2061b51c61bd7c1a89d5e302`

Posições distintas: treino 5658, holdout 5935, **compartilhadas entre os dois: 241** (aberturas comuns; vazamento entre treino e holdout é pequeno, mas existe e fica declarado). O equilíbrio acima foi apenas **reportado**: a regra não permite re-sortear.

Compromisso do holdout (SHA-256 da lista `id:hash-dos-lances`): `847b6172bac6840828f64e5bbaca14d063da0cc2cf73c04c63d8e29db12bda9e`.

## 4. Precisão estatística esperada (matemática; premissas NÃO medidas)

Fórmula: deff = 1 + (m−1)·ρ; n_eff = N/deff; intervalo de Wilson 95%; m = 81.1 meios-lances/partida. ρ (correlação entre lances da mesma partida) é desconhecido: cenários 0 (otimista, irreal), 0,02, 0,05 e 0,10.

Metade da largura do intervalo de 95% (em pontos percentuais) para uma proporção de ~75% (ex.: concordância de classe entre profundidades):

Partidas | Meios-lances | ρ=0 | ρ=0,02 | ρ=0,05 | ρ=0,10
--- | --- | --- | --- | --- | ---
10 | 811 | ±3 | ±4.8 | ±6.6 | ±8.8
15 | 1217 | ±2.4 | ±3.9 | ±5.4 | ±7.2
25 | 2027 | ±1.9 | ±3 | ±4.2 | ±5.6
40 | 3244 | ±1.5 | ±2.4 | ±3.3 | ±4.5
60 | 4866 | ±1.2 | ±2 | ±2.7 | ±3.6
80 | 6488 | ±1.1 | ±1.7 | ±2.4 | ±3.2

Para comparação, os números das 5 partidas já usadas (294 lances, 74,8% de concordância d16×d24) têm incerteza de ±4.9 a ±12.6 pontos (ρ de 0 a 0,10): **o "75%" histórico é pouco preciso**.

Rótulos raros — **revisado**: os eventos de uma mesma partida são correlacionados (mesmo jogador, mesma estrutura, mesma sequência tática), então contar cada lance como observação independente é otimista demais. Três cenários de precisão (metade da largura, pontos percentuais, para uma precisão de 80%): *independente* (otimista, irreal), *agrupado* (ρ=0,3 entre eventos da mesma partida) e *pior caso* (eventos da mesma partida contam como um só; unidade efetiva = nº de partidas com ao menos 1 evento). Taxas ilustrativas, vindas das 5 partidas famosas; **não são taxas da população**.

Partidas | eventos @0.5% | eventos @1% | eventos @2.4% | eventos @5% | partidas c/ evento @0.5% | partidas c/ evento @1% | partidas c/ evento @2.4% | partidas c/ evento @5%
--- | --- | --- | --- | --- | --- | --- | --- | ---
10 | 4 | 8 | 19 | 41 | 3.3 | 5.6 | 8.6 | 9.8
15 | 6 | 12 | 29 | 61 | 5 | 8.3 | 12.9 | 14.7
25 | 10 | 20 | 49 | 101 | 8.3 | 13.9 | 21.4 | 24.6
40 | 16 | 32 | 78 | 162 | 13.3 | 22.2 | 34.3 | 39.3
60 | 24 | 49 | 117 | 243 | 20 | 33.3 | 51.4 | 59
80 | 32 | 65 | 156 | 324 | 26.7 | 44.4 | 68.6 | 78.6

Precisão ± (pp) — independente (otimista):

Partidas | @0.5% | @1% | @2.4% | @5%
--- | --- | --- | --- | ---
10 | ±31.5 | ±24.6 | ±17 | ±12
15 | ±27.5 | ±20.9 | ±14.1 | ±9.9
25 | ±22.5 | ±16.7 | ±11 | ±7.7
40 | ±18.4 | ±13.4 | ±8.8 | ±6.1
60 | ±15.3 | ±11 | ±7.2 | ±5
80 | ±13.4 | ±9.6 | ±6.2 | ±4.3

Precisão ± (pp) — agrupado ρ=0,3:

Partidas | @0.5% | @1% | @2.4% | @5%
--- | --- | --- | --- | ---
10 | ±31.5 | ±24.6 | ±19 | ±16.3
15 | ±27.5 | ±20.9 | ±15.8 | ±13.5
25 | ±22.5 | ±16.7 | ±12.4 | ±10.6
40 | ±18.4 | ±13.4 | ±9.9 | ±8.4
60 | ±15.3 | ±11 | ±8.1 | ±6.9
80 | ±13.4 | ±9.6 | ±7.1 | ±6

Precisão ± (pp) — pior caso (1 por partida):

Partidas | @0.5% | @1% | @2.4% | @5%
--- | --- | --- | --- | ---
10 | ±33.4 | ±28.4 | ±24.1 | ±22.8
15 | ±29.4 | ±24.4 | ±20.4 | ±19.2
25 | ±24.4 | ±19.7 | ±16.2 | ±15.3
40 | ±20.1 | ±16 | ±13.1 | ±12.2
60 | ±16.8 | ±13.2 | ±10.7 | ±10.1
80 | ±14.7 | ±11.5 | ±9.3 | ±8.7

Se um rótulo raro **não** aparecer nenhuma vez (regra dos três): limite superior de 95% da taxa. Em lances (supõe independência) e em partidas (limite honesto quando os eventos se agrupam):

Partidas | lances @0.5% | lances @1% | lances @2.4% | lances @5% | partidas
--- | --- | --- | --- | --- | ---
10 | 73.98% | 36.99% | 15.41% | 7.4% | 30%
15 | 49.3% | 24.65% | 10.27% | 4.93% | 20%
25 | 29.6% | 14.8% | 6.17% | 2.96% | 12%
40 | 18.5% | 9.25% | 3.85% | 1.85% | 7.5%
60 | 12.33% | 6.17% | 2.57% | 1.23% | 5%
80 | 9.25% | 4.62% | 1.93% | 0.92% | 3.75%

## 5. Custo estimado de gerar referências d24 (extrapolação, NÃO medida em escala)

Base: 285 posições medidas na etapa 3.0 (Stockfish completo, d24, um processo): média 10,4 s/posição, ~0,53 GiB cada processo. Treino (~5.591 posições): ~16 h; holdout (~5.865): ~17 h; tudo: ~32 h de um processo — dividido em processos paralelos conforme a memória disponível. A referência do holdout só será gerada na abertura do holdout.

