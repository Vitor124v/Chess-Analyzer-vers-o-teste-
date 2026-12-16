# Etapa 4 — Classificação profissional: plano geral e Etapa 4.0 (protocolo e dados)

Data: 2026-11-19. Status: **Etapa 4.0 entregue para auditoria independente.** Nenhuma subetapa 4.1–4.8 foi iniciada. Nenhum motor foi executado sobre dados da Etapa 4.
Autorização do usuário (2026-11-19): direção geral aprovada; **autorização individual por subetapa**; por ora **somente a 4.0**.

## 1. Estado atual do sistema de classificação (resumo; detalhes no planejamento aprovado)
- Motor: Stockfish Lite, d16, MultiPV 1 → chance de vitória (fórmula publicada pelo Lichess) → perda do lance = queda na chance de vitória de quem jogou → classe por limites fixos **2/5/10/20** (Excelente/Bom/Imprecisão/Erro/Capivarada), "Melhor" = 1º lance do motor, "Brilhante" = heurística de sacrifício. Evidência: provado (mate) / calculado / heurístico; confiança: firme / provisória / desconhecida.
- Verificador (Stockfish completo, d22, política P2) é sistema separado, anexado sem tocar a análise padrão.
- Precisão média = média simples. **Limites 2/5/10/20, P2/Dv22 e a precisão média permanecem intactos** (decisão do usuário).
- Lacunas que a Etapa 4 pretende tratar, cada uma só com autorização própria: livro (teoria), "perdeu a chance", momentos críticos, lance único ("ótimo", exige MultiPV — **não autorizado**), Brilhante revisado, resumo por jogador/fases, interface.

## 2. Subetapas (cada uma exige autorização individual e auditoria antes da seguinte)
| Sub | Conteúdo | Situação |
|---|---|---|
| **4.0** | Protocolo e dados | **Entregue; aguarda auditoria e aprovação** |
| 4.1 | Esquema e camada `src/core/labels/` vazia, aditiva, versionada | não autorizada |
| 4.2 | Livro (tabela de aberturas offline; licença a verificar) | não autorizada |
| 4.3 | "Perdeu a chance" e momentos críticos (derivados, sem motor novo) | não autorizada |
| 4.4 | Lance único / "ótimo" (passada MultiPV opcional; exige autorização para o motor) | não autorizada |
| 4.5 | Brilhante revisado (heurístico, medido antes de mudar) | não autorizada |
| 4.6 | Resumo e fases (contagens, ACPL; precisão média atual intacta) | não autorizada |
| 4.7 | Interface (selos por origem, textos sem certeza, 360 px na página inteira, offline em Chrome real) | não autorizada |
| 4.8 | Regressão final, medição no holdout (uma única vez), relatório | não autorizada |
Regra geral: critérios numéricos de cada subetapa são gravados em adendo, com hash, **antes** de medir; resultados fora do critério são reportados como estão.

## 3. O que a Etapa 4.0 entrega
| Item pedido | Onde |
|---|---|
| Documento do plano | este arquivo |
| Protocolo de validação | `bench/etapa4/PROTOCOL.md` |
| Inventário de fontes e licenças | `bench/etapa4/SOURCES.md` |
| Estrutura dos novos dados | `bench/etapa4/README.md` e `PROTOCOL.md` seção 2 |
| Manifesto de hashes | `bench/etapa4/MANIFEST.sha256` (24 arquivos) |
| Relatório de auditoria dos dados | `bench/etapa4/audit/AUDIT.md` (+ `audit.json`, `power.json`) |
| Critérios de aprovação da 4.0 | seção 6 abaixo |
| Comparação de congelados | `docs/etapa-4.0-hashes.txt` |

## 4. Resumo dos números (detalhes em `audit/AUDIT.md`)
- **Fonte única utilizável com licença verificada**: `brianerdelyi/ChessPGN`, CC0 1.0 declarada: *My 60 Memorable Games* (Fischer, 60 partidas) e *The Life and Games of Mikhail Tal* (97 partidas lidas). Outras fontes foram examinadas e descartadas com motivo (SOURCES.md seção 2); o shell só alcança GitHub (raw), npm e PyPI.
- 161 partidas encontradas → **159 incluídas** (2 repetidas entre os livros). 12.895 meios-lances; 13.054 posições (11.352 distintas). (Corrigido na revisão da auditoria: o separador de partidas fundia Tal × Parma com Tal × Fischer 1962-05-06 por causa de uma linha de cabeçalho malformada na fonte; ver PROTOCOL.md §3.) Nenhuma repete as 5 partidas legadas.
- **Diversidade (limitada)**: 2 jogadores-eixo (Fischer, Tal), 99 adversários, **1949–1967**, **sem Elo**, 11% de empates, só 2 mates na posição final, mediana de 79 meios-lances.
- **Divisão proposta (regra por hash, sem escolha manual): 80 treino / 79 holdout** (6.279 e 6.616 meios-lances). 241 posições de abertura aparecem nos dois lados.
- **Tamanho e precisão**: com ~78 partidas, a concordância de ~75% tem incerteza de ±1,1 (ρ=0) a ±3,2 pontos (ρ=0,10). Rótulos raros (revisado com correlação dentro da partida): precisão de 80% com taxa de 1% por meio-lance teria ~±9,6 (independente) a ~±11,5 pontos (pior caso); regra dos três por partida ≈3,8%. **O holdout atual é procedimental, não uma validação cega independente.** O "75%" histórico das 5 partidas tem ±4,9 a ±12,6 pontos.
- **Custo de referências d24** (extrapolação de 285 posições medidas, 10,4 s/posição): treino ~16 h, holdout ~17 h de processo único; o holdout só é calculado na abertura.

## 5. Limitações que a validação desta etapa NÃO supera
1. Seleção de partidas "memoráveis" de livros, de dois jogadores, 1949–1967, sem Elo: **não prova qualidade profissional em geral**.
2. Transcrição de livros: erros legais de transcrição não são detectáveis.
3. Referência = cálculo do Stockfish (d24/d22), não verdade absoluta.
4. Rótulos como Brilhante não têm gabarito objetivo; haverá cobertura de conjunto positivo e revisão humana cega.
5. O lacre do holdout é **procedimental** (hash, trava no código, teste, registro); o lacre forte é você guardar o arquivo.
6. Nada foi medido em celular; a Etapa 8 continua pendente.

## 6. Critérios objetivos de aprovação da Etapa 4.0
| # | Critério | Como é verificado | Resultado |
|---|---|---|---|
| A1 | Nenhum arquivo existente foi alterado; mudanças só aditivas (`bench/etapa4/`, `tests/etapa4-data.test.ts`, `docs/etapa-4*`) | comparação SHA-256 com o ZIP da 3.5 (`docs/etapa-4.0-hashes.txt`) | ver relatório de hashes |
| A2 | `bench/` pré-existente, `src/`, workflows, Android, `public/sw.js`, `vite.config.ts` idênticos | idem | idem |
| A3 | Toda fonte usada tem origem, licença e condições documentadas; originais intactos com SHA-256 | `SOURCES.md` + teste de hashes | 12/12 testes de dados passam |
| A4 | 100% das partidas incluídas têm todos os lances legais; nenhum comentário/variante retido | teste de releitura pelo analisador do app | idem |
| A5 | Critérios de inclusão/exclusão pré-registrados e aplicados (nenhuma partida consertada) | `pool/excluded.json`, teste | idem |
| A6 | Tudo reproduzível: refazer a partir de `sources/` gera arquivos idênticos | `build/split/report/manifest --check` e teste | idem |
| A7 | Divisão pela regra pré-registrada; recomputação independente igual; disjunta e completa | teste | idem |
| A8 | Holdout lacrado com trava no código e teste; nenhum código o referencia fora da lista | teste | idem |
| A9 | Nenhum motor, rede ou relógio usado pelas ferramentas da 4.0 | teste estático + ausência de execução de motor | idem |
| A10 | Amostra apresentada (quantidade, diversidade, posições/lances, critérios, tamanho, limitações) **antes de ser fixada** | `PROTOCOL.md` e `AUDIT.md`; **a amostra só é fixada com sua aprovação** | entregue |
| A11 | Suíte existente (222 testes) passa sem alteração; nenhum teste enfraquecido | `npx vitest run` | ver relatório |
| A12 | `tsc -b` e `oxlint` sem erros | execução real | ver relatório |

## 7. Decisões que dependem do usuário (também em `PROTOCOL.md` seção 9)
1. Aprovar/ajustar a regra de divisão e o resultado 80/79 (antes de qualquer medição).
2. Lacre procedimental (como está) ou forte (você guarda `data/holdout.pgn`).
3. Ampliar a diversidade com PGNs seus ou com um arquivo da base aberta do Lichess (CC0 segundo o site, que não consigo acessar daqui); recomendado: ≥ 40 partidas posteriores a 2000, com Elo.
4. (Opcional, não recomendado como substituto) estrato de partidas de motores (TCEC, CC BY-SA 3.0).
5. Autorizar, quando quiser, a **próxima** subetapa individualmente. **Não avanço para a 4.1 sem sua autorização e sem auditoria independente.**
