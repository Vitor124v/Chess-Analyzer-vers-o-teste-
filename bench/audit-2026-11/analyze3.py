import json, math, statistics as st
exec(open('analyze.py').read().split("print('posições'")[0])
Wm=json.load(open('warm.json'))
# E2 reproducibilidade: cold (F d16) vs warm (app) d16
def wm(fen):
    r=Wm.get(fen)
    if not r: return None
    w=sw(r['t'],r['v']); return w if side(fen)=='w' else 100-w
sd=[];bd=0;n=0
for f in Wm:
    c=at(f,16)
    if c is None or Wm[f] is None: continue
    n+=1; sd.append(abs(W(f,16)-wm(f)))
    if (c['pv'][0] if c['pv'] else None)!=(Wm[f]['pv'][0] if Wm[f]['pv'] else None): bd+=1
sd.sort()
print('== E2: motor "frio" (cada posição isolada) vs "quente" (como o app: memória acumulada, sem ucinewgame), ambos d16 ==')
print(f'posições {n}: melhor lance diferente em {bd} ({100*bd/n:.0f}%); |Δ win%| média {st.mean(sd):.2f}, p95 {sd[int(.95*len(sd))-1]:.1f}, máx {max(sd):.1f}')
# classificação quente vs fria
def clsW(m):
    wb,wa=wm(m['before']),wm(m['after'])
    if wb is None or wa is None: return None
    mover=(lambda x:x) if m['color']=='w' else (lambda x:100-x)
    pb=(Wm[m['before']]['pv'] or [None])[0]==m['uci']
    loss=0.0 if pb else max(0.0,mover(wb)-mover(wa))
    return 'best' if pb else 'excellent' if loss<=2 else 'good' if loss<=5 else 'inaccuracy' if loss<=10 else 'mistake' if loss<=20 else 'blunder'
dif=sum(1 for m in moves if clsW(m) and clsW(m)!=cls(m,16)[0]); fl=sum(1 for m in moves if clsW(m) and sev(clsW(m))!=sev(cls(m,16)[0]))
print(f'classe diferente entre frio e quente: {dif}/{len(moves)} ({100*dif/len(moves):.0f}%); erro<->não-erro: {fl}')
# E10: duas passagens — d16 em tudo e d22 só nos suspeitos
def cls_mixed(m, sel):
    return cls(m,22)[0] if sel(m) else cls(m,16)[0]
def cost(sel):
    tot=0
    for m in moves:
        if sel(m):
            for f in (m['before'],m['after']):
                i=at(f,22); tot+= i['ms'] if i else 0
    return tot/1000
base16=sum((at(f,16)['ms'] if at(f,16) else 0) for f in allf)/1000
full22=sum((at(f,22)['ms'] if at(f,22) else 0) for f in allf)/1000
print(f'\n== E10: estratégia em duas passagens (d16 em tudo; d22 nos lances suspeitos). Custo d16 total {base16:.0f}s; d22 total {full22:.0f}s ==')
rules={
 'nenhuma (só d16)': lambda m: False,
 'classe d16 ≥ inaccuracy': lambda m: ORDER.index(cls(m,16)[0])>=3,
 'classe d16 ≥ good': lambda m: ORDER.index(cls(m,16)[0])>=2,
 'perda d16 ≥ 2 pp OU lance≠melhor com Δ eval>3': lambda m: cls(m,16)[1]>=2,
 'tudo em d22': lambda m: True,
}
print('regra | lances reanalisados | custo extra (s) | classe ≠ d24 | erro<->não-erro')
for k,sel in rules.items():
    nsel=sum(sel(m) for m in moves)
    cd=sum(1 for m in moves if cls_mixed(m,sel)!=cls(m,24)[0]); fl=sum(1 for m in moves if sev(cls_mixed(m,sel))!=sev(cls(m,24)[0]))
    print(f'{k} | {nsel} | {cost(sel):.0f} | {cd} ({100*cd/len(moves):.0f}%) | {fl}')
