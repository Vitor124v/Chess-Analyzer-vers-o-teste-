# Etapa 3.1 — Escolha de Dv e da política (somente treino)

Data: 2026-11-13. Protocolo fixado antes (sha256 `98c9c7e3…8512e7`, verificado por teste). G1–G5 inalterados.
Dados: **apenas** as 3 partidas de treino (Ópera, Imortal, Sempre-viva): 125 lances, 118 posições pesquisáveis.
A validação (Byrne x Fischer, Kasparov x Topalov) **não foi aberta**; um bloqueio em código faz o script falhar se consultar posição exclusiva dela (testado).
O verificador **não foi implementado**: é simulado com dados reais gravados (iteração Dv da busca do completo == `go depth Dv`, thread única).
Reprodução: `node bench/train-selection.ts` (snapshot em `bench/expected/train-selection.json`, teste em `tests/train-selection.test.ts`).

## Tabela comparativa (treino; verdade = completo d24)
Padrão = lite d16. Controle = lite com o mesmo orçamento de nós do completo em Dv. "Trocas" = lances que mudam entre erro/capivarada e não-erro vs verdade, na partida toda (o padrão tem 6).

| Política | Dv | Lances verificados | Posições verificadas | Concordância de classe nos selecionados: padrão → verificada (controle) | Provisórios: padrão → verificada | Trocas finais (padrão 6): verificada (controle) [+introd./−corrig.] | Nós (verificador / controle) | Tempo estimado* | G5.1 | G5.2 | G5.3 | G5.4 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| P1 | 18 | 43/125 | 71/118 | 20 → 28 (21) | 14 → 23 de 36 (+25,0 pp) | 5 (4) [+2/−3] | 33,6 M / 25,4 M | ~126 s | ok | ok | **não** | ok |
| P2 | 18 | 50/125 | 80/118 | 23 → 32 (24) | 14 → 23 de 36 (+25,0 pp) | 4 (4) [+2/−4] | 38,5 M / 29,6 M | ~145 s | ok | ok | **não** | ok |
| P1 | 20 | 43/125 | 71/118 | 20 → 32 (21) | 14 → 27 de 36 (+36,1 pp) | 4 (5) [+1/−3] | 72,9 M / 56,8 M | ~269 s | ok | ok | **não** | ok |
| P2 | 20 | 50/125 | 80/118 | 23 → 37 (25) | 14 → 27 de 36 (+36,1 pp) | 2 (4) [+1/−5] | 82,9 M / 64,4 M | ~307 s | ok | ok | ok | ok |
| P1 | 22 | 43/125 | 71/118 | 20 → 33 (26) | 14 → 26 de 36 (+33,3 pp) | 3 (4) [+0/−3] | 150,6 M / 116,3 M | ~546 s | ok | ok | ok | ok |
| P2 | 22 | 50/125 | 80/118 | 23 → 40 (30) | 14 → 26 de 36 (+33,3 pp) | 1 (3) [+0/−5] | 169,7 M / 130,1 M | ~618 s | ok | ok | ok | ok |

\* Tempo medido do completo d24 de cada posição × fração de nós (Node x86, thread única, memória fria). **Não é tempo de celular.**
G5.3 exige ≤ 60% de 6 = ≤ 3 trocas (3,6 arredondado para baixo).

## Aplicação da regra fixada
1. P1: d18 falha G5.3 (5 trocas), d20 falha G5.3 (4), **d22 cumpre G5.1–G5.4** → Dv = **22** (menor profundidade que cumpre).
2. P2 em d22: 2 trocas finais a menos que a P1 (1 vs 3), cumpre G5, custa +12,7% em nós (limite: 25%) → P2 substitui a P1.

**Configuração resultante (aplicação mecânica da regra): P2 (P1 + imprecisões), Dv = 22.**
Calculada só com o treino. Será validada uma única vez, sem reajuste.

## O que estes números NÃO provam (leia antes de aprovar)
- **Amostra mínima:** 3 partidas de mestres, 125 lances, 6 trocas do padrão. A diferença entre "passa" e "falha" em G5.3 é de **1 lance** (d20/P1: 4 vs limite 3; ver abaixo). Nenhuma escolha de Dv aqui é estatisticamente sustentada.
- **Viés a favor do verificador:** a verdade é o completo d24 e a verificação é o mesmo motor em d22, ou seja, um **prefixo da mesma busca** da verdade. Quanto mais perto de 24, mais a concordância é garantida por construção. Isso favorece justamente o Dv=22 escolhido; a melhora real contra uma verdade independente é desconhecida.
- **Controle contra a verdade do completo:** o controle (lite) é de outro motor/rede e por isso concorda menos com o completo independentemente de profundidade; G5.4 é, portanto, um teste fácil para o verificador. Contra o lite d24 (informativo, favorece o controle) o quadro é o da tabela abaixo; ele não entra na regra.
- **Trocas introduzidas:** com Dv=18 e 20 o verificador também *cria* trocas erro↔não-erro (+2, +1); só em d22 deixam de ocorrer (+0) neste treino.
- **Custo:** ~618 s estimados para 80 posições = ~7,7 s por posição em Node x86; em celular será maior, e o consumo de memória do completo (~500 MiB no Node) ainda não foi medido em Android. Se a decisão pesar o custo, d20/P2 (~307 s, passa G5) é a alternativa que a regra fixada não escolheu porque a regra manda partir da P1.
- A concordância é de **classe** (cálculo do motor), não de "verdade do xadrez". O completo d24 também é um cálculo.

### Informativo: concordância de classe contra o **lite d24** (não entra na regra)
| Política | Dv | Selecionados | Padrão | Verificada | Controle |
|---|---|---|---|---|---|
| P1 | 18 | 43 | 24 | 23 | 24 |
| P2 | 18 | 50 | 26 | 28 | 26 |
| P1 | 20 | 43 | 24 | 25 | 26 |
| P2 | 20 | 50 | 26 | 31 | 32 |
| P1 | 22 | 43 | 24 | 23 | 31 |
| P2 | 22 | 50 | 26 | 28 | 37 |

Contra a verdade do lite o **controle concorda mais que a verificada** (P2/d22: controle 37, verificada 28, padrão 26, de 50). É esperado: o controle é o mesmo motor da verdade, e a verificada é o outro. Isto mostra que a vantagem medida em G5.4 depende de qual motor se toma como verdade — o que reforça que o ganho do verificador é "aproximar-se do completo d24", e não prova, por si, maior correção. Não foi usado para alterar a decisão (a regra foi fixada antes).

## Estado
Pendente de sua revisão: decisão acima (P2, Dv=22). Nada do verificador foi implementado, a validação não foi executada, a publicação do Pages e G1–G5 não foram tocados. Testes: 66 passando (63 anteriores + 3 novos). Backup pré-3.1 e manifesto preservados.
