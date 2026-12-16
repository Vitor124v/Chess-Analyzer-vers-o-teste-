# Etapa 3.2 — Núcleo do verificador (sem interface e sem download)

> **Revisão 1 (2026-11-14, após sua revisão do código):** corrigida a retomada, que não conferia a identidade da partida. Ver a seção "Correção da retomada" no fim. Testes: **91 passando** (eram 84).

Data: 2026-11-14. Escopo: modelo de dados, seleção, pipeline, cancelamento/retomada, falha, custo e memória.
**Fora do escopo (próximas fases, aguardando sua revisão):** download/cache/SHA-256 e hospedagem (3.3), interface (3.4), medição final e e2e offline (3.5).
Nada muda para o usuário final nesta etapa: nenhum código do verificador é importado pela interface (o precache continua com 13 arquivos).

## O que foi implementado (`src/core/verification/`)
- **Registro separado:** `GameAnalysis.verification?` (`GameVerification`). `positions`, `moves` e `summary` da análise padrão nunca são tocados; `attachVerification` devolve um objeto novo com as **mesmas referências** de `moves`/`positions`/`summary`. Análises antigas (sem o campo) continuam válidas.
- **Seleção (`selectMoves`):** política P2 (padrão, decidida no treino e validada) ou P1. Prioridade: (1) erro/capivarada instável, (2) erro/capivarada estável, (3) demais instáveis, (4) imprecisões estáveis (só P2); dentro do grupo, do primeiro ao último lance. Lances provados (xeque-mate) nunca entram. Posições únicas por FEN.
- **Pipeline (`verifyGame`):** reanalisa só as posições (antes e depois) dos lances escolhidos, com o motor completo, thread única, memória a frio, Dv = 22. Reusa a **mesma** função de pontuação da análise padrão (`scoreMove`, extraída de `analyzeGame` sem mudar o resultado) e a mesma `classifyMove`; só o motor muda.
- **Por lance verificado:** classe verificada (e classe-base sem "Brilhante"), classe padrão ao lado, `diverges`, `severeChange` (para/de erro grave), e `confidence` (estabilidade da classe nas últimas 4 profundidades da busca do verificador — "estável" não é "certo"). "Brilhante" continua heurístico: só ele pode diferir da classe-base.
- **Origem registrada:** `engineId`, memória, threads, política de memória, profundidade, política, versão das regras e do verificador.
- **Guarda:** recusa verificar com o mesmo motor da análise padrão (`VerifierSameEngineError`), senão "verificado" seria só repetir o cálculo.
- **Cancelamento seguro:** `AbortSignal`. Uma posição interrompida é descartada (nunca usada pela metade); só entram lances com as **duas** posições completas; o resultado sai marcado `cancelled`. O motor continua utilizável.
- **Retomada:** `previous` reaproveita o que já está pronto, **só se a configuração, a partida e a análise padrão forem idênticas** (ver "Correção da retomada"); caso contrário é ignorada por inteiro e a verificação começa limpa.
- **Falha:** erro do motor → devolve o parcial com `failed` e a mensagem; a análise padrão não é afetada.
- **Resumo misto (`mixedSummary`):** resumo padrão (o mesmo objeto de antes) ao lado de um resumo "misto" (lances verificados com o valor do verificador, os demais com o padrão). É uma mistura e deve ser rotulada assim; nunca substitui o número padrão.
- **Custo e memória:** por posição (nós, ms) e total; pico de memória por **amostrador injetável** (`memorySampler`) com a fonte registrada (`memorySource`); `null` quando o ambiente não permite medir (não se inventa valor).
- **Fábrica do motor:** `createVerifierWorkerEngine(url)`; a URL (com o `.wasm`) virá da camada de download na 3.3.
- Pequena refatoração: `scoreMove` (única regra de pontuação) e `baseClass`/`isSevereClass` agora vivem em `src/`; o bench importa de lá (mesma definição).

## Testes (91 passando; eram 68 antes da 3.2; 84 na primeira entrega)
| Teste | O que prova |
|---|---|
| T1 (4) | P2/Dv22 são os padrões; contagens de seleção = as do bench (treino 43/50, validação 57, 5 partidas 107); ordem de prioridade, sem repetição, sem lances provados, P1 ⊂ P2; posições únicas |
| T2 (5) | Análise padrão congelada (`deepFreeze`) e JSON idêntico antes/depois; **o código de produção reproduz as medições do bench nas 5 partidas** (107 selecionados, concordância 90, trocas finais 1, 0 introduzidas, 5 corrigidas, 281.816.770 nós); `diverges`/`severeChange`/Brilhante coerentes; origem, custo e memória registrados; recusa do mesmo motor |
| Cancelamento (3) | cancelar mantém só lances completos e a padrão intacta; retomar dá resultado idêntico ao de uma execução contínua; configuração diferente não é retomada; falha do motor devolve parcial `failed` |
| Resumo/armazenamento (2) | resumo padrão nunca muda; verificação sobrevive ao IndexedDB sem perda; análise sem verificação continua lendo |
| T3 pipeline, motor **real** (2) | Stockfish 19 completo (WASM, Node) pelo pipeline: nós, valor e variante **idênticos** à referência em d12 para todas as posições verificadas; cancelar no meio de uma busca d30 (~1,5 s) descarta a posição em andamento e o mesmo motor segue funcionando |

Regressão (G1): suíte anterior inteira, `bench:live` 295/295 idênticas, `bench:browser` 12/12 no Chrome, e2e anterior (offline, sem erros no console), lint e build limpos. Linhas de base, snapshots da validação e documentos `docs/etapa-3.1*.md` inalterados (hashes conferidos por teste).

## Custo e memória medidos (única medição real desta etapa)
Pipeline real, Node x86, 8 primeiros lances de Byrne x Fischer, Dv = 12 (profundidade reduzida só para o teste ser rápido): 7 posições, 192.893 nós, ~1,1 s, **pico de memória do processo do motor ≈ 493 MiB** (VmHWM). O Dv22 em produção custa bem mais (treino/validação estimados em ~4–8 s por posição, ver relatórios da 3.1). Isto **não** é medida de celular.

## O que esta etapa NÃO prova
- **G5.3 passou por vacuidade na validação** (o padrão não teve nenhuma troca erro↔não-erro nas duas partidas reservadas). A capacidade de corrigir erros graves só foi observada no treino (6 → 1) e no conjunto das 5 partidas, cujas correções vêm todas do treino. **Não é comprovação de que corrige erros graves em partidas inéditas.** Os testes T2 reproduzem esses números pelo código de produção; não geram evidência nova sobre partidas inéditas (partidas suas em PGN servirão de segunda validação).
- Os dados do T2 vêm da referência gravada do completo (iteração 22 == `go depth 22`, verificado antes); o motor real só foi exercitado em d12/d30 aqui.
- Concordância com o Stockfish d24 é concordância com um cálculo, não prova de verdade do xadrez; "verificado" quer dizer "reanalisado com motor mais forte e mais fundo", nunca "certo".
- Memória e tempo no navegador, no Android WebView e em celulares reais: não medidos (o amostrador para navegador/Android será definido nas 3.3–3.4; medição real na Etapa 8). Em navegador, `performance.memory` só cobre o heap JS, não a memória do WebAssembly — isso será dito na interface/relatório quando for usado.
- Ainda não existe: estimativa de tempo antes de começar, download, cache, interface, opção "verificar todos os lances" (não medida; fica para depois e rotulada como tal).

## Correção da retomada (revisão 1)
**Problema (confirmado):** `sameConfig` comparava só motor/configuração. Um registro parcial da partida A, com a mesma configuração, era aceito na partida B e reaproveitado **pelo índice do lance**, misturando resultados de partidas diferentes. Escrevi os testes primeiro contra o código antigo: 2 deles falham sem a correção (B usando A; mesma partida com outra análise padrão).

**Correção** (`src/core/verification/hash.ts`, `verify.ts`, `types.ts`; nada mais foi tocado):
1. **Identidade da partida** (`gameId`): SHA-256 da sequência completa de FENs (posição inicial e depois de cada lance) e dos lances UCI. SHA-256 em TypeScript puro e síncrono (o `crypto.subtle` só existe em contexto seguro e é assíncrono), conferido contra `node:crypto` em 6 entradas (vazio, bordas de 55/56/64 bytes, Unicode).
2. **Registrada** em `GameVerification.gameId`.
3. **Identidade da análise padrão** (`standardId`), também registrada: a seleção, `reason` e as colunas "padrão"/`diverges` de cada lance verificado dependem da análise padrão (a mesma partida analisada em outra profundidade seria o mesmo defeito, por outro caminho). Usa campos explícitos (FENs, valores e iterações das posições; lance, classe e perda de cada lance; profundidade e origem), não a ordem das chaves do objeto salvo; estável após ida e volta pelo IndexedDB (testado).
4. **Retomada** confere configuração **e** `gameId` **e** `standardId`. Qualquer diferença (ou registro sem esses campos) → o anterior é ignorado por inteiro e a verificação é limpa.
5. **Defesa extra:** mesmo com ids iguais, só se reaproveita lance cujo `ply`/UCI coincidem com o da análise atual e cujas duas posições estão no registro.
6. **Retomada normal preservada:** a mesma partida continua sem recalcular posições concluídas (testado contando as buscas feitas ao motor).

**Testes novos (7), em `tests/verification.test.ts`:**
- SHA-256 próprio igual ao do Node.
- Identidade estável (cópia, IndexedDB) e diferente entre partidas, **inclusive duas partidas com 30 lances cada** (Byrne x Fischer e Ópera, truncadas).
- O registro guarda `gameId` e `standardId`.
- Retomar a mesma partida: resultado idêntico à execução contínua e **nenhuma posição já concluída é pesquisada de novo** (concluídas + pesquisadas = total).
- **B com parcial de A** (mesmo nº de lances, mesma configuração): resultado idêntico a uma verificação limpa de B; nenhuma posição só-de-A aparece em B; todo lance de B confere por UCI; **todas as posições de B foram pesquisadas agora** (nada pulado).
- Mesma partida com análise padrão d12 em vez de d16: retomada ignorada.
- Registro adulterado (mesmos ids, UCI trocado): o lance inconsistente é descartado e refeito.
Os testes de cancelamento, falha e retomada existentes foram mantidos sem alteração e passam.

**Preservado, sem alteração:** análise padrão, regras de classificação, P2/Dv22, referências e snapshots do bench (`bench:` e `expected/` intactos), `docs/etapa-3.1*.md` (hashes conferidos por teste), backups e manifestos. Suíte completa: **91/91**, lint e build limpos.

## Próximo passo (aguarda sua revisão)
3.3 — download único (~95 MiB), conferência de tamanho e SHA-256, cache, remoção, cota, e o workflow do GitHub Actions (testado e documentado **antes** de mexer na publicação do Pages).
