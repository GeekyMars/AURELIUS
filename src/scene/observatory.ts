import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {batch,mesh,disposeObject,type Atlas,type Placement,type Quality} from './studio'

export const SUN=new T.Vector3(.088,.286,-1).normalize()
function panel(points:number[][],d:number) {
 const sh=new T.Shape();points.forEach(([x,y],i)=>{if(!i)sh.moveTo(x,y);else sh.lineTo(x,y)});sh.closePath()
 return new T.ExtrudeGeometry(sh,{depth:d,bevelEnabled:true,bevelSegments:1,bevelSize:.045,bevelThickness:.045,steps:1})
}
export function hall(root:T.Group,a:Atlas,base:string,refresh:()=>void){
 let closed=false
 const slabs:Placement[]=[],seams:Placement[]=[],reliefs:Placement[]=[],stoneFins:Placement[]=[],lights:Placement[]=[]
 // Each floor slab is geometry, not a texture drawn on a horizontal backdrop.
 for(let iz=-3;iz<=5;iz++)for(let ix=-4;ix<=4;ix++){
  const x=ix*2.5+(iz%2===0?.34:-.34)
  slabs.push({p:[x,-.15,iz*1.98],s:[2.487,.29,1.966]})
 }
 for(const s of [-1,1]){
  seams.push({p:[s*2.83,.002,1.1],s:[.03,.008,18]},{p:[s*2.95,.002,1.1],s:[.012,.008,18]})
  // Tangled-looking highlights are avoided: the gate is an inclined masonry mass
  // with integral narrow ribs and deep, layered rebates toward the opening.
  for(let i=0;i<3;i++){
   const k=i*.38,x=4.77+k,z=-7.65+.32*i
   const pts=[[x,0],[x-.58,8.35-k*.7],[6.1+k,10.7-k],[13.2,10.7-k],[13.2,0]]
   if(s<0)pts.forEach(p=>{p[0]*=-1})
   mesh(root,panel(pts,1.28),i===2?a.charcoal:i===1?a.edge:a.basalt,0,0,z)
  }
  for(let i=0;i<12;i++){
   const x=s*(5.53+i*.30);stoneFins.push({p:[x,4.27,-5.75],s:[.117,8.53,.145]})
  }
  // Grooved long gallery with structural piers on either side of the camera.
  for(let j=0;j<4;j++){
   const z=-3.9+j*3.1,x=7.15+j*.25
   const pts=[[x,0],[x-.8,7.8],[x-.4,9.3],[x+2.4,9.7],[x+2.7,0]]
   if(s<0)pts.forEach(p=>{p[0]*=-1})
   mesh(root,panel(pts,.93),a.basalt,0,0,z)
   for(let i=0;i<5;i++)reliefs.push({p:[s*(x+.13+i*.21),3.25,z+.99],s:[.08,6.45,.09]})
   lights.push({p:[s*(x-.01),1.2,z+1.01],s:[.031,1.8,.035]})
  }
  // Monumental outer pylons anchor the horizon on a different parallax layer.
  const tower=[[11,0],[10.4,7.1],[12.25,8.3],[14,7.8],[14.5,0]]
  if(s<0)tower.forEach(p=>{p[0]*=-1})
  mesh(root,panel(tower,3),a.basalt,0,-.8,-19)
  for(let k=0;k<7;k++){
   const z=-6-k*.63
   slabs.push({p:[s*3.85,-.16-k*.12,z],s:[2,.33,.7]})
  }
 }
 batch(root,new T.BoxGeometry(1,1,1),a.basalt,slabs)
 batch(root,new T.BoxGeometry(1,1,1),a.bronze,seams,false)
 batch(root,new T.BoxGeometry(1,1,1),a.edge,stoneFins)
 batch(root,new T.BoxGeometry(1,1,1),a.charcoal,reliefs)
 batch(root,new T.BoxGeometry(1,1,1),a.slit,lights,false)
 // Independent relief file lets the art direction evolve without rebuilding scene geometry.
 const group=new T.Group();root.add(group)
 new GLTFLoader().load(base+'portal-relief.glb',g=>{
   if(closed){disposeObject(g.scene);return}
   g.scene.position.set(-6.48,.28,-5.52);g.scene.scale.setScalar(1.38)
   const twin=g.scene.clone(true);twin.position.x=6.48;group.add(g.scene,twin);refresh()
 },undefined,()=>{/* masonry remains complete without ornamental attachments */})
 return ()=>{closed=true}
}

function ridges(x:number,z:number){
 const depth=(-z-5)/80
 return -.89+depth*.55+Math.sin(x*.14+z*.12+Math.sin(z*.09)*1.8)*.36
 +Math.pow(Math.max(0, .56+.44*Math.sin(z*.27+x*.038+Math.sin(x*.11+.9)*2)),4)*(1.65+depth*1.9)
 +.19*Math.sin(x*.45-z*.2)*Math.cos(z*.32+x*.12)
}
export function desert(root:T.Group,a:Atlas,q:Quality) {
 const geometry=new T.PlaneGeometry(185,100,q==='low'?80:140,q==='low'?55:92)
 geometry.rotateX(-Math.PI/2);geometry.translate(0,0,-55)
 const pos=geometry.attributes.position,col:number[]=[]
 for(let i=0;i<pos.count;i++){
   const x=pos.getX(i),z=pos.getZ(i),h=ridges(x,z);pos.setY(i,h)
   const slope=ridges(x,z+.25)-ridges(x,z-.25);const n=.82+.17*Math.sin(z*.18+x*.065)+.04*Math.sin(x*.58-z*.22)-T.MathUtils.clamp(slope,-.39,.39)*.55
   col.push(n,n*.78,n*.62)
 }
 geometry.setAttribute('color',new T.Float32BufferAttribute(col,3));geometry.computeVertexNormals();a.sand.vertexColors=true
 const dune=mesh(root,geometry,a.sand);dune.castShadow=false
 // Eroded mesas sit closer than the layered hills; irregular silhouettes,
 // stepped strata and flat face normals reveal their relief in the grazing light.
 const mesas=[[-7.8,-28,3.4,4.7,2.15],[-3.65,-34.5,1.35,5.15,1.05],[5.9,-41,4.65,5.05,2.3],[10.4,-34,3.1,3.9,1.5],[-15,-44,7.3,4.8,3.0]]
 for(const [x,z,r,h,rz] of mesas){
  const n=19,vs:number[]=[],cs:number[]=[],idx:number[]=[]
  const levels=[[0,1.59],[.28,1.17],[.37,1.09],[.39,.98],[.68,.90],[.71,.79],[.91,.73],[.96,.72],[1,.55]]
  for(let j=0;j<levels.length;j++)for(let k=0;k<n;k++){
   const yaw=k/n*Math.PI*2,w=.85+.12*Math.sin(k*2.7+x)+.11*Math.cos(3*yaw+.37*x),[y,sp]=levels[j];
   const summit=.82+.15*Math.sin(2*yaw+.6*x)+.07*Math.cos(4*yaw)
   vs.push(x+Math.cos(yaw)*r*sp*w,-.72+h*y*summit,z+Math.sin(yaw)*rz*sp*w)
   const light=(.65+.24*y+.085*Math.sin(7*y+k*.13))*(j===3||j===5?.88:1);cs.push(light,light*.87,light*.79)
   if(j+1<levels.length){const a0=j*n+k,b=j*n+(k+1)%n;idx.push(a0,a0+n,b+n,a0,b+n,b)}
  }
  for(let k=1;k<n-1;k++){const a=(levels.length-1)*n;idx.push(a,a+k+1,a+k)}
  const rock=new T.BufferGeometry();rock.setAttribute('position',new T.Float32BufferAttribute(vs,3));rock.setAttribute('color',new T.Float32BufferAttribute(cs,3));rock.setIndex(idx);rock.computeVertexNormals()
  const cliff=mesh(root,rock,new T.MeshStandardMaterial({color:0x8e665c,roughness:1,flatShading:true,vertexColors:true,side:T.DoubleSide}));cliff.castShadow=false
 }
 // A set of actually sculpted sandstone ridgelines: each distance layer has
 // its own triangulated face, summit, material, and aerial-perspective hue.
 for(let i=0;i<3;i++){
  const z=-38-i*21,cols=100,verts:number[]=[],inds:number[]=[],color:number[]=[]
  for(let n=0;n<=cols;n++){
   const x=-130+n*260/cols,peak=(Math.sin(x*.083+i*2.2)*.5+.5)**2
   const h=1.95+i*1.14+peak*4.85+(Math.sin(x*.29+i*3)+1)*.43+Math.sin(x*.76)*.18
   for(let j=0;j<4;j++){
    const f=j/3,l=.64+.29*f+.07*Math.sin(x*.21+j+i)
    verts.push(x,-1+(h+1)*f,z+Math.sin(n*.3+i)*1.4+3.4*(1-f));color.push(l,l*.91,l*.84)
   }
   if(n<cols)for(let j=0;j<3;j++){const v=n*4+j;inds.push(v,v+4,v+5,v,v+5,v+1)}
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(verts,3));g.setAttribute('color',new T.Float32BufferAttribute(color,3));g.setIndex(inds);g.computeVertexNormals()
  const m=new T.MeshStandardMaterial({color:[0x785a52,0xa37e6e,0xb18a80][i],side:T.DoubleSide,roughness:.98,vertexColors:true,flatShading:true})
  const o=mesh(root,g,m);o.castShadow=false
 }
}

export function sky(root:T.Group,a:Atlas,scene:T.Scene){
 const shellGeometry=new T.SphereGeometry(160,48,24)
 const fallback=new T.DataTexture(new Uint8Array([165,112,84,255]),1,1);fallback.needsUpdate=true
 const u={uSky:{value:fallback as T.Texture},uReady:{value:0},uSun:{value:SUN.clone()}}
 const sh=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:u,vertexShader:`varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`varying vec3 vDir;uniform sampler2D uSky;uniform vec3 uSun;uniform float uReady;
 float hh(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.54);}float no(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1)),f.x),f.y);}
 void main(){vec3 d=normalize(vDir);float alt=max(0.,d.y);
 vec3 c=mix(vec3(.81,.39,.16),vec3(.12,.17,.22),pow(alt,.52));vec2 uv=vec2(fract(atan(d.z,d.x)*.15915494+.855),asin(clamp(d.y,-1.,1.))*.31830989+.5);
 vec3 photo=texture2D(uSky,uv).rgb;c=mix(c,mix(c,photo*1.18,.82),uReady);
 vec2 cloud=vec2(atan(d.x,-d.z)*2.1,d.y*11.3);float streak=no(cloud*2.6)*.52+no(cloud*5.7+vec2(2.4,-5.9))*.31+no(cloud*12.0)*.17;
 float wisps=smoothstep(.40,.79,streak)*smoothstep(.0,.08,d.y)*(1.-smoothstep(.42,.78,d.y));c=mix(c,c*vec3(.54,.65,.82),wisps*.64);
 float sd=length(d-uSun);c+=vec3(.42,.16,.025)*exp(-sd*6.);
 float disk=1.-smoothstep(.050,.052,sd);c=mix(c,vec3(2.6,.88,.22),disk*.99);
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`})
 const dome=mesh(root,shellGeometry,sh);dome.frustumCulled=false;dome.castShadow=dome.receiveShadow=false;dome.renderOrder=-10
 // Reflection panoramas make the dark bronze readable rather than uniformly black.
 a.texture('sky.webp',true,1,t=>{t.mapping=T.EquirectangularReflectionMapping;u.uSky.value=t;u.uReady.value=1;scene.environment=t;scene.environmentIntensity=.50})
 return ()=>{scene.environment=null;fallback.dispose()}
}
