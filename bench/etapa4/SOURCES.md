# Etapa 4.0 — Inventário de fontes, licenças e condições de uso

Data da pesquisa e da obtenção: 2026-11-19. Limite técnico desta sessão: o shell só alcança `raw.githubusercontent.com`, npm e PyPI;
o `WebFetch` não lê páginas de árvore do GitHub (`robots`), nem `database.lichess.org`, Hugging Face, Kaggle, Wikipedia, PGN Mentor etc.
Só entraram no conjunto arquivos baixados **byte a byte** pelo shell (nunca texto resumido por modelo), com hash registrado.
Não sou advogado: as observações sobre licença são o que as fontes declaram, não parecer jurídico.

## 1. Fonte USADA

### brianerdelyi/ChessPGN
- Endereço: <https://github.com/brianerdelyi/ChessPGN> (ramo `main`; arquivos baixados de `https://raw.githubusercontent.com/brianerdelyi/ChessPGN/main/…` em 2026-11-19; o commit exato não foi obtido porque a API do GitHub não está acessível — a identidade dos dados é garantida pelos SHA-256 abaixo).
- Licença declarada: **CC0 1.0 Universal** (arquivo `LICENSE` do repositório, que começa com "Creative Commons Legal Code — CC0 1.0 Universal"; o GitHub exibe "CC0-1.0 license". Não comparei o texto integral com o oficial). A declaração é do dono do repositório sobre o seu trabalho de transcrição.
- Declaração do autor no `README.md` (copiada para `sources/brianerdelyi-ChessPGN/README.md`): eventos como xadrez não podem ser protegidos por direito autoral; copiar os **lances** de uma partida de um livro para PGN não infringiria direito autoral, o que **não** vale para **comentários e análises**; "não sou advogado".
- O que usamos: **somente os lances** e as etiquetas factuais (evento, local, data, rodada, jogadores, resultado, ECO). **Comentários, análises e variantes das fontes são descartados** (o normalizador remove tudo que está entre `{}`/`()` e os NAGs); nenhum texto de comentário aparece nos arquivos normalizados (há teste para isso).
- Origem dos dados (segundo o README): partidas anotadas nos livros *My 60 Memorable Games* (Fischer, Simon & Schuster, 1969) e *The Life and Games of Mikhail Tal* (Tal, RHM, 1976).
- Arquivos e SHA-256 (conferidos pelo manifesto):

| Arquivo | Bytes | SHA-256 |
|---|---|---|
| `LICENSE` | 7048 | `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499` |
| `README.md` | 1193 | `8823eddcf3d1cb6966bc5505aaceb802238b210cf628d6031d45026d7a1e7e6f` |
| `My Memorable 60.pgn` | 37787 | `f5d45ea97810ff2f410ba012d5edb332e862f4253f644148536724e24cad04f8` |
| `Life and Games of Mikhail Tal.pgn` | 70334 | `0391208807f9765289cb94fec43da5e3883c2963c123bc32e69e22fd04f7c52b` |

- **Riscos e limitações desta fonte (não esconder):**
  1. É transcrição de livros por uma pessoa: podem existir **erros de transcrição que ainda são lances legais**; a validação por regras e por `PlyCount` não os detecta. Uma partida (Tal × Fischer, 1962.05.06) tinha texto ilegível e foi **excluída**, não consertada.
  2. A licença CC0 é declarada pelo dono do repositório; não verifiquei a origem de cada transcrição. A base jurídica é: lances de uma partida são fatos. Se isso for considerado insuficiente em algum país, o conjunto pode ser removido do projeto sem afetar o app (a pasta `bench/` não vai para o app, o site nem o APK).
  3. **Seleção, não amostra**: são partidas escolhidas pelos autores dos livros (as "memoráveis"), de **dois jogadores**, **1949–1967**, **sem Elo** nos dados. Não representam o xadrez em geral.
  4. As coleções se sobrepõem: 2 partidas Fischer × Tal aparecem nos dois livros; a repetida foi excluída por ter os mesmos lances.

## 2. Fontes examinadas e NÃO usadas (com o motivo)

| Fonte | Licença/condições observadas | Por que não entrou |
|---|---|---|
| TCEC-Chess/tcecgames | PGN: CC BY-SA 3.0 (compartilhamento pela mesma licença); scripts: Apache-2.0 | Partidas **entre motores**, não representam jogo humano; cláusula "share-alike". Possível estrato opcional futuro, só com sua decisão. |
| rozim/ChessData ("PGN Mirror") | **Sem licença** no repositório; README avisa "dups, dirty data, errors" | Sem licença e sem como enumerar os arquivos com as ferramentas disponíveis. |
| mainali123/Chess-Dataset | Sem licença; README diz que o PGN vem de pgnmentor.com; repositório arquivado | Sem licença; termos do PGN Mentor não verificados (site inacessível às ferramentas). |
| drmehmetismail/World-Chess-Championships | GPL-3.0 | Poucas partidas, já com anotação de motor (Stockfish 17/Lc0); não foi possível listar os arquivos. |
| angeluriot/Chess_games | Rótulo MIT | Os dados **não estão no repositório** (só scripts/recursos); origem declarada: Lichess Elite, Lumbra's Giga Base, PGN Mentor. |
| kian1395/some-pgn-files | Apache-2.0 | Livros de táticas (problemas), não partidas completas. |
| ValdemarOrn/Chess (partidas anotadas) | Sem licença; comentários de terceiros (smartchess.com) | Anotações protegidas e sem licença. Os 2 arquivos foram só inspecionados na pasta temporária e **não** entraram no projeto. |
| python-chess (`data/pgn`, PyPI) | GPL-3.0+ (pacote) | São arquivos de teste, com poucas partidas e origem não documentada. |
| Lichess Open Database / transmissões (broadcasts) | O site informa CC0 (não verificado nesta sessão) | **Inacessível às minhas ferramentas.** Caminho recomendado: você baixar um arquivo e me entregar (ver PROTOCOL.md, seção 9). |
| Hugging Face, Kaggle, Zenodo, Wikipedia | — | Inacessíveis às minhas ferramentas. |

## 3. Como ampliar de forma segura
Qualquer coleção nova entra assim: (1) licença e origem registradas aqui antes; (2) arquivo original guardado em `sources/` sem alteração, com SHA-256; (3) mesma normalização e auditoria; (4) classificada como treino ou holdout **pela mesma regra** (hash) ou por um adendo assinado por você — nunca por escolha minha depois de ver resultados.

## Defeito conhecido na fonte (registrado na revisão da auditoria)
`Life and Games of Mikhail Tal.pgn`, linha 1433: `vent "Curacao Candidates"]` — o início da etiqueta `[Event` de Tal × Fischer (1962-05-06) foi truncado, logo depois de Tal × Bruno Parma (1961-09-23). O arquivo original **não foi alterado** (SHA-256 acima inalterado). O leitor `splitGames()` encerra a partida ao ver o resultado e registra a linha em `malformedHeaderLines` da partida seguinte; o Event dessa partida fica ausente (não é inferido).
