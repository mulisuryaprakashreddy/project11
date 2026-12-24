"""Read an isolated numeric label. No knowledge of page, answer order or valid question IDs."""
from pathlib import Path
import cv2 as cv,numpy as np,onnxruntime as ort
from functools import lru_cache
def norm(x):
    i,j,w,h=cv.boundingRect((x>50).astype('uint8'))
    if not w*h:return np.zeros((28,28),np.uint8)
    s=21/max(h,w)
    a,b=max(1,round(s*w)),max(1,round(s*h))
    out=np.zeros((28,28),np.uint8)
    y,z=(28-b)//2,(28-a)//2
    out[y:y+b,z:z+a]=cv.resize(x[j:j+h,i:i+w],(a,b),interpolation=cv.INTER_AREA)
    return out
def mask(im):
    gray=cv.cvtColor(im,cv.COLOR_BGR2GRAY)
    # Dark ink plus chroma for coloured pens on neutral paper.
    channels=im.astype('float32')
    gap=channels.max(2)-channels.min(2)
    score=np.percentile(gray,65)-gray.astype('float32')+.8*(gap-np.percentile(gap,25))
    score=np.maximum(score,0)
    scale=np.percentile(score,99)
    if scale<12:return np.zeros_like(gray)
    v=np.minimum(score*230/scale,255).astype('uint8')
    th,_=cv.threshold(v,0,255,cv.THRESH_OTSU)
    bw=(v>max(60,th*.87)).astype('uint8')
    # Suppress thin neutral horizontal ruling if coloured strokes dominate.
    if np.percentile(gap,97)-np.median(gap)>14:
        rules=cv.morphologyEx(bw,cv.MORPH_OPEN,np.ones((1,max(8,round(.7*bw.shape[1]))),np.uint8))
        bw[(rules>0)&(gap<np.median(gap)+8)]=0
    n,labels,stats,_=cv.connectedComponentsWithStats(bw)
    clean=np.zeros_like(bw)
    for i in range(1,n):
        x,y,w,h,a=stats[i]
        if a>=max(4,bw.size*.004) and (h>bw.shape[0]*.15 or w>bw.shape[0]*.3):clean[labels==i]=255
    return clean
def split(bw):
    active=(bw.max(0)>0).astype('int8')
    edges=np.diff(np.r_[0,active,0])
    runs=[]
    for a,b in zip(np.where(edges==1)[0],np.where(edges==-1)[0]):
        part=bw[:,a:b]
        x,y,w,h=cv.boundingRect(part)
        runs.append([a,b,h])
    chunks=[]
    # Attach short, detached strokes to the nearest tall component.
    main=[r for r in runs if r[2]>=.32*bw.shape[0]]
    for a,b,h in runs:
        if not main or h>=.32*bw.shape[0]:continue
        near=min(main,key=lambda r:max(a-r[1],r[0]-b))
        if max(a-near[1],near[0]-b)<.22*bw.shape[0]:
            near[0]=min(near[0],a);near[1]=max(near[1],b)
    chunks=[bw[:,a:b] for a,b,h in main]
    return chunks
@lru_cache(1)
def session():
    o=ort.SessionOptions();o.intra_op_num_threads=1;o.inter_op_num_threads=1
    return ort.InferenceSession(str(Path(__file__).with_name('digits.onnx')),o,providers=['CPUExecutionProvider'])
def predict(x):
    logits=session().run(None,{'ink':x[:,None].astype('float32')/255})[0]
    ex=np.exp(logits-logits.max(1,keepdims=True))
    return logits.argmax(1),1/ex.sum(1)
def read(im):
    parts=split(mask(im))
    if not parts:return '',0.
    digits,scores=predict(np.stack([norm(a) for a in parts]))
    return ''.join(map(str,digits)),float(min(scores))
if __name__=='__main__':
    import sys
    for path in sys.argv[1:]:
        im=cv.imread(path)
        if im is None:raise ValueError(path)
        print(path,read(im))
