# Etapa 3 — Verificador profundo opcional: planejamento técnico

Data: 2026-11-13. **Somente planejamento: nenhum código foi alterado.**
Pré-requisito cumprido: etapa 2 aprovada com ressalvas (registradas em `docs/etapa-2.md` e `docs/PLANO.md`).

## 1. Objetivo e como cada exigência vira desenho

| Exigência do usuário | Como o desenho a atende |
| --- | --- |
| Estabilidade nunca é garantia | A confiança continua sendo "estável/provisória" também nos lances verificados; nenhum texto usa "correto/garantido"; teste de e2e procura termos proibidos |
| Documentar escopo da validação | Todo relatório e toda tabela de medição repetem: 5 partidas de mestres; referência d24 = cálculo, não verdade |
| Critérios, testes e linhas de base intactos | Só se acrescentam arquivos de referência, testes e chaves novas; os 58 testes e `bench:live` (295/295) continuam como portão |
| Verificador opcional, Stockfish completo, prioriza provisórios e erros graves | Seção 3.1 e 3.2 |
| Medir a melhoria objetivamente | Seção 4: concordância de melhor lance, mudanças de classe, erros graves detectados, tempo adicional, **e um controle de mesmo custo** |
| Não substituir silenciosamente | Seção 3.3: a verificação é um registro **separado** da análise padrão; nunca sobrescreve |
| Gratuito, offline, sem conta | Seção 3.4: download único do próprio site, sem terceiros, sem conta; depois funciona sem rede |

## 2. Fatos verificados que sustentam o plano
- O pacote instalado traz o motor completo: `stockfish-19-single.wasm` com **99.169.054 bytes** (rede neural embutida) e
  `stockfish-19-single.js` (28 KB). A versão "single" (thread única) **não exige** cabeçalhos especiais (`SharedArrayBuffer`),
  então funciona em GitHub Pages e em WebView. Sem multi-thread: a velocidade vem só de profundidade e tempo.
- O `.js` do motor lê o endereço do `.wasm` do **fragmento da URL** (`stockfish-19-single.js#<url-do-wasm>`), conferido no
  código. Isso permite entregar o `.wasm` a partir de uma cópia guardada no aparelho (URL `blob:`), sem service worker.
- Dados já medidos (40 posições, servidor deste ambiente, referência completo d20): completo d16 acerta 90% do melhor lance
  em 0,74 s médios; lite d20 acerta 80% em 1,9 s; lite d16 acerta 70% em 0,53 s. É **indicativo** (40 posições): a etapa 3
  repete a medição em todas as posições.
- Custo estimado (este servidor, completo d20 ≈ 2,6 s por posição): verificar os lances provisórios e os erros graves das 5
  partidas de teste = **164 de 285 posições** ≈ 7 minutos no total. **Em celular não foi medido** e deve ser várias vezes maior.

Cobertura exploratória (não usada para ajustar nada; calculada nas 5 partidas contra o d24 do lite, 9 trocas erro↔não-erro no d16):

| Política de seleção | Lances | Posições únicas | Trocas erro↔não-erro cobertas |
| --- | --- | --- | --- |
| P0: só provisórias | 91 | 155 | 5 de 9 |
| **P1: provisórias + erros/capivaradas (política pedida)** | 99 | 164 | 6 de 9 |
| P2: P1 + imprecisões | 107 | 175 | 9 de 9 |
| Todos | 290 | 285 | 9 de 9 |

"Coberta" só significa que o verificador **olharia** o lance, não que o corrigiria. Como já vi estes números, a escolha
entre P1 e P2 será decidida **só nas partidas de treino** (seção 4) e confirmada na validação; P1 é o padrão pré-declarado.

## 3. Desenho técnico

### 3.1 Motor verificador
- Stockfish 19 completo, thread única, mesma configuração da etapa 1: memória a frio (`ucinewgame` por posição), 32 MB,
  profundidade fixa. Registra `engineId`, memória, threads, profundidade e versão das regras (como já faz a análise padrão).
- Mesma interface (`StockfishEngine` + `EngineTransport`): muda só a URL e o fragmento do `.wasm`. Os dois motores não
  rodam juntos (o lite é encerrado antes de o verificador iniciar) para limitar a memória.
- Reprodutibilidade do verificador é medida como na etapa 1 (valor, nós e variante iguais à referência, em Node e Chrome).
- A profundidade do verificador (Dv, candidata d18–d22) será escolhida **só nas partidas de treino**, com uma regra
  fixada antes: a menor profundidade que cumpra os critérios G5 nessas partidas.

### 3.2 Seleção e prioridade
- Política P1: lances de classe **provisória** (ou desconhecida) e lances de **erro/capivarada** mesmo que estáveis.
  Lances provados (xeque-mate) não são verificados.
- Verifica-se **antes e depois** do lance; posições compartilhadas entre lances vizinhos são analisadas uma vez.
- Ordem de prioridade: (1) erro/capivarada provisório, (2) erro/capivarada estável, (3) demais provisórios; por partida,
  do primeiro ao último lance dentro de cada grupo. Resultados parciais são mantidos se o usuário cancelar.
- Opção "verificar todos os lances" (explícita, com aviso de tempo).
- Estimativa de tempo mostrada antes de começar e recalculada durante, com base no ritmo real do aparelho.

### 3.3 Modelo de dados: a verificação é um registro separado
- `GameAnalysis.verification?` (campo opcional; análises antigas continuam válidas) contém: origem do verificador
  (`engineId`, memória, threads, profundidade, política de seleção, versão das regras) e, por lance verificado, as avaliações
  de antes e depois do verificador, a **classe verificada**, a confiança (estável/provisória) e se **diverge** da padrão.
- Os campos `moves` e `positions` da análise padrão **não são tocados**. Teste: a parte padrão é idêntica, byte a byte,
  antes e depois de verificar.
- Classe verificada: mesma função `classifyMove` e mesmos limites; "Brilhante" é reavaliado com a variante do verificador
  e continua rotulado **heurístico**.
- Resumo: mostra a precisão média **padrão** e, ao lado, a precisão média com os N lances verificados, sempre
  identificando que é uma mistura; nunca substitui o número padrão.

### 3.4 Download único, armazenamento e uso offline
- O verificador é **desligado por padrão**. Ao ativar, o app informa o tamanho (~95 MiB), confere o espaço livre
  (`navigator.storage.estimate`), pede armazenamento persistente (`navigator.storage.persist`) e baixa **do próprio site do
  app**, com barra de progresso e opção de cancelar.
- Guarda no Cache Storage; confere **tamanho e SHA-256** (valores gerados no build, a partir do arquivo real) antes de
  aceitar. Arquivo corrompido ou incompleto é descartado, nunca usado. Há botão para remover e liberar espaço.
- Fora do cache offline automático do service worker (o precache atual de 13 arquivos não muda).
- Sem conta, sem terceiros, sem telemetria: durante o e2e, toda requisição é do mesmo domínio (teste).
- **Hospedagem:** 99 MB não cabem no envio pelo navegador do GitHub (limite de 25 MB) e o usuário está no celular. Plano:
  um workflow do GitHub Actions que compila e publica o site (o motor completo vem do pacote npm, como já ocorre com o lite).
  Isso **não pode ser verificado aqui**; é decisão e risco (seção 7).
- No APK, o verificador seria baixado do mesmo site na primeira vez (detalhes e teste real na etapa 8).

### 3.5 Interface
- Botão "Verificar lances duvidosos" na revisão, com estimativa de tempo, progresso e cancelamento.
- Alternância **Padrão | Verificada** no cartão do lance e na lista de lances; na verificada aparece o selo
  "Verificado (Stockfish completo, profundidade N)". Quando diverge: "Padrão: Erro → Verificada: Bom".
- Texto fixo: "Verificado significa reanalisado com um motor mais forte e mais fundo; não significa certo."
- Falhas (sem espaço, download interrompido, aparelho sem memória para carregar) mostram mensagem clara e **mantêm a
  análise padrão intacta**.

## 4. Protocolo de medição
1. **Nova referência independente da regra:** Stockfish completo até d24, todas as 285 posições, uma busca por posição, com
   todas as iterações (como a referência atual). Estimativa: de 30 a 60 min neste servidor, em lotes retomáveis. A iteração
   d de uma busca profunda equivale a uma busca de profundidade d (verificado na etapa 0), então um único arquivo cobre
   Dv = d16…d22.
2. **Separação:** treino = Ópera, Imortal, Sempre-viva (escolhem Dv e a política); validação = Byrne x Fischer e
   Kasparov x Topalov (só conferem, uma vez, no fim). Quando o usuário enviar PGNs próprios, entram como **segunda validação**,
   nunca para ajustar.
3. **Métricas** (padrão = lite d16; verificada = completo dV nos lances selecionados), contra o d24 completo, e também
   contra o d24 do lite como checagem independente:
   - concordância do melhor lance; concordância da classe; mudanças de classe (quantas corrigidas, quantas pioradas);
   - trocas erro↔não-erro: antes, depois, cobertas, corrigidas, **introduzidas**;
   - tempo adicional (segundos e nós) e quantidade de posições verificadas.
4. **Controle de mesmo custo (para não "só aumentar a profundidade"):** nos mesmos lances, comparar o verificador com o
   **lite em profundidade maior** gastando o mesmo número de nós. Se o verificador não superar o controle, o relatório
   dirá isso e a etapa não será dada como melhoria.
5. **Viés a declarar:** o verificador e a referência d24 são do mesmo motor, então a concordância é favorecida. Por isso as
   tabelas trazem a checagem contra o lite d24 e a conclusão fica limitada a "mais próximo do cálculo mais profundo", não
   "mais correto".

## 5. Critérios de aprovação (propostos; ajustáveis antes de começar)

**Portões obrigatórios**
- **G1 Integridade:** os 58 testes atuais, as linhas de base e `bench:live` (295/295) seguem passando; a parte padrão da
  análise é idêntica após verificar.
- **G2 Transparência:** todo resultado verificado tem selo e a análise padrão fica a um toque; contagens separadas; nenhum
  termo de garantia na interface (teste).
- **G3 Reprodutibilidade do verificador:** em Node e no Chrome (carregado por `blob:`), valor, nós e variante iguais à
  referência em amostra fixa, como na etapa 1.
- **G4 Offline e sem conta:** depois do download, a verificação funciona com a rede desligada (Chrome, e2e); nenhuma
  requisição a outro domínio; arquivo corrompido é recusado e a análise padrão segue intacta.
- **G5 Melhoria medida** (padrão pré-declarado P1; Dv escolhido no treino; valor conferido na validação **e** em todas as
  partidas), contra o d24 completo:
  1. **Sem piora:** nos lances verificados, a concordância de classe da verificada ≥ a da padrão.
  2. **Ganho nos provisórios:** concordância de classe dos lances provisórios sobe ≥ 15 pontos percentuais.
  3. **Erros graves:** as trocas erro↔não-erro restantes ≤ 60% das da padrão (redução ≥ 40%), contando as que o verificador
     introduz.
  4. **Supera o controle de mesmo custo** (item 4 acima), em concordância de classe nos lances selecionados.

**Reportados, sem aprovar ou reprovar:** tempo adicional por jogo e por lance; concordância contra o d24 do lite;
resultados nas partidas do usuário, quando existirem. Se algum item de G5 falhar, o relatório diz qual e propomos o que
mudar; não ajustamos o critério depois de ver o resultado.

## 6. Testes

| # | Teste | O que prova |
| --- | --- | --- |
| T1 | Unitário: seleção (P1, prioridade, deduplicação de posições, provados excluídos) | Seleção correta e estável |
| T2 | Unitário: modelo `verification` (não altera `moves`/`positions`; marca divergência; classe verificada; Brilhante heurístico) | Nada é substituído em silêncio |
| T3 | Motor completo em Node: handshake `Stockfish 19 WASM`, frio, reprodução iteração a iteração da referência | G3 (Node) |
| T4 | Chrome: motor completo carregado por `blob:` reproduz a referência | G3 (navegador) |
| T5 | Unitário do download com cache e `fetch` falsos: tamanho, SHA-256 errado, cancelamento, sem espaço, remoção | Integridade e falhas |
| T6 | e2e Chrome: baixa o `.wasm` real, desliga a rede, verifica uma partida, confere selos, divergência, cancelamento e que só há requisições do mesmo domínio | G2 e G4 |
| T7 | Falha simulada: `.wasm` inválido/sem memória → mensagem clara e análise padrão intacta | Robustez |
| T8 | Medição `bench`: tabela do verificador, controle de mesmo custo, treino x validação; teste que lê o snapshot esperado e confere G5 | G5 |
| T9 | Regressão: toda a suíte anterior, `bench:live` 295/295, `bench:browser` 12/12, lint, build e e2e anteriores | G1 |

## 7. Etapas internas, dificuldade e risco

| Passo | Entrega | Dificuldade | Risco principal |
| --- | --- | --- | --- |
| 3.0 | Referência completo d24 + protocolo e divisão treino/validação | Baixa a média | Posições longas (cauda de minutos); lotes retomáveis |
| 3.1 | Escolha de Dv e da política **só no treino**, registrada antes de abrir a validação | Baixa | Amostra pequena (3 partidas de mestres) |
| 3.2 | Núcleo: modelo de dados, seleção, pipeline do verificador, fábrica do motor completo | Média | Compatibilidade com análises salvas; memória |
| 3.3 | Download, cache, SHA-256, remoção, quota | **Alta** | 99 MB em celular; cota do navegador; memória ao instanciar o `.wasm`; hospedagem |
| 3.4 | Interface (botão, progresso, alternância, selos, textos) | Média | Clareza dos textos sem sugerir garantia |
| 3.5 | Medição final na validação, e2e offline e relatório | Média | G5 pode falhar; será relatado como está |

## 8. Riscos e o que esta etapa NÃO prova
- **Celular real não é testado aqui:** tempo, memória ao carregar 99 MB e comportamento no WebView do Android ficam para a
  etapa 8 (requisito já registrado). Pode ser que alguns aparelhos não consigam carregar o verificador; o app deve avisar e
  seguir com a análise padrão.
- **Hospedagem do arquivo grande** (GitHub Actions + Pages) não é verificável neste ambiente.
- **Mesmo motor na referência e no verificador:** a melhoria mede aproximação ao cálculo mais profundo, não correção absoluta.
- **Cinco partidas de mestres:** os percentuais valem para esse conjunto; partidas do usuário reduzem esse limite.
- **Erros graves "estáveis" que a seleção não olha** continuam possíveis; a política P2 ou "todos" os cobrem a custo maior.

## 9. Decisões que preciso do usuário antes de codificar
1. **Aprovar ou ajustar os critérios G1–G5** (principalmente os limiares de G5: +15 p.p., redução ≥ 40%).
2. **Hospedagem:** aceita publicar o site por um workflow do GitHub Actions (necessário para o arquivo de 99 MB, já que o
   envio pelo navegador do GitHub tem limite de 25 MB)? Isso exige ativar "GitHub Actions" como fonte do Pages no repositório.
3. **Política de seleção padrão:** P1 como pedido (provisórios + erros graves), mantendo P2 como alternativa a medir só no treino?
4. **Referência completo d24:** aceita que eu rode a coleta de 30 a 60 minutos neste ambiente (sem mudar o app) como passo 3.0?
