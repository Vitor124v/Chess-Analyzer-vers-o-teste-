# bench/etapa4/ — dados e protocolo da Etapa 4 (classificação profissional)

**Não vai para o app, o site nem o APK.** Exclusivamente aditivo: nada em `bench/` fora desta pasta foi alterado.

- `PROTOCOL.md` — protocolo de validação (critérios, divisão, tamanho da amostra, lacre do holdout, limitações).
- `SOURCES.md` — inventário de fontes e licenças (o que foi usado, o que foi examinado e descartado, por quê).
- `audit/AUDIT.md` — relatório de auditoria dos dados (gerado).
- `MANIFEST.sha256` — SHA-256 de todos os arquivos desta pasta.
- `data/holdout.pgn` — **LACRADO**: não usar em calibração. Ver PROTOCOL.md seção 8.

Comandos (reproduzem e conferem tudo; sem motor, sem rede):
```
node --experimental-strip-types bench/etapa4/tools/build.ts [--check]
node --experimental-strip-types bench/etapa4/tools/split.ts [--check]
node --experimental-strip-types bench/etapa4/tools/power.ts [--write]
node --experimental-strip-types bench/etapa4/tools/report.ts [--check]
node --experimental-strip-types bench/etapa4/tools/manifest.ts [--check]
```
Status da Etapa 4.0: **proposta entregue para auditoria; amostra ainda não fixada** até aprovação do usuário.
