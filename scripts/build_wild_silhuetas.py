# Curvas das silhuetas do "Quem é esse Pokémon?" a partir de assets/wild/<n>.webp. Uso: python scripts/build_wild_silhuetas.py saida.json (precisa de pillow, numpy e opencv)
import cv2, json, numpy as np
from PIL import Image
import sys
D=""; out={}
for d in range(1,152):
    im=Image.open(f'assets/wild/{d}.webp').convert('RGBA').resize((160,160))
    a=np.array(im)[:,:,3]; m=(a>110).astype('uint8')
    m=cv2.resize(m*255,(640,640),interpolation=cv2.INTER_CUBIC); m=(m>127).astype('uint8')
    cs,_=cv2.findContours(m,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_NONE); p=''
    for c in cs:
        if cv2.contourArea(c)<260: continue
        q=cv2.approxPolyDP(c,2.6,True)[:,0,:]
        if len(q)<3: continue
        q=np.round(q/4).astype(int); pts=[q[0]]
        for z in q[1:]:
            if (z!=pts[-1]).any(): pts.append(z)
        s=f'M{pts[0][0]} {pts[0][1]}l'; prev=pts[0]; seg=[]
        for z in pts[1:]: seg.append(f'{z[0]-prev[0]} {z[1]-prev[1]}'); prev=z
        p+=s+' '.join(seg).replace(' -','-')+'z'
    out[d]=p
print(sum(map(len,out.values())), max(map(len,out.values())), min(map(len,out.values())))
json.dump(out,open(sys.argv[1],'w'))
