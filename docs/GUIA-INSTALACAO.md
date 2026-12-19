# Chess Analyzer (beta para clubes): como instalar no Android

1. No celular, abra o link do APK que recebeu (ou o arquivo enviado) e baixe `chess-analyzer.apk`.
2. Toque no arquivo baixado. Se o Android avisar "bloqueado por segurança", toque em **Configurações** e ative **Permitir desta fonte** (para o navegador ou o gerenciador de arquivos que você usou).
3. Volte e toque em **Instalar**. Se aparecer "Play Protect", escolha **Instalar mesmo assim**: o app não vem da Play Store.
4. Abra o app, cole ou carregue o PGN da partida e toque em **Analisar partida**. Tudo roda no seu aparelho, sem internet e sem cadastro.

## Atualizar
Instale o APK novo por cima. Isso só mantém seus dados se o APK anterior também for assinado com a chave fixa do projeto (versões de teste antigas exigem desinstalar antes).

## O que esperar
A análise aparece em poucos segundos (profundidade 16). Depois o app continua em segundo plano e reanalisa em profundidade 22 os lances cuja classe ainda pode mudar; até lá eles ficam marcados com ~. Dá para ler a revisão enquanto isso e parar o refinamento quando quiser.
- É um cálculo do Stockfish, não verdade absoluta. O treinador explica por regras e avisa quando não consegue confirmar algo.
- Nomes de abertura e "Livro" ainda não passaram por auditoria independente.

## Problemas
Abra um relato em https://github.com/Vitor124v/Chess-Analyzer-vers-o-teste-/issues com o PGN e o modelo do celular.
