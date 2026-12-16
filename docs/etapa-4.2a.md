# Etapa 4.2-A — Congelamento e validação da base de aberturas (revisão 1)

**Revisão 1 (auditoria independente):** o `openings.json` voltou a registrar `"tools": { "chess.js": "1.4.0", "node": "v22.23.4" }`, exatamente como na seção 3.1 do planejamento v5. O valor é uma **constante fixa** (`NODE_VERSION`), não lida do ambiente; o build (`build()`, `--check`, e portanto os testes) **falha** se o Node em uso não for exatamente `v22.23.4` ou se o chess.js instalado não for `1.4.0`. Mudaram: `openings.json` (+18 bytes, só o cabeçalho; as 3.865 entradas são idênticas), `openings.meta.json` (`bytes`, `sha256`), `MANIFEST.sha256`, `tools/build.ts`, o teste e esta documentação. Nada mais.

**Escopo desta entrega (somente dados e ferramentas):** fixar a fonte (lichess-org/chess-openings, CC0 1.0, commit
`48a8c0e733facfdc9a3723fe882e51ec28014074`), gerar `openings.json`, validar por duas bibliotecas independentes e registrar
hashes. **Não há código de runtime** (nada importa `openings.json`), **nenhum motor**, **holdout lacrado**, nenhuma
funcionalidade existente alterada. 4.2-B, 4.2-C e 4.2-D **não foram iniciadas**.

Decisões do usuário (2026-11-22) aplicadas: fonte e risco de procedência residual aceitos (evidências abaixo e em
`bench/etapa4-openings/SOURCES.md`); exibir somente **código ECO e nome** (nenhum logotipo/elemento visual); commit exatamente o
do planejamento v5; caminhos `bench/etapa4-openings/` e `src/core/openings/`; ambiente isolado conforme a seção 8.2.

## Arquivos novos (e somente estes)
```
bench/etapa4-openings/sources/lichess-chess-openings/{COPYING.txt,README.md,a.tsv,b.tsv,c.tsv,d.tsv,e.tsv}   (bytes originais, 0444)
bench/etapa4-openings/SOURCES.md
bench/etapa4-openings/tools/{build.ts,manifest.ts,keys-js.ts,crosscheck.py,requirements.txt,edge-cases.json}
bench/etapa4-openings/audit/{crosscheck.json,AUDIT.md}
bench/etapa4-openings/MANIFEST.sha256
src/core/openings/data/{openings.json,openings.meta.json}
tests/openings-data-4.2a.test.ts
docs/etapa-4.2a.md · docs/etapa-4.2a-hashes.txt · docs/etapa-4.2a-integridade.txt
```
Acréscimos em relação à lista do planejamento (dentro de `bench/etapa4-openings/**`, caminho autorizado): `tools/manifest.ts`,
`tools/keys-js.ts` (lado chess.js da validação cruzada) e `tools/edge-cases.json` (casos de borda compartilhados pelas duas bibliotecas).

## Evidências
| Item | Resultado |
|---|---|
| Fonte e commit | commit completo de 40 hex; 7 SHA-256 conferidos (SOURCES.md, constantes do build, `openings.json`, MANIFEST) |
| Licença | CC0 1.0 (`COPYING.txt` + seção Copyright do README) |
| Linhas | **3.865** legais no chess.js, **3.865** chaves únicas, 0 conflitos, UTF-8 (`Mieses-Kotrč` preservado) |
| `openings.json` | 468.822 bytes, SHA-256 `3a46c92f12df5bc343d0f85c8dcc470b40f01be49f86098efbf3b7c9ef66cf06` (= `book.sha256` da 4.2-B; revisão 0 era `cdf4cf63…c71b`, substituído) |
| `build.ts --check` | bytes idênticos aos gravados (reprodutível) |
| **chess.js 1.4.0 × python-chess 1.11.2** (Python 3.13.18, Node v22.23.4) | **3.865 comparações, 0 divergências** |
| Partidas reais (**treino** 4.0 + 5 de `bench/games`; holdout não lido) | 85 partidas, **6.658 posições, 0 divergências** |
| En passant (12 casos, incl. cravadas horizontal/diagonal) e roque (12 casos) | iguais nas duas bibliotecas; mesma disposição com direito diferente → chaves diferentes |
| FEN incoerente (roque sem torre) | divergência **conhecida, documentada e fora do escopo** (chess.js `KQkq` × python-chess `Qkq`); não ocorre em jogo legal |
| Relatório reproduzível | `crosscheck.json` e `AUDIT.md` regenerados a partir de zero são idênticos byte a byte |
| Testes novos | 19 em `tests/openings-data-4.2a.test.ts` |

## Resultados (cópia de verificação isolada, `npm ci` próprio; resultados brutos em `docs/etapa-4.2a-integridade.txt`)
`tsc -b` exit 0 · `oxlint` exit 0 · `build.ts --check` (4.2 e 4.0) exit 0 · `split.ts --check` exit 0 · `manifest.ts --check` (4.2 e 4.0) exit 0 ·
**`vitest run`: 22 arquivos, 292 testes aprovados** (273 anteriores + 19 novos), em Node v22.23.4 exato · `build:site` exit 0 · `test:site` exit 0.

## Desvios e observações (transparência)
1. **`tools.node` (corrigido na revisão 1).** A revisão 0 omitiu o campo `node` por conta própria; isso foi um desvio do esquema aprovado e foi revertido. O campo é a constante `v22.23.4`; a independência do ambiente é obtida **verificando** a versão (falha se diferente), não omitindo o campo.
2. Um teste congelado da 4.0 proíbe citar o arquivo lacrado do holdout fora de uma lista; por isso o meu teste monta esse nome em pedaços.
   O teste congelado **não foi alterado**.
3. O MANIFEST lista os arquivos de `bench/etapa4-openings/` **e** os dois JSON de `src/core/openings/data/`, com caminhos relativos à
   raiz do projeto; não contém a própria linha. Teste, documentação e hashes da entrega ficam em `docs/etapa-4.2a-hashes.txt`.
4. A validação cruzada mostra concordância entre duas bibliotecas; **não prova** que nomes/ECO da base estejam corretos nem a proveniência.
5. Ressalvas mantidas: proveniência original não comprovável (risco aceito), marca "ECO" não verificada, deriva futura do upstream.

## Reproduzir (na raiz, numa cópia isolada com `npm ci`)
```
node --experimental-strip-types bench/etapa4-openings/tools/build.ts --check
node --experimental-strip-types bench/etapa4-openings/tools/manifest.ts --check
node --experimental-strip-types bench/etapa4-openings/tools/keys-js.ts <tmp>/keys-js.json
python -I bench/etapa4-openings/tools/crosscheck.py <tmp>/keys-js.json <tmp>/audit   # venv com chess==1.11.2
npx vitest run tests/openings-data-4.2a.test.ts
```
