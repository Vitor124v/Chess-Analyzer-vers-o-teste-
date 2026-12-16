# Etapa 3.3 — Download, cache e hospedagem do verificador

> **Revisão 4 (2026-11-15, auditoria da Revisão 3):** (1) leitura que detecta adulteração não apaga mais o cache enquanto outras leituras o usam; (2) `loadVerifierEngine` decide dentro da operação protegida (`busy` coerente). Ver "Revisão 4" no fim. Testes: **184 passando** (eram 174); Chrome real: 19 verificações.
>
> **Revisão 3 (2026-11-15, segunda auditoria independente):** três problemas reproduzidos e corrigidos (limpeza de instalação corrompida antes da checagem de espaço; cancelamento na finalização; leituras × instalação/remoção). Ver "Revisão 3" no fim. Testes: **174 passando** (eram 150); Chrome real: 19 verificações.
>
> **Revisão 2 (2026-11-15, auditoria independente + sua solicitação):** auditoria de limpeza de caches em todas as saídas e validação do manifesto antes do marcador. Ver "Revisão 2: auditoria de limpeza" no fim. Testes: **150 passando** (eram 117).
>
> **Revisão 1 (2026-11-15, após sua revisão do código):** corrigido o defeito em que reinstalar apagava a instalação funcional antes de a nova terminar. Ver "Correção da reinstalação" no fim. Testes: **117 passando** (eram 107); Chrome real: 12 verificações.

Data: 2026-11-15. Escopo: baixar uma vez, conferir, guardar, carregar sem rede, remover; fluxo de publicação (testado e documentado **sem** alterar a publicação atual). **Fora do escopo:** interface (3.4) e a medição final com e2e completo (3.5). Nenhum código novo é importado pela interface: o app que o usuário vê não muda (precache continua com 13 arquivos, versão `2b43206e65`).

## Implementado
- `src/core/verifier/` — `VerifierInstaller` (status, install, verifyIntegrity, remove), `loadVerifierEngine`, `VerifierError` com códigos (`insufficient-space`, `size-mismatch`, `hash-mismatch`, `cancelled`, `corrupt`, `engine-mismatch`, `unsupported`, ...).
- **Download único e leve na memória:** o corpo da resposta é dividido (`tee`): um ramo vai direto ao Cache Storage, o outro é conferido ao chegar (SHA-256 **incremental** próprio, `Sha256` em `hash.ts`, validado contra `node:crypto` com arquivo de 95 MiB e 200 casos aleatórios de fragmentação). O arquivo nunca fica inteiro na memória do JS.
- **Conferências:** manifesto válido; `Content-Length` anunciado; bytes recebidos = tamanho do manifesto; SHA-256 = manifesto. Falhou → apaga o que foi gravado e mantém a instalação anterior que já funcionava.
- **Instalação atômica:** o marcador `meta.json` é gravado por último; sem marcador = `incomplete`, nunca `installed`. Versão antiga só é apagada depois da nova concluída (ver "Correção da reinstalação": cada tentativa usa um cache exclusivo).
- **Espaço:** consulta `navigator.storage.estimate()` e exige tamanho + folga de 64 MiB **antes de baixar** os arquivos; se o navegador não informa, segue e trata o erro de cota ao gravar. Pede armazenamento persistente (opcional) e registra o resultado.
- **Cancelamento:** `AbortSignal`; nada fica gravado. **Remoção:** apaga o cache do verificador; não toca em nenhuma análise.
- **Carregar:** do armazenamento, **sem rede**; reconfere o SHA-256 completo antes de usar (padrão; `verifyHash:false` opcional); adulterado → apagado e o motor nem é criado; confere que o motor se identifica como `Stockfish 19 WASM`. O `.wasm` vai ao Worker por endereço `blob:` no fragmento da URL do script.
- **Nada de terceiros:** tudo vem do próprio site (`<site>/verifier/...`).
- **Service worker** ignora `/verifier/` (senão guardaria 95 MiB sem conferência).
- **Hospedagem:** `build:site`, `copy-verifier.mjs`, `check-site.mjs`, `site-check.yml`, `pages.yml`, `docs/hospedagem-pages.md` (procedimento e reversão). `npm run build`, o APK e a publicação atual **não mudaram**.

## Testes (117 passando após a revisão 1; 107 na primeira entrega; 91 ao fim da 3.2)
| Teste | Cobre |
|---|---|
| `verifier-installer.test.ts` (12) | instala e guarda bytes exatos; só o próprio site; SHA-256 errado (mesmo tamanho), truncado, `Content-Length` errado → recusados e sem sobras; HTTP 404/manifesto ausente/malformado; cancelar no meio; falha de atualização mantém a versão anterior e atualização boa a substitui; espaço insuficiente recusa **antes** de baixar (limite exato) / sem estimativa segue / erro de cota ao gravar; instalação interrompida = `incomplete`; adulteração após instalar (tamanho: `corrupt`; mesmo tamanho: pego pelo SHA-256 e apagado); remover; navegador sem Cache Storage; service worker não intercepta `/verifier/` |
| `site-check.test.ts` (4) | `check-site` aprova o correto e reprova SHA-256 errado, verificador no cache automático, contagem ≠ 13, sw sem a regra, manifesto ausente |
| `scripts/verifier-browser.mjs` (Chrome real, `npm run test:verifier-browser`) | ver abaixo |
| `scripts/site-sw-check.mjs` (`npm run test:site`) | Chrome real com o site gerado: SW ativo, 13 arquivos em cache, verificador fora do cache do SW e servido com o tamanho certo |

### Chrome real (download de verdade de 94,6 MiB, pelo código do app)
Resultados: instalado e conferido; progresso chegou a 100%; motor carregado por `blob:` identifica-se como Stockfish 19 WASM; **6/6 posições idênticas à referência do completo (valor, nós, variante) em d12**; **offline** (rede desligada, comprovado por `fetch` falhando): carrega do armazenamento e reproduz a referência; arquivo adulterado de mesmo tamanho: a checagem barata não vê, o SHA-256 recusa e apaga, sem criar o motor; cancelar aos 20 MiB: nada guardado; reinstalar e remover: "não instalado" e nenhum cache; todas as requisições do mesmo domínio; sem erros inesperados.

## Medições (Chrome headless, Linux x86, **servidor local** — não é celular nem rede real)
| Medida | Valor (3 execuções) |
|---|---|
| Download + conferência + gravação | 1,7–1,9 s (loopback: **não** representa uma conexão real) |
| Carregar (reconferir SHA-256 + iniciar motor) | 1,8–2,0 s |
| Memória (RSS somada dos processos do Chrome) | base ~850 MiB → após instalar ~900 → após motor + 6 análises d12 ~1.200–1.285 MiB (**≈ +350–440 MiB** pelo motor); pico 1.380–1.440 MiB |
| Heap JS após as análises | 115–127 MiB (o WebAssembly não entra aí) |
| Uso de armazenamento | 95 MiB |
| SHA-256 próprio em JS (Node) | 84 MiB/s → ~1,1 s para 95 MiB; **em celular será bem mais lento (não medido)** |
Persistência: `persist()` devolveu `false` no Chrome headless (esperado nesse modo); o resultado é registrado, não assumido.

## O que NÃO foi provado
- **Hospedagem real:** nenhum fluxo foi executado no GitHub; só YAML, cada passo reproduzido em checkout limpo e Chrome sobre o site gerado. `pages.yml` é manual e a publicação atual não foi tocada (detalhes e reversão em `docs/hospedagem-pages.md`).
- **Celular:** tempo, memória, Cache Storage de ~95 MiB, `blob:` Worker e cotas no Android WebView/Chrome Android/Safari **não medidos** (Etapa 8). A memória do verificador (~+0,4 GiB neste Chrome) pode ser inviável em aparelhos com pouca RAM; a interface (3.4) deve avisar e permitir não usar.
- Devolução de espaço após remover: resultado **inconsistente**. Em duas execuções a estimativa de uso do Chrome não caiu em 20 s (95 → 95 MiB); na execução da revisão 1 caiu a 0 MiB. O status e `caches.keys()` sempre mostraram tudo removido. A estimativa é aproximada e atrasada; trate a devolução imediata do espaço como não garantida.
- Download em **rede real lenta/instável** (retomada parcial não existe: cancelou/falhou, recomeça do zero), e expiração/evicção do armazenamento pelo navegador (se o navegador apagar o cache, `status()` passa a "não instalado"/"corrupt" e o app deve oferecer baixar de novo).
- "Verificado" continua significando "reanalisado por motor mais forte e mais fundo", não verdade absoluta; G5.3 segue sem comprovar correção de erros graves em partidas inéditas.

## Correção da reinstalação (revisão 1)
**Problema (confirmado):** `install()` nomeava o cache só pelo SHA-256 do `.wasm` e apagava esse cache **antes** de baixar. Reinstalar a mesma versão e falhar (rede, cancelamento, SHA-256, cota) destruía a instalação funcional; e um `.js` diferente com o mesmo `.wasm` colidia no mesmo nome. Escrevi os testes novos primeiro e rodei contra o código antigo: **10 dos 10 testes de reinstalação falham sem a correção**.

**Correção** (`src/core/verifier/installer.ts`, `types.ts`, `loadEngine.ts`, `index.ts`):
1. **Cache exclusivo por tentativa:** `chess-analyzer-verifier-<versão>-<id único da tentativa>`. Nunca reaproveita nem apaga o cache de outra instalação.
2. **Identidade da versão** (`manifestVersion`): SHA-256 de nome, tamanho e SHA-256 **dos dois arquivos** (não só do `.wasm`); gravada no marcador e exposta em `status().version`.
3. **Ordem:** baixa → confere → grava o marcador `meta.json` → **só então** apaga instalações anteriores. Em falha, cancelamento, SHA-256 errado, tamanho errado ou cota, apaga **apenas o cache da própria tentativa**.
4. **`status()`, `currentCacheName()`, `readMeta()` e `current()`** usam a mesma varredura e o mesmo critério: a instalação **válida e mais recente** (marcador + tamanhos). Cache sem marcador (em andamento ou morto) nunca conta como instalado. Se duas instalações válidas coexistirem (parada entre marcar e limpar), vale a mais nova **válida**; se a mais nova estiver corrompida, vale a outra.
5. **Exclusividade:** `install()` e `remove()` recusam com `busy` se já há uma em andamento — nesta aba (controle interno por endereço do site) e **entre abas** (Web Locks, `ifAvailable`). A recusada nem chega à rede. Lock liberado ao terminar, com sucesso ou falha.
6. **Limpeza segura:** resto de tentativas mortas (sem marcador) só é apagado no início de uma instalação que já detém a exclusividade. `verifyIntegrity` e `loadVerifierEngine`, ao achar problema, apagam **só** a instalação que falhou (antes `remove()` apagava tudo, o que poderia atingir uma atualização em andamento).
Custo conhecido: durante uma atualização o armazenamento guarda as **duas** versões (~2 × 95 MiB). A checagem de espaço já considera o uso atual. Sem Web Locks (navegador antigo) a exclusividade vale só dentro da mesma aba.

**Testes novos (10 em `tests/verifier-installer.test.ts`; Chrome real: +2 verificações):**
- Reinstalar a **mesma** versão com falha de download (HTTP 503 e arquivo truncado) → anterior intacta (mesmo cache, bytes idênticos por SHA-256, `status`, `currentCacheName`, `verifyIntegrity` ok).
- Idem com **cancelamento** (no meio e antes de começar), com **SHA-256 errado** e com **erro de cota** (ao gravar e pela estimativa).
- **`.wasm` igual e `.js` diferente:** versões diferentes sem colisão; falha preserva o `.js` antigo; sucesso troca e remove a antiga.
- **Durante a atualização:** `status`/`currentCacheName`/`readMeta` apontam para a antiga; ao fim do download as duas existem e a nova ainda **sem** marcador; depois da conclusão só a nova.
- **Duas instalações simultâneas** (mesma aba): uma conclui, a outra e um `remove()` recebem `busy` sem tocar na rede; **entre abas** (Web Locks): idem; locks liberados depois de sucesso e de falha.
- Duas instalações válidas coexistindo (a mais nova corrompida por tamanho → vale a anterior; corrompida por conteúdo → SHA-256 apaga só ela).
- Resto de tentativa morta não atrapalha o status e é limpo na próxima instalação.
- **Chrome real:** reinstalar a mesma versão e cancelar aos 20 MiB mantém a instalação anterior (mesmo cache, motor carrega e reconfere); duas abas instalando ao mesmo tempo (Web Locks reais): a segunda recebe `busy`, a primeira conclui, um único cache.
Os 12 testes anteriores do instalador e todos os demais foram mantidos e passam.

**Verificações de preservação:** só 7 arquivos mudaram em relação ao estado anterior à correção (os 4 de `src/core/verifier/`, `tests/verifier-installer.test.ts`, `scripts/verifier-browser.mjs`, `scripts/verifier-harness/index.html`). Análise padrão, classificações, P2/Dv22, `bench/` (inclusive `expected/` e `reference/`), `.github/workflows/android.yml`, `build` do APK, `pages.yml`/`site-check.yml` e a publicação do Pages **não foram tocados**. Checkout limpo repetido: `npm ci` → 117 testes → `build:site` → `check-site` ok; cache offline com 13 arquivos (versão `2b43206e65`, a mesma).

## Revisão 2: auditoria de limpeza e validação antes de `meta.json`
Método: escrevi primeiro os testes de cada saída de `install()` (com e sem instalação anterior) e rodei contra o código **como estava**. O que falhou é defeito demonstrado; o que passou está classificado como "sem defeito". Nada foi reclassificado depois de ver o resultado.

### Saídas que NÃO deixam cache órfão (testadas, sem e com instalação anterior; passavam no código anterior)
| Saída | Resultado | Anterior preservada |
|---|---|---|
| Cancelamento no meio do download | `cancelled`, 0 órfãos | sim (mesmo cache, bytes por SHA-256, `status`, `verifyIntegrity`) |
| Interrupção de rede no meio do fluxo | `download-failed`, 0 órfãos | sim |
| Rede fora do ar ao pedir o `.wasm` | `download-failed`, 0 órfãos | sim |
| HTTP 503 | `download-failed`, 0 órfãos | sim |
| SHA-256 errado (mesmo tamanho) | `hash-mismatch`, 0 órfãos | sim |
| Download truncado | `size-mismatch`, 0 órfãos | sim |
| `QuotaExceededError` em `cache.put` do `.wasm` / do `.js` | `insufficient-space`, 0 órfãos | sim |
| `QuotaExceededError` / erro qualquer ao gravar `meta.json` | `insufficient-space` / `download-failed`, 0 órfãos | sim |
Depois de cada falha, uma nova instalação normal funciona. Duas instalações simultâneas, uma delas falhando (com instalação anterior): a segunda recebe `busy`, a primeira limpa só o que é dela, a anterior sobrevive e depois tudo volta ao normal.

### Defeitos DEMONSTRADOS (falhavam no código anterior; 9 testes) e corrigidos
1. **Gravação "bem-sucedida" com menos bytes não era detectada antes do marcador.** `put` que resolve mas grava a menos: o instalador só conferia os bytes recebidos, gravava `meta.json` e **apagava a instalação anterior**, deixando uma instalação corrompida marcada como concluída (a falha só apareceria depois, em `status()`). Agora o tamanho **gravado** de cada arquivo é conferido antes do marcador (`size-mismatch`, anterior preservada). Reprodução: só no Cache Storage falso; **não reproduzi em navegador real** (um `put` que "funciona" gravando a menos é improvável, mas a conferência é barata).
2. **Falha ao apagar mascarava o erro original e podia deixar resto.** Se `caches.delete` do cache da tentativa rejeitasse, o erro real (SHA-256, rede...) era substituído e o cache ficava. Agora o erro original é preservado; o resto (sem marcador, nunca confundido com instalação) é limpo no começo da próxima instalação. Reproduzido só no falso; **risco não reproduzido em navegador real** (não vi `caches.delete` rejeitar).
3. **Falha ao apagar a versão ANTIGA depois de concluir a nova fazia `install()` falhar**, apesar de a nova estar completa. Agora a limpeza é "melhor esforço": `install()` devolve sucesso, `status()` já aponta a nova (válida mais recente) e a antiga sai na próxima instalação. Mesmo grau de reprodução do item 2.
4. **Resto de aba fechada no meio do download ocupava espaço e podia fazer a checagem de espaço recusar a instalação** (a limpeza dos restos vinha *depois* da checagem). Este é o único caminho que gera órfão **de verdade** (fechar a aba/matar o navegador no meio do download: nenhum `catch` roda). Agora a limpeza vem **antes** da checagem de espaço; e `discardIncomplete()` (exclusivo, `busy` se há instalação em andamento, nunca toca em instalação válida) permite limpar sem instalar. Demonstrado com contabilidade de uso no falso; **não reproduzi o fechamento de aba no Chrome real**.
5. **Erro de cota não interrompia o download.** O app lia o resto da rede (até ~95 MiB) antes de reportar `insufficient-space`. Agora a falha do `put` cancela a leitura na hora (testado: a leitura para antes do fim e o fluxo de origem é cancelado). Premissa do modelo: um `put` que falha abandona o corpo, como nos navegadores.
6. **Manifesto validava só os 2 arquivos obrigatórios.** Arquivos extras podiam ter nome com `../` ou `/`, duplicado, tamanho 0/negativo/fracionário ou SHA-256 inválido e só falhar tarde. Agora todo arquivo precisa de nome seguro (`[A-Za-z0-9._-]`), sem repetição, tamanho inteiro positivo e SHA-256 de 64 hex.
Também: antes de apagar o cache da tentativa, o instalador espera a gravação em andamento terminar (nenhuma escrita em voo contra um cache apagado).

### Pendência 2: todos os arquivos do manifesto são validados antes de `meta.json`?
**Sim, agora com prova direta.** `install()` baixa **cada** arquivo do manifesto e, para cada um, exige: bytes recebidos = tamanho do manifesto, SHA-256 = manifesto e tamanho gravado = manifesto; só depois do laço grava `meta.json`. Testes: (a) no instante exato em que `meta.json` é gravado, os dois arquivos já estão no cache com tamanho e SHA-256 corretos; (b) basta **um** arquivo (`.js` ou `.wasm`) divergir do manifesto, em SHA-256 ou em tamanho, para `meta.json` **nunca** ser gravado; (c) manifesto validado por inteiro (item 6). Os dois arquivos obrigatórios têm presença exigida por `parseManifest`.

### Testes (150 passando; eram 117)
`tests/verifier-cleanup.test.ts` (33 novos; 6 execuções seguidas estáveis): 11 saídas × (sem anterior / com anterior), falhas durante a própria limpeza (2), restos de aba fechada (4), cota interrompe a rede (1), duas instalações simultâneas com falha (1), validação antes de `meta.json` (3). Os 22 de `verifier-installer.test.ts` e todos os demais foram mantidos. Chrome real (`test:verifier-browser`): 14 verificações ok, incluindo reinstalar+cancelar com a anterior preservada e duas abas (`busy`). Checkout limpo: `npm ci` → 150 testes → `build:site` → `check-site` ok; `test:site` ok (cache offline 13 arquivos).

### Limites que continuam (não reproduzidos ou fora do alcance)
- Rejeição de `caches.delete`, fechamento de aba no meio do download e `QuotaExceededError` real **não foram reproduzidos no Chrome real**; estão cobertos no Cache Storage falso, cuja fidelidade (um `put` que falha abandona o corpo) é uma premissa minha.
- Entre abas sem Web Locks, uma aba poderia apagar o cache em andamento de outra ao limpar restos (a exclusividade vale só dentro da aba).
- Empate de `installedAt` entre duas instalações válidas (mesmo milissegundo) desempata por nome, de forma arbitrária; não é realista (um download leva segundos) e não há perda de dados (as duas são válidas).
- Android WebView e celulares reais: não testados (Etapa 8).

### Preservação (confirmada por hash)
Mudaram apenas 3 arquivos de código/teste: `src/core/verifier/installer.ts`, `tests/helpers/fakeWeb.ts` e `tests/verifier-cleanup.test.ts` (novo), além deste relatório. Inalterados (hash idêntico ao do backup anterior a esta revisão): análise padrão e classificações (`src/core/analysis/*`), P2/Dv22, `bench/` (inclui `expected/` e `reference/`), `docs/etapa-3.1*.md`, `docs/etapa-3.2.md`, `android.yml`, `pages.yml`, `site-check.yml`, `public/sw.js`, `build` do APK e a publicação do Pages. Backup anterior a esta revisão: `chess-analyzer-backup-2026-11-15-pre-3.3-rev2.tgz` (+ `manifest-pre-3.3-rev2.sha256`).

## Revisão 3: três problemas da segunda auditoria

Método: os testes de regressão foram escritos **antes** das correções e rodados no código anterior: **17 dos 24 novos falharam** (os 7 que já passavam eram controles: instalação válida preservada, exclusividade, falha de leitura só apaga a adulterada, etc.). Depois das correções, 24/24. A reprodução foi feita com Cache Storage **falso** (Node); no Chrome real só validei o código corrigido (não rodei o código antigo no Chrome).

### Problema 1 — instalação corrompida contada na checagem de espaço: CONFIRMADO
- Causa: `dropIncomplete()` apagava só `!meta && !problem`. Cache com `meta.json` mas arquivo ausente/tamanho errado (`problem` preenchido) e registro ilegível sobreviviam; cache adulterado com tamanhos certos nem era detectado pela checagem barata. Todos contavam no uso e podiam gerar `insufficient-space` indevido (reproduzido nos 5 cenários).
- Correção: `dropIncomplete()` agora apaga tudo o que **comprovadamente** não é instalação (sem marcador, registro ilegível, arquivo ausente, tamanho errado) — antes da checagem. Para conteúdo adulterado (só o SHA-256 revela): **somente se a checagem de espaço falhar**, `dropTampered()` confere o SHA-256 das instalações aparentemente boas, apaga as adulteradas e refaz a checagem; instalação íntegra nunca é apagada (teste: sem espaço de verdade, recusa e preserva tudo). Custo: reler ~95 MiB só nesse caminho de falha. Roda dentro da exclusividade.
- Testes: arquivo ausente (.js e .wasm), tamanho errado, `meta.json` ilegível, conteúdo adulterado, válida preservada, inválida ao lado de válida (`discardIncomplete`), exclusividade (`busy`).

### Problema 2 — cancelamento na finalização: CONFIRMADO
- Causa: nenhuma consulta ao sinal entre o fim do download e a gravação de `meta.json`; cancelar em `finalize` retornava `installed` e apagava a versão anterior.
- **Ponto de confirmação (definição):** o instante logo após (a) `meta.json` gravado, (b) lido de volta com sucesso e (c) uma última consulta do sinal. Antes dele, cancelar → `cancelled`, só o cache da tentativa nova é apagado (o marcador é removido primeiro, para que, se apagar o cache falhar, a tentativa cancelada **não** vire a instalação ativa) e a anterior fica intacta. Depois dele a instalação é oficial: cancelar não a desfaz, a limpeza de versões antigas segue e o resultado é `installed`.
- Testes: cancelar ao chegar em `finalize` (com e sem anterior), durante a gravação do marcador, com falha ao apagar a tentativa cancelada, e cancelar após a confirmação (disparado durante a remoção da versão antiga) → fica `installed`, uma só instalação.

### Problema 3 — leituras sem coordenação: CONFIRMADO
- Causa: só instalar/remover eram exclusivos. `verifyIntegrity()` e `loadVerifierEngine()` escolhiam o cache e depois o reabriam por nome (`caches.open`), podendo recriar um cache vazio após `remove()`; `loadVerifierEngine` ainda usava o `caches` **global** (não o do instalador). Reproduzido: `remove()` durante a verificação era aceita e a verificação terminava com `not-installed`.
- Correção: modelo leitores/escritor. `install`/`remove`/`discardIncomplete` são exclusivos; leituras (`withRead`, `verifyIntegrity`, `loadVerifierEngine`) são compartilhadas entre si e **recusam com `busy`** (sem esperar) se há instalação/remoção, e vice-versa. A seleção da instalação e a leitura ficam sob o mesmo lock até os arquivos virarem `Blob` e o motor iniciar. Entre abas: Web Locks (`shared`/`exclusive`, `ifAvailable`). Toda leitura usa `caches.match(chave, {cacheName})`, que **não recria** cache inexistente (também em `scan()`). Falha de leitura só apaga a instalação que falhou no SHA-256 (por nome único); nada mais. `loadVerifierEngine` ganhou o parâmetro opcional `createEngine` (só para teste em Node).
- Testes: verify × remove, verify × atualização, atualização × verify, load × remove (durante verificação e durante a criação do motor), load × atualização, atualização × load, duas leituras simultâneas, verify após remove (nenhum cache recriado), Web Locks simulados (outra aba escrevendo/lendo), coerência de `status()`/`currentCacheName()`/`verifyIntegrity()`.

### Resultados
- `npm test`: **174/174** (17 arquivos); `tests/verifier-rev3.test.ts`: 24 novos. `tsc -b` sem erros; `npm run build` e `test:site` ok (precache 13 arquivos, versão `2b43206e65`, verificador fora do cache do SW).
- Chrome real (`test:verifier-browser`): **19 verificações ok** (14 anteriores + 5 novas: cancelar em `finalize` com anterior preservada; verify × remove/atualização → `busy`; duas abas com Web Locks reais — com a aba A lendo, a B recebe `busy` ao remover/atualizar e consegue ler; lock liberado depois; remover após iniciar o motor não recria cache e o motor já iniciado ainda reproduz a referência).
- Uma primeira versão do meu teste de duas abas falhou por temporização (a leitura da aba A terminava antes da chamada da B); foi reescrita de forma determinística (leitura mantida aberta). Não foi defeito do instalador.

### Limitações que continuam
- Sem Web Locks (navegadores antigos) a coordenação vale só dentro da mesma aba.
- Leitura e escrita se recusam (`busy`) em vez de esperar: durante uma instalação (segundos) carregar o motor é recusado; a interface (3.4) terá de explicar isso.
- O comportamento do Cache Storage real após `caches.delete` com objeto `Cache` antigo é **simulado** nos testes (lança erro); não foi reproduzido o defeito original no Chrome com o código antigo.
- Android WebView/aparelhos reais continuam não testados (Etapa 8); o Actions não foi executado.
- Reconferir o SHA-256 no caminho "sem espaço" custa uma leitura de ~95 MiB.

## Revisão 4: concorrência entre leituras e invalidação; status antes do bloqueio

Método: 10 testes novos escritos antes das correções; no código da Revisão 3, **6 falharam** (4 do problema 1, 2 do problema 2) e 4 eram controles que já passavam (atualização × carregar, carregamentos simultâneos, etc.). Depois: 34/34 em `tests/verifier-rev3.test.ts`. Reprodução com Cache Storage **falso** (Node).

### Problema 1 — leitura apagando cache em uso: CONFIRMADO
- Causa: `ReadSession.verify()` chamava `caches.delete(name)` ao achar adulteração, mas leituras são compartilhadas. Reproduzido: com o leitor B segurando a sessão, o leitor A apagava o cache; B falhava com `Falta stockfish-19-single.js no armazenamento` (e um carregamento de motor em andamento perderia a instalação).
- Estratégia (compatível com leitores/escritor): **leitura nunca apaga**. Ao provar adulteração, a leitura só lança `corrupt` e registra o nome (único por tentativa) numa lista de pendências. Ao terminar cada `withRead`, tenta-se `flushInvalid()`: pede o lock **exclusivo** (`ifAvailable`); se alguma outra leitura (nesta aba ou, com Web Locks, em outra) ainda está ativa, recebe `busy`, a pendência fica e é tentada de novo na próxima `withRead`. Só nomes provados inválidos são apagados; instalação nova tem nome diferente e nunca é atingida; erro de exclusão não derruba a operação.
- Efeito observável: com um único leitor, o comportamento é o mesmo de antes (cache apagado antes de a chamada retornar). Com leitores concorrentes, a exclusão acontece quando o último sai.
- Mesma regra para caches com `problem` encontrados por `verifyIntegrity()` sem instalação válida (antes apagados dentro da leitura).
- Testes: A detecta enquanto B usa (arquivo) — B continua lendo e o cache sai só depois; idem com `loadVerifierEngine` como B; duas leituras detectando juntas; **Web Locks**: outra aba lendo adia a exclusão e a próxima operação a conclui; pendência obsoleta + versão 2 instalada → versão 2 intacta.

### Problema 2 — `status()` antes do bloqueio: CONFIRMADO
- Causa: `loadVerifierEngine` chamava `installer.status()` (leitura sem lock) antes de `withRead()`. Na primeira instalação, o cache sem marcador aparece como `incomplete` e o carregamento devolvia `corrupt`; na remoção, idem. Reproduzido nos dois cenários.
- Correção: a chamada antecipada foi removida. Seleção e verificação de disponibilidade acontecem dentro de `withRead()`, que recusa com `busy` se há instalação/remoção. Dentro da operação: sem instalação → `not-installed`; só restos sem marcador → `corrupt` (opção `incompleteIsCorrupt`, mantém a mensagem anterior; nada é apagado por carregar).
- Testes: primeira instalação (confirma que `status()` mostrava `incomplete` e o carregamento deu `busy`), atualização, remoção (carregar durante `caches.delete` → `busy`; depois → `not-installed`), carregamentos simultâneos, sem instalação / resto morto.

### Resultados (todos executados)
- `npm test`: **184/184** (17 arquivos), sendo 34 em `tests/verifier-rev3.test.ts` (24 da Revisão 3 + 10 novos). Simulações com Cache Storage/Web Locks **falsos**.
- `tsc -b` sem erros; `npm run build` ok; `npm run build:site` + `npm run test:site` ok (precache 13 arquivos, versão `2b43206e65`, verificador fora do cache do SW; `test:site` exige `build:site` antes, pois o `build` simples não copia o verificador).
- `npm run test:verifier-browser`: **19 verificações ok no Chrome real** (inclui Web Locks reais entre duas abas; a adulteração real continua recusada e a instalação removida). Os cenários novos de adulteração concorrente foram testados **só com simulação**, não no Chrome.

### Limitações que continuam
- A exclusão de instalação adulterada pode ficar **adiada** (até a próxima operação) se outra aba estiver lendo; enquanto isso `status()` (checagem barata) pode ainda dizer `installed`, mas qualquer `verifyIntegrity`/carregamento com verificação a rejeita. A lista de pendências vive na memória da aba: se a aba fechar, o próximo `verifyIntegrity`, a limpeza por falta de espaço (`dropTampered`) ou `remove()` tratam do resto.
- Sem Web Locks, a coordenação vale só na mesma aba. Leitura e escrita se recusam (`busy`) em vez de esperar.
- Android WebView/aparelhos reais e execução do Actions continuam não testados.

## Preservado
Análise padrão, regras, P2/Dv22, referências e snapshots do bench (hashes conferidos), `docs/etapa-3.1*`, `docs/etapa-3.2.md`, G1–G5, backups e manifestos anteriores. Backup do estado imediatamente anterior à 3.3: `…-etapa3.2-rev1.tgz` (o backup específico da 3.3 foi tirado ao final, não antes: erro meu de ordem; o conteúdo anterior está íntegro nesse arquivo). Mudança em arquivo existente: `public/sw.js` (regra para `/verifier/`), `vite.config.ts` (servidor de desenvolvimento do verificador), `package.json` (scripts novos), `hash.ts` (SHA-256 incremental, mesma saída).

**Revisão 3 — preservação:** backup anterior `chess-analyzer-backup-2026-11-15-pre-3.3-rev3.tgz` (tirado ANTES de qualquer alteração) e manifesto `manifest-pre-3.3-rev3.sha256` (232 arquivos); comparação com o estado final: mudaram apenas `src/core/verifier/{installer,loadEngine,types,index}.ts`, `tests/helpers/fakeWeb.ts`, `scripts/verifier-browser.mjs`, `docs/etapa-3.3.md` e o arquivo novo `tests/verifier-rev3.test.ts`. Análise padrão, classificações, P2/Dv22, `bench/`, Android, `pages.yml`, `site-check.yml`, `public/sw.js` e interface: hashes idênticos.

## Próximo passo (aguarda sua revisão)
3.4 — interface: botão opcional "Verificar com motor mais forte", aviso claro do download (~95 MiB), progresso, cancelar, estimativa de tempo, rótulos calculado/verificado/heurístico, comparação padrão × verificado, remover verificador.
