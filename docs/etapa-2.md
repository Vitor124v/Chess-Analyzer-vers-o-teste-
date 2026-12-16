# Etapa 2 — Evidência e confiança

Data: 2026-11-13. Backup anterior: `chess-analyzer-backup-2026-11-13-pre-etapa2.tgz` (com `manifest-etapa2.sha256`).
Pré-requisito: etapa 1 aprovada, com a revisão de 2026-11-11.

## Objetivo
Cada resultado mostrado diz de onde vem (provado, calculado ou heurístico) e, nos lances calculados, se a classe é
**estável** ou **provisória** — sem inventar nenhum número e sem mudar nenhuma classificação.

## Estado em que encontrei o projeto
Havia código exploratório da etapa 2 de 2026-11-11 (registro das iterações da busca, `stability.ts`,
`bench/explore-stability.ts`), sem relatório nem critérios, e um backup `…2026-11-11-pre-etapa2.tgz`. Não tenho registro
de ter validado aquele código. Adotei o que é útil (as iterações do motor e `classesByDepth`) **depois de revisá-lo e
testá-lo**. Encontrei e corrigi um erro nele: o script exploratório não aplicava a janela de estabilidade (as regras
"últimas 2…6" davam resultados idênticos). Os resultados abaixo são do script corrigido.

## O que foi feito
1. `src/core/analysis/evidence.ts` (`moveEvidence`, `evidenceCounts`): nível de evidência e confiança por lance, calculados
   a partir do que o motor reportou em cada profundidade (nada é gravado a mais nem inventado).
2. Tela: selo **Provado / Calculado / Heurístico**, selo **classe estável / provisória**, explicação em linguagem simples
   (inclusive a sequência de classes quando oscila), marca **~** nos lances provisórios, contagem e legenda no resumo,
   aviso de **empate reivindicável** (dado da etapa 1) e parágrafo na tela Sobre.
3. Medição: `bench/measure.ts` (`evidenceTable`), tabela em `npm run bench`, linha de base em `bench/expected/baseline.json`.
4. `bench/live.ts` agora também confere o app real contra a referência na evidência.

Nenhuma classificação mudou (a linha de base das etapas 0 e 1 está **idêntica**, conferida chave por chave).

## Critérios de aprovação (definidos antes da medição final)
Nota de transparência: a janela de 4 profundidades foi escolhida olhando as 3 partidas de "treino" (Ópera, Imortal,
Sempre-viva) numa exploração anterior; as 2 de "validação" (Byrne x Fischer, Kasparov x Topalov) servem de conferência.
Os critérios abaixo foram fixados antes de calcular a tabela final, mas depois de ver a exploração; são modestos de propósito.

| # | Critério | Resultado |
| --- | --- | --- |
| C1 | No padrão (d16), as classes estáveis concordam com a classe do d24 em ≥ 80% (todas as partidas e só validação) e ≥ 20 p.p. acima das provisórias | **Passa**: todas 85% x 52% (33 p.p.); validação 84% x 53% |
| C2 | Nunca rotular como estável o que oscilou; sem iterações = "desconhecida" | **Passa** (7 testes de lógica; 0 desconhecidas nas partidas de teste) |
| C3 | Mesma direção (estáveis > provisórias) em d12, d16 e d20, em todos os conjuntos | **Passa** |
| C4 | Nenhuma classificação mudou; testes, linha de base e reprodutibilidade das etapas 0 e 1 intactos | **Passa** (58 testes; `bench:live` 295/295 idênticas; Chrome 12/12) |
| C5 | O app real (motor ao vivo) produz a mesma evidência que a referência | **Passa**: 294/294 lances iguais (nível, confiança e classes por profundidade) |
| C6 | Typecheck, lint, build e e2e (incl. offline e celular) | Passam (3 verificações novas no e2e) |

## Resultados (5 partidas de mestres, 294 lances; "acerto" = classe-base igual à do d24)

| Profundidade | Estáveis | Acerto das estáveis | Provisórias | Acerto das provisórias |
| --- | --- | --- | --- | --- |
| 12 | 173 de 290 (60%) | 80% | 117 | 44% |
| 16 (padrão) | 199 de 290 (69%) | 85% | 91 | 52% |
| 20 | 216 de 290 (74%) | 90% | 74 | 65% |

(Mais 4 lances de xeque-mate, provados pelas regras.) Tabela completa, por conjunto: `npm run bench`.

## O que a regra NÃO faz (leia antes de confiar)
- **"Estável" não é "certo".** No d16, 15% das classes estáveis ainda diferem do d24.
- **Erros graves escondidos:** no d16 houve 9 lances que trocam entre "erro/capivarada" e "não erro" em relação ao d24.
  A regra marcou como provisórios 5 deles (56%); **4 estavam em lances marcados como estáveis**. No d12, 10 de 14; no d20,
  0 de 4. São amostras minúsculas (9 casos): não dá para afirmar uma taxa. Isto confirma o que a auditoria indicava:
  detectar esses casos exige verificação mais funda (etapa 3), não só olhar a estabilidade.
- A referência d24 também é cálculo do motor; "acerto" mede convergência, não correção absoluta.
- 5 partidas de mestres: faltam partidas de nível parecido com o seu.
- Cerca de 31% dos lances ficam provisórios no d16 nessas partidas; em partidas mais simples deve ser menos (não medido).
- Análises salvas antes das iterações aparecem como "desconhecida".

## Próximo passo (etapa 3)
Verificador profundo opcional (Stockfish completo, download único) para reanalisar os lances provisórios e os
erros graves, com os mesmos critérios medidos na suíte.

## Aprovação com ressalvas (2026-11-13) — exigências permanentes
1. **Estabilidade nunca é garantia de correção.** Os resultados mostram erros graves em lances classificados como
   estáveis (4 dos 9 trocas erro↔não-erro no d16). Nenhum texto do app pode apresentar "estável" como "correto".
2. **Escopo da validação:** a validação atual usa **apenas cinco partidas de mestres** (294 lances), e a referência d24
   é **cálculo do mesmo motor, não a verdade absoluta**. Os percentuais desta etapa valem para esse conjunto.
3. Critérios, testes e linhas de base desta e das etapas anteriores permanecem intactos; mudanças só somam.
