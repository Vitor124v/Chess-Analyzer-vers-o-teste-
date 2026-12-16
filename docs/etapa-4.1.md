# Etapa 4.1 — Esquema e camada `src/core/labels/` (vazia, aditiva, versionada)

Data: 2026-11-20. Autorização do usuário: **somente a 4.1**. Nenhuma subetapa 4.2+ foi iniciada. **Nenhum motor foi executado** (os testes usam análises reais já gravadas, por reprodução). Holdout intocado.

## O que foi criado (estado atual: revisão 3; 6 arquivos de código novos + 2 documentos; nenhum arquivo existente alterado)
| Arquivo | Função |
|---|---|
| `src/core/labels/types.ts` | `LABELS_SCHEMA_VERSION = 2`; origens `proven / calculated / heuristic / table`; `MoveLabel`, `LabelDetector`, `GameLabels` |
| `src/core/labels/registry.ts` | `createRegistry` (valida id `kebab-case`, unicidade, versão, origem); `DEFAULT_DETECTORS` **vazio e congelado** |
| `src/core/labels/identity.ts` | `canonicalEncode` (codificação canônica com tipos inequívocos) e `fullAnalysisIdentity` (SHA-256 do objeto inteiro) |
| `src/core/labels/computeLabels.ts` | `computeLabels(analysis, detectors?)` pura; valida a saída de cada detector (id/origem iguais aos declarados, `ply` inteiro dentro da partida, sem duplicata); ordena por (ply, id); `labelsMatch` confere a identidade COMPLETA da análise |
| `src/core/labels/index.ts` | exportações |
| `tests/labels-4.1.test.ts` | **35 testes** (10 da entrega original + 23 das revisões 1 e 2 + 2 da revisão 3) |
| `docs/etapa-4.1.md`, `docs/etapa-4.1-hashes.txt` | este documento e a comparação de hashes |

Histórico: entrega original (schema v1, `standardIdentity`, 5 arquivos de código, 10 testes) → rev. 1 (identidade completa, schema v2) → rev. 2 (codificação sem colisões de não finitos) → rev. 3 (arrays esparsos). Os números das seções antigas foram atualizados para o estado atual.

## Decisões de projeto (e o que NÃO foi feito)
- Os rótulos ficam num registro **separado** (`GameLabels`), **não** em um campo novo de `GameAnalysis`: assim `src/core/analysis` (congelado) não muda. O plano falava em "campo opcional"; a escolha mais conservadora foi o registro separado, ligado pela identidade da análise.
- A camada **não está ligada** ao app, à análise padrão, ao verificador nem à interface; o bundle do site não muda (teste: nenhum arquivo fora da camada a importa).
- Registro oficial vazio: com ele `computeLabels` devolve `labels: []`. Nenhum rótulo real existe; cada detector (4.2 em diante) exige autorização própria.
- Limites 2/5/10/20, P2/Dv22, precisão média, motor, MultiPV: intactos.
- Dependências da camada: só tipos de `analysis/types.ts` e `sha256Hex` de `verification/hash.ts` (SHA-256 puro, leitura).

## Revisão 1 (auditoria): identidade completa da análise
**Problema encontrado pela auditoria:** `labelsMatch` usava `standardIdentity()`, que não cobre `moves[].sacrifice`, `accuracy`, `bestMoveUci`/`bestMoveSan`, `positions[].pv`, `summary` etc.; rótulos antigos seriam aceitos sobre uma análise modificada. **Confirmado** (teste novo mostra que `standardIdentity` ignora `sacrifice`).
**Correção:** novo arquivo `src/core/labels/identity.ts` com `canonicalEncode` e `fullAnalysisIdentity` = SHA-256 da codificação canônica (chaves ordenadas) do objeto **inteiro** (posições, lances, resumo, proveniência, verificação). `standardIdentity()` e todos os arquivos congelados ficam intactos. `LABELS_SCHEMA_VERSION` passou de 1 para 2 (semântica da identidade mudou; objetos v1 são recusados). Consequência aceita: anexar uma verificação depois invalida rótulos antigos (comportamento conservador; basta recalcular).
**Achado durante a correção:** as análises reais contêm `score.value = -0` (vindo do motor) e o JSON perde o sinal; para a identidade não mudar na exportação/importação, `-0` é codificado como `0` (nenhum detector pode depender do sinal do zero). Documentado e testado.
**Testes da rev. 1 (21):** 16 alterações individuais (sacrifice, accuracy, bestMoveUci, bestMoveSan, moverWinPctBefore, pv alterado, pv encurtado, score, nodes, drawClaim, summary.accuracy, summary.counts, engine, depth, provenance, verification); prova geral: alterar **cada folha** das 5 análises reais (milhares) muda a codificação (e o hash em amostra); acréscimo/remoção de campo e de elemento; independência da ordem das chaves; cópia profunda e ida-e-volta JSON estáveis; `standardIdentity` segue intacta.

## Revisão 2 (auditoria): codificação sem colisões
**Problema encontrado:** `canonicalEncode` representava `NaN`, `Infinity` e `-Infinity` pelas strings `"#NaN"`, `"#Inf"`, `"#-Inf"`; `{value: NaN}` e `{value: "#NaN"}` davam a mesma codificação (colisão com strings legítimas). **Confirmado e corrigido.**
**Correção:** gramática com tipos inequívocos: toda string é codificada **entre aspas** (começa sempre por `"`); `NaN`, `Infinity` e `-Infinity` são as palavras **sem aspas** (não são literais JSON válidos e não começam por `"`), portanto nenhuma string, qualquer que seja o texto, coincide com elas; o prefixo do hash passou a `labels-identity-v2`. Nada depende de textos especiais que possam ser valores reais.
**Zero negativo:** continua codificado como `0` (decisão consciente, mantém compatibilidade com exportação/importação JSON, que perde o sinal; o motor produz `-0` em dados reais). Testado.
**Testes novos da rev. 2 (3, substituindo 1 da rev. 1):** (1) NaN/Infinity/-Infinity × `"#NaN"`, `"#Inf"`, `"#-Inf"`, `"NaN"`, `"Infinity"`, `"-Infinity"`, `null`, `1e999`, em objeto e em array, e distinção entre os três não finitos, `null` e números; toda string codificada começa e termina por aspas; (2) `-0` = `0`, inclusive após ida e volta por JSON; (3) ordem das chaves, `undefined`/ausente, `null` ≠ ausente, aninhamento, arrays, strings e chaves com sintaxe que não "vazam", tipos recusados (função, bigint, símbolo).
`standardIdentity()` e todos os arquivos congelados seguem intactos; registro oficial vazio; nenhum motor foi executado.

## Revisão 3 (auditoria): arrays esparsos
**Problema encontrado:** `canonicalEncode` percorria arrays com `v.map(...)`, que **pula posições vazias**; `canonicalEncode(Array(1))` dava `"[]"`, igual a `canonicalEncode([])`. **Confirmado e corrigido.**
**Correção:** laço explícito por **todos** os índices `0..length-1`; posição vazia e `undefined` valem `null` (como o `JSON.stringify`, então a identidade sobrevive à ida e volta por JSON). Nada mais mudou na gramática, e o prefixo do hash continua `labels-identity-v2`: arrays densos têm exatamente a mesma codificação de antes.
**Identidades preservadas (conferido):** as identidades completas das 5 análises reais, calculadas com o código da revisão 2 antes da correção e com o da revisão 3 depois, são **idênticas**; os valores ficaram fixados em teste (`byrne_fischer f1ddf4e4…`, `evergreen e985cf6b…`, `imortal 8549b5c5…`, `kasparov_topalov f866470f…`, `opera 490cae9d…`).
**Testes novos (2):** (1) arrays esparsos: `Array(1)` ≠ `[]`; `Array(2)`; vazia entre elementos (`[1,<vazio>,3]` ≠ `[1,3]` e ≠ `[1,2,3]`); vazias no fim e no início; `undefined` ≡ vazia ≡ `null` (e ≠ `0`, `''`, `false`); estruturas aninhadas com arrays esparsos e ida e volta por JSON; (2) identidades fixadas das 5 análises reais e forma inalterada de arrays densos.
Escopo: só `identity.ts` (uma função), o teste e este documento; `standardIdentity()` e os arquivos congelados intactos; registro oficial vazio; nenhum motor, nenhum holdout, nada da 4.2.

## Critérios de aprovação da 4.1 (definidos antes de rodar) e resultado
| # | Critério | Resultado |
|---|---|---|
| B1 | Nenhum arquivo existente alterado; só arquivos novos (6 de código/teste + 2 documentos) | comparação SHA-256 com o estado pré-4.1: 0 alterados; acrescentados: 5 arquivos de código + `identity.ts` + 2 documentos (`docs/etapa-4.1-hashes.txt`) |
| B2 | Registro oficial vazio e congelado; `computeLabels` oficial → `labels: []` nas 5 análises reais | teste passa |
| B3 | Função pura, determinística, serializável; não altera a análise (congelada profundamente) | teste passa |
| B4 | Registro e saída de detectores validados (ids, duplicatas, origem, `ply`) | teste passa |
| B5 | `labelsMatch` recusa rótulos de outra análise, de outro esquema **e de qualquer análise com qualquer campo alterado** (rev. 1) | testes passam |
| B6 | Isolamento: imports permitidos só `./`, `analysis/types`, `verification/hash`; sem rede/relógio/aleatório/DOM; nada fora da camada a importa | teste passa |
| B7 | Suíte completa, `tsc -b`, `oxlint`, `build:site`, `test:site`, checagens da 4.0 sem regressão | 273/273 testes; todos os comandos com código 0 (`resultados-4.1-rev3.txt`) |
| B8 | Codificação da identidade sem colisões entre `NaN`/`±Infinity` e strings; `-0` ≡ `0` (compatível com JSON) (rev. 2) | testes passam |
| B9 | Arrays esparsos: posição vazia ≠ ausência de elemento; vazia ≡ `undefined` ≡ `null`; identidades de arrays densos e das 5 análises reais inalteradas (rev. 3) | testes passam |

Limitação honesta: esta etapa entrega só a estrutura; não prova qualidade de nenhum rótulo. Não rodei os scripts de Chrome real (e2e) porque nenhum código do app mudou.
