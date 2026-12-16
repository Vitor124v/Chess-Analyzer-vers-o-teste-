# Etapa 4.2-A — Fonte da base de aberturas

Dados **congelados** (somente leitura) em `sources/lichess-chess-openings/`. Nada aqui é baixado em tempo de execução.

| Item | Valor |
|---|---|
| Repositório | https://github.com/lichess-org/chess-openings |
| **Commit fixado (completo)** | `48a8c0e733facfdc9a3723fe882e51ec28014074` (2026-11-20T23:34:56+01:00, "Merge pull request #425 from YiheHuang/fix/null-move-crash-minimal"; `git describe`: `2026.10.28-8-g48a8c0e`) |
| Referências mutáveis (`master`, etc.) | **proibidas**: só este commit (outro exige apresentação e aprovação prévias) |
| Licença | **CC0 1.0 Universal** (`COPYING.txt`; README, seção Copyright: dados como coleção de fatos em domínio público; o trabalho de curadoria é dedicado pela CC0) |
| Codificação | UTF-8, sem BOM, quebras `\n` (conferido pelo build) |
| Linhas | 3.865 (a.tsv 823, b.tsv 781, c.tsv 1.250, d.tsv 644, e.tsv 367, sem os cabeçalhos) |
| Uso no produto | somente **código ECO** e **nome da abertura** (texto). Nenhum logotipo, imagem ou elemento visual de terceiros |

## SHA-256 dos 7 arquivos originais
```
3282e4c9155289a29224f9a85fba0decb46efa35c2fa5e39662d2ac48fb0f793  a.tsv
2744a3890879bd9dce79093147fe5b6c3a9d9d42a3388af698e67b6829be1c48  b.tsv
447bbd4b15d68067b150faf12bf66aa14b18582cf80d736aaa7c0081131806ef  c.tsv
1cf4057a8aece94f27bb3f278ad410ee2844831a642364eeceaafa091dbcceda  d.tsv
48c6f6645b031a5937c8386839debab0e2e48837251687ba1afb6369677f8546  e.tsv
bf7f1a1dc5de97559d34371a46f9d4f83fdcba461feb33d7703479f1740d1a38  README.md
a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499  COPYING.txt
```
Último commit que alterou cada arquivo (conferido no clone): `a.tsv 2e370fe`, `b.tsv b573596`, `c.tsv 6a6f231`, `d.tsv 872b1b1`, `e.tsv d970cf5`, `README.md 7ccb641`, `COPYING.txt 8409d18ca38e…`.

Estes 7 hashes são **independentes** do hash do arquivo gerado (`openings.json`), que está em `src/core/openings/data/openings.meta.json` e no `MANIFEST.sha256`.

## Ressalvas que permanecem (NÃO eliminadas)
1. **Proveniência original não comprovável.** O README chama a base de "aggregated data set" e não lista as fontes dos nomes e linhas. A dedicação CC0 é feita pelos mantenedores; não é possível provar que detinham todos os direitos sobre cada entrada. Risco residual **aceito pelo usuário** (decisão de 2026-11-22), sujeito a auditoria.
2. **Marca "ECO".** A Wikipedia afirma que "ECO code is a registered trademark of Chess Informant" (declaração de terceiros; fonte primária **não verificada**). Decisão do usuário: exibir somente o código ECO e o nome, sem logotipos ou elementos visuais. Não é aconselhamento jurídico.
3. **Deriva futura.** O upstream continua mudando (entre a tag `2026.10.28` e o commit fixado mudaram duas linhas). A atualização da base exige novo commit apresentado, aprovado e nova auditoria.

## Regenerar e conferir
```
node --experimental-strip-types bench/etapa4-openings/tools/build.ts           # grava openings.json e openings.meta.json
node --experimental-strip-types bench/etapa4-openings/tools/build.ts --check   # exige bytes idênticos
node --experimental-strip-types bench/etapa4-openings/tools/manifest.ts --check
node --experimental-strip-types bench/etapa4-openings/tools/keys-js.ts <tmp>/keys-js.json
python bench/etapa4-openings/tools/crosscheck.py <tmp>/keys-js.json bench/etapa4-openings/audit   # python-chess==1.11.2
```
