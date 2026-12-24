"""Rank number candidates using held-out reader outputs. No page-specific labels."""
import math
import json
from functools import lru_cache
from pathlib import Path
from itertools import product
import numpy as np

@lru_cache(1)
def parameters():
    return json.loads(Path(__file__).with_name('fusion.json').read_text())

def best(dist):
    return max(dist, key=dist.get, default='')

def similarity(a,b,confusion):
    if not a or len(a)!=len(b):
        return 0.
    return min(1. if x==y else confusion[int(x)][int(y)] for x,y in zip(a,b))

def features(label,votes,confusion):
    tops=[best(v) for v in votes]
    same_length=len(tops[0])==len(tops[1])
    f=[1.,float(len(label)>1),float(len(label)>2),float(same_length)]
    for top,v in zip(tops,votes):
        p=v.get(label,0.)
        gap=p-max((value for k,value in v.items() if k!=label),default=0.)
        f.extend([p,gap,float(label==top),float(len(top)==len(label)),
                  float(top==label and same_length),similarity(top,label,confusion),
                  math.log(max(.001,p))])
    return f

def rank(votes,params=None):
    if len(votes)!=3:return {}
    cfg=params or parameters()
    weights=cfg['weights']
    result={}
    for tag in sorted(set().union(*votes)):
        x=features(tag,votes,cfg['similarity'])
        z=sum(a*b for a,b in zip(x,weights))
        result[tag]=1/(1+math.exp(-max(-40,min(40,z))))
    return dict(sorted(result.items(),key=lambda pair:-pair[1]))

def confidence(ranked,params=None):
    if not ranked:return 0.
    cfg=params or parameters()
    prob=max(ranked.values())
    return next(value for upper,value in cfg['calibration'] if prob<=upper)

