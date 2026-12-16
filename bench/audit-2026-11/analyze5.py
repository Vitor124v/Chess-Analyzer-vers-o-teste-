import json, math, statistics as st, io, contextlib
with contextlib.redirect_stdout(io.StringIO()):
    exec(open('analyze3.py').read().split("# E10")[0])
def unstable(m, n=5): return len({cls(m,d)[0] for d in range(16-n+1,17)})>1
def cost22(m):
    return sum((at(f,22)['ms'] if at(f,22) else 0) for f in (m['before'],m['after']))/1000
base16=sum((at(f,16)['ms'] if at(f,16) else 0) for f in allf)/1000
print(f'custo base d16: {base16:.0f}s para {len(moves)} lances')
for name,sel in {'instável (5 iter)':lambda m:unstable(m,5),'instável (3 iter)':lambda m:unstable(m,3),'instável(5) OU perda≥5pp':lambda m:unstable(m,5) or cls(m,16)[1]>=5}.items():
    for D in (20,22):
        n=sum(sel(m) for m in moves)
        mixed=lambda m: cls(m,D)[0] if sel(m) else cls(m,16)[0]
        cd=sum(1 for m in moves if mixed(m)!=cls(m,24)[0]); fl=sum(1 for m in moves if sev(mixed(m))!=sev(cls(m,24)[0]))
        c=sum(sum((at(f,D)['ms'] if at(f,D) else 0) for f in (m['before'],m['after'])) for m in moves if sel(m))/1000
        print(f'{name:28s} -> d{D}: reanalisa {n:3d} lances, custo extra {c:5.0f}s (x{(base16+c)/base16:.1f} do base), classe≠d24 {cd} ({100*cd/len(moves):.0f}%), erro<->não-erro {fl}')
# uniforme d18/d20 para comparar custo-benefício
for D in (18,20,22):
    t=sum((at(f,D)['ms'] if at(f,D) else 0) for f in allf)/1000
    cd=sum(1 for m in moves if cls(m,D)[0]!=cls(m,24)[0]); print(f'uniforme d{D}: custo {t:.0f}s (x{t/base16:.1f}), classe≠d24 {cd} ({100*cd/len(moves):.0f}%)')
