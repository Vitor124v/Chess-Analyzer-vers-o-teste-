# Etapa 3.5 — Usar o verificador na revisão, teste offline em Chrome real e medição de consistência

Data: 2026-11-18; **revisão corretiva final em 2026-11-19** (seção 9). Critérios gravados antes de implementar e de medir em `docs/etapa-3.5-plano.md` (não foram alterados).

## 1. O que foi entendido (premissas — o pedido foi só "Pode iniciar a 3.5")
As perguntas de escopo ficaram sem resposta; foram assumidas as opções recomendadas, já informadas ao usuário:
1. A 3.4 só gerencia instalar/verificar/remover; **nunca existiu a interface para USAR o verificador numa partida**. A 3.5 inclui essa integração mínima.
2. Teste ponta a ponta offline em Chrome real.
3. Medição de **consistência** do pipeline real no Chrome contra a referência congelada. **Não** reabre a validação (as 5 partidas já foram abertas na 3.1), **não** muda parâmetros, **não** é uma segunda validação.

Se a intenção era outra, diga: o que foi feito está isolado em `src/ui/` e nos scripts novos.

## 2. O que foi feito
**Revisão da partida** (`src/ui/Review.tsx`, `VerifyControls.tsx`, `gameVerifyController.ts`, `MoveList.tsx`, `App.tsx`, `verifierEnv.ts`, `index.css`):
- Botão "Verificar lances duvidosos" (e "Retomar verificação" se houver parcial). Só habilita com o verificador **instalado e confirmado**; senão mostra o motivo e "Abrir a aba Verificador".
- Antes de rodar mostra os números exatos da seleção (política P2, profundidade 22: "Serão verificados N lances (M posições…)"). **Nenhuma estimativa de tempo** até medir ≥ 3 posições.
- Progresso, cancelar (guarda o parcial rotulado) e retomar sem refazer posições prontas.
- Alternância **Padrão | Verificada**; selo ✓ "Verificado (Stockfish completo, profundidade 22)"; "Padrão: X → Verificada: Y" quando diverge; lance não verificado diz "vale a classe padrão".
- Frase fixa: "Verificado significa reanalisado com um motor mais forte e mais fundo; não significa certo."
- Precisão: o número padrão continua; o número com lances verificados é rotulado "uma mistura, não substitui o número padrão".
- Custo mostrado como medido (posições, nós, tempo); memória "não medida neste navegador".
- Resultado guardado no histórico (IndexedDB) junto da análise. `analysis.moves`/`positions` padrão não são tocados (mesma referência de objeto; testado byte a byte).
- Erros (motor não inicia, arquivo adulterado, outra aba ocupada, erro no meio): alerta claro, "A análise padrão não foi alterada", nada marcado como completo.
- Sair da revisão no meio cancela e libera o motor.

**Bug real encontrado pelos testes e corrigido:** `Review` recriava o controlador de verificação a cada render do pai (dependência no objeto `verifier`); agora depende do instalador. Também: após falha (ex.: arquivo adulterado apagou a instalação) a tela relê o estado real do verificador.

## 3. Resultados reais dos testes (nada aqui é "esperado": são saídas de execuções)
| Verificação | Resultado |
|---|---|
| `npx tsc -b` | sem erros |
| `npx oxlint --ignore-pattern bench/audit-2026-11` | sem avisos (exit 0) |
| `npx vitest run` | **19 arquivos, 222 testes passando** (211 anteriores + 11 novos em `tests/verifier-review.test.ts`) |
| `npm run build:site` + `npm run test:site` | ok; SW com 13 arquivos; verificador fora do cache offline |
| `node scripts/e2e.mjs` (análise padrão, Chrome real, inclui offline) | "Tudo certo" |
| `npm run test:verifier-ui` (3.4, Chrome real) | 14/14 ok |
| `npm run test:verifier-browser` (3.3, Chrome real) | 19/19 ok |
| `npm run test:verifier-review` (novo, Chrome real) | 19 verificações ok, 0 falhas, incluindo B4 na página inteira (seção 9) |

Os 11 testes novos usam jsdom, o instalador **real** da 3.3 com Cache Storage/rede **falsos**, o `verifyGame` **real** e o motor completo **reproduzido** das iterações reais gravadas. Eles **não** são Chrome real; o Chrome real é coberto pelo script da seção 4.

## 4. Teste ponta a ponta offline em Chrome real (`scripts/verifier-review-browser.mjs`)
Instala o verificador pela interface, analisa a partida de exemplo (Lite d16, 33 lances), recusa arquivo adulterado (instalação apagada, histórico padrão idêntico), reinstala, **desliga a rede (CDP)** e verifica (13 lances, 24 posições, motor completo carregado do Cache Storage): completa, resumo misto rotulado, só requisições ao mesmo domínio, selos e "Padrão → Verificada", persistência após recarregar, console sem erros. Resultado e tempos: saída integral em `docs/etapa-3.5-medicao.txt`.

## 5. Medição de consistência (C1–C3) — Chrome headless Linux x86, **não é celular**
Pipeline real no Chrome por partida (Lite d16 → seleção P2 → `verifyGame` com o motor completo do Cache Storage). Dados brutos por posição: scratchpad da sessão; comparador: `scripts/compare-consistency.ts`.

| Partida | Lances sel. | Posições | Nós | C1 (nós/valor/1º lance = iteração 22 de d24-full) | Verificação | s/posição | RSS pico (todo o Chrome) |
|---|---|---|---|---|---|---|---|
| opera | 13 | 24 | 28.687.042 | 24/24 | 117 s | 4,87 | 1461 MiB |
| imortal | 19 | 30 | 68.870.717 | 30/30 | 280 s | 9,34 | 1426 MiB |
| evergreen | 18 | 29 | 74.396.019 | 29/29 | 303 s | 10,46 | 1427 MiB |
| byrne_fischer | 32 | 50 | 47.502.067 | 50/50 | 190 s | 3,79 | 1430 MiB |
| kasparov_topalov | 25 | 45 | 64.624.956 | 45/45 | 228 s | 5,07 | 1434 MiB |

- **C1: atendido** — 178/178 posições verificadas idênticas (nós, valor, 1º lance) à iteração 22 da referência d24-full. O comparador converte a perspectiva do valor (PositionEval guarda na das brancas; a referência, na de quem joga).
- **C2 por partida (as duas do snapshot de validação): atendido** — byrne_fischer 32/50/47.502.067 e kasparov_topalov 25/45/64.624.956, idênticos ao snapshot. Seleção das 5 partidas: 107 = 107.
- **C2 total das 5 partidas: atendido, com o comparador corrigido (seção 9).** A soma bruta por partida dá 178 posições / 284.080.801 nós; o snapshot conta posições **únicas** entre as partidas (175 / 281.816.770). Duas FENs de abertura se repetem (1.e4 e5 aparece em evergreen, imortal e opera; 1.e4 e5 2.Nf3 em evergreen e opera: 3 repetições). O comparador agora deduplica por FEN, conta os nós uma vez, confere que as repetições são idênticas entre as partidas e obtém 175 e 281.816.770, exatamente o snapshot. Nenhum critério foi alterado.
- **C3 (sem critério)**: custo real do app no Chrome headless x86 = 3,8–10,5 s por posição (varia com a posição; o "~4,2 s" nativo da etapa anterior era média e de outra máquina), análise padrão 13–38 s por partida. RSS do Chrome inteiro sobe ~350–550 MiB ao carregar o verificador (base 912–1072 MiB → pico ~1430 MiB). **Não** é medida de celular: a Etapa 8 (Android) continua pendente e é onde isso precisa ser medido.

## 6. Limitações (sem maquiagem)
- Medições são de Chrome headless em Linux x86. **Nada foi medido em celular/WebView.** Tempo e memória em aparelho real podem ser bem piores (95 MiB de .wasm + ~1,4 GiB de RSS do navegador nesta máquina).
- A consistência provada é "o app reproduz a referência congelada nas posições das 5 partidas". Não prova que classificações verificadas estejam certas em partidas novas; a validação continua sendo só 5 partidas de mestres e a G5.3 da 3.1 passou apenas de forma vácua.
- "Verificado" = reanalisado com Stockfish completo em d22 (um cálculo), não verdade absoluta. O Brilhante segue heurístico.
- Remover o verificador na aba enquanto uma verificação de partida está em curso não é coordenado entre os dois controladores (o motor já carregado via blob continua funcionando até o fim). Documentado, não corrigido.
- A versão do Service Worker (hash do build) muda porque o código do app mudou; a lista continua com 13 arquivos e o verificador continua fora do cache do SW.
- A verificação roda no thread do Worker; durante ~2–5 min o aparelho fica ocupado. Há cancelar.

## 7. Partes congeladas e hashes
`docs/etapa-3.5-hashes.txt` compara, por SHA-256, o ZIP da Etapa 3.4 com esta versão: **161 arquivos congelados, 0 alterados, 0 removidos, 0 acrescentados** nas pastas congeladas (bench/, src/core/, workflows, public/sw.js, android/, capacitor.config.ts, vite.config.ts, docs das etapas 0–3.4). O mesmo arquivo traz a lista exata de arquivos modificados e acrescentados.

Modificados: `package.json` (script `test:verifier-review`), `src/App.tsx`, `src/index.css` (estilos do verificador e coordenadas do tabuleiro), `src/ui/MoveList.tsx`, `src/ui/Review.tsx`, `src/ui/verifierEnv.ts`. Acrescentados: `src/ui/VerifyControls.tsx`, `src/ui/gameVerifyController.ts`, `tests/verifier-review.test.ts`, `scripts/verifier-review-browser.mjs`, `scripts/measure-consistency.mjs`, `scripts/compare-consistency.ts`, `scripts/verifier-harness/measure.html`, `docs/etapa-3.5*.{md,txt}` e `docs/etapa-3.5-medicoes/*.json` (os cinco JSONs brutos).

## 8. Não feito (de propósito)
Etapa 8 (Android/WebView), PGNs próprios do usuário como segunda validação, tablebases, reabrir G1–G5, qualquer mudança de parâmetro, classificação "profissional".

## 9. Revisão corretiva final (2026-11-19) — B4 e comparador C2
A auditoria apontou dois problemas; os dois eram procedentes.

**B4 (layout em 360 px) — corrigido e medido na página inteira.**
- O que estava errado: o teste anterior só olhava os elementos de `.verify` contra uma régua de 360 e usava `innerWidth` como referência; em emulação móvel o `innerWidth` cresce junto com o conteúdo que estoura (por isso "366/366" parecia consistente). O critério original (página sem rolagem horizontal) **não estava atendido**: a página media 366 px.
- Causa real (medida): as coordenadas A–H do chessground (`coords.files`: `left:24px; width:100%`) estouravam 22 px à direita do tabuleiro, e também saíam desalinhadas. Era um problema anterior à 3.5 (etapa do tabuleiro), em `src/index.css` — **não** é parte congelada.
- Correção (sem `overflow-x: hidden`, sem esconder conteúdo): CSS em `src/index.css` posicionando as coordenadas dentro das bordas esquerda e inferior do tabuleiro (prefixo `.board-wrap` para ter precedência sobre o CSS do chessground). Medido antes: documento 366 px, elementos `files` e `COORD` com borda direita em 366; depois: documento 360 px, nenhum elemento fora da tela.
- Teste endurecido (`scripts/verifier-review-browser.mjs`, função `checkWidth`): exige `innerWidth === 360` (viewport realmente de 360; em emulação móvel falharia se algo estourasse), `documentElement.scrollWidth ≤ 360`, `body.scrollWidth ≤ 360`, nenhum elemento de `body` fora de [0, 360], tentar rolar à direita (`scrollTo(200,0)`) deixa `scrollX === 0`, e botões do `.verify` ≥ 44 px. Aplicado a: revisão padrão, erro de arquivo adulterado, aba Verificador, verificação completa e visão Verificada com cartão do lance. Resultados reais: ver `docs/etapa-3.5-medicao.txt`.
- Efeito visível: as coordenadas do tabuleiro agora ficam dentro do tabuleiro (números na borda esquerda, letras na inferior). É uma mudança de aparência do tabuleiro padrão, necessária para o critério; não altera análise nem classificação.

**C2 (comparador) — corrigido.** `scripts/compare-consistency.ts` agora: exige exatamente as cinco partidas (ausente ou extra = falha); deduplica por FEN entre as partidas; conta os nós de cada posição única uma vez; confere que FENs repetidas têm nós, valor e primeiro lance idênticos e aponta qualquer diferença; compara selecionados/posições únicas/nós com o snapshot congelado; mantém as comparações individuais (byrne_fischer e kasparov_topalov) e C1; sai com código 0 somente se tudo passa. Controles negativos executados: arquivo ausente, arquivo extra e nós alterado em FEN repetida → todos terminam com código 1. Os cinco JSONs brutos estão em `docs/etapa-3.5-medicoes/` e a saída integral em `docs/etapa-3.5-medicao.txt`.

**Node:** v22.23.4 (compatível com Vite 8 e as dependências do projeto).
