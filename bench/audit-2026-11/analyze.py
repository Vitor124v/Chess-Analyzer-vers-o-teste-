import json, math, statistics as st, sys
from collections import Counter
F, P = {}, {}
for l in open('iter.jsonl'):
    r = json.loads(l); (F if r['k']=='f' else P)[r['key']] = r['res']
# moves
import subprocess
moves = json.loads(subprocess.check_output(['node','-e',"import('./games.mjs').then(m=>console.log(JSON.stringify(Object.keys(m.GAMES).flatMap(m.expand))))"]).decode())
def win(cp): return 50+50*(2/(1+math.exp(-0.00368208*cp))-1)
def sw(t,v): return (100.0 if v>0 else 0.0) if t=='mate' else win(v)   # win% de quem joga a vez
def at(fen, d):
    its = [i for i in F[fen]['iters'] if i['d']<=d]
    return its[-1] if its else None
def side(fen): return fen.split()[1]
def wwin(fen, d):           # chance de vitória das brancas
    i = at(fen,d)
    if i is None:           # posição terminal (sem busca): mate -> quem joga perdeu
        return None
    w = sw(i['t'],i['v']); return w if side(fen)=='w' else 100-w
def terminal_white(fen):    # fim de partida por mate
    return 0.0 if side(fen)=='w' else 100.0
def W(fen,d):
    v = wwin(fen,d); return terminal_white(fen) if v is None else v
def best(fen,d):
    i = at(fen,d); return i['pv'][0] if i and i['pv'] else None
def cls(m, d):
    wb, wa = W(m['before'],d), W(m['after'],d)
    mover = (lambda x: x) if m['color']=='w' else (lambda x: 100-x)
    pb = best(m['before'],d)==m['uci']
    loss = 0.0 if pb else max(0.0, mover(wb)-mover(wa))
    if pb: c='best'
    elif loss<=2: c='excellent'
    elif loss<=5: c='good'
    elif loss<=10: c='inaccuracy'
    elif loss<=20: c='mistake'
    else: c='blunder'
    return c, loss
ORDER=['best','excellent','good','inaccuracy','mistake','blunder']
sev=lambda c: c in('mistake','blunder')
REF=24
bef=[m['before'] for m in moves]; allf=list(F)
print('posições',len(F),'lances',len(moves))
print('\n== Convergência por profundidade (referência d24) ==')
print('prof | melhor lance igual | |Δ win%| média / p95 / máx | pos. com Δ>5 | classe do lance diferente | erro<->não-erro')
rows=[]
for d in [8,10,12,14,16,18,20,22]:
    agree=sum(best(f,d)==best(f,REF) for f in bef if at(f,REF))
    n=sum(1 for f in bef if at(f,REF))
    dl=[abs(W(f,d)-W(f,REF)) for f in allf if at(f,REF)]
    dl.sort(); p95=dl[int(.95*len(dl))-1]
    cd=0; flip=0
    for m in moves:
        a,_=cls(m,d); b,_=cls(m,REF)
        if a!=b: cd+=1
        if sev(a)!=sev(b): flip+=1
    print(f'd{d:<3}| {agree}/{n} ({100*agree/n:.0f}%) | {st.mean(dl):.2f} / {p95:.1f} / {max(dl):.1f} | {sum(x>5 for x in dl)} | {cd}/{len(moves)} ({100*cd/len(moves):.0f}%) | {flip}')
    rows.append((d,agree/n,st.mean(dl),cd/len(moves),flip))
print('\n== Custo (mediana de nós e tempo até a iteração, motor lite single, este servidor) ==')
for d in [12,16,18,20,24]:
    ns=[at(f,d)['n'] for f in allf if at(f,d) and at(f,d)['d']==d]
    ms=[at(f,d)['ms'] for f in allf if at(f,d) and at(f,d)['d']==d]
    print(f'd{d}: mediana {st.median(ms):.0f} ms, p90 {sorted(ms)[int(.9*len(ms))-1]:.0f} ms, máx {max(ms):.0f} ms ({len(ms)} posições com iteração exata)')
# soma do tempo para partida
tot={d:sum((at(f,d)['ms'] if at(f,d) else 0) for f in allf) for d in [12,16,18,24]}
print('tempo total das 289 posições (s):',{d:round(v/1000) for d,v in tot.items()})
# classes distribuição a d16 vs d24
print('\n== Distribuição de classes ==')
for d in [12,16,24]:
    c=Counter(cls(m,d)[0] for m in moves); print(f'd{d}',{k:c[k] for k in ORDER})
# lances com classificação diferente 16 vs 24: listar os piores
print('\n== Lances cuja classe muda entre d16 e d24 por >=2 degraus ou entre erro/não-erro ==')
bad=[]
for m in moves:
    a,la=cls(m,16); b,lb=cls(m,24)
    if abs(ORDER.index(a)-ORDER.index(b))>=2 or sev(a)!=sev(b):
        bad.append((m['game'],m['ply'],m['san'],a,round(la,1),b,round(lb,1)))
for x in bad: print(x)
print('total',len(bad))
json.dump({'rows':rows},open('conv.json','w'))
