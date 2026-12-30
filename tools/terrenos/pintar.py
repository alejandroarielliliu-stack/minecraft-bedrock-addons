"""Pixel art original y reproducible de Pelagos. Las teselas usan un dominio periódico 32×32."""
import math
import json
import numpy as np
from scipy.ndimage import map_coordinates
from PIL import Image
from catalogo import ROOT,RP,CAT,write

N=32
Y,X=np.mgrid[0:N,0:N]
def rgb(s):return np.array(list(bytes.fromhex(s)),dtype=np.uint8)
def colors(s):return np.array([rgb(c) for c in s.split()])
# Sombra mineral, tonos intermedios y reflejo húmedo.
palettes={
1:'b29a72 c7b68c d9c89c e3d4aa ebdfb8 f3e9c7 fff4d7',
2:'a78b68 c5aa81 d6c099 e0cda6 e9d9b3 f5e6ca fff6dd',
3:'78664f 948162 aa9978 bfab87 cdbc96 e0cfa8 f2e4bf',
4:'594f42 736448 907852 ab9466 c3ad79 d5c38e e8dbac',
5:'193f3e 23544b 336957 467e61 6f9a68 99b975 bad387',
6:'2b3e40 3b5154 526962 638072 849486 9fada1 c0c9b0',
7:'171a28 262736 353447 464353 55535f 6a6570 9d8878',
8:'7e6548 9e815b b59565 c5a974 d2b985 dec997 ecdba9',
9:'735d40 90724b ab8c5f b99e6b c7ae77 d6c18b ecd39c',
10:'665139 806344 967549 ad8950 c2a064 d2b87a e9d496',
11:'253633 39483e 4b5a48 626d51 7c8359 9da171 c1bc8d',
12:'23352d 36462d 455831 617334 7f9141 9aad4b bac464',
13:'23382d 344d2c 4a6632 5f8038 81a044 9fb54b bccf64',
14:'242e31 303d3d 475449 5e6756 747f69 92957b b0b496',
15:'967459 b79374 c9ab85 d9c299 e5d0a9 eeddb9 faedce',
16:'815f50 9e7963 b7977e c6ab90 d4bba0 e5ceb0 f6e5c6',
17:'571e33 79253b 9b2b3a b9393d d24c3d e56344 f98c54',
18:'3d1d32 602038 842436 992d3b b33840 d55243 ed754d',
19:'674b42 85614c 9e785b b8926c caa778 ddbd8d f0d5ac',
20:'3e303b 503f48 69525a 806763 967f70 b19984 cfb099',
21:'572f2d 753e34 92503a ad6344 c78255 dc9c63 ebbe83',
}
P={i:colors(s) for i,s in palettes.items()}
def noise(w,h=None):
    h=h or w
    return map_coordinates(rng.standard_normal((h,w)),[Y*h/N,X*w/N],order=3,mode='grid-wrap')
def tone(i,z):
    return P[i][np.clip(np.rint(z).astype(int),0,6)]
def dot(a,x,y,c):a[round(y)%32,round(x)%32]=c
def stamp(a,x,y,lines,pal,rot=0):
    s=np.rot90(np.array([list(row) for row in lines]),rot)
    for v,row in enumerate(s):
        for u,n in enumerate(row):
            if n!='.':dot(a,x+u,y+v,pal[int(n)])
def sand(i,side):
    # Pequeños cordones de corriente y glints agrupados en medias lunas.
    phase=Y*math.pi*2/32*rng.integers(3,6)+.65*noise(2)+.23*noise(4)
    f=.42*noise(5,7)+.25*noise(12)+.23*noise(19)+.41*rng.standard_normal(X.shape)
    if not side:f+=.52*np.cos(phase)+.18*np.cos(2*phase-.5)
    else:f+=.43*noise(3,13)-.27
    a=tone(i,3.25+f)
    for _ in range(36):
        x,y=rng.integers(0,N,2)
        dark=rng.integers(1,4);dot(a,x,y,P[i][dark])
        if rng.random()<.56:dot(a,x,y-1,P[i][min(6,dark+3)])
        if rng.random()<.27:dot(a,x+1,y,P[i][dark+1])
    if i==2 and not side:
        # Trozos de concha en abanico y un opérculo.
        ivory=colors('ab7853 dca677 f4c298 fbe1b8 fff6d9')
        for j in range(2):
            stamp(a,3+16*j+rng.integers(-2,5),rng.integers(2,25),['.3443.','343434','032320','.0210.','..30..'],ivory,rng.integers(4))
        x,y=rng.integers(3,27,2)
        stamp(a,x,y,['.343.','42123','13141','.030.','..0..'],colors('946947 cc9875 d8a581 f5d1a5 fff5d7'),rng.integers(4))
    if i==9 and not side:
        leaf=colors('705a36 887331 98862c b7a734 e4c651')
        for _ in range(4):
            x,y=rng.integers(1,26,2)
            stamp(a,x,y,['....3','...32','..421','.320.','21...','0....'],leaf,rng.integers(4))
    if i==16:
        for j in range(17):
            x,y=rng.integers(0,N,2)
            stamp(a,x,y,['.54.','4332','.10.'] if j%3==0 else ['43','10'],P[i],rng.integers(4))
    return a
def rock(i,side):
    # Distancia a los bordes de fractura. La semilla de cada cara vuelve en el mosaico vecino.
    nx,ny=(3,6) if side else (4,4)
    x=X+.86*noise(3)+.22*noise(9)
    y=Y+.88*noise(3)+.25*noise(12)
    centers=np.stack(np.mgrid[:ny,:nx][::-1],axis=-1).reshape(-1,2)+rng.uniform(.03,.97,(nx*ny,2))
    l=[]
    for u,v in centers:
        dx=(x-u*N/nx+16)%N-16;dy=(y-v*N/ny+16)%N-16
        l.append(np.hypot(dx,dy*(ny/nx)**.74))
    l=np.array(l)
    ids=l.argmin(axis=0)
    near,sec=np.partition(l,1,axis=0)[:2]
    edge=sec-near
    pit=np.clip(1.13-edge/1.27,0,1)*(.68+np.clip(noise(4)*.55,0,.57))
    planes=rng.normal(0,.5,len(l))[ids]
    f=3.32+.44*noise(4,6)+.32*noise(10)+.28*noise(21)+.25*rng.standard_normal(X.shape)+planes
    if side:
        scallop=Y+1.2*noise(2)+.47*noise(7)+.19*noise(12)
        band=(scallop+rng.integers(8))%8
        f+=.46*np.cos(band*.785)+.69*(band<.95)-.67*(band>6.8)
    f-=1.32*pit
    f+=.78*np.roll(pit,-1,axis=0)+.29*np.roll(pit,-1,axis=1)
    a=tone(i,f)
    if i==4:
        # Alvéolos de un arrecife antiguo.
        for _ in range(20):
            x,y=rng.integers(0,N,2)
            stamp(a,x,y,['.443.','31013','20122','.565.'] if rng.random()>.72 else ['21','45'],P[i])
    if i==7:
        sulfur=colors('573737 875030 b8712f e3a341 f8d469 f9eb98')
        streak=np.abs(noise(3)+.16*noise(9))
        keep=(streak<.24)&(noise(4)>-.19)
        a[keep]=sulfur[np.clip(np.round(4.6-16*streak[keep]+rng.normal(size=keep.sum())),0,5).astype(int)]
    return a
def turf(i):
    a=tone(i,2.3+.78*noise(4)+.56*noise(12)+.38*noise(22))
    for _ in range(170):
        x,y=rng.integers(0,32,2)
        size=rng.integers(1,5)
        direct=rng.choice([-1,1])
        j=rng.integers(0,4)
        for l in range(size):
            dx=direct*round(1.5*l/size)
            dot(a,x+dx,y-l,P[i][min(6,j+l)])
            if l==1:dot(a,x+dx-direct,y-l,P[i][j])
    if i==5:
        c=colors('224b3b 90452c ce6937 ee9850 ffcb65 ffe199')
        for _ in range(3):
            x,y=rng.integers(0,N,2)
            stamp(a,x,y,['.44.','3133','3122','.20.'],c)
            stamp(a,x+4,y+2,['43','12'],c)
    if i==12:
        c=colors('433e21 6c5621 957729 bc9b31 d5bf4e f4d465')
        for j in range(5):
            u,v=rng.integers(0,N,2)
            for n in range(24):
                x=u+round(2.5*np.sin(n/4+j)+n*.39)
                y=v+n
                dot(a,x+1,y,c[0]);dot(a,x,y,c[2+n%3]);dot(a,x-1,y,c[4])
                if n%6==2:dot(a,x+2,y+1,c[2]);dot(a,x+3,y+1,c[3])
    return a
def grass(i):
    # Cruz con alfa binaria. El tallo conserva el contacto con el plano del lecho.
    a=np.zeros((N,N,4),'u1')
    c=colors('42152b 651926 862333 ab2935 d23733 eb4936 fa653a ff8d49 ffb95e')
    h=[13,22,31][i-22]
    for j in range([22,20,17][i-22]):
        length=rng.integers(max(4,h//3),h+1);x=rng.integers(4,28)
        flow=rng.uniform(-6,7)+1.2
        tint=int(rng.integers(-2,1)) if j<10 else rng.integers(-1,2)
        size=rng.uniform(1.15,2.6)
        for k in range(length):
            v=k/length
            center=x+math.sin(5*v+j)*v*2.4+flow*v*v
            width=max(1,round(size*(1-v**3)))
            if i==24 and .58<v<.92 and j%3==0:width+=1
            for b in range(width):
                xx=round(center)+b
                if not 0<=xx<32:continue
                lum=1+v*5+tint+int(b==0)
                if i==24 and j%3==0 and v>.65:lum+=1
                a[31-k,xx,:3]=c[min(8,max(0,int(lum)))];a[31-k,xx,3]=255
    return a
def paint(i,mode,v):
    global rng
    rng=np.random.default_rng(3126+1000*i+v*713+{'top':13,'side':7,'bottom':9}[mode])
    if i>=22:return grass(i)
    if i in [1,2,8,9,15,16]:return sand(i,mode=='side')
    if i in [5,12,13,17,18]:
        if mode=='top':return turf(i)
        b={5:3,12:10,13:11,17:19,18:19}[i]
        a=rock(b,mode=='side')
        if mode=='bottom':return a
        take=Y<(8+.22*noise(7)+1.8*noise(5,1)+2*noise(10,1)+1.8*noise(19,1))
        edge=np.roll(take,1,axis=0)&~take
        a[edge]=(a[edge]*.67).astype('u1')
        t=turf(i)
        a[take]=t[take]
        return a
    return rock(i,mode=='side')
def generate():
    folder=RP/'textures/blocks/pelagos'
    folder.mkdir(exist_ok=True,parents=True)
    aliases={};records={};paths={}
    for i,(name,*_) in CAT.items():
        modes=['top'] if i>=22 else ['top','side','bottom'] if i in (5,12,13,17,18) else ['top','side']
        entry={};example={}
        for mode in modes:
            key='pt_'+name+'_'+mode
            alts=[]
            for variant in range(1 if mode=='bottom' else 3):
                leaf=f'{name}_{mode}_{variant}'
                path=folder/(leaf+'.png')
                Image.fromarray(paint(i,mode,variant)).save(path,optimize=True)
                if variant==0:example[mode]=str(path)
                alts.append({'path':'textures/blocks/pelagos/'+leaf,'weight':1})
            entry[mode]=key
            aliases[key]={'textures':{'variations':alts} if len(alts)>1 else alts[0]['path']}
        for d in [entry,example]:
            d.setdefault('side',d['top']);d.setdefault('bottom',d['top'])
        records[i]=entry;paths[i]=example
    atlas=RP/'textures/terrain_texture.json'
    old=json.loads(atlas.read_text(encoding='utf8'))
    assert old['texture_name']=='atlas.terrain'
    old['texture_data'].update(aliases)
    write(atlas,old)
    link=ROOT.parent/'subnautica_1to1/taller6'
    if link.is_dir():write(link/'tiles.json',paths)
    print('Teselas',len(list(folder.glob('*.png'))))
    return records
if __name__=='__main__':generate()
