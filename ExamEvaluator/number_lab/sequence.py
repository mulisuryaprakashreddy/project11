if __package__:
    from .recognize import *
else:
    from recognize import *
def strip(ink):
    out=np.zeros((24,88),np.uint8)
    x,y,w,h=cv.boundingRect((ink>55).astype('uint8'))
    if w*h==0:return out
    scale=min(82/w,20/h)
    tw,th=max(1,round(w*scale)),max(1,round(h*scale))
    a,b=(88-tw)//2,(24-th)//2
    out[b:b+th,a:a+tw]=cv.resize(ink[y:y+h,x:x+w],(tw,th),interpolation=cv.INTER_AREA)
    return out
@lru_cache(1)
def strings():
    o=ort.SessionOptions();o.intra_op_num_threads=1
    return ort.InferenceSession(str(Path(__file__).with_name('sequence.onnx')),o,providers=['CPUExecutionProvider'])
def sequence(ink):
    x=strip(ink)[None,None].astype('float32')/255
    best=strings().run(None,{'ink':x})[0][0,:,0,:].argmax(0)
    return ''.join(str(d) for j,d in enumerate(best) if d!=10 and (j==0 or best[j-1]!=d))
def compare(im):
    ink=mask(im)
    parts=split(ink)
    if not parts:return dict(cnn='',sequence='',combined='',agree=False)
    d,s=predict(np.stack([norm(a) for a in parts]))
    exact=''.join(map(str,d))
    direct=sequence(ink)
    # Retain independently legible digits, use the sequence model on fused ink.
    fused=len(parts)==1 and len(direct)>1
    final=direct if fused else exact
    return dict(cnn=exact,sequence=direct,combined=final,agree=exact==direct)
if __name__=='__main__':
    import sys,json
    for path in sys.argv[1:]:
        im=cv.imread(path)
        if im is None:raise ValueError(path)
        print(path,json.dumps(compare(im)))
