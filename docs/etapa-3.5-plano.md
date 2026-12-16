# Etapa 3.5 — Plano e critérios (gravado ANTES de implementar e de medir)

Data: 2026-11-18. Estes critérios não serão alterados depois de ver resultados. Se algum falhar, o relatório diz qual e mostra os dados.

## Premissas assumidas (as perguntas ficaram sem resposta; foram as opções recomendadas)
1. **A 3.5 inclui a integração mínima de USO do verificador na revisão**, porque a 3.4 só gerencia instalar/verificar integridade/remover e sem ela não há e2e. Itens do plano original da interface: botão "Verificar lances duvidosos", progresso, cancelar, alternância **Padrão | Verificada**, selos, texto fixo.
2. **A medição não reabre a validação** (as 2 partidas foram abertas uma única vez na 3.1; G5 e limiares não mudam). A 3.5 mede **consistência ponta a ponta** do pipeline real (motor completo carregado do Cache Storage por `blob:`, no Chrome) contra a referência congelada, sem escolher nem ajustar parâmetro.
3. Nada em `src/core/analysis`, `src/core/verification` (regras), `src/core/verifier`, P2/Dv22, `bench/`, Android, workflows e publicação é alterado. A integração só **chama** `verifyGame`, `attachVerification`, `mixedSummary`, `loadVerifierEngine` como já existem.

## A. Integração (critérios de aceitação)
- A1. O botão só fica habilitado com verificador **instalado e estado confirmado** (controlador da 3.4) e sem operação do painel em andamento; senão explica o motivo e leva à aba Verificador.
- A2. Antes de iniciar, mostra **quantos lances e posições** serão verificados (política P2, profundidade 22) e avisa que roda no aparelho e pode demorar. **Nenhuma estimativa de tempo é inventada**: só aparece "ritmo deste aparelho" depois de ≥ 3 posições medidas, rotulada como estimativa.
- A3. Progresso real (posições feitas/total, lances verificados), **Cancelar**; cancelar/falhar mantém o resultado parcial **rotulado como parcial** (N de M) e permite retomar (`previous`).
- A4. A análise padrão fica **idêntica byte a byte** depois de verificar (teste compara `moves` e `positions`).
- A5. Alternância Padrão | Verificada na revisão: cartão do lance, lista de lances e resumo. Na verificada: selo "Verificado (Stockfish completo, profundidade 22)"; quando diverge: "Padrão: X → Verificada: Y"; lances não verificados continuam com a classe padrão e dizem isso. "Brilhante" continua **heurístico**.
- A6. Texto fixo: "Verificado significa reanalisado com um motor mais forte e mais fundo; não significa certo." Teste varre a tela do verificador e proíbe termos de garantia ("garantido", "correto", "certeza", "verdade absoluta") fora dessa frase de negação.
- A7. Falhas (motor não carrega, sem verificador, erro no meio) → mensagem clara; análise padrão intacta; nenhum sucesso declarado sem resultado `complete`.
- A8. Concorrência da 3.3 respeitada: o carregamento passa por `loadVerifierEngine` (leitura protegida); recusa `busy` é mostrada como "ocupado".
- A9. Resultado verificado é salvo junto da partida no histórico quando a partida está salva; reabrir mostra a alternância.

## B. e2e offline no Chrome real
- B1. Instala o verificador real (~95 MiB) pela interface; **desliga a rede do navegador**; analisa a partida de exemplo (Lite) e verifica com a rede desligada; resultado `complete`, selos e divergências visíveis.
- B2. **Nenhuma requisição a outro domínio** durante todo o fluxo (lista de requisições registrada).
- B3. Arquivo adulterado no armazenamento → verificação recusada, análise padrão intacta.
- B4. Layout em 360 px sem rolagem horizontal com os novos controles.

## C. Medição de consistência (sem aprovar/reprovar tempo)
Em cada uma das 5 partidas do bench, no Chrome: análise padrão (Lite d16) → seleção P2 → `verifyGame` real com o motor completo carregado do cache.
- C1. Em **todas** as posições verificadas: `nodes`, valor e primeiro lance da PV **iguais** à iteração 22 da referência `d24-full` (como o G3 da etapa 1).
- C2. Totais por partida (lances selecionados, posições verificadas) e **nós totais** iguais aos do snapshot congelado `bench/expected/validation-3.1.json` (validação 57 selecionados / 95 posições / 112.127.023 nós; 5 partidas 107 / 175 / ~281,8 M).
- C3. Reportado, sem critério: tempo por posição e por jogo, pico de memória do processo do navegador (medido de fora; **headless Linux x86, não celular**).
- Qualquer divergência em C1/C2 é relatada como está, com a lista das posições, sem "tolerância" criada depois.

## D. Regressão
Suíte completa, `tsc -b`, `oxlint`, `build:site` + `test:site`, `e2e.mjs`, `test:verifier-ui`, `test:verifier-browser`; hashes dos congelados idênticos.

## Fora do escopo
Android/aparelho real (Etapa 8), PGNs do usuário como segunda validação, tablebases, reabrir G1–G5.
