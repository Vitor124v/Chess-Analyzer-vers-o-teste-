import json, math, statistics as st, subprocess
exec(open('analyze.py').read().split("print('posições'")[0])   # reutiliza carga e funções
# ---- E6: valor do lance jogado: (a) busca separada da posição seguinte vs (b) searchmoves na posição anterior
def loss_b(m, d=16):
    r=P[f"{m['before']}|{m['uci']}"]
    if not r['iters']: return None
    it=r['iters'][-1]; wb_play=sw(it['t'],it['v'])               # chance de vitória de quem moveu (jogando este lance)
    ib=at(m['before'],d); wb_best=sw(ib['t'],ib['v'])            # idem, melhor lance do motor
    if best(m['before'],d)==m['uci']: return 0.0
    return max(0.0, wb_best-wb_play)
A=[];B=[];R=[];ca=cb=0;fa=fb=0;n=0
for m in moves:
    lb=loss_b(m)
    if lb is None: continue
    ca_,la=cls(m,16); cr,lr=cls(m,24)
    def c_of(l,pb):
        if pb: return 'best'
        return 'excellent' if l<=2 else 'good' if l<=5 else 'inaccuracy' if l<=10 else 'mistake' if l<=20 else 'blunder'
    cb_=c_of(lb,best(m['before'],16)==m['uci'])
    n+=1; A.append(abs(la-lr)); B.append(abs(lb-lr))
    ca+= ca_!=cr; cb+= cb_!=cr; fa+= sev(ca_)!=sev(cr); fb+= sev(cb_)!=sev(cr)
print('== E6: como medir o valor do lance jogado (d16 vs referência d24 método atual) ==')
print(f'n={n}  |perda-ref| média: atual {st.mean(A):.2f} pp | searchmoves {st.mean(B):.2f} pp')
print(f'classe diferente da ref: atual {ca} ({100*ca/n:.0f}%) | searchmoves {cb} ({100*cb/n:.0f}%)')
print(f'erro<->não-erro: atual {fa} | searchmoves {fb}')
diff=[abs(cls(m,16)[1]-loss_b(m)) for m in moves if loss_b(m) is not None]
diff.sort(); print(f'diferença entre os dois métodos no mesmo d16: média {st.mean(diff):.2f} pp, p95 {diff[int(.95*len(diff))-1]:.1f} pp, máx {max(diff):.1f} pp')
# ---- E8: sinal de instabilidade (d<=16) prevê posição não confiável?
def feats(fen,D=16):
    its=[i for i in F[fen]['iters'] if i['d']<=D]
    byd={}; [byd.__setitem__(i['d'],i) for i in its]
    ds=sorted(byd)
    if len(ds)<6: return None
    bm=[byd[d]['pv'][0] if byd[d]['pv'] else None for d in ds if d>=D-6]
    nchg=sum(1 for a,b in zip(bm,bm[1:]) if a!=b)
    ww=[(sw(byd[d]['t'],byd[d]['v']) if side(fen)=='w' else 100-sw(byd[d]['t'],byd[d]['v'])) for d in ds if d>=D-4]
    swing=max(abs(a-b) for a,b in zip(ww,ww[1:])) if len(ww)>1 else 0
    return nchg,swing,bm[-1]!=bm[-2]
tp=fp=fn=tn=0; N=0; unrel=0
for f in bef:
    if not at(f,24) or not at(f,16): continue
    ft=feats(f)
    if ft is None: continue
    N+=1
    unreliable = best(f,16)!=best(f,24) or abs(W(f,16)-W(f,24))>10
    flag = ft[0]>=2 or ft[1]>=6 or ft[2]
    unrel+=unreliable
    if flag and unreliable: tp+=1
    elif flag: fp+=1
    elif unreliable: fn+=1
    else: tn+=1
print('\n== E8: detector de "cálculo insuficiente" em d16 (protótipo, regra: ≥2 trocas de lance nas últimas 6 iterações OU oscilação ≥6 pp nas últimas 4 OU troca na última) ==')
print(f'posições {N}; "não confiável" (melhor lance muda ou eval muda >10 pp até d24): {unrel} ({100*unrel/N:.0f}%)')
print(f'sinalizadas {tp+fp} ({100*(tp+fp)/N:.0f}%): acertos {tp}, falsos alarmes {fp}; não sinalizadas mas erradas {fn}')
print(f'recall {100*tp/max(1,tp+fn):.0f}%  precisão {100*tp/max(1,tp+fp):.0f}%')
# ---- mate/horizonte: quantas posições têm mate no d24 e em que profundidade o mate foi visto
mt=[(f,at(f,24)) for f in allf if at(f,24) and at(f,24)['t']=='mate']
first=[]
for f,i in mt:
    d0=next((x['d'] for x in F[f]['iters'] if x['t']=='mate' and (x['v']>0)==(i['v']>0)),None); first.append((d0,i['v'],f))
print('\n== Mates vistos em d24:',len(mt),'; profundidade em que o mate apareceu pela 1ª vez (mate em N lances) ==')
print(sorted([(d,abs(v)) for d,v,_ in first]))
late=[x for x in first if x[0] and x[0]>16]; print('mates que só aparecem depois de d16:',len(late))
