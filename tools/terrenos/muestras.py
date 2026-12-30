"""Catálogo de materiales. Proyección ortográfica de la misma función que pinta las caras."""
from pintar import paint, CAT, Image, np
from PIL import ImageDraw,ImageFont
from functools import lru_cache
from pathlib import Path

@lru_cache(128)
def tex(i,m):return paint(i,m,0)
def cube(im,i,cx,cy,r):
    # Coordenadas del rombo superior. La proyección vertical del cubo mide 2r.
    y,x=np.mgrid[-r:r+1,-r:r+1]
    x=(x+.5)/r;y=(y+.5)/r
    t=tex(i,'top');s=tex(i,'side')
    u=x*.5+y+1;v=y+1-x*.5
    left=(x<0)
    up=(u<1)&(v<1)
    sy=y+abs(x)*.5
    ok=up&(u>=0)&(v>=0)|(~up&(sy>=0)&(sy<1))
    xy=lambda a:np.floor(32*a).astype(int).clip(0,31)
    c=np.where(up[...,None],t[xy(v),xy(u)],s[xy(sy),xy(np.where(left,x+1,x))])
    c=c*np.where(up,1.04,np.where(left,.86,.66))[...,None]
    im.paste(Image.fromarray(c.clip(0,255).astype('u1')),(cx-r,cy-r),Image.fromarray(ok.astype('u1')*255))
def gallery(dest):
    im=Image.new('RGB',(1816,1558),'#061721')
    d=ImageDraw.Draw(im);fg='#ebf6f3';dim='#94b2ba'
    def label(x,y,t,n,c=fg,face='latobold',anchor='lm'):
        path={'latobold':'Lato-Bold','reg':'Lato-Regular','heavy':'Lato-Black','mono':'consolab'}[face]
        font=ImageFont.truetype('C:/Windows/Fonts/'+path+'.ttf',n)
        d.text((x,y),t,font=font,fill=c,anchor=anchor)
    label(52,52,'P E L A G O S     /     R 0 6',23,'#7de8d0','heavy')
    label(52,120,'Materiales del fondo marino',56,fg,'heavy')
    label(1760,53,'EDICIÓN BEDROCK',21,dim,'heavy','rm')
    label(1760,121,'21 sustratos   /   3 plantas   /   140 texturas',28,fg,'latobold','rm')
    for j,(name,sub,c) in enumerate([('Safe Shallows','Arena clara, caliza y pozos térmicos','#ffda8d'),('Kelp Forest','Limo, raíces y roca cubierta de musgo','#73ebaf'),('Grassy Plateaus','Estratos, cornisas y praderas rojas','#ffa28d')]):
        y=190+337*j
        d.line((52,y,1762,y),'#28505a',2)
        label(53,y+45,name,34,c,'heavy')
        label(1760,y+45,sub,25,dim,'reg','rm')
        for k in range(7):
            i=j*7+k+1;cx=174+244*k
            cube(im,i,cx,y+168,84)
            words=CAT[i][1].split(' ')
            if len(CAT[i][1])>18:
                m=min(range(1,len(words)),key=lambda v:abs(len(' '.join(words[:v]))-len(' '.join(words[v:]))))
                labels=[' '.join(words[:m]),' '.join(words[m:])]
            else:labels=[CAT[i][1]]
            for n,t in enumerate(labels):label(cx,y+282+26*n,t,23,fg,'latobold','mm')
    y=1201
    d.line((52,y,1762,y),'#28505a',2)
    label(52,y+47,'Hierba roja',34,'#ffa28d','heavy')
    label(1760,y+46,'Tres alturas de mata   /   Sin colisión   /   Agua entre las hojas',25,dim,'reg','rm')
    for j in range(3):
        cx=330+j*570
        for k in range(3):
            pixels=paint(22+j,'top',k).repeat(4,axis=0).repeat(4,axis=1)
            t=Image.fromarray(pixels)
            im.paste(t,(cx-64+(k-1)*116,y+76),t.getchannel('A'))
        d.line((cx-186,y+204,cx+186,y+204),'#884948',2)
        label(cx,y+241,CAT[22+j][1],24,fg,'latobold','mm')
    d.line((52,1483,1762,1483),'#28505a',2)
    label(52,1519,'Muestra de las caras superiores y laterales del paquete de recursos',22,dim,'reg')
    label(1760,1519,'32 × 32 px   /   R06',22,'#7de8d0','mono','rm')
    im.save(dest)
if __name__=='__main__':
    import sys
    gallery(Path(sys.argv[1]) if len(sys.argv)>1 else Path('Materiales_R06.png'))
