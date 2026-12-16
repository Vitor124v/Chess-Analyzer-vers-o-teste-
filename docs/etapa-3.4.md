# Etapa 3.4 — Interface do verificador completo

> **Revisão 2 (2026-11-15, última conferência):** teste R4 corrigido para o cenário descrito e aviso antigo de falha de consulta limpo em `refresh()`. Ver "Revisão 2" no fim. Testes: **211 passando** (eram 209).
>
> **Revisão 1 (2026-11-15, auditoria independente):** corrigida a declaração indevida de sucesso na remoção quando a consulta de estado falhava. Ver "Revisão 1" no fim. Testes: **209 passando** (eram 204).

Data: 2026-11-15. Escopo: aba **Verificador** no app para instalar, acompanhar, cancelar, verificar a integridade e remover o verificador completo, **sobre a infraestrutura da 3.3, que não foi alterada** (`src/core/verifier/` com hashes idênticos). Fora do escopo (conforme pedido): 3.5, medições finais, e2e offline completo, classificação profissional.

## 1. Inspeção antes de implementar
- **Interface atual:** React 19, `App.tsx` com abas na barra superior (Analisar, Histórico, Sobre), CSS único em `src/index.css` (variáveis `--accent`, `--danger`..., classes `.panel`, `.btn`, `.row`, `progress`), sem biblioteca de componentes. A nova aba segue o mesmo padrão.
- **Onde integrar:** nova aba "Verificador" (não sobrecarrega a tela de análise).
- **API pública da 3.3 usada (nada inventado):** `VerifierInstaller.status()` (`installed`/`not-installed`/`incomplete`/`corrupt`), `install({signal, onProgress, requestPersist})` com fases `manifest`/`space`/`download`/`finalize` e bytes recebidos/total, `verifyIntegrity({signal, onProgress})`, `remove()`, `supported()`, `VerifierError.code` (`busy`, `cancelled`, `corrupt`, `insufficient-space`, `download-failed`, `size-mismatch`, `hash-mismatch`, `manifest-invalid`, `unsupported`...). Cancelar = `AbortController`. Ocupado = `VerifierError('busy')`.
- **Lacunas encontradas (documentadas; a infraestrutura NÃO foi alterada):**
  1. Não há consulta pública "há operação em andamento?". A aba sabe das próprias operações; operação em **outra aba** só aparece como `busy` ao tentar agir, ou como `status().state === 'incomplete'` (a tela diz "incompleta ou em andamento", pois não distingue de restos de aba fechada).
  2. Não existe fase "validando" separada: o SHA-256 é conferido durante o download; o rótulo "Validando e confirmando" usa a fase `finalize` (gravação do marcador).
  3. O tamanho exato só vem do manifesto, após iniciar; antes disso a tela diz "cerca de 95 MiB" (texto fixo, que o progresso real substitui).
  4. Não há fluxo de atualização na tela (instalado → só verificar/remover). `install()` já protege a instalação anterior, mas a 3.4 não expõe "atualizar".
  5. `remove()` não é cancelável e, se falhar no meio, pode deixar remoção parcial; a tela mostra o estado real depois.

## 2. O que foi implementado
- `src/ui/verifierController.ts` — controlador: guarda `status` REAL (relido de `installer.status()` ao fim de cada operação), a operação desta aba (`preparing`, `downloading`, `finalizing`, `verifying`, `removing`), progresso numérico vindo do `onProgress`, avisos (sucesso/erro/ocupado/cancelado) e a última verificação. Traduz códigos de erro em frases curtas (mensagem técnica em "Detalhes técnicos"). **Sucesso só é declarado se `status()` confirma** (`installed` após instalar; `not-installed` após remover). Cancelamento tardio (depois do ponto de confirmação da 3.3) é dito com verdade: "o cancelamento chegou depois da confirmação".
- `src/ui/VerifierPanel.tsx` — painel (estado, progresso, botões habilitados conforme o estado real, confirmação de remoção, detalhes da instalação, texto honesto sobre uso/offline).
- `src/ui/verifierEnv.ts` — liga o instalador da 3.3 ao navegador (fetch, Cache Storage, `navigator.storage`, Web Locks, `baseUrl` do próprio site). Nenhum download/cache/instalação novo.
- `src/App.tsx` (aba), `src/index.css` (estilos da seção, mesmas variáveis e componentes do app).

### Estados mostrados (e de onde vêm)
| Tela | Origem real |
|---|---|
| Lendo o estado… | antes da primeira leitura de `status()` |
| Não instalado | `status().state = not-installed` |
| Preparando download | `onProgress` fases `manifest`/`space` |
| Baixando e conferindo | fase `download` (bytes/total do manifesto) |
| Validando e confirmando | fase `finalize` |
| Instalado e pronto | `status().state = installed` (nunca antes) |
| Verificando integridade | `verifyIntegrity()` em curso (progresso em MiB) |
| Removendo | `remove()` em curso (sem cancelar) |
| Instalação inválida | `status().state = corrupt` ou `verifyIntegrity` → `corrupt` |
| Instalação incompleta ou em andamento | `status().state = incomplete` |
| Cancelado / Erro / Ocupado | aviso após `cancelled` / outro código / `busy` |

### Comportamentos
- **Instalar:** botão "Baixar verificador completo" (informa ~95 MiB, só do próprio site, conferido por tamanho e SHA-256), progresso real, **Cancelar** (mensagem diz se a versão anterior continua valendo), falhas (rede, 404 do manifesto, SHA-256, espaço) aparecem como erro, nunca como sucesso.
- **Verificar:** "Verificar integridade" → três resultados distintos: **íntegro**, **instalação inválida** (a infraestrutura invalida; a tela passa a "Não instalado") e **verificação indisponível** (ocupado/erro). Concorrência continua protegida pela 3.3 (a tela só chama as funções da 3.3; durante uma operação desta aba os botões somem e uma chamada direta recebe aviso).
- **Remover:** "Remover…" abre confirmação (dizendo que só os arquivos do verificador saem; análises/histórico/outros caches não); "Manter" não apaga; falha durante a remoção mostra erro e o estado real.
- **Uso/offline:** texto afirma só o que é verdadeiro: o motor é lido do armazenamento do navegador, sem novo download, reconferido por SHA-256 antes de cada uso, enquanto o navegador mantiver os dados (indica se o armazenamento é "protegido" ou "pode ser apagado"). **Não promete** o app inteiro offline.
- **Aviso explícito na tela:** nesta versão o verificador é gerenciado aqui; a verificação de partidas por ele ainda **não tem botão** na tela de análise (não era escopo desta etapa).

## 3. Testes (todos executados nesta sessão)
- **`tests/verifier-ui.test.ts` — 20 testes, painel REAL (React + jsdom) + instalador REAL da 3.3**, com Cache Storage, rede e Web Locks **falsos** (simulações). Estáveis em 3 execuções seguidas. Mapeamento aos 13 itens pedidos:
  1. estado inicial (1); 2. instalação concluída, confirmada no Cache Storage/instalador (2); 3. estados durante o download em ordem `preparing → downloading → finalizing → idle:installed`, progresso crescente, marcador só no fim, "pronto" nunca antes (3, 3b); 4. cancelamento, inclusive de **atualização** preservando a anterior (4, 4b); 5. falha de download, 404 do manifesto (5, 5b); 6. falha de integridade (SHA-256) e de espaço (6, 6b); 7. instalado e íntegro (7); 8. corrompido por tamanho (reinstalar recupera) e por conteúdo adulterado (8, 8b); 9. verificação com outra operação em andamento: na mesma aba (9a), outra aba por Web Locks (9b), remoção com outra aba lendo (9c); 10. remoção com confirmação, "Manter", só o verificador apagado e outro cache preservado (10); 11. falha durante a remoção (11); extras: resto sem marcador (12a), navegador sem Cache Storage (13).
  Item 12 do pedido (tela pequena) e item 13 (regressão da análise): ver abaixo — jsdom não tem layout, por isso a tela pequena foi testada no Chrome.
- **`scripts/verifier-ui-browser.mjs` (`npm run test:verifier-ui`) — Chrome REAL, 14 verificações OK:** app de verdade, **celular 360×640** e desktop 1280, download real de ~95 MiB: sem rolagem horizontal, botões ≥ 44 px, estados e progresso reais ("Baixando e conferindo … MiB (%)"), cancelar no meio sem cache restante, instalação confirmada, verificação "Íntegro", **recarregar a página** mantém "Instalado e pronto" (estado vem do armazenamento), remoção com confirmação ("Manter" preserva), nenhum erro/aviso no console. Capturas conferidas visualmente (não anexadas ao projeto).
- **Regressão da análise padrão:** suíte completa **204/204** (184 anteriores + 20 novos), incluindo bench/snapshots/reprodutibilidade e `src/core/analysis` com hash idêntico; **`scripts/e2e.mjs` (Chrome real, build de produção): "Tudo certo"** — analisa a partida de exemplo, Qb8+ brilhante, Rd8# etc., salva/reabre do histórico, funciona offline.
- Outros resultados: `tsc -b` sem erros; `oxlint` sem avisos; `npm run build:site` + `npm run test:site` ok (precache **13 arquivos**, verificador fora do cache do SW); `npm run test:verifier-browser` (3.3) **19 verificações OK** no Chrome real, executado de novo depois das mudanças.
- Total do `npm test` na entrega original: **204** (184 anteriores + 20 novos), 18 arquivos; após a Revisão 1: **209**.

## 4. Mudanças em arquivos e observações
- Novos: `src/ui/VerifierPanel.tsx`, `src/ui/verifierController.ts`, `src/ui/verifierEnv.ts`, `tests/verifier-ui.test.ts`, `scripts/verifier-ui-browser.mjs`, `docs/etapa-3.4.md`.
- Alterados: `src/App.tsx` (aba), `src/index.css` (estilos acrescentados no fim), `package.json` e `package-lock.json` (script `test:verifier-ui` e devDependencies `jsdom`, `@testing-library/react`, `@testing-library/dom`, `@testing-library/user-event`, só para testes), `tsconfig.bench.json` (`"jsx": "react-jsx"`, necessário para checar o teste do painel; não afeta benchmarks), `tests/verifier-rev3.test.ts` (uma linha: expressão com vírgula reescrita para satisfazer o linter; mesma lógica).
- **Precache:** a lista continua com os mesmos 13 arquivos; a **versão** do service worker mudou (`2b43206e65` → `8470dd01d6`) simplesmente porque o código do app mudou (o hash é calculado sobre os arquivos). Nenhuma regra de precache, `gen-sw.mjs` ou `sw.js` foi tocado. A publicação do Pages não foi alterada.

## 5. Limitações conhecidas
- O site publicado hoje no GitHub Pages **não inclui** `/verifier/` (decisão congelada): lá o botão responderá "Este site não oferece o verificador" (testado com 404 simulado; o fluxo real foi testado no servidor de desenvolvimento).
- A aba não distingue "outra aba instalando" de "restos de uma instalação interrompida" (lacuna 1).
- Sem Web Locks, a proteção entre abas vale só dentro da mesma aba (limitação da 3.3).
- Testes de jsdom usam Cache Storage/Web Locks falsos; o comportamento real de Cache Storage foi exercido no Chrome (headless, Linux x86), **não** em celular real nem em Android WebView (Etapa 8).
- Layout validado em emulação de 360 px e 1280 px no Chrome headless; não em aparelhos reais. Acessibilidade: usa `role=status/alert/alertdialog` e rótulos, mas não foi feita auditoria com leitor de tela.
- Não há atualização de versão nem uso do verificador na análise de partidas pela tela (próximas etapas, se aprovadas).

## 6. Preservação (hashes comparados com o backup `…-pre-3.4.tgz`, manifesto `manifest-pre-3.4.sha256`)
Idênticos: `bench/` (42 arquivos), `src/core/` inteiro (29 arquivos, incluindo `analysis`, `verification` e `verifier` — a infraestrutura da 3.3 não foi alterada), `.github/workflows/{pages,site-check,android}.yml`, `public/sw.js`, `android/` (72), `capacitor.config.ts`, `vite.config.ts`, `scripts/{gen-sw,check-site,copy-verifier}.mjs`, `docs/etapa-3.1*.md`, `docs/etapa-3.2.md`, `docs/etapa-3.3.md`. P2/Dv22 e as classificações estão em `src/core` (idêntico).

## Revisão 1: confirmação da remoção (correção pontual)

**Defeito (confirmado):** em `remove()`, `status().catch(() => null)` fazia `null` cair no ramo de sucesso. Reproduzido antes de corrigir (consulta de estado passa a falhar logo após a exclusão): a tela mostrava **ao mesmo tempo** "Instalado e pronto" e "Verificador removido". Além disso, `end()` fazia uma segunda consulta e, se falhasse, mantinha em silêncio o estado antigo como se fosse atual.

**Correção (somente `src/ui/verifierController.ts` e `src/ui/VerifierPanel.tsx`):**
- `remove()` só declara sucesso se UMA consulta bem-sucedida devolver `state === 'not-installed'`. Consulta falhou → erro "Não foi possível confirmar a remoção…" com detalhe técnico, sem sucesso. Consulta com `installed`/`corrupt`/`incomplete` → erro "ainda há dados", sem sucesso.
- `end()` recebe o estado já confirmado pela operação (`install()` e a consulta da remoção) e o usa **sem nova consulta**. Sem estado confirmado, faz uma consulta; se falhar, mantém o último estado conhecido mas marca `statusUnconfirmed = true`.
- Interface com `statusUnconfirmed`: rótulo "Estado não confirmado"; texto "Último estado conhecido: … (não confirmado agora)"; nenhuma ação dependente do estado é oferecida, só "Atualizar estado" (que, ao funcionar, confirma e limpa a marca). Vale também para falha de leitura em `refresh()` e para verificação/instalação cuja consulta final falhe.

**Testes novos (5, em `tests/verifier-ui.test.ts`; a falha reproduzida é a da CONSULTA de estado — `caches.keys()` passa a rejeitar depois da exclusão —, não só da exclusão):**
- R1 remoção normal com `not-installed` confirmado (sucesso, estado confirmado, outro cache preservado);
- R2 remoção executada + consulta falhando: sem sucesso, aviso de não confirmado com detalhe, último estado marcado como não confirmado, **uma única consulta**, ações bloqueadas, outro cache preservado, e recuperação por "Atualizar estado";
- R3 exclusão "responde ok" mas ainda há dados (instalado; e resto sem marcador → incompleto): erro, sem sucesso, estado coerente;
- R4 consulta de estado falhando após verificação: não vira confirmação;
- R5 falha de exclusão continua tratada, com estado confirmado.
Antes da correção: R1, R3 e R5 só falhavam pelo campo novo; **R2 e R4 falhavam pelo defeito** (R2 mostrava sucesso).

**Resultados executados:** `npm test` **209/209** (18 arquivos; `verifier-ui` 25/25, 3 execuções seguidas estáveis); `tsc -b` sem erros; `oxlint` sem avisos; `npm run build:site` + `npm run test:site` ok (13 arquivos no precache; versão do SW `9df34fc184`, mudou apenas porque o código do app mudou); Chrome real: `test:verifier-ui` 14 verificações ok, `e2e.mjs` "Tudo certo" (análise padrão), `test:verifier-browser` (3.3) 19 verificações ok. Os testes de R1–R5 são simulações (jsdom, Cache Storage falso); **não** foi reproduzida no Chrome real uma falha de `caches.keys()` após remoção.

**Limitação que continua:** com `statusUnconfirmed` a tela não oferece ações até o usuário atualizar o estado (escolha conservadora).

**Arquivos alterados nesta revisão:** `src/ui/verifierController.ts`, `src/ui/VerifierPanel.tsx`, `tests/verifier-ui.test.ts`, `docs/etapa-3.4.md`. Nada em `src/core/` (analysis, verification, verifier), bench, Android, workflows, `public/sw.js`, `vite.config.ts` ou publicação: hashes idênticos ao backup `…-pre-3.4-rev1.tgz`.

## Revisão 2: conferência final (estritamente pontual)

**1. Teste R4 corrigido.** O R4 anterior fazia `caches.keys()` falhar *antes* da verificação, então a própria verificação falhava e o cenário descrito não era testado (erro meu). Agora: instalação válida; `verifyIntegrity()` roda de verdade e **termina com sucesso** (o teste confirma que não lançou); somente a chamada de `installer.status()` **posterior** à verificação falha (uma vez). Verifica: `statusUnconfirmed === true`; rótulo "Estado não confirmado" (e não "Instalado e pronto"); ações dependentes do estado ausentes; e o resultado da verificação continua distinguível: `lastCheck.result === 'ok'`, o aviso "Íntegro: tamanho e SHA-256…" permanece, e a tela mostra "Última verificação de integridade: íntegro (isto não confirma o estado atual)" separado de "Último estado conhecido: … (não confirmado agora)". Para isso a tela ganhou essa linha (antes `lastCheck` ficava oculto enquanto o estado não estava confirmado).

**2. Aviso antigo limpo em `refresh()`.** Defeito reproduzido antes (R6 e o final do R2 falhavam): após falha de consulta e recuperação, o aviso "Não foi possível ler o estado…" continuava na tela. Correção: avisos originados de falha de consulta de estado recebem `origin: 'status-query'` (o de `refresh()` e o de "não foi possível confirmar a remoção"); quando um `refresh()` termina com sucesso, só esse tipo de aviso é removido. **Outros avisos não são apagados** (teste R7: o resultado "Íntegro" sobrevive a um "Atualizar estado").

**Testes:** novos/alterados em `tests/verifier-ui.test.ts`: R4 (reescrito), R6 (falha de consulta → recuperação → estado real confirmado → aviso sumiu), R7 (avisos não relacionados permanecem), R2 reforçado (após recuperação, `notice === null`). `verifier-ui`: **27/27** (3 execuções seguidas estáveis); `npm test` **211/211** (18 arquivos); `tsc -b` ok; `oxlint` sem avisos; `build:site` + `test:site` ok (13 arquivos no precache; versão do SW `54831dfcd4`, mudou só porque o código do app mudou); Chrome real: `test:verifier-ui` 14 verificações ok, `e2e.mjs` "Tudo certo", `test:verifier-browser` (3.3) 19 verificações ok. R4, R6, R7 são simulações (jsdom, Cache Storage falso e chamada de `status()` interceptada); não foram reproduzidas no Chrome real.

**Arquivos alterados:** `src/ui/verifierController.ts`, `src/ui/VerifierPanel.tsx`, `tests/verifier-ui.test.ts`, `docs/etapa-3.4.md`. Nada em `src/core/`, `bench/`, Android, workflows, `public/sw.js`, `vite.config.ts`: hashes idênticos ao backup `…-pre-3.4-rev2.tgz`.

## Próximo passo (aguarda sua revisão)
Não iniciei a 3.5.
