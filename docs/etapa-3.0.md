# Etapa 3.0 — Referência independente (Stockfish completo, d24) e linha de base do critério G5

Data: 2026-11-13. Backup anterior: `chess-analyzer-backup-2026-11-13-pre-etapa3.0.tgz` (com `manifest-etapa3.0.sha256`).
Esta etapa **não altera o app** (o site gerado continua com os mesmos 13 arquivos): só acrescenta ferramentas de medição,
dados de referência e testes. Critérios G1–G5 aprovados em 2026-11-13 e **não alterados**.

## O que foi feito
1. `bench/collect.ts --engine full` (e `bench/lib/engineRun.ts`): coleta o Stockfish **completo** até a profundidade 24, uma
   busca por posição em processo novo ("a frio", 32 MB, thread única), guardando todas as iterações; registra tempo e pico
   de memória por posição em arquivo separado (`reference/d24-full.timings.json`), fora do hash da referência.
2. Dados: `bench/reference/d24-full.jsonl` + `manifest-full.json` (hash do arquivo e do `.js`/`.wasm` do motor).
   A referência do lite e seu manifest **não foram tocados** (conferido por hash).
3. `bench/baseline-full.ts`, `npm run bench:full`, snapshot `bench/expected/baseline-full-ref.json`.
4. Testes novos (5): integridade da referência completa, mesmas posições do lite, e **reprodutibilidade do motor completo**
   (busca nova até d12 igual à referência em valor, nós e variante, em 5 posições).

## Critérios desta etapa e resultado
| # | Critério | Resultado |
| --- | --- | --- |
| 1 | Referência completa: 289 posições (4 terminais sem busca), todas até d24, nenhuma interrompida | **Passa** (285 buscas, 0 incompletas) |
| 2 | Hash do arquivo e do motor conferem com o manifest; mesmas posições da referência lite | **Passa** |
| 3 | Motor completo reproduzível (valor, nós, variante) | **Passa** |
| 4 | Testes e linhas de base anteriores intactos | **Passa** (63 testes = 58 anteriores + 5; baseline das etapas 0–2 idêntica; lint, build e site com os mesmos 13 arquivos) |
| 5 | Desempenho e memória registrados | **Feito** (abaixo) |

## Desempenho e memória do Stockfish completo (registro para o Android)
Medido neste servidor (2 vCPU; **2 buscas ao mesmo tempo**, então os tempos já incluem alguma disputa), Node, d24:
- 285 buscas em **24,6 min** de relógio (soma das buscas: 49,4 min).
- Tempo por posição: mediana **8,3 s**, p95 23,5 s, máximo 122,6 s. Velocidade média ~286 mil nós/s por processo.
- **Memória (pico do processo Node que roda o motor): 476 a 525 MiB, mediana 516 MiB.** Para comparar, na mesma máquina e
  com a mesma posição: lite 150 MiB e completo 487 MiB; um Node vazio ocupa ~62 MiB. Ou seja, o motor completo custa
  cerca de **0,4 GiB a mais** que o lite (arquivo de 99,2 MB + memória do motor + memória de 32 MB do hash).
- **Isto é Node em x86, não celular.** Em Android o WebView carrega o `.wasm` de outro modo e o consumo pode diferir muito;
  não dá para prever a partir daqui. Fica registrado como **risco principal da etapa 3.3** e como teste obrigatório na etapa 8.

## Linha de base: análise padrão x completo d24 (antes de existir o verificador)
Referência: Stockfish 19 completo d24 (cálculo, não verdade absoluta). 5 partidas de mestres, 294 lances.

| Análise padrão | Melhor lance igual | Classe diferente | Trocas erro↔não-erro |
| --- | --- | --- | --- |
| lite d12 | 66% | 37% | 11 |
| **lite d16 (padrão do app)** | **75%** | **28%** | **6** |
| lite d20 | 81% | 23% | 3 |
| lite d22 | 81% | 23% | 5 |
| **lite d24 (a referência anterior)** | 83% | 19% | 5 |

Classe estável x completo d24, no d16: estáveis 199 (acerto 83%), provisórias 91 (acerto 47%); trocas erro↔não-erro
fora das estáveis: 4 de 6. Tabela completa por conjunto: `npm run bench:full`.

## O que estes números significam para a etapa 3 (sem alterar nenhum critério)
1. **Existe um piso de discordância entre referências.** Até o lite d24 discorda do completo d24 em 17% dos melhores lances
   e 19% das classes. Um verificador não pode ser esperado a concordar com o completo d24 além do que dois motores
   fortes concordam entre si; isto limita o ganho possível e é uma razão a mais para dizer "mais próximo do cálculo mais
   profundo", nunca "correto".
2. **Pontos de partida concretos do G5** (padrão lite d16 contra o completo d24):
   - G5.2: concordância das classes provisórias = **47%** (43 de 91) em todas as partidas, **53%** (29 de 55) na validação;
     a meta de +15 p.p. exige ≥ 62% e ≥ 68%, respectivamente.
   - G5.3: trocas erro↔não-erro = **6**; a meta (≤ 60%) exige ≤ 3 restantes, contando as introduzidas.
3. **Aviso de fragilidade estatística:** os 6 casos estão **todos nas 3 partidas de treino**; a validação tem **0**.
   Logo, na validação o G5.3 só pode ser cumprido "sem introduzir nenhuma troca nova", o que é uma evidência fraca. Não
   alterei o critério; registro a limitação e a segunda validação com **partidas do usuário** passa a ser importante.
4. A classe-estável é um pouco menos acertiva contra o completo (83%) do que contra o lite (85%), como esperado para uma
   referência de outra rede.

## Limites
- Referência e verificador são do mesmo motor (completo): a concordância é favorecida; por isso a checagem contra o lite d24
  continua nas tabelas.
- 5 partidas de mestres; 6 trocas erro↔não-erro no total.
- Tempo e memória medidos em servidor x86, não em celular.

## Próximo passo: 3.1 (somente conjunto de treino)
Escolher a profundidade do verificador (Dv, entre d18 e d22) e comparar P1 x P2 **apenas nas partidas de treino**, com a regra
já declarada (a menor profundidade que cumpra o G5 no treino) e registrar a decisão antes de abrir a validação.
