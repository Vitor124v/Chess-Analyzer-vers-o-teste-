# Etapa 3.1 — Protocolo (escrito e fixado ANTES de executar a seleção)

Data: 2026-11-13. Este arquivo é escrito antes de qualquer cálculo da etapa 3.1; o script imprime o hash dele ao executar.
Critérios G1–G5 aprovados em `docs/etapa-3-plano.md` e **não alterados**.

## Dados permitidos
- **Somente as 3 partidas de treino:** Ópera, Imortal e Sempre-viva. Nada de Byrne x Fischer nem Kasparov x Topalov.
- O script só consulta posições alcançáveis pelas partidas de treino; qualquer consulta a uma posição exclusiva da validação
  é bloqueada e faz o script falhar (testado).
- Transparência: antes desta etapa eu já tinha calculado, de modo exploratório e **sem usar para decidir nada**, a cobertura das
  políticas nas 5 partidas contra o d24 do lite (planejamento, seção 2). Isso não define regras aqui; as regras abaixo são fixadas
  agora e valem como estão.

## Simulação do verificador (sem implementá-lo)
Para cada lance **selecionado**, a classe verificada é calculada pela mesma função `classifyMove`, com as avaliações do Stockfish
completo na profundidade Dv (iteração Dv da busca d24 gravada, que equivale a `go depth Dv` em thread única — verificado) nas
duas posições do lance. Lances não selecionados mantêm a classe padrão (lite d16). A verdade é a classe do completo d24.
Candidatas a Dv: **18, 20 e 22** (d24 fica de fora: seria idêntico à referência).

## Políticas
- **P1 (padrão aprovado):** lance com confiança provisória ou desconhecida, ou com classe-base erro/capivarada (mesmo estável).
- **P2:** P1 mais os lances de classe-base imprecisão.
- Lances provados (xeque-mate) nunca são verificados.

## Controle de mesmo custo
Nas mesmas posições, o lite na maior profundidade cujo número de nós acumulado não ultrapasse o do completo em Dv naquela posição.
Custo reportado em nós (exato) e em segundos **estimados** (tempo medido do completo d24 de cada posição × fração de nós).

## Critérios G5 aplicados ao treino (limiares aprovados)
Sobre as 3 partidas de treino, para uma política e uma profundidade:
1. **Sem piora:** concordância de classe da verificada ≥ a da padrão, nos lances selecionados.
2. **Ganho nos provisórios:** concordância de classe dos lances provisórios sobe ≥ 15 pontos percentuais.
3. **Erros graves:** trocas erro↔não-erro finais (lances selecionados com a classe verificada, os demais com a padrão, contando as
   introduzidas) ≤ 60% das da padrão.
4. **Supera o controle:** concordância de classe da verificada **estritamente maior** que a do controle nos lances selecionados.

## Regra de decisão (fixada agora)
1. **Dv:** para a **P1**, a menor profundidade entre 18, 20 e 22 que cumpra G5.1 a G5.4 no treino. Se nenhuma cumprir, a etapa **não é
   aprovada**: os dados são apresentados e nada é escolhido ou ajustado.
2. **P2:** só substitui a P1 se, na profundidade escolhida, (a) tiver pelo menos **1 troca erro↔não-erro final a menos** que a P1,
   (b) cumprir G5.1 a G5.4 e (c) custar no máximo **25% a mais em nós** que a P1. Caso contrário, fica a P1.
3. Decisão registrada em relatório **antes** de abrir a validação. A validação roda uma única vez, depois, sem reajuste.

## Limites declarados de antemão
- Treino = 3 partidas de mestres (~122 lances) e apenas 6 trocas erro↔não-erro do padrão: qualquer critério sobre elas é frágil.
- **Viés:** o verificador e a verdade (completo d24) são do mesmo motor e a iteração Dv é um prefixo da mesma busca da verdade.
  A concordância com a verdade é, por construção, favorecida (e tanto mais quanto mais perto de 24). Também reporto a concordância
  contra o lite d24 (informativo, favorece o controle). O G5.4 contra a verdade do mesmo motor tende a favorecer o verificador.
