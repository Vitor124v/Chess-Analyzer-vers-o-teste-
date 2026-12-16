#!/usr/bin/env python3
"""Etapa 4.2-A — validação cruzada chess.js × python-chess (relatório reproduzível, sem data/hora).
Uso: python crosscheck.py <keys-js.json> <audit-dir>
Recalcula, com python-chess, as mesmas chaves (4 primeiros campos do FEN; en passant só se legal) e compara com o
chess.js. Escreve <audit-dir>/crosscheck.json e <audit-dir>/AUDIT.md. Sai com código 1 se houver divergência
inesperada (qualquer uma fora do caso 'inconsistent', que é documentado e fora do escopo)."""
import hashlib, json, os, platform, re, subprocess, sys
import chess

EXPECT_PYCHESS = "1.11.2"
HERE = os.path.dirname(os.path.abspath(__file__))
jspath, outdir = sys.argv[1], sys.argv[2]
raw = open(jspath, 'rb').read()
js = json.loads(raw)
SRC = os.path.join(HERE, '..', 'sources', 'lichess-chess-openings')
key = lambda b: ' '.join(b.fen(en_passant='legal').split(' ')[:4])

# (1) linhas da base — o PGN é relido dos TSV (nada vem do lado JS além das chaves a comparar)
rows_py = []
for f in 'abcde':
    lines = open(os.path.join(SRC, f'{f}.tsv'), encoding='utf-8', newline='').read().split('\n')
    assert lines[-1] == '' and lines[0] == 'eco\tname\tpgn'
    for i, l in enumerate(lines[1:-1], start=2):
        eco, name, pgn = l.split('\t'); b = chess.Board()
        for t in re.sub(r'\d+\.', ' ', pgn).split(): b.push_san(t)
        rows_py.append((f'{f}.tsv', i, eco, name, key(b)))
div_rows = []
if len(rows_py) != len(js['rows']): div_rows.append('contagem de linhas difere')
for p, j in zip(rows_py, js['rows']):
    if (p[0], p[1], p[2], p[3]) != (j['file'], j['line'], j['eco'], j['name']) or p[4] != j['key']:
        div_rows.append(f'{p[0]}:{p[1]} py="{p[4]}" js="{j["key"]}"')

# (2) partidas reais
div_games = []; npos = 0
for g in js['games']:
    b = chess.Board(); ks = [key(b)]
    for s in g['sans']: b.push_san(s); ks.append(key(b))
    if len(ks) != len(g['keys']): div_games.append(f'{g["id"]}: número de posições difere')
    for i, (x, y) in enumerate(zip(ks, g['keys'])):
        npos += 1
        if x != y: div_games.append(f'{g["id"]} ply {i}: py="{x}" js="{y}"')

# (3) casos de borda
cases = json.load(open(os.path.join(HERE, 'edge-cases.json'), encoding='utf-8'))['cases']
edge = []; div_edge_unexpected = []; div_edge_known = []
for c in cases:
    try:
        b = chess.Board(c['fen']) if 'fen' in c else chess.Board()
        for s in c.get('sans', []): b.push_san(s)
        k = key(b)
    except Exception as e:
        k = 'ERRO: ' + str(e)[:80]
    jk = js['edge'].get(c['id'])
    same = (k == jk)
    edge.append({'id': c['id'], 'kind': c['kind'], 'chessjs': jk, 'pythonchess': k, 'equal': same})
    if not same:
        (div_edge_known if c['kind'] == 'inconsistent' else div_edge_unexpected).append(c['id'])
# pares "mesma disposição, direito diferente" devem ter chaves diferentes nas duas bibliotecas
pairs = {'ep10': ('ep10_mesma_disposicao_A_com_ep', 'ep10_mesma_disposicao_B_sem_ep')}
pair_ok = all(js['edge'][a] != js['edge'][b2] and next(e for e in edge if e['id'] == a)['pythonchess'] != next(e for e in edge if e['id'] == b2)['pythonchess'] for a, b2 in pairs.values())

try: nodev = subprocess.run(['node', '--version'], capture_output=True, text=True).stdout.strip()
except Exception: nodev = 'desconhecida'
rep = {
    'schemaVersion': 1,
    'versions': {'chess.js': js['chessJs'], 'python-chess': chess.__version__, 'python': platform.python_version(),
                 'node': nodev, 'os': f'{platform.system()} {platform.release()}'},
    'inputs': {'keysJsSha256': hashlib.sha256(raw).hexdigest(), **js['inputs']},
    'rows': {'compared': len(rows_py), 'divergences': len(div_rows), 'examples': div_rows[:5]},
    'games': {'count': len(js['games']), 'positionsCompared': npos, 'divergences': len(div_games), 'examples': div_games[:5],
              'holdoutUsed': False},
    'edgeCases': {'count': len(edge), 'ep': sum(e['kind'] == 'ep' for e in edge), 'castle': sum(e['kind'] == 'castle' for e in edge),
                  'unexpectedDivergences': len(div_edge_unexpected), 'knownDivergences': div_edge_known,
                  'samePlacementDifferentRightGivesDifferentKeys': pair_ok, 'cases': edge},
}
ok = pyver_ok = (chess.__version__ == EXPECT_PYCHESS)
rep['pass'] = bool(pyver_ok and not div_rows and not div_games and not div_edge_unexpected and pair_ok
                   and set(div_edge_known) <= {'in01_roque_declarado_sem_torre_h'}
                   and len(div_edge_known) == 1)
os.makedirs(outdir, exist_ok=True)
with open(os.path.join(outdir, 'crosscheck.json'), 'w', encoding='utf-8', newline='\n') as f:
    json.dump(rep, f, indent=1, ensure_ascii=False, sort_keys=True); f.write('\n')
v = rep['versions']; ec = rep['edgeCases']; inc = next(e for e in edge if e['kind'] == 'inconsistent')
md = f"""# Auditoria 4.2-A — validação cruzada chess.js × python-chess

Gerado por `tools/crosscheck.py` (sem data/hora; reexecutar no mesmo ambiente reproduz estes bytes).

| Item | Valor |
|---|---|
| chess.js | {v['chess.js']} |
| python-chess | {v['python-chess']} |
| Python / Node / SO | {v['python']} / {v['node']} / {v['os']} |
| Chave comparada | 4 primeiros campos do FEN (peças, vez, roques, en passant somente se legal) |
| **Linhas da base comparadas** | **{rep['rows']['compared']}**, divergências: **{rep['rows']['divergences']}** |
| Partidas reais (treino 4.0 + 5 de `bench/games`; holdout **não** usado) | {rep['games']['count']} partidas, **{rep['games']['positionsCompared']}** posições, divergências: **{rep['games']['divergences']}** |
| Casos de borda | {ec['count']} ({ec['ep']} de en passant, {ec['castle']} de roque), divergências inesperadas: **{ec['unexpectedDivergences']}** |
| Mesma disposição de peças, direito diferente → chaves diferentes | {'sim, nas duas bibliotecas' if pair_ok else 'NÃO'} |
| Divergência **conhecida e documentada** (fora do escopo) | `{', '.join(div_edge_known) or 'nenhuma'}`: chess.js `{inc['chessjs']}` × python-chess `{inc['pythonchess']}` |
| Resultado | **{'APROVADO' if rep['pass'] else 'REPROVADO'}** |

A divergência conhecida é um FEN **incoerente** (direito de roque declarado sem a torre); não ocorre em posições
alcançadas por jogo legal (0 divergências acima). Consequência de projeto: a chave só é válida para FEN produzido pelo
chess.js em jogo legal a partir da posição inicial; FEN externo/arbitrário não é normalizado.

Limites desta validação (declarados): as sequências SAN das partidas são extraídas pelo lado JS e reproduzidas pelas duas
bibliotecas; as 3.865 linhas são relidas dos TSV por cada lado. Concordância entre duas bibliotecas indica ausência de erro
de implementação **comum**, não prova de que os nomes/ECO da base estejam corretos.
"""
open(os.path.join(outdir, 'AUDIT.md'), 'w', encoding='utf-8', newline='\n').write(md)
print(f"linhas {rep['rows']['compared']} div {rep['rows']['divergences']} | posições {npos} div {len(div_games)} | borda {len(edge)} inesperadas {len(div_edge_unexpected)} | pass={rep['pass']}")
sys.exit(0 if rep['pass'] else 1)
