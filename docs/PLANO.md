# Plano e requisitos registrados

Ordem de execução definida pelo usuário: etapas 0, 1, 2, 3, uma por vez, cada uma com testes, critérios e resultados
documentados; backup antes de alterar; não avançar sem a etapa anterior passar.

## Requisitos para etapas futuras

- **Etapa 8 (Android):** testar a **reprodutibilidade no Android WebView e em aparelhos reais**, incluindo diferenças
  de **desempenho** e de **resultados**. Reaproveitar `npm run bench:browser`/`bench:live` (comparação de valor, nós e
  variante com a referência) e registrar modelo do aparelho, versão do Android/WebView e arquitetura de CPU.
  Hoje a reprodutibilidade está provada só em Node e Chrome (x86).
- **Decisão pendente (fórmula de precisão da partida):** adotar a agregação do Lichess só com fonte verificável do
  tamanho da janela e dos pesos.
- **Comparar conversão cp → vitória% com WDL do motor** (ver `docs/FORMULAS.md`, seção 2).

## Exigências permanentes (registradas em 2026-11-13)
- Estabilidade/confiança nunca é apresentada como garantia de correção.
- Toda validação informa que usa 5 partidas de mestres (até chegarem partidas do usuário) e que o d24 não é a verdade absoluta.
- Critérios, testes, referências e linhas de base anteriores permanecem intactos; mudanças só somam.
- Resultados verificados nunca substituem silenciosamente os da análise padrão: o usuário distingue um do outro.
- O app continua gratuito, funcionando offline e sem conta.
