# Etapa 4 — Protocolo de validação (versão 1, gravado na Etapa 4.0)

Status: **PROPOSTA entregue para auditoria.** Nada aqui foi medido. Nenhum motor foi executado sobre os dados da Etapa 4.
Este protocolo, os critérios e os hashes são gravados **antes de qualquer medição** (`MANIFEST.sha256`, seção 10).

## 1. Escopo e o que a validação pode afirmar
- A Etapa 4 acrescenta **rótulos novos em uma camada separada** (livro, perdeu a chance, momentos críticos, lance único, Brilhante revisado, resumo). A análise padrão e o verificador **não mudam** e continuam sistemas separados.
- Os limites de classificação 2/5/10/20 e a precisão média atual **permanecem intactos** (decisão do usuário, 2026-11-19).
- Uma validação com este conjunto só pode sustentar afirmações do tipo: "**nestas N partidas escolhidas de dois jogadores (1949–1967), o rótulo X apresentou o desempenho Y, com incerteza Z**". **Não** pode sustentar "qualidade profissional" em geral, nem desempenho em partidas modernas, de amadores ou de motores (seção 6).
- Nenhum rótulo heurístico será apresentado como verdade. Os níveis de evidência são: *provado* (regras), *calculado* (valor do motor numa profundidade), *tabela* (consta numa tabela documentada), *heurístico* (interpretação do app).

## 2. Dados
Inventário e licenças: `SOURCES.md`. Estrutura:

```
bench/etapa4/
  sources/<fonte>/…        arquivos originais, intactos (SHA-256 no manifesto)
  pool/pgn/*.pgn           partidas normalizadas (só lances), por coleção
  pool/pool.json           índice das partidas incluídas (id, cabeçalhos, hash dos lances…)
  pool/excluded.json       partidas excluídas e o motivo
  data/train.pgn           TREINO (proposta)
  data/holdout.pgn         HOLDOUT (proposta; LACRADO)
  split/split.json         regra, resultado, hashes e compromisso do holdout
  audit/audit.json|AUDIT.md|power.json   auditoria dos dados e tabelas estatísticas
  tools/*.ts               normalizador, divisão, estatística, relatório, manifesto, acesso (com trava do holdout)
  MANIFEST.sha256          SHA-256 de todos os arquivos desta pasta
```
Tudo é reproduzível: `node --experimental-strip-types bench/etapa4/tools/build.ts --check` (e `split.ts --check`, `report.ts --check`, `manifest.ts --check`) refaz os arquivos a partir de `sources/` e confere que são **idênticos** aos gravados.

## 3. Critérios de inclusão e exclusão (pré-registrados, `etapa4-criteria-v1`)
Incluir a partida somente se **todas** as condições valerem:
1. Origem e licença documentadas em `SOURCES.md`; arquivo original preservado.
2. Posição inicial padrão, sem variante (`FEN`, `SetUp`, `Variant` ⇒ excluída).
3. Todos os lances legais pelas regras (chess.js) e legíveis; resultado da etiqueta igual ao do texto; em xeque-mate, resultado compatível com o mate.
4. Resultado definido (`1-0`, `0-1` ou `1/2-1/2`).
5. Entre 20 e 240 meios-lances (limite inferior: partidas curtas demais têm poucas posições para medir; superior: custo de calcular referências).
6. Não repetir os lances de outra partida do conjunto nem de uma das 5 partidas de `bench/games` (as já usadas ficam como conjunto legado, só para regressão).

Nenhuma partida é "consertada": se a leitura falha, ela é excluída e listada. Resultado: **161 encontradas, 159 incluídas, 2 excluídas** (2 repetidas entre os livros). *Correção da auditoria:* a versão anterior (160/157/3) tinha um defeito do separador de partidas — uma linha de cabeçalho malformada na fonte (`vent "Curacao Candidates"]`, o `[Event` truncado de Tal × Fischer, 1962-05-06) logo após Tal × Parma (1961-09-23) fundia as duas partidas, a fusão era excluída como "lance ilegal" e Tal × Parma sumia sem registro. Agora toda partida que fecha com resultado é encerrada antes da próxima linha não vazia; linhas de cabeçalho malformadas são **registradas** (`malformedHeaderLines`) e **nunca reparadas** (não se infere o Event). Tal × Parma é incluída (57 lances, todos validados, PlyCount 57 confere); Tal × Fischer 1962-05-06 também passa nos critérios v1 *inalterados* (115 lances legais, resultado coerente, não repetida) e fica **incluída, sinalizada** (sem Event). Excluí-la exigiria um critério novo (ex.: "cabeçalho íntegro"): **decisão do usuário**, não tomada aqui. Os critérios não podem ser alterados depois de ver resultados de medição.

## 4. Divisão treino × holdout (regra pré-registrada, `etapa4-split-v1`)
- Dentro de cada coleção, ordenar as partidas por `SHA-256("etapa4-split-v1|" + id)` crescente; a primeira metade (arredondando para cima) é o **treino**; o restante é o **holdout**. Sem sorteio, sem escolha manual e **sem re-sortear** se o equilíbrio parecer ruim.
- Resultado: **80 treino / 79 holdout** (Fischer 30/30; Tal 50/49). Equilíbrio, anos e resultados em `audit/AUDIT.md` (seção 3). 241 posições (aberturas) aparecem nos dois lados: vazamento pequeno, declarado.
- O conjunto legado (5 partidas de `bench/games`) **não** entra em treino nem holdout: serve para regressão e já foi aberto várias vezes.

## 5. Tamanho da amostra: justificativa
Unidade estatística: o lance (meio-lance), mas lances da mesma partida são **correlacionados**; por isso a incerteza é calculada com efeito de agrupamento `deff = 1 + (m−1)·ρ` (m ≈ 81; ρ desconhecido, cenários 0 a 0,10). Tabelas completas: `audit/AUDIT.md` seção 4 e `audit/power.json`.

| Cenário | Partidas | Concordância ~75%: incerteza (95%) | Leitura |
|---|---|---|---|
| 10 partidas de holdout (referência do plano inicial) | 10 | ±3,0 (ρ=0) a ±8,8 (ρ=0,10) | só serve para detectar regressões grosseiras |
| 25 | 25 | ±1,9 a ±5,6 | rótulos frequentes, no limite |
| **~79 (proposta)** | 79 | ±1,1 a ±3,2 | boa para rótulos frequentes; **insuficiente para rótulos raros** |

(Valores de `audit/power.json`; a linha de ~79 partidas usa a de 80.)

Rótulos raros (ex.: Brilhante, lance único): com taxa de 1% por meio-lance, ~79 partidas têm ~65 ocorrências em ~44 partidas distintas. *Revisado (eventos da mesma partida são correlacionados):* a precisão de 80% fica em ~±9,6 pontos se os eventos fossem independentes e ~±11,5 no pior caso (eventos da mesma partida contam como um); com taxa de 0,5%, ~±13 a ±15. Rótulo que não aparecer nenhuma vez: a regra dos três vale por **partida** (≈3,8% com 79 partidas), não por lance (≈0,5%), pois os eventos se agrupam. Tabelas em `audit/AUDIT.md` seção 4. **Conclusão honesta: este conjunto só permite afirmar algo estreito sobre rótulos raros**; para mais é necessário ampliar a amostra (seção 9).
Justificativa do tamanho: é **o conjunto inteiro disponível** com licença verificada (159 partidas), dividido ao meio; um holdout menor pioraria a precisão sem benefício; um treino menor prejudicaria a calibração dos rótulos com limiar. **Não há reserva**: se o holdout for consumido, não resta outro com a mesma qualidade (ver seção 8).

## 6. Limitações estatísticas e de validade esperadas
1. **Seleção, não amostragem**: partidas "memoráveis" de livros ⇒ mais combinações e sacrifícios, menos empates (11%), menos finais longos do que partidas comuns. Taxas de rótulos medidas aqui **não** valem para a população.
2. **Dois jogadores, 1949–1967, sem Elo**: nenhuma estratificação por nível é possível; nada de partidas modernas, de amadores, de blitz ou de motores.
3. **Erros de transcrição legais não são detectáveis** (SOURCES.md).
4. **Sem verdade absoluta**: as referências são cálculos do Stockfish a profundidade 24 (e 22 no verificador), não a verdade. Concordância com a referência mede **consistência**, não correção.
5. **Rótulos sem padrão-ouro objetivo** (Brilhante, "ótimo"): não existe gabarito neutro; a medição é de consistência, cobertura de um conjunto positivo conhecido e **revisão humana cega** (seção 7), sujeita à opinião do revisor.
6. **Correlação entre lances da mesma partida** e **múltiplas comparações**: cada subetapa declara de antemão poucos critérios primários; os demais são exploratórios e rotulados assim.
7. **Vazamento** treino→holdout por posições de abertura repetidas (241) e por serem os mesmos dois jogadores.
8. **Conjunto único e já "olhado" por mim**: li metadados e estatísticas; **não** olhei avaliações de motor nem classes.

## 7. Padrão de referência e medidas por rótulo (critérios numéricos serão gravados em adendo ANTES de cada subetapa)
| Rótulo (subetapa) | Evidência | Padrão de referência | Medida primária | Observações |
|---|---|---|---|---|
| Livro (4.2) | tabela | a própria tabela (consulta exata) | 100% dos marcados constam na tabela; 0 falsos por construção | teste determinístico; cobertura reportada |
| Perdeu a chance e momentos críticos (4.3) | calculado | valores do motor d24 nas mesmas posições | estabilidade da regra entre d16 do app e d24 (concordância com intervalo) | limiares calibrados só no treino |
| Lance único / "Ótimo" (4.4) | calculado | referência d24 com 2ª melhor linha (**nova; exige autorização do motor/MultiPV**) | estabilidade entre profundidades; custo | **não autorizado nesta etapa** |
| Brilhante revisado (4.5) | heurístico | conjunto positivo (12 sacrifícios famosos já em `bench/audit-2026-11`) + revisão humana cega de amostra de marcados | cobertura do positivo; precisão estimada por revisão cega | nunca "provado" |
| Resumo e fases (4.6) | calculado | cálculo independente nas 5 partidas legadas | igualdade numérica | números atuais não mudam |
| Interface (4.7) | — | testes de texto, layout 360 px (página inteira), offline em Chrome real | critérios binários | |

Regra para qualquer limiar novo: definido com dados do **treino**, gravado com hash em adendo, e só então aplicado ao holdout, **uma única vez**.

## 8. Calibração, lacre e abertura do holdout
1. Durante calibração só `loadTrain()` é usado (`tools/dataset.ts`). O holdout está **lacrado**: `openHoldout()` falha enquanto não existir `bench/etapa4/HOLDOUT-OPENED.json` com autorizador, data, hash da calibração congelada e hash deste protocolo; **só o usuário autoriza** a criação desse registro.
2. Um teste automatizado confere que o holdout está lacrado e que nenhum arquivo (fora da lista permitida) o referencia.
3. A referência de motor do holdout (d24) **só é gerada na abertura**, não antes.
4. **Abertura única**: medir uma vez; reportar tudo como está; **proibido reajustar** limiares depois de ver o holdout. Se falhar, reporta-se a falha; um novo holdout exigiria dados novos.
5. **Limite honesto do lacre**: os arquivos estão no mesmo repositório e eu posso lê-los; o lacre é **procedimental** — **o holdout atual NÃO é uma validação cega independente**: foi dividido por mim a partir dos mesmos livros que eu li e auditei, vem das mesmas fontes e dos mesmos dois jogadores do treino, e posso ler o arquivo; ele só protege contra ajuste acidental, não contra viés de quem o conhece. Serve como checagem de consistência, não como prova independente de generalização. O lacre (compromisso por hash, trava no código, teste, registro). O lacre forte é você guardar `data/holdout.pgn` fora do projeto e me entregá-lo só na abertura; o hash de compromisso (`split.json`) permite verificar que é o mesmo arquivo. **Decisão sua** (seção 9).

## 9. Decisões pendentes (suas)
1. **Aprovar ou ajustar** a regra de divisão e o resultado (80/79), ou preferir outra proporção (a regra é re-executável, mas a mudança deve ser feita **antes** de qualquer medição).
2. **Lacre**: procedimental (como está) ou forte (você guarda o holdout).
3. **Ampliar a diversidade**: o conjunto atual não cobre nada após 1967 nem diferentes níveis. Opções: (a) você me entrega PGNs próprios ou um arquivo da base aberta do Lichess (transmissões de partidas presenciais, publicadas como CC0 segundo o site, que não consigo acessar daqui) — recomendado: ≥ 40 partidas posteriores a 2000, com Elo; (b) aceitar as limitações da seção 6. Ampliar muda o tamanho do holdout; o protocolo é refeito **antes** de medir.
4. Se quiser, autorizar um estrato opcional de partidas de motores (TCEC, CC BY-SA 3.0) — não recomendado como substituto de partidas humanas.

## 10. Registro e imutabilidade
- `MANIFEST.sha256` lista o SHA-256 de todos os arquivos de `bench/etapa4/` (inclusive este protocolo). A cada subetapa, qualquer alteração em arquivos já registrados exige adendo com nova versão e novo hash; arquivos antigos **não** são sobrescritos silenciosamente.
- Partes congeladas (não alteradas): `bench/` existente, `src/core/analysis`, `src/core/verification`, `src/core/verifier`, `src/core/engine`, P2/Dv22, limites 2/5/10/20, precisão média, APK/Android, workflows, `public/sw.js`, `vite.config.ts`. Comparação por hash: `docs/etapa-4.0-hashes.txt`.
