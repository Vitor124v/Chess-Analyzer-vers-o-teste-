# bench/ — base de medição de precisão

Esta pasta **não vai para o app** (nem para o site, nem para o APK). Ela serve para medir, com dados reais do
Stockfish, o quanto as análises do Chess Analyzer podem ser confiadas, e para impedir que uma mudança piore isso
sem que ninguém perceba.

## Comandos

| Comando | O que faz | Tempo |
| --- | --- | --- |
| `npm run bench` | Imprime as tabelas de precisão (profundidade, frio x quente, lite x completo) | ~3 s |
| `npm test` | Roda tudo, incluindo `tests/bench.test.ts` (integridade, linha de base, reprodutibilidade ao vivo) | ~20 s |
| `npm run bench:live` | O app real analisa as 5 partidas (d16) e cada posição é comparada com a referência | ~1,5 min |
| `npm run bench:browser` | O Stockfish no Chrome real reproduz a referência (precisa de `npm run build` antes) | ~10 s |
| `npm run bench:collect` | Busca no motor o que falta na referência (retomável). `--retry-incomplete`, `--limit N`, `--maxms N`, `--manifest` | minutos a horas |

## Conteúdo

- `games/*.pgn` — 5 partidas históricas (domínio público): Ópera (Morphy, 1858), Imortal (1851), Sempre-viva (1852),
  Byrne x Fischer (1956) e Kasparov x Topalov (1999). 294 lances, 289 posições distintas. **Partidas suas entram aqui.**
- `reference/d24-lite.jsonl` — busca real do Stockfish lite até a profundidade 24, uma posição por processo (memória
  vazia), com cada iteração (valor, nós, variante). É a **referência**: um cálculo mais profundo, não a verdade absoluta.
- `reference/manifest.json` — motor, versão, hash do `.js`/`.wasm` e do arquivo de referência.
- `reference/warm-d16.json`, `reference/lite-vs-full.json` — dados reais das comparações "frio x quente" (base da
  etapa 1) e "lite x completo" (base da etapa 3).
- `expected/baseline.json` — a linha de base: os números que o app produz hoje. Qualquer mudança nas regras tem de
  ser aprovada alterando este arquivo de propósito, com a justificativa no relatório da etapa.
- `lib/replay.ts` — entrega ao app, linha a linha, o que o motor real gravou, para que o **código real do app**
  (`analyzeGame`, `classifyMove`) rode sobre dados reais, instantaneamente e sem variação. Sem dado real, falha.
- `audit-2026-11/` — scripts originais da auditoria, só para histórico (caminhos absolutos; não são executados).

## O que cada prova significa

- **Provado:** o arquivo de referência é o descrito no manifest e foi gerado pelo motor instalado (hashes); uma nova
  busca a frio reproduz a referência iteração por iteração (valor, nós, variante).
- **Calculado:** as tabelas de concordância com a profundidade 24 são medidas do motor em 5 partidas de mestres;
  valem para esse conjunto e esse motor, e não para qualquer partida.
- **Limite conhecido:** a referência (d24) também é cálculo do motor. Onde o d24 ainda erra, a medição não vê.
