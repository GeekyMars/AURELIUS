"""Generate the original Meridian relief, a glTF 2.0 binary, with stdlib only.

Y up, +Z relief face, floor pivot; materials use linear RGB. Axially stepped
stone, inlaid pilaster, bevelled oculus, fine cuneiform-like calibration marks,
two horizon arcs and a graduated fan. No third-party models, textures or fonts.
"""
import json, math, struct
from pathlib import Path
from collections import defaultdict
OUT=Path(__file__).resolve().parents[2]/'public/assets/portal-relief.glb'
G=defaultdict(list)
def tri(mat,a,b,c):G[mat].append((a,b,c))
def quad(mat,a,b,c,d):tri(mat,a,b,c);tri(mat,a,c,d)
def box(mat,x0,y0,x1,y1,z0,z1):
    prism(mat,[(x0,y0),(x1,y0),(x1,y1),(x0,y1)],z0,z1)
def prism(mat,p,z0,z1):
    if sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(p,p[1:]+p[:1]))<0:p=list(reversed(p))
    lo=[(*a,z0) for a in p];hi=[(*a,z1) for a in p]
    for i in range(1,len(p)-1):tri(mat,lo[0],lo[i+1],lo[i]);tri(mat,hi[0],hi[i],hi[i+1])
    for i in range(len(p)):
        j=(i+1)%len(p);quad(mat,lo[i],lo[j],hi[j],hi[i])
def arc(mat,x,y,r0,r1,z,a,b,n,zout=None):
    if zout is None:zout=z
    def p(r,t,k):return(x+r*math.cos(t),y+r*math.sin(t),k)
    for i in range(n):
        t=a+(b-a)*i/n;u=a+(b-a)*(i+1)/n
        quad(mat,p(r0,t,z),p(r1,t,zout),p(r1,u,zout),p(r0,u,z))
def ring(mat,x,y,r0,r1,z,n=60,zout=None):arc(mat,x,y,r0,r1,z,0,2*math.pi,n,zout)
def frustum(mat,y0,y1,w0,w1,d,z0=.022):
    p=[(-w0/2,y0,z0),(w0/2,y0,z0),(w1/2,y1,z0),(-w1/2,y1,z0)];q=[(x,y,d) for x,y,z in p]
    for i in range(4):
        j=(i+1)%4; quad(mat,p[i],p[j],q[j],q[i])
    quad(mat,*q);quad(mat,*reversed(p))
def ray(mat,x,y,a,r0,r1,w,z):
    dx,dy=math.cos(a),math.sin(a);tx,ty=-dy,dx
    def p(r,t):return (x+r*dx+t*tx,y+r*dy+t*ty)
    v=[p(r0,0),p(r0+.04,w*.62),p(r1-.10,w),p(r1,0),p(r1-.10,-w),p(r0+.04,-w*.62)]
    prism(mat,v,z,z+.010)
    up=(x+(r0+r1)*.5*dx,y+(r0+r1)*.5*dy,z+.027)
    for i,k in enumerate(v):tri(mat,(*v[(i+1)%len(v)],z+.010),(*k,z+.010),up)
P=math.pi; cy=2.12
# Chamfered basalt backdrop, paired cut-wire bronze edges.
outline=[(-.91,.08),(.91,.08),(1,.19),(1,3.54),(.78,3.76),(-.78,3.76),(-1,3.54),(-1,.19)]
prism('Nightstone',outline,0,.065)
frustum('Hewn basalt',.20,3.48,1.81,1.67,.086)
for side in [-1,1]:
    def X(x): return side*x
    for j in range(3):
        x=.80+j*.06
        box('Pale inlay' if j==1 else 'Patinated edge',min(X(x),X(x+.014)),.28,max(X(x),X(x+.014)),3.45-j*.04,.071,.104)
# Narrow flutes taper from left/right edges and carry metallic tips.
for i in range(-13,14):
    x=i*.056; b=.38+.21*abs(i)/13;t=3.48-.22*abs(i)/13
    prism('Hewn basalt' if i%2 else 'Nightstone',[(x-.020,b+.06),(x,b),(x+.020,b+.06),(x+.020,t-.08),(x,t),(x-.020,t-.08)],.084,.112)
for ya,yb,w0,w1 in [(0,.08,1.95,2),(.08,.14,2,1.93),(.14,.20,1.88,1.85),(3.48,3.56,1.91,1.82),(3.56,3.66,1.82,1.63),(3.66,3.8,1.62,1.41)]:
    frustum('Weathered bronze' if ya in (.08,3.56) else 'Hewn basalt',ya,yb,w0,w1,.125)
# Concentric, stepped oculus at eye level.
for mat,a,b,z,z2 in [('Weathered bronze',.01,.50,.117,.117),('Pale inlay',.43,.451,.143,.143),('Patinated edge',.353,.423,.127,.146),('Weathered bronze',.314,.354,.153,.127),('Pale inlay',.305,.315,.154,.153)]:
    ring(mat,0,cy,a,b,z,zout=z2)
for i in range(32):
    a=2*P*i/32
    # Long rays stretch vertically, stop inside the doorframe horizontally.
    reach=min(1.05/max(abs(math.sin(a)),.03),.744/max(abs(math.cos(a)),.03),1.08)
    ray('Weathered bronze' if i%4 else 'Pale inlay',0,cy,a,.472,reach*(1 if i%2==0 else .90),.021 if i%2==0 else .010,.121)
# Inverted spire below; eyebrow above.
for k in range(3):
    half=.47-.11*k
    prism('Patinated edge' if k%2==0 else 'Weathered bronze',[(-half,.80+.10*k),(0,.30+.12*k),(half,.80+.10*k),(half,.85+.10*k),(0,.38+.12*k),(-half,.85+.10*k)],.112,.130+k*.002)
for i in range(60):
    a=2*P*i/60; r0=.379 if i%5 else .364
    arc('Pale inlay',0,cy,r0,.410,.160,a-.006,a+.006,1)
# A softly faceted warm metal lens, rounded through several cross sections.
for i in range(8):
    a=P*.5*(i+.001)/8;b=P*.5*(i+1)/8
    ring('Weathered bronze' if i<6 else 'Pale inlay',0,cy,.298*math.sin(a),.298*math.sin(b),.156+.065*math.cos(a),48,.156+.065*math.cos(b))
for i in range(4):
    a=P*i/2+P/4;r=.62;cx,yy=r*math.cos(a),cy+r*math.sin(a)
    for j in range(4):
        t=2*P*j/4;u=2*P*(j+1)/4
        tri('Pale inlay',(cx+.033*math.cos(t),yy+.033*math.sin(t),.163),(cx+.033*math.cos(u),yy+.033*math.sin(u),.163),(cx,yy,.189))
# Mineral notches under the cap, readable in reflected light.
for i in range(19):
    x=(i-9)*.076
    prism('Pale inlay',[(x-.014,3.36),(x+.014,3.36),(x+.006,3.22-(.045 if i%3==0 else 0))],.11,.123)
materials={
    'Nightstone':([.045,.047,.048],.09,.75),
    'Hewn basalt':([.070,.064,.059],.13,.68),
    'Weathered bronze':([.48,.239,.081],.72,.40),
    'Patinated edge':([.119,.126,.094],.62,.56),
    'Pale inlay':([.73,.46,.17],.77,.33),
}
blob=bytearray();views=[];acc=[];primitives=[]
def insert(data,target,component,n,ty,mn=None,mx=None):
    while len(blob)%4:blob.append(0)
    off=len(blob);blob.extend(data);vi=len(views);views.append({'buffer':0,'byteOffset':off,'byteLength':len(data),'target':target})
    a={'bufferView':vi,'componentType':component,'count':n,'type':ty}
    if mn is not None:a.update(min=mn,max=mx)
    acc.append(a);return len(acc)-1
for mat,faces in G.items():
    pairs=[]; ids={}; inds=[]
    for a,b,c in faces:
        ax,ay,az=[b[i]-a[i] for i in range(3)];bx,by,bz=[c[i]-a[i] for i in range(3)]
        no=(ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx);ll=math.sqrt(sum(v*v for v in no))
        if ll<1e-10:continue
        no=tuple(round(v/ll,6) for v in no)
        for p in (a,b,c):
            k=(tuple(round(v,6) for v in p),no)
            if k not in ids:ids[k]=len(pairs); pairs.append(k)
            inds.append(ids[k])
    pp,nn=zip(*pairs); mn=[min(p[i] for p in pp) for i in range(3)];mx=[max(p[i] for p in pp) for i in range(3)]
    p=insert(b''.join(struct.pack('<3f',*k) for k in pp),34962,5126,len(pp),'VEC3',mn,mx)
    n=insert(b''.join(struct.pack('<3f',*k) for k in nn),34962,5126,len(nn),'VEC3')
    q=insert(struct.pack('<'+'H'*len(inds),*inds),34963,5123,len(inds),'SCALAR')
    primitives.append({'attributes':{'POSITION':p,'NORMAL':n},'indices':q,'material':list(materials).index(mat)})
doc={'asset':{'version':'2.0','generator':'AURELIUS Reborn / Meridian workshop'},'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'name':'Meridian relief','mesh':0}],'meshes':[{'name':'Meridian relief','primitives':primitives}], 'materials':[{'name':name,'pbrMetallicRoughness':{'baseColorFactor':[*rgb,1],'roughnessFactor':rough,'metallicFactor':metal}} for name,(rgb,metal,rough) in materials.items()],'buffers':[{'byteLength':len(blob)}],'bufferViews':views,'accessors':acc}
j=json.dumps(doc,separators=(',',':')).encode();j+=b' '*(-len(j)%4);blob+=b'\0'*(-len(blob)%4)
OUT.parent.mkdir(parents=True,exist_ok=True)
OUT.write_bytes(struct.pack('<4sII',b'glTF',2,28+len(j)+len(blob))+struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(blob),b'BIN\0')+blob)
print(OUT.name,OUT.stat().st_size,'bytes',sum(len(p) for p in G.values()),'triangles')
