import json, math, statistics as st
exec(open('analyze3.py').read().split("# E10")[0].replace("print(","(lambda *a,**k:None)("))
# 1) warm vs frio contra a referência d24
cw=sum(1 for m in moves if clsW(m) and clsW(m)!=cls(m,24)[0]); cc=sum(1 for m in moves if cls(m,16)[0]!=cls(m,24)[0])
print(f'classe ≠ d24: frio d16 {cc}/{len(moves)} ({100*cc/len(moves):.0f}%) | quente d16 (como o app) {cw}/{len(moves)} ({100*cw/len(moves):.0f}%)')
# 2) estabilidade da classe entre d14,d15,d16 como marcador de confiança
def cls_at(m,d):
    return cls(m,d)[0]
stab=[];uns=[]
for m in moves:
    cs=[cls_at(m,d) for d in (14,15,16)]
    ok = cls_at(m,16)==cls_at(m,24)
    (stab if len(set(cs))==1 else uns).append(ok)
print(f'\n== Estabilidade da classe nas 3 últimas iterações (d14,d15,d16) vs concordância com d24 ==')
print(f'estável: {len(stab)} lances, {100*sum(stab)/len(stab):.0f}% iguais ao d24 | instável: {len(uns)} lances, {100*sum(uns)/max(1,len(uns)):.0f}% iguais ao d24')
stab2=[];uns2=[]
for m in moves:
    cs=[cls_at(m,d) for d in (12,13,14,15,16)]
    ok = cls_at(m,16)==cls_at(m,24)
    (stab2 if len(set(cs))==1 else uns2).append(ok)
print(f'(5 iterações d12..d16) estável: {len(stab2)} lances, {100*sum(stab2)/len(stab2):.0f}% iguais ao d24 | instável: {len(uns2)} lances, {100*sum(uns2)/max(1,len(uns2)):.0f}% iguais ao d24')
# 3) erro grave não detectado: lances que d24 marca mistake/blunder e d16 não
miss=[(m['game'],m['ply'],m['san'],cls(m,16)[0],cls(m,24)[0]) for m in moves if sev(cls(m,24)[0]) and not sev(cls(m,16)[0])]
fals=[(m['game'],m['ply'],m['san'],cls(m,16)[0],cls(m,24)[0]) for m in moves if sev(cls(m,16)[0]) and not sev(cls(m,24)[0])]
print(f'\nerros graves (Erro/Capivarada) em d24 que d16 NÃO apontou: {len(miss)}; apontados em d16 e que d24 não confirma: {len(fals)}')
print('d24 erro grave / d16 não:',miss)
# 4) qual profundidade para <=5% de classe diferente do d24? usar d22 como proxy de "melhor" -> concordância d20 vs d22 e d22 vs d24
for a,b in [(20,22),(22,24),(18,22),(16,22)]:
    n=sum(1 for m in moves if cls(m,a)[0]!=cls(m,b)[0]); print(f'classe d{a} ≠ d{b}: {n} ({100*n/len(moves):.0f}%)')
