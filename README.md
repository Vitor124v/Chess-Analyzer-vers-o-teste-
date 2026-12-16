# Chess Analyzer

Analisador de partidas de xadrez no estilo "Game Review": gratuito, sem cadastro, e a análise
roda **no seu dispositivo** (Stockfish 19 em WebAssembly, dentro de um Web Worker).
Navegador (desktop e celular) e Android (Capacitor) com a mesma base de código.
*Nome provisório.*

## Recursos
- PGN colado ou de arquivo `.pgn` (valida lances ilegais, aceita FEN inicial e comentários)
- Análise por posição com o Stockfish real: nada é estimado ou inventado
- Classificação: Brilhante, Melhor lance, Excelente, Bom, Imprecisão, Erro e Capivarada
- Precisão média por jogador (média simples da precisão dos lances), barra e gráfico de avaliação, seta do melhor lance, navegação por teclado (← → Home End)
- Histórico salvo localmente (IndexedDB); nenhuma partida sai do dispositivo

## Como a classificação funciona
Pontuação do motor → chance de vitória (fórmula publicada pelo Lichess; ver `docs/FORMULAS.md`) → perda de chance de vitória do lance (limites do projeto):

| Perda (pontos percentuais) | Classe |
| --- | --- |
| lance = 1º do motor | Melhor lance |
| ≤ 2 | Excelente |
| ≤ 5 | Bom |
| ≤ 10 | Imprecisão |
| ≤ 20 | Erro |
| > 20 | Capivarada |

**Brilhante**: sacrifício de material (≥ 3 pontos, segundo a variante do motor) com perda ≤ 2 e posição
de quem jogou ainda ≥ 50%. Lance igual ao do motor tem perda zero por definição (evita ruído entre
duas buscas independentes). Profundidades: Rápida 12, **Padrão 16**, Profunda 18. Buscas rasas
podem não enxergar combinações longas; use Profunda quando importar.

## Desenvolvimento
```bash
npm install          # instala e copia o Stockfish para public/
npm run dev          # servidor local
npm test             # 27 testes (inclui Stockfish real)
npm run build && npm run e2e   # teste no Chrome real (precisa de Chrome; CHROME_PATH opcional)
```
Estrutura: `src/core/pgn`, `src/core/engine` (Worker + UCI), `src/core/analysis`, `src/core/storage`, `src/ui`.

## Verificador opcional (em desenvolvimento)
O núcleo (`src/core/verification`, `src/core/verifier`) e a hospedagem (`npm run build:site`, `docs/hospedagem-pages.md`) existem; a interface ainda não.
`npm run test:verifier-browser` (Chrome real, baixa 95 MiB do servidor local) e `npm run test:site` (após `build:site`).

## Android
```bash
npm run android:sync   # build web + copia para o projeto Android
npm run android:open   # abre no Android Studio (Build > Build APK)
```
Ou use o fluxo `.github/workflows/android.yml`, que compila `app-debug.apk` no GitHub Actions.
Antes de publicar: trocar `appId`/`appName` em `capacitor.config.ts` e assinar o APK.

## Licença
**GPL v3 ou posterior** (veja `LICENSE`). O Stockfish e o chessground são GPLv3; por isso o app
inteiro é GPLv3 e o código-fonte deve ser oferecido a quem receber o app. Preencha `SOURCE_URL`
em `src/ui/About.tsx` com o endereço público do código antes de distribuir.
