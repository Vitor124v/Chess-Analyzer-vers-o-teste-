# Etapa 4.2-B — camada de identificação de abertura (sem ligação ao app)

Status: implementada conforme o planejamento v9 aprovado; aguarda auditoria independente. **Não** inclui 4.2-C (ligação ao app/UI) nem 4.2-D.

## O que existe (9 arquivos novos, 0 modificados)
- `src/core/openings/types.ts`, `positionKey.ts`, `book.ts`, `identifyOpening.ts`, `index.ts`
- `tests/openings-4.2b.test.ts` (53 testes)
- `docs/etapa-4.2b.md`, `docs/etapa-4.2b-hashes.txt`, `docs/etapa-4.2b-integridade.txt`

A camada lê a base congelada da 4.2-A (Lichess chess-openings, commit `48a8c0e733facfdc9a3723fe882e51ec28014074`, CC0; 3.865 entradas; SHA-256 dos bytes `3a46c92f12df5bc343d0f85c8dcc470b40f01be49f86098efbf3b7c9ef66cf06`) e, dada uma análise existente, informa a abertura **mais profunda catalogada na base**. Não usa motor, rede, relógio nem aleatoriedade; não emite juízo sobre a qualidade do jogo. O app não importa esta camada.

## API pública (`index.ts`)
`identifyOpening(analysis, base?)`, `openingMatches(analysis, opening, base?)`, `loadBook`, `getBook`, `noBook`, `isNoBook`, `checkFen`, `checkKey`, `positionKeyOfFen`, `assertPlainData`, constantes e tipos. `firstFailedRule` (em `identifyOpening.ts`) é export **de diagnóstico**, não reexportado: serve aos testes para provar qual regra R1–R7 rejeitou cada caso.

Resultado `GameOpening`: `{schemaVersion:1, status: identified | not-catalogued | unavailable, name?, eco?, matchPly?, reason?, book:{commit,sha256}, analysisIdentity}`. Invariantes: I1 `isNoBook(book)` ⇔ reason `book-invalid`; I2 `analysisIdentity === 'unidentifiable'` ⇔ reason ∈ {book-invalid, invalid-analysis, internal-error}. `BookRef` é sempre comparado por valor; cada resultado tem objeto `book` próprio.

## Garantias (declaradas exatamente como na seção 2.4)
- **A1** dados comuns válidos: aceitos. **A2** objetos comuns de forma recusada (instâncias de classe, Map, Date, typed arrays, protótipo personalizado, propriedades próprias não enumeráveis, propriedades nomeadas em arrays): recusados de forma determinística (`P2`).
- **A (geral)**: não lança, não executa código do chamador (leitura só por descritor), termina dentro dos limites (profundidade 64, 1.000.000 nós, 5.000.000 caracteres, texto 10.000, 10.000 posições, FEN 128), forma de resultado sempre válida.
- **B** Proxy/exóticos: melhor esforço; exceção lançada por armadilha é capturada; Proxy **revogado** é sempre recusado nas operações de inspeção usadas (`Array.isArray`, `getPrototypeOf`, `ownKeys`, `getOwnPropertyDescriptor` lançam TypeError sem executar armadilhas); `typeof` não é coberto. Sem promessa de ausência de efeitos colaterais, terminação ou determinismo.
- **C** nativos adulterados, esgotamento do motor, outros realms: fora do contrato. (Teste de injeção de falha em `String.prototype.split` mostra a rede de segurança ⇒ `internal-error`, mas isso é demonstração, não garantia da classe C.)

## Achado medido: `not-catalogued`
Com a base Lichess, **os 20 primeiros lances da posição inicial estão todos catalogados**; logo toda partida padrão com ≥ 1 lance resulta `identified`. `not-catalogued` só ocorre com análise de 0 lances ou com uma base válida menor (coberto em T9). Documentado para evitar interpretar a ausência de `not-catalogued` como defeito.

## Limitações conhecidas
- **RB1** (transposição): a camada usa a posição, não a ordem de lances; `1.d4 Nf6 2.c4 e6` → A50 (ply 3) e `1.c4 e6 2.d4 Nf6` → A13 (ply 2): são caminhos diferentes ao mesmo conjunto de lances, com a posição final resolvendo no catálogo conforme cada caminho. O nome é "catalogado na base", não "a abertura correta".
- A posição 0 nunca é consultada; correspondência exata (sem prefixo/similaridade).
- O SHA-256 em tempo de execução vem do meta; a verificação dos bytes é feita por `bench/etapa4-openings/tools/build.ts --check` (não em runtime).
- Desempenho: apenas informativo, sem critério de aprovação.

## Gate G-D7 (decisão D7 = alternativa A)
Cumprido, 6/6 requisitos comprovados (inspeção estática por AST, rastreio dinâmico com strace + rastreio JS do `fs` em 5 cenários, SHA-256 de `dataset.ts` igual ao anexo congelado). `isHoldoutSealed()` só faz `existsSync` do registro de abertura; `loadTrain()` só lê o treino; a importação não toca o holdout. Os testes importam apenas esses dois nomes de `dataset.ts` (verificado em T14/C20). Relatório e evidências: `G-D7-relatorio.md` e `gate-evidencias.tgz` (entregues fora do projeto).

## Holdout
Não aberto, não lido, não usado. Verificado nos testes (T20): lacrado no início e no fim, registro de abertura inexistente, `crosscheck.json` com `holdoutUsed: false`, entradas só do treino (hash do arquivo de treino conferido) e de `bench/games`. Nenhum arquivo novo contém os literais proibidos.

## Decisões D1–D7 (resumo)
D1 chave = 4 primeiros campos do FEN; D2 `matchPly` = índice em `analysis.positions`; D3 `openingMatches` com R1–R7 inclusive recálculo (R7); D4 resultados transitórios nunca reutilizáveis (R3); D5 `BookRef` por valor; D6 limites de entrada; D7 alternativa A (importar só `isHoldoutSealed`/`loadTrain` nos testes), condicionada ao gate.

## Correção pós-auditoria: identidade × dados aceitos (T22)
A auditoria apontou que `assertPlainData` aceitava propriedades próprias não enumeráveis e propriedades nomeadas de arrays, invisíveis a `canonicalEncode` (que usa `Object.keys` e só índices de array). Confirmado e reproduzido: duas análises com aberturas diferentes (`1.e4 e5 2.Nf3` e `1.d4 d5 2.c4`), com `fen` não enumerável, recebiam a mesma `analysisIdentity`. `openingMatches` não reaproveitava resultado errado (R7 recalcula), mas a identidade não cobria tudo o que a camada aceitava.
Correção, somente em `positionKey.ts`: `assertPlainData` recusa com `P2` (classe A2) propriedade própria não enumerável e propriedade própria de array que não seja índice canônico (`length` preservado). O arquivo de identidade da camada de rótulos (congelado) não foi tocado. Resíduo aceito e documentado: propriedade enumerável com valor `undefined` é ignorada pela identidade, mas a camada nunca a lê. T22 (7 testes) cobre os 4 casos, os válidos que continuam aceitos, a coerência entre o aceito e o visível à identidade, `openingMatches`/`loadBook`.

## Testes (53 novos; suíte completa 345/345 em 23 arquivos)
T1–T16 (formato, TSV, 85 partidas reais = 6.658 posições contra oráculo independente, 5 análises gravadas, mutações de `loadBook`, `openingMatches`, pureza, isolamento estático, idioma, UTF-8); T17 contrato de `BookRef` (a–k, f1–f7); T18 contadores do FEN; T19 chaves (≥ 40 mutações + 3.865 chaves e 6.658 posições reais aceitas); T20 holdout; T21 entradas hostis (≥ 30 casos de classe A, fuzz determinístico de 2.500 mutações, classe B1/B2/B3, injeção de falha); T22 regressão da identidade (casos 1–4, válidos, coerência, openingMatches/loadBook).

Verificações adicionais executadas na cópia isolada (Node v22.23.4, `npm ci` independente): `tsc -b`, `npm run lint`, `build.ts --check` e `manifest.ts --check` (4.2 e 4.0), `split.ts --check`, `build:site`, `test:site`.
