# Etapa 1 — Reprodutibilidade

Data: 2026-11-10. Backup anterior: `chess-analyzer-backup-2026-11-10-pre-etapa1.tgz` (com `manifest-etapa1.sha256`).
Pré-requisito: etapa 0 aprovada.

## Problema medido na auditoria
Com a memória "a quente" (comportamento anterior), o melhor lance diferia da análise isolada em 19% das posições e
a classe de 19% dos lances (5 trocas entre erro e não-erro): o resultado de um lance dependia do que o motor havia
analisado antes.

## O que foi feito
1. **Memória a frio por padrão** (`StockfishEngine`, opção `hashReset: 'per-position'`): `ucinewgame` antes de cada
   posição. O modo antigo (`'none'`) continua existindo e é usado só no teste de contraste.
2. **Ordem fixa e independente**: a partida é analisada em ordem, e com memória a frio a ordem deixa de importar
   (provado em teste, abaixo). Tamanho da memória fixo em 32 MB e registrado (não se ajusta ao aparelho).
3. **Rótulo da nota da partida**: passou a "precisão média" (média simples da precisão de cada lance) na tela, no
   histórico e na tela Sobre, que agora diz que **não** é a "precisão" publicada por Lichess/Chess.com.
   *Não adotei a fórmula do Lichess*: não consegui confirmar, em fontes acessíveis, o tamanho da janela e os limites
   dos pesos de volatilidade; implementar de memória seria inventar. Fica como decisão futura, com fonte verificada.
4. **Repetição e 50 lances** (`findDrawClaims`, `PositionEval.drawClaim`): marca, como fato das regras, a posição em
   que o empate podia ser reivindicado. Se a partida **termina empatada exatamente nela**, é fim de partida (50%, sem
   motor). Se a partida continua, a nota do motor é mantida e só fica o aviso (o motor não conhece o histórico).
5. **Versão das regras** `r1` → `r2-2026-11`; a origem registra `hashReset: 'per-position'`.

Análises salvas antes desta etapa continuam abrindo e indicam `hashReset: 'none'` (foram feitas a quente).

## Critérios de aprovação e resultado

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | Todos os testes anteriores continuam passando, typecheck, lint, build e e2e (offline e celular) | Passam (47 testes; 9 novos) |
| 2 | Uma instância analisando em sequência = busca isolada (valor, nós, variante) | Passa (8 posições, d12) |
| 3 | A ordem não importa: sequência invertida dá resultado idêntico | Passa |
| 4 | Analisar a mesma partida duas vezes na mesma instância dá análises idênticas | Passa |
| 5 | O teste enxerga o problema antigo (contraste com `'none'`) | Passa: o modo a quente difere da referência |
| 6 | **App real × referência, partida inteira**: `npm run bench:live` (d16, 5 partidas) | **295/295 posições idênticas** (valor, nós, melhor lance); 0/294 classes diferentes. Antes: 19% das classes diferiam |
| 7 | Chrome real (WASM no Web Worker) = referência gerada em Node | **12/12 posições idênticas** (d1 a d12, valor, nós e variante): `npm run bench:browser` |
| 8 | Repetição e 50 lances | 4 testes: 3ª ocorrência, relógio 100, partida empatada na repetição (fim por regra, sem motor), partida que continua (nota mantida + aviso) |
| 9 | Linha de base da etapa 0 inalterada | Passa (o teste compara com `bench/expected/baseline.json`) |

## Custo
Uma medição (3 partidas, d16, este servidor): a frio 61 s / 29,0 M nós; a quente 56 s / 26,5 M nós, ou seja,
cerca de 10% mais lento. É o preço de resultados reproduzíveis. Uma única medição: indicativa, não precisa.

## Limites
- Reprodutibilidade garantida para **mesmo motor, mesma memória (32 MB), mesma profundidade, thread única**. Outro
  motor (etapa 3) ou outra memória dá outro resultado: por isso tudo isso é registrado em cada análise.
- Verifiquei Node e Chrome (x86). **Não verifiquei WebView do Android nem outra arquitetura de CPU**; entra na etapa 8.
- O aviso de repetição/50 lances ainda não aparece na tela (dado já registrado; exibição na etapa 2, junto da
  confiança).

## Revisão de 2026-11-11 (a pedido do usuário)
- **Item 4 acima foi corrigido.** A primeira versão tratava uma partida empatada numa posição "reivindicável" como
  fim de partida por regra (50%, sem motor). Isso concluía mais do que os dados provam: um PGN empatado nessa posição
  pode ter terminado por acordo. Agora `drawClaim` só registra que a reivindicação **era possível** e a nota do motor é
  mantida. Testes trocados de acordo; os demais resultados desta etapa não mudam.
- **Fórmulas:** ver `docs/FORMULAS.md`. O texto "Não adotei a fórmula do Lichess" era impreciso: a conversão
  cp → vitória% e a precisão **do lance** usam fórmulas publicadas pelo Lichess; o que **não** foi adotado é a
  agregação da precisão **da partida**. Tela Sobre, README e comentários do código foram ajustados.
