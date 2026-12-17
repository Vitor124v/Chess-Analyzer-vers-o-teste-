import { BUILD_ID } from './buildInfo.ts'

/** Preencha com o endereço público do código-fonte antes de distribuir o app (exigência da GPLv3). */
export const SOURCE_URL = 'https://github.com/Vitor124v/Chess-Analyzer-vers-o-teste-/tree/fonte-rev1'

export function About() {
  return (
    <section className="panel">
      <h2>Sobre</h2>
      <p className="muted small">Versão instalada: {BUILD_ID}</p>
      <p>
        <strong>Chess Analyzer</strong> analisa partidas de xadrez no seu próprio dispositivo,
        gratuitamente e sem cadastro. Nenhuma partida é enviada para servidores.
      </p>
      <h3>Como a análise funciona</h3>
      <p className="small">
        Cada posição é avaliada pelo Stockfish. A pontuação em centipeões é convertida em chance
        de vitória pela fórmula publicada pelo Lichess (mate vale 100% ou 0%), e cada lance é
        classificado pela perda dessa chance, com limites definidos por este projeto (não são os
        de nenhum site): Excelente até 2 pontos percentuais, Bom até 5, Imprecisão até 10, Erro
        até 20 e Capivarada acima disso. “Melhor lance” é o primeiro lance do motor. “Brilhante” é um
        sacrifício de material (3 pontos ou mais, segundo a variante do motor) que mantém a
        posição boa. A precisão de cada lance usa a fórmula publicada pelo Lichess; a nota da partida é a
        média simples desses valores, cálculo deste projeto (não é a “precisão” que o Lichess ou o
        Chess.com mostram nas partidas, que usam outra agregação). As fórmulas completas estão
        em docs/FORMULAS.md no código-fonte. Análises mais profundas são mais
        confiáveis, mas demoram mais.
      </p>
      <h3>O que é provado, calculado ou interpretado</h3>
      <p className="small">
        <strong>Provado</strong>: decorre das regras do jogo (por exemplo, um xeque-mate).{' '}
        <strong>Calculado</strong>: valor do Stockfish, válido para a profundidade usada; a classe de um lance
        é “estável” quando foi a mesma nas últimas 4 profundidades da busca e “provisória” quando mudou
        (marcada com ~). Estável não significa certa: uma análise mais profunda ainda pode mudá-la.{' '}
        <strong>Heurístico</strong>: interpretação do app sobre valores calculados, como “Brilhante”.
      </p>
      <h3>Licenças</h3>
      <p className="small">
        Este aplicativo usa o <strong>Stockfish</strong> (via <em>stockfish.js</em>), o{' '}
        <strong>chessground</strong> e o <strong>chess.js</strong>. Stockfish e chessground são
        software livre sob a licença <strong>GNU GPL v3</strong>; por isso este aplicativo
        também é distribuído sob a GPL v3, e você tem direito ao código-fonte completo.
        {SOURCE_URL ? (
          <>
            {' '}Código-fonte: <a href={SOURCE_URL}>{SOURCE_URL}</a>.
          </>
        ) : null}{' '}
        O texto da licença acompanha o aplicativo em <code>COPYING-stockfish-GPLv3.txt</code>.
        As peças do tabuleiro são o conjunto “cburnett” (GPLv2+).
      </p>
    </section>
  )
}
