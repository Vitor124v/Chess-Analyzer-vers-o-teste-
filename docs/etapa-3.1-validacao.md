# Etapa 3.1 — Validação única (P2, Dv = 22)

Data: 2026-11-14. Configuração decidida no treino e aprovada: **P2, Dv22** (`docs/etapa-3.1-decisao.md`, sha256 `772e24ae…a64f`, gravada antes).
Partidas: Byrne x Fischer (82 lances) e Kasparov x Topalov (87 lances) = **169 lances**. Executada **uma vez**, sem reajuste de Dv, política, G1–G5 ou limiares.
Resultado: `bench/expected/validation-3.1.json` (o script se recusa a rodar de novo sem `--force`). Testes: `tests/validation-3.1.test.ts`.
O verificador **não foi implementado**: é a mesma simulação do treino (iteração 22 da busca do completo == `go depth 22`, thread única).
Verdade = Stockfish completo d24 = **um cálculo, não a verdade do xadrez**.

## G5.1–G5.4 na validação (todos cumpridos, mas leia G5.3)
| Critério | Limiar | Resultado | |
|---|---|---|---|
| G5.1 sem piora (nos 57 lances verificados) | verificada ≥ padrão | 50 vs 29 de 57 (controle 34) | cumpre |
| G5.2 ganho nos provisórios | ≥ +15 pp | 29 → 49 de 55 (**+36,4 pp**) | cumpre |
| G5.3 trocas erro↔não-erro finais | ≤ 60% das do padrão | padrão **0** → verificada **0** (limite 0) | cumpre **só por vacuidade** |
| G5.4 supera o controle de mesmo custo | verificada > controle | 50 > 34 | cumpre |

**G5.3 não demonstra nada aqui:** nas duas partidas de validação o padrão (lite d16) **não tem nenhuma** troca erro↔não-erro vs o completo d24 (as 6 do conjunto estão todas no treino). Passar com 0 ≤ 0 significa apenas que o verificador não introduziu nenhuma; **não prova que detecta erros graves melhor**. Essa capacidade só foi medida no treino (6 → 1) e em “todas as 5 partidas” (abaixo), cujas correções vêm todas do treino.
O controle teve 1 troca (Kasparov x Topalov).

## Detalhe (validação, 169 lances; selecionados 57; posições verificadas 95 de 169)
| Medida | Padrão (lite d16) | Verificada (completo d22) | Controle (lite, mesmo nº de nós) |
|---|---|---|---|
| Concordância de classe nos selecionados | 29/57 (50,9%) | **50/57 (87,7%)** | 34/57 (59,6%) |
| Provisórios (55) | 29 | **49** | — |
| Trocas finais erro↔não-erro | 0 | 0 | 1 |
| Trocas introduzidas / corrigidas | — | 0 / 0 | — |
| Nós | — | 112,1 M | 90,5 M |
| Tempo estimado (Node x86, não celular) | — | ~401 s (~4,2 s/posição) | ~324 s |

Por partida: Byrne x Fischer 17 → 27 de 32 (controle 19), ~186 s; Kasparov x Topalov 12 → 23 de 25 (controle 15), ~214 s. G5.1–G5.4 cumpridos em cada uma.
Lances de classe de todo o conjunto de validação (derivado por aritmética dos números acima): padrão 118/168 não provados (70,2%) → com verificação 139/168 (82,7%) contra o completo d24.

## Todas as 5 partidas (G5 pede conferir também aí): 294 lances, 107 selecionados, 175 posições
Selecionados: padrão 52 → verificada 90 (controle 64) · provisórios 43 → 75 de 91 (+35,2 pp) · trocas finais **6 → 1** (controle 4), **0 introduzidas, 5 corrigidas** · 281,8 M nós (controle 220,6 M) · ~1019 s estimados. G5.1–G5.4 cumprem.

## Comparação com as linhas de base anteriores (padrão lite d16 vs completo d24, etapa 3.0)
| | Treino (3.1) | Validação | 5 partidas |
|---|---|---|---|
| Provisórios que concordam com o d24 (padrão) | 14/36 | 29/55 | 43/91 |
| Provisórios, verificada | 26/36 | 49/55 | 75/91 |
| Trocas erro↔não-erro do padrão | 6 | 0 | 6 |
| Trocas finais com verificação | 1 | 0 | 1 |
Os valores do padrão coincidem com `baseline-full-ref.json` (validação: 29/55 provisórios, 0 trocas) — consistência verificada, nada foi recalculado de outro modo.
A decisão de treino (d22) não muda com a validação; só a confirma.

## Informativo: contra o lite d24 (não entra nos critérios)
Validação, 57 selecionados: padrão 30, verificada 37, **controle 41**. Contra a verdade do lite o controle volta a concordar mais que a verificada (mesmo padrão do treino). Logo, o ganho em G5.4 vem de “aproximar-se do completo d24”, e não prova maior correção em termos absolutos.

## Limites que continuam valendo
- 5 partidas de mestres; 2 na validação, **sem um único erro grave do padrão** nelas, então G5.3 não foi testado de fato na validação.
- Viés de mesmo motor/prefixo de busca: d22 é prefixo do d24 da verdade; a concordância é favorecida por construção.
- Dv22 custa ~4–8 s por posição em Node x86; em celular será maior e a memória do completo ainda não foi medida em Android.
- Concordância com o Stockfish d24 não é prova de verdade absoluta do xadrez.

## Conclusão (sem reajuste)
Nenhum critério G5 falhou na validação. G5.3 passou por vacuidade e deve ser lido assim. Aguardando sua revisão; nada do verificador foi implementado, e Pages, G1–G5, backups (pré-validação incluído), manifestos e referências estão preservados.
