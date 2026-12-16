const { Chess } = require('/home/claude/chess-analyzer/node_modules/chess.js')
const cases = {
  'Lichess com [%eval]/[%clk]': '[Event "x"]\n[Result "1-0"]\n\n1. e4 { [%eval 0.3] [%clk 0:03:00] } 1... e5 { [%eval 0.2] [%clk 0:03:00] } 2. Nf3 Nc6 1-0',
  'Chess.com com [%clk] décimos': '[Event "Live Chess"]\n[Termination "x won by resignation"]\n\n1. e4 {[%clk 0:09:58.7]} 1... e5 {[%clk 0:09:57.1]} 2. Nf3 {[%clk 0:09:55]} 1-0',
  'Variantes (parênteses)': '1. e4 e5 (1... c5 2. Nf3) 2. Nf3 Nc6 *',
  'NAGs $1 e símbolos': '1. e4 $1 e5 $2 2. Nf3!? Nc6?! 3. Bb5 a6 *',
  'Roque com zeros 0-0': '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. 0-0 Nf6 *',
  'Sem resultado': '[Event "x"]\n\n1. d4 d5 2. c4 e6',
  'FEN sem SetUp': '[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 Kd7 *',
  'Chess960 com roque': '[Variant "Chess960"]\n[SetUp "1"]\n[FEN "bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9"]\n\n9. Ne3 *',
  'Lance ilegal no meio': '1. e4 e5 2. Ke4 Nc6 *',
  'Com acentos/UTF-8 em tag': '[White "José Ñandú"]\n[Black "Zoë"]\n\n1. e4 e5 *',
  'Empate por repetição (lances)': '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 1/2-1/2',
  'Comentário multilinha': '1. e4 {primeiro\nlance} e5 2. Nf3 *',
  'Promoção e en passant': '[FEN "4k3/1P6/8/3pP3/8/8/8/4K3 w - d6 0 1"]\n\n1. exd6 Kd7 2. b8=Q *',
}
for (const [name, pgn] of Object.entries(cases)) {
  try {
    const c = new Chess(); c.loadPgn(pgn)
    const h = c.history({ verbose: true }); const cm = c.getComments().length
    console.log('OK  ', name.padEnd(32), h.length, 'lances', cm, 'comentários', c.isDraw() ? '(empate detectado)' : '')
  } catch (e) { console.log('ERRO', name.padEnd(32), String(e.message).split('\n')[0].slice(0, 90)) }
}
// repetição tripla e regra dos 50 lances: chess.js sabe?
const c = new Chess(); for (const m of ['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1','Ng8']) c.move(m)
console.log('\nrepetição tripla detectada pelo chess.js:', c.isThreefoldRepetition(), '| isDraw:', c.isDraw())
