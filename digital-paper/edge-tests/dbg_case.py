import sys
name = sys.argv[1]
sys.argv = ['x']
import bench_rules as B
for case in B.bench.all_cases():
    if case['name'] != name: continue
    d = B.rules.decide(case['lines'], case['paper'])
    for i,(l,x,t) in enumerate(zip(case['lines'], d, case['truth'])):
        flag = '' if x['key']==t else '   <<<<<< should be '+str(t)
        if (l['x']<=0.13 and (any(ch.isdigit() for ch in (l.get('anchor') or '').translate(B.rules.DIGITS)) or l['shaped'])) or flag or x['starts']:
            print(f"{i:3d} p{l['page']} x{l['x']:5.2f} {'S' if l['shaped'] else ' '} a={l.get('anchor')!r}:{(l.get('conf') or 0):.2f} ink={l.get('ink')!r}:{(l.get('ink_conf') or 0):.2f} ext={l.get('ext')!r} -> {x['key']}{'*' if x['starts'] else ''} {x['note'] or ''}{flag}")
