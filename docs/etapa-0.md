# Etapa 0 — Base de medição

Data: 2026-11-10. Backup anterior: `chess-analyzer-backup-2026-11-10-pre-etapa0.tgz` (com `manifest-etapa0.sha256`).

## Objetivo
Ter uma base que permita provar se uma mudança melhorou ou piorou a precisão, e registrar em cada análise como ela
foi obtida.

## O que foi feito
1. **Suíte de regressão (`bench/`)**: 5 partidas, referência d24 (289 posições), manifest com hashes do motor,
   leitor, reprodução pelo código real do app, CLI (`npm run bench`, `npm run bench:collect`).
2. **Registro de origem em cada análise** (`src/core`): `GameAnalysis.provenance` (motor declarado pelo UCI, memória,
   threads, política de memória, profundidade, versão das regras) e `PositionEval.nodes`. Campos opcionais: análises
   salvas antes continuam abrindo.
3. **Testes novos**: `tests/bench.test.ts` (10) + 1 em `engine.test.ts` + asserções em `game.test.ts`.
4. Scripts da auditoria arquivados em `bench/audit-2026-11/`.

Nada foi removido nem substituído. Arquivos do app alterados: `StockfishEngine.ts`, `engine/index.ts`,
`analysis/{analyzeGame,types,index}.ts` (só acréscimos), mais `package.json`, `tsconfig.json`, `tsconfig.bench.json`.
Comportamento da análise, classificação e interface: inalterados.

## Critérios de aprovação e resultado

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | Os 27 testes anteriores continuam passando, sem edição | Passam (38 ao todo, 11 novos) |
| 2 | Typecheck, lint, build e e2e no Chrome (incl. offline e celular 390 px) continuam passando | Passam |
| 3 | A referência é íntegra: hash do arquivo, hash do motor, 289 posições, 4 terminais, todas até d24 | Passa |
| 4 | O motor é reprodutível: nova busca a frio reproduz iteração por iteração (valor, **nós**, variante) | Passa em 12 posições até d12 e 6 até d16 |
| 5 | A linha de base reproduz os números da auditoria pelo código real do app | Passa (ver abaixo) |
| 6 | Os testes detectam regressão | Teste de mutação: alterar um limite de classificação (2→3) e adulterar 1 cp da referência foram ambos detectados; arquivos restaurados |
| 7 | Backup feito e arquivos alterados conferidos | Só os 9 arquivos esperados mudaram (conferido por hash) |

## Linha de base (motor Stockfish 19 lite, thread única, 5 partidas, referência d24)

| Prof. | Melhor lance = d24 | \|Δ chance\| média (p.p.) | Classe ≠ d24 | Erro↔não-erro |
| --- | --- | --- | --- | --- |
| 8 | 59% | 7,89 | 42% | 17 |
| 12 | 70% | 4,87 | 34% | 14 |
| 16 (padrão do app) | 80% | 3,13 | 25% | 9 |
| 20 | 89% | 2,05 | 16% | 4 |
| 22 | 93% | 1,02 | 12% | 2 |

Frio x quente (d16): melhor lance difere em 19% das posições; classe difere em 19% dos lances; 5 trocas erro↔não-erro.
Lite x completo (40 posições, referência completo d20): completo d16 = 90%, lite d20 = 80%, lite d16 = 70%.
Tabela completa (d8 a d22): `npm run bench`.

## Comparação com a auditoria
Todas as porcentagens, contagens de trocas erro↔não-erro, frio x quente e lite x completo **coincidem exatamente**.
Diferença: a coluna "|Δ chance| média" da auditoria estava truncada em 1 casa (ex.: 7,8; agora 7,89) — diferença de
no máximo 0,1 p.p. — e a única posição da referência que tinha parado em d23 por tempo foi refeita até d24 (356 s).
Os números de **tempo** da auditoria dependem da máquina e não fazem parte da regressão.

## Limites
- A referência é d24 do mesmo motor: mede estabilidade e convergência, não correção absoluta.
- 5 partidas de mestres (táticas fortes). Faltam partidas de nível parecido com o seu: aguardando seus PGNs.
- O d24 de uma posição pode divergir de buscas mais profundas; casos marcados como instáveis na etapa 2.
- Android continua sem compilação/teste em aparelho (etapa 8).
