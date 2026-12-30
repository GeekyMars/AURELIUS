import * as T from 'three'
import {batch,band,cylinder,mesh,torus,type Atlas,type Placement,type Quality} from './studio'

const TAU=Math.PI*2
/** An original astronomical instrument: five independently mounted brass scales,
 *  offset bearings, engraved dial, eclipse apertures and a luminous mineral core. */
export function instrument(root:T.Group,a:Atlas,q:Quality) {
 const detail=q==='low'?64:112
 const dais=new T.Group(); root.add(dais)
 cylinder(dais,a.basalt,2.38,2.62,.22,.11,12)
 cylinder(dais,a.edge,2.34,2.38,.08,.26,12)
 cylinder(dais,a.basalt,1.98,2.24,.19,.39,72)
 cylinder(dais,a.gold,1.94,1.98,.034,.492)
 cylinder(dais,a.charcoal,1.89,1.94,.075,.547)
 const slab=new T.MeshStandardMaterial({color:0xffffff,transparent:true,opacity:.73,roughness:.89,metalness:.24,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2})
 slab.visible=false;a.texture('armillary-dial.webp',true,1,t=>{slab.map=t;slab.visible=true;slab.needsUpdate=true})
 mesh(dais,new T.PlaneGeometry(3.75,3.75),slab,0,.59,0).rotation.x=-Math.PI/2
 for(const [r,w] of [[1.87,.015],[1.68,.012],[1.06,.02],[.84,.016]]){
   const o=torus(dais,a.gold,r,w);o.rotation.x=-Math.PI/2;o.position.y=.6
 }
 const stepMarks:Placement[]=[]
 for(let i=0;i<96;i++){const t=TAU*i/96;stepMarks.push({p:[Math.sin(t)*1.76,.604,Math.cos(t)*1.76],r:[0,t,0],s:[i%8===0?.025:.014,.011,i%4===0?.14:.062]})}
 batch(dais,new T.BoxGeometry(1,1,1),a.gold,stepMarks,false)
 cylinder(dais,a.bronze,.46,.74,.21,.705)
 cylinder(dais,a.gold,.38,.48,.074,.843)
 cylinder(dais,a.charcoal,.24,.35,.27,1)
 cylinder(dais,a.bronze,.115,.23,.26,1.23)
 const arms=new T.Group();dais.add(arms)
 for(const dir of [-1,1]){
  const path=new T.CatmullRomCurve3([[0,.8,0],[dir*.77,.81,.02],[dir*1.72,1.08,-.05],[dir*2.00,1.78,-.13],[dir*1.91,2.48,-.17],[dir*1.69,2.89,-.14]].map(v=>new T.Vector3(...v as [number,number,number])))
  mesh(arms,new T.TubeGeometry(path,34,.085,7,false),a.bronze)
  const axle=mesh(arms,new T.CylinderGeometry(.113,.14,.27,24),a.gold,dir*1.69,2.89,-.14);axle.rotation.z=Math.PI/2
 }
 const gimbal=new T.Group();gimbal.position.set(0,2.82,-.1);root.add(gimbal)
 function calibratedRing(radius:number,width:number,thick:number,count:number,face:number,notches=true){
   const ring=new T.Group();gimbal.add(ring)
   band(ring,a.bronze,radius,width,thick,detail)
   torus(ring,a.gold,radius+width-.008,.015,thick,detail)
   torus(ring,a.gold,radius-width+.008,.012,thick,detail)
   torus(ring,a.edge,radius+width-.005,.009,-thick,detail)
   const stamps:Placement[]=[],rivets:Placement[]=[]
   for(let i=0;i<count;i++){
    const ang=TAU*i/count,r=radius
    const major=i%6===0
    stamps.push({p:[Math.cos(ang)*r,Math.sin(ang)*r,thick+.003],r:[0,0,ang],s:[major?width*1.45:width*.55,major?.023:.012,.008]})
    if(major){const ar=ang+.032;rivets.push({p:[Math.cos(ar)*r,Math.sin(ar)*r,thick+.016],s:[.028,.028,.018]})}
   }
   if(notches)batch(ring,new T.BoxGeometry(1,1,1),a.gold,stamps,false)
   batch(ring,new T.SphereGeometry(1,8,6),a.ivory,rivets,false)
   if(face)ring.rotation.z=face
   return ring
 }
 const stability=calibratedRing(1.65,.095,.07,132,0);stability.rotation.set(.16,.59,-.34)
 const ecliptic=calibratedRing(1.44,.095,.052,108,0);ecliptic.rotation.set(1.08,-.36,.74)
 const meridian=calibratedRing(1.2,.074,.05,96,0);meridian.rotation.set(-.37,.96,.27)
 const equator=calibratedRing(.965,.054,.03,72,0,false);equator.rotation.set(1.15,.42,-.8)
 const spindle=new T.Group();gimbal.add(spindle);spindle.rotation.z=-.49;spindle.rotation.x=.24
 cylinder(spindle,a.bronze,.032,.032,3.02,0,16)
 for(const d of [-1,1]){
  const fin=mesh(spindle,new T.SphereGeometry(.102,16,10),a.gold,0,d*1.19,0);fin.scale.y=1.6
  const p=mesh(spindle,new T.ConeGeometry(.12,.32,10),a.bronze,0,d*1.42,0);if(d===-1)p.rotation.z=Math.PI
 }
 // Illuminated gold wires and copper vanes carve a moving shadow against the nucleus.
 const cage=new T.Group();gimbal.add(cage)
 for(let i=0;i<6;i++){const r=torus(cage,i%2?a.bronze:a.gold,.68,.018,0,80);r.rotation.y=Math.PI*i/6}
 const outer=torus(cage,a.gold,.67,.035,0,80);outer.rotation.x=Math.PI/2
 const coreMaterial=new T.ShaderMaterial({uniforms:{uTime:{value:0}},vertexShader:`
 varying vec3 vLocal;varying vec3 vNormalV;varying vec3 vEye;
 void main(){vLocal=position;vNormalV=normalMatrix*normal;vec4 p=modelViewMatrix*vec4(position,1.);vEye=-p.xyz;gl_Position=projectionMatrix*p;}`,
 fragmentShader:`varying vec3 vLocal;varying vec3 vNormalV;varying vec3 vEye;uniform float uTime;
 float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
 float n3(vec3 p){vec3 a=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec4 a0=vec4(h3(a),h3(a+vec3(1,0,0)),h3(a+vec3(0,1,0)),h3(a+vec3(1,1,0))),a1=vec4(h3(a+vec3(0,0,1)),h3(a+vec3(1,0,1)),h3(a+vec3(0,1,1)),h3(a+vec3(1,1,1)));vec4 z=mix(a0,a1,f.z);return mix(mix(z.x,z.y,f.x),mix(z.z,z.w,f.x),f.y);}
 void main(){vec3 p=normalize(vLocal);vec3 d=normalize(vNormalV);float t=uTime*.035;
 float m=.54*n3(p*2.7+vec3(t,0.,0.))+.29*n3(p*6.8)+.17*n3(p*15.3+vec3(t*.6));
 float v=pow(clamp(1.-abs(m-.51)*8.,0.,1.),3.)*(.25+.75*n3(p*19.));float lit=max(0.,dot(d,normalize(vec3(-.25,.78,.62))));
 float rim=pow(1.-max(0.,dot(d,normalize(vEye))),2.2);
 vec3 c=mix(vec3(.24,.062,.015),vec3(1.34,.57,.11),lit*.75+m*.19);
 c+=vec3(.78,.32,.045)*v+vec3(.45,.19,.04)*rim;
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`})
 mesh(gimbal,new T.SphereGeometry(.565,40,28),coreMaterial)
 const haloMat=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,vertexShader:`varying vec2 vUv;void main(){vUv=uv;vec4 c=modelViewMatrix*vec4(0.,0.,0.,1.);c.xy+=position.xy;gl_Position=projectionMatrix*c;}`,fragmentShader:`varying vec2 vUv;void main(){float r=length(vUv-.5)*2.;float a=pow(max(0.,1.-r),3.)*.45;gl_FragColor=vec4(.8,.37,.09,a);}`})
 const halo=mesh(gimbal,new T.PlaneGeometry(2.7,2.7),haloMat);halo.castShadow=halo.receiveShadow=false;halo.renderOrder=2
 const bulb=new T.PointLight(0xffa653,6.2,8,2);bulb.position.set(0,2.83,.24);root.add(bulb)
 return (t:number,turn:number)=>{
  gimbal.rotation.y=turn*.75;gimbal.position.y=2.82+Math.sin(t*.43)*.034
  stability.rotation.y=.59+Math.sin(t*.125)*.19
  meridian.rotation.y=.96+t*.103;ecliptic.rotation.z=.74+t*.062
  equator.rotation.y=.42-t*.115;cage.rotation.y=t*.095;coreMaterial.uniforms.uTime.value=t
 }
}
