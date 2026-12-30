"""Rebuild the observatory's visual maps; no runtime network dependency.

Python 3, numpy, scipy, Pillow (libwebp), ffmpeg. Sources are explicit and
SHA-256 pinned. Run: python tools/art/build_textures.py [--cache /path/to/cache]
The cache is outside the repo by default; only the baked artwork is shipped.
"""
from pathlib import Path
import argparse, hashlib, subprocess, urllib.request, tempfile
import numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public' / 'assets'
N = 1024
SEED = 24173
ORIGIN = 'https://dl.polyhaven.org/file/ph-assets/'
SCANS = (
 ('dark', 'dark_rock', ('7e1148b1749b2200de463b943d4c8994bb24467c96418aa3c283bf65c30e7300','0693d68d1a01b07389c7db22f56f9519ef572135bc2c1e59afbcdb6f52130fcc','face3801e899586af4868008705fcd5fe7a587aae88a13f18aadc3b2568300ca')),
 ('sand', 'sand_03', ('e72144f9d7b81bdb7bbdb34222b53431738dcef79346dd89412d2abd541e4d30','1bde5f49ea78f94bcad73592696bf3949711c4ac197133b710c0c8521b6e996b','6b497a5f4aaa6b8a6ffc35eb840c2ca3050db17eec7980426c531355a84704fa')),
)

def source(path, suffix, digest):
    if not path.exists():
        with urllib.request.urlopen(ORIGIN+suffix, timeout=60) as r:
            path.write_bytes(r.read())
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f'Source hash mismatch: {path.name}')
    return path

def save(path, arr, q=86):
    arr=np.uint8(np.clip(arr,0,255)+0.499)
    Image.fromarray(arr).save(OUT/path, 'WEBP', quality=q, method=6)

def scanned(cache):
    for label, asset, checks in SCANS:
        mat='basalt' if label=='dark' else label
        for upstream, slot, dest, checksum in zip(('Diffuse','nor_gl','arm'),('diff','nor_gl','arm'),('color','normal','orm'),checks):
            path=source(cache/f'{label}-{upstream}.img',f'Textures/jpg/1k/{asset}/{asset}_{slot}_1k.jpg',checksum)
            data=np.array(Image.open(path).convert('RGB')).astype('f4')
            if dest=='color':
                y=data@np.array([.2126,.7152,.0722],dtype='f4')
                if label=='dark':
                    # Silvered volcanic stone; preserve the relief but open the toe.
                    v=12+1.50*y
                    data=np.stack((v*1.01+2,v,v*.97),axis=-1)+(data-y[...,None])*.14
                else:
                    v=13+1.30*y
                    data=np.stack((v*1.22,v*.90,v*.63),axis=-1)+(data-y[...,None])*.21
            elif dest=='orm':
                data[...,2]=0  # dielectric minerals; don't keep JPEG cross-channel bleed.
            save(f'materials/{mat}-{dest}.webp',data,90 if dest=='normal' else 82)

def bronze():
    rng=np.random.default_rng(SEED)
    def noise(sigma):
        v=gaussian_filter(rng.normal(size=(N,N)),sigma,mode='wrap')
        return (v-v.mean())/(v.std()+1e-8)
    fine=noise(.65); medium=noise(12); slow=noise(62); pits=noise(2.5)
    alloy=np.clip(.55 + .17*medium + .10*slow,0,1)
    patina=np.clip((slow*.38+medium*.28+pits*.22-.34)*1.3,0,.83)
    brush=noise((.52,12))*2 + noise((8,.9))*1.5
    # Finely abraded directional scratches; wrap each mark across tile boundaries.
    scr=Image.new('L',(N,N)); pen=ImageDraw.Draw(scr)
    for _ in range(1250):
        x,y=rng.integers(0,N,2); length=rng.uniform(3,53); ang=rng.choice([.08,1.77,2.1])+rng.normal(0,.15)
        dx,dy=length*np.cos(ang),length*np.sin(ang); k=int(rng.uniform(24,240))
        for ox in (-N,0,N):
            for oy in (-N,0,N):
                pen.line((x+ox,y+oy,x+dx+ox,y+dy+oy),fill=k,width=1)
    scratch=gaussian_filter(np.asarray(scr).astype('f4')/255,.5,mode='wrap')
    corrosion=np.clip((pits-1.6)*.8,0,1)*patina
    lay=(alloy[...,None]*np.array([49,42,29])+np.array([112,73,37]))
    color=lay*(1-patina[...,None])+(np.array([56,79,66])+5*medium[...,None])*patina[...,None]
    color+=(fine*5 + brush - corrosion*19 + scratch*45)[...,None]
    h=.5*medium+.38*slow+.13*noise(1.7)+.035*fine-.32*scratch-.30*corrosion
    # OpenGL tangent-space; increasing image rows point toward -V.
    nx=-.82*(np.roll(h,-1,1)-np.roll(h,1,1)); ny=.82*(np.roll(h,-1,0)-np.roll(h,1,0))
    n=np.stack((nx,ny,np.ones_like(ny)),axis=-1); n/=np.linalg.norm(n,axis=-1)[...,None]
    orm=np.stack((.97-.16*corrosion,.38+.39*patina+.035*medium+.02*fine-.2*scratch,.92-.68*patina),axis=-1)
    save('materials/bronze-color.webp',color); save('materials/bronze-normal.webp',127.5+127.5*n,91)
    save('materials/bronze-orm.webp',orm*255,85)

def panorama(cache):
    p=source(cache/'sky.hdr','HDRIs/hdr/2k/qwantani_dusk_2_puresky_2k.hdr','440d1b5d29c79bea0985a13777642df6829e80399602a9d5f39bc20203ae6d1b')
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(p),'-vframes','1','-f','rawvideo','-pix_fmt','gbrpf32le','-threads','1','pipe:1'])
    x=np.frombuffer(raw,'<f4').reshape(3,1024,2048).transpose(1,2,0)[...,[2,0,1]]
    lum=x@np.array([.34,.53,.13]); high=np.clip(np.log2(np.maximum(lum,.1)),-1.2,3.8)
    # Map real cloud luminance into warm atmosphere and keep soft shadow detail.
    knots=[-1.2,-.6,0,.65,1.5,2.5,3.8]
    colors=np.array([[45,57,76],[67,74,89],[106,95,96],[159,118,99],[207,145,103],[246,182,115],[255,213,154]])
    c=np.stack([np.interp(high,knots,colors[:,i]) for i in range(3)],axis=-1)
    dusk=x[...,0]/(x[...,2]+.01)
    c+=np.clip(dusk-1,-1,1.2)[...,None]*np.array([10,-2,-7])
    save('sky.webp',c,90)

def dial():
    # A true transparent engraving, not a stuck-on opaque badge.
    # All marks, including Roman numerals, are authored line segments (no font).
    S=2048; C=S/2; im=Image.new('RGBA',(S,S)); d=ImageDraw.Draw(im)
    gold=(219,185,120,225); gold2=(151,116,67,180); bright=(239,207,144,236)
    def pt(r,a):return (C+r*np.cos(a), C+r*np.sin(a))
    def ring(r,col,w): d.ellipse((C-r,C-r,C+r,C+r),outline=col,width=w)
    for r,w,c in [(942,5,gold),(925,1,bright),(901,3,gold2),(833,3,gold),(819,1,bright),(802,2,gold2),(742,3,gold),(729,1,gold2),(716,2,gold),(552,2,gold2),(349,2,gold2),(114,4,bright),(100,2,gold2)]:
        ring(r,c,w)
    for i in range(360):
        a=2*np.pi*i/360; major=i%30==0; mid=i%5==0
        rr=844 if major else 865 if mid else 884
        d.line([pt(rr,a),pt(920,a)],fill=bright if mid else gold2,width=4 if major else 2 if mid else 1)
    nums=['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI']
    glyphs={'I': [[(0,-9),(0,9)]], 'V':[[(-6,-9),(0,9),(6,-9)]], 'X':[[(-6,-9),(6,9)],[(6,-9),(-6,9)]]}
    for i,num in enumerate(nums):
        a=2*np.pi*i/12-np.pi/2; x,y=pt(774,a); sc=1.65; tangent=np.array([-np.sin(a),np.cos(a)]); radial=np.array([np.cos(a),np.sin(a)])
        for k,ch in enumerate(num):
            for stroke in glyphs[ch]:
                p=[np.array([x,y])+sc*((px+(k-(len(num)-1)/2)*13)*tangent-py*radial) for px,py in stroke]
                d.line([tuple(v) for v in p],fill=bright,width=3)
    for i in range(24):
        a=2*np.pi*i/24
        length=688 if i%6==0 else 540 if i%3==0 else 285
        w=.08 if i%3==0 else .045
        d.polygon([pt(115,a-w),pt(length,a),pt(115,a+w)],outline=gold,fill=(113,84,48,75))
        d.line([pt(126,a),pt(length*.92,a)],fill=gold2,width=2)
        d.ellipse([*pt(709,a)-np.array([3,3]),*pt(709,a)+np.array([3,3])],fill=gold)
    for i in range(12):
        # Epicycle traces interlace the radial engraving.
        a=2*np.pi*i/12
        d.line([pt(400+120*np.cos(t),a+.38*np.sin(t)) for t in np.linspace(0,2*np.pi,160)],fill=(180,143,84,130),width=2)
    im.resize((1024,1024),Image.Resampling.LANCZOS).save(OUT/'armillary-dial.webp','WEBP',quality=90,method=6,alpha_quality=100)

if __name__=='__main__':
    a=argparse.ArgumentParser(); a.add_argument('--cache',type=Path,default=Path(tempfile.gettempdir())/'aurelius-art-src'); cache=a.parse_args().cache
    cache.mkdir(parents=True,exist_ok=True); (OUT/'materials').mkdir(parents=True,exist_ok=True)
    scanned(cache); bronze(); panorama(cache); dial()
