# Hospedagem do verificador (GitHub Pages + Actions)

Problema: o Stockfish completo (`stockfish-19-single.wasm`) tem **99.169.054 bytes (94,6 MiB)**. O upload pela web do GitHub aceita até 25 MB por arquivo, então ele não pode ser enviado pelo celular. Solução: o arquivo **não vai para o repositório**; o GitHub Actions o monta a partir do pacote npm `stockfish` (já dependência do projeto) na hora de construir o site.

## Como funciona
- `npm run build` (usado pelo APK e pelo fluxo atual) **não mudou**: não inclui o verificador (o APK continua leve).
- `npm run build:site` = `build` + `scripts/copy-verifier.mjs`: copia `stockfish-19-single.{js,wasm}` para `dist/verifier/` **depois** de gerar o cache offline e cria `dist/verifier/manifest.json` com tamanho e SHA-256 **calculados dos arquivos reais**.
- O cache offline automático (service worker) continua com os mesmos 13 arquivos e **ignora** `/verifier/`. O verificador tem cache próprio, gerido pelo app (download único, conferência de tamanho e SHA-256).
- `scripts/check-site.mjs` confere o site gerado: verificador completo e íntegro, fora do cache automático, arquivo < 100 MiB, site < 900 MiB.

## Dois fluxos (`.github/workflows/`)
| Arquivo | Quando roda | O que faz | Altera o site no ar? |
|---|---|---|---|
| `site-check.yml` | a cada push e manualmente | `npm ci`, testes, `build:site`, `check-site`; no disparo manual guarda o site como artefato (3 dias) | **Não** |
| `pages.yml` | **só manualmente** | mesmo build + conferência, depois publica no Pages | Sim, **mas só se** Settings › Pages › Source = "GitHub Actions" |
| `android.yml` | inalterado | APK de depuração (`npm run build`, sem verificador) | Não |

## Procedimento seguro (nada muda na publicação atual até o passo 4)
1. Enviar estes arquivos ao repositório (a publicação atual por "Deploy from a branch" **continua intacta**: nenhum dos dois novos fluxos a toca).
2. Em Actions, rodar **"Conferir site (sem publicar)"** (manual) e confirmar sucesso. Baixar o artefato e abrir `verifier/manifest.json` se quiser conferir.
3. Só depois de aprovar o passo 2: Settings › Pages › Source = **GitHub Actions**.
4. Rodar **"Publicar no GitHub Pages"** (manual).
5. **Reverter, se algo der errado:** Settings › Pages › Source = "Deploy from a branch" (a publicação antiga volta).

## O que foi e o que NÃO foi testado
Testado aqui: sintaxe dos três YAML; **cada passo do fluxo reproduzido num checkout limpo** (cópia do projeto sem `node_modules`/`dist`, `npm ci` → 107 testes → `build:site` → `check-site`: 97 MB, verificador íntegro, 13 arquivos no cache offline); site servido por Chrome real com o service worker ativo (cache do SW com 13 arquivos, verificador servido corretamente e **fora** do cache do SW).
**Não testado (não há GitHub aqui):** a execução dos fluxos no GitHub, os nomes/versões das ações de Pages (`configure-pages@v5`, `upload-pages-artifact@v3`, `deploy-pages@v4`, conforme meu conhecimento), as permissões do repositório, o limite real de artefatos/armazenamento de Actions e o comportamento do Pages com um arquivo de 95 MiB. Por isso o `pages.yml` é manual e a publicação atual só muda no passo 3.
Licença: o motor é GPLv3 e é servido pelo próprio site, sob a mesma oferta de código-fonte do app.
