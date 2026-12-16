# Fórmulas e regras de cálculo — o que é de onde

Versão das regras: `r2-2026-11` (`RULES_VERSION`). Cada item diz se é **publicado por terceiros**, **decisão deste
projeto** ou **não verificado**. Valores fixos testados em `tests/analysis.test.ts`.

## 1. O que o motor entrega
Stockfish 19 lite (WASM, thread única, memória 32 MB, limpa antes de cada posição), com busca até profundidade fixa
(padrão 16). Entrega pontuação em **centipeões (cp)** ou **mate em N**, do ponto de vista de quem joga a vez.

## 2. Centipeões → chance de vitória

`vitória% = 50 + 50 · (2 / (1 + e^(−0,00368208 · cp)) − 1)`  (função `cpToWinPct`)

- **Origem: fórmula publicada pelo Lichess** em <https://lichess.org/page/accuracy>. Confirmei na página, em
  2026-11-10, a fórmula e a constante 0,00368208.
- **Não verificado:** a constante foi ajustada pelo Lichess para avaliações de motor de outra época. Não verifiquei
  que ela descreve bem os centipeões do Stockfish 19 (as versões recentes normalizam os centipeões). O motor também
  informa vitória/empate/derrota (WDL, ligado no app mas **não usado** nesta conversão). Comparar as duas
  conversões é uma medição possível; hoje não foi feita.
- **Decisão do projeto: mate.** Mate a favor de quem joga vale 100%; mate contra vale 0%, sem gradação pela
  distância do mate (`scoreToWinPct`). Não verifiquei se o Lichess trata o mate da mesma forma.
- Valores calculados: 0 cp → 50; 100 cp → 59,1026; 300 cp → 75,1126; 1000 cp → 97,5447.

## 3. Perda de chance de vitória do lance
Para o jogador que moveu: `perda = max(0, vitória%(antes) − vitória%(depois))`, em pontos percentuais, ambas do ponto
de vista de quem moveu. "Antes" e "depois" vêm de **duas buscas independentes** (uma em cada posição).

- **Decisão do projeto:** se o lance jogado é o primeiro lance do motor, `perda = 0` por definição. Motivo: as duas
  buscas medem o mesmo lance de formas independentes, e a diferença seria ruído de busca.
- **Decisão do projeto:** a perda nunca é negativa (melhorar a avaliação não gera "ganho").

## 4. Precisão de um lance

`precisão = 103,1668 · e^(−0,04354 · perda) − 3,1669`  (função `moveAccuracy`)

- **Origem: fórmula publicada pelo Lichess**, na mesma página. Constantes conferidas lá em 2026-11-10.
- **Decisão do projeto:** o resultado é limitado ao intervalo 0–100 (a fórmula dá −1,84 para perda 100).
- Observação: com perda 0 a fórmula dá **99,9999**, não 100 (é assim na própria fórmula; a tela mostra 100,0).
- Valores calculados: perda 2 → 91,40; 5 → 79,82; 10 → 63,58; 20 → 40,02; 50 → 8,53.

## 5. "Precisão média" da partida (número mostrado por jogador)
**Média simples** da precisão dos lances do jogador (`summarize`). **Decisão do projeto.**

- **Não é a precisão que o Lichess mostra.** O Lichess (segundo a página citada) combina uma média ponderada por
  volatilidade com uma média harmônica, usando janelas deslizantes; a página não informa o tamanho da janela nem a
  regra dos pesos, e eu não encontrei essas constantes em fonte acessível. **Não foi implementado.** Os números
  deste app **não são comparáveis** com os do Lichess ou do Chess.com.
- Por isso o rótulo é "precisão média".

## 6. Classificação do lance
Limites de perda: Excelente ≤ 2 p.p.; Bom ≤ 5; Imprecisão ≤ 10; Erro ≤ 20; Capivarada > 20. "Melhor lance" = primeiro
lance do motor. **Todos são decisões do projeto (`THRESHOLDS`); não são os limites de nenhum site.**
Medido na auditoria: estes limites, com profundidade 16, concordam com a profundidade 24 em 75% dos lances
(5 partidas de mestres), ou seja, a classe é **calculada** e pode mudar com mais profundidade.

**Brilhante:** heurística do projeto. Sacrifício de material (≥ 3 pontos em 6 meios-lances da variante do motor, regra
do lance ímpar), perda ≤ 2 e posição de quem jogou ≥ 50%. Na auditoria detectou 5 de 12 sacrifícios famosos e teve
um falso positivo; **é interpretação, não cálculo**.

## 7. Fim de partida e empates
- Xeque-mate, afogamento e material insuficiente: **provados** pelas regras (chess.js); o motor não é consultado.
  Mate = 0%/100%, empate = 50%.
- **Empate reivindicável** (`drawClaim`): marca a posição em que, pelo histórico dos lances, **a reivindicação era
  possível** (terceira ocorrência da posição, ou 100 meio-lances sem captura/peão). É só um fato sobre a posição.
  **Não prova** que alguém reivindicou, nem que a partida terminou por isso (pode ter sido acordo ou outro motivo),
  e **não altera** a nota do motor. O motor não conhece o histórico da partida.

## 8. Evidência e confiança da classe (etapa 2)
- **Níveis** (`moveEvidence`): *provado* = o lance deu xeque-mate (regras); *calculado* = valor do motor;
  *heurístico* = "Brilhante". Decisão do projeto.
- **Classe estável ("firme")**: a classe-base (sem Brilhante) do lance, recalculada com o que o motor reportou em cada
  uma das **últimas 4 profundidades comuns** às duas posições (antes e depois), foi a mesma nas 4. Caso contrário, é
  **provisória**. Sem 4 profundidades guardadas (análises antigas): **desconhecida**. A janela de 4 é decisão do
  projeto, escolhida olhando partidas de treino (ver `docs/etapa-2.md`). **"Firme" mede estabilidade na busca feita,
  não correção.**
- Nenhum número novo foi criado: tudo vem das iterações que o motor devolveu.

## 9. Resumo: quem é a fonte de cada coisa

| Item | Fonte |
| --- | --- |
| cp → vitória% | Fórmula publicada pelo Lichess (constante não validada para o Stockfish 19) |
| Fórmula da precisão do lance | Publicada pelo Lichess |
| Mate = 0/100; limite 0–100; perda ≥ 0; melhor lance = perda 0 | Decisões do projeto |
| Precisão média da partida | Decisão do projeto (média simples); **não** é a do Lichess |
| Limites Excelente/Bom/Imprecisão/Erro/Capivarada | Decisão do projeto |
| Brilhante | Heurística do projeto |
| Mate/afogamento/material insuficiente | Regras do jogo (chess.js) |
| Empate reivindicável | Regras do jogo + histórico dos lances; apenas registro |
| Níveis provado/calculado/heurístico; classe estável/provisória (janela de 4 profundidades) | Decisão do projeto, sobre valores do motor |
