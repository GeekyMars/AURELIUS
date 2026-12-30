import * as T from 'three'
import {type Quality} from './studio'
const common=`float hash(vec2 p){return fract(sin(dot(p,vec2(23.23,91.7)))*43758.54);}float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}`
/** Closed-form motion of all grains happens on the GPU. No allocations and
 * no CPU per-grain integration each frame; sampler is deterministic. */
export function atmosphere(root:T.Group,quality:Quality){
 let seed=81214;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296
 const count=quality==='high'?1100:quality==='balanced'?640:260,field=new Float32Array(count*3),ph=new Float32Array(count*2)
 for(let i=0;i<count;i++){field.set([rand()*21-10.5,rand()**1.65*7.7+.2,rand()*26-15],i*3);ph.set([rand(),rand()],i*2)}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(field,3));g.setAttribute('aPhase',new T.BufferAttribute(ph,2));g.computeBoundingSphere()
 const time={value:0},pixel={value:1}
 const m=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{t:time,dp:pixel},vertexShader:`attribute vec2 aPhase;uniform float t;uniform float dp;varying float alpha;
 void main(){vec3 p=position;p.x=mod(p.x+10.5+t*(.16+.39*aPhase.x),21.)-10.5;p.y+=.13*sin(t*.4+p.x*.78+aPhase.x*17.);p.z+=.14*sin(p.x*.54+t*.67+aPhase.y*21.);
 vec4 q=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*q;gl_PointSize=clamp((1.1+aPhase.y*3.)*dp*3.1/max(1.3,-q.z),.66*dp,3.8*dp);
 alpha=(.10+.47*aPhase.y)*smoothstep(0.,2.,-q.z);}`,fragmentShader:`varying float alpha;void main(){float r=length(gl_PointCoord-.5)*2.;float a=(1.-smoothstep(.15,1.,r))*alpha;gl_FragColor=vec4(.98,.78,.49,a);}`})
 const points=new T.Points(g,m);points.frustumCulled=false;points.renderOrder=3;root.add(points)
 if(quality!=='low'){
  // Suspended light scattered between sunlit window slits. Width tapers away
  // from the aperture; edge and noise modulation hide the mesh silhouette.
  const beams=new T.Group();root.add(beams)
  for(let i=0;i<3;i++){
   const geo=new T.PlaneGeometry(1,1);const p=geo.attributes.position
   const x=-4.25+.64*i,z=-6.1+i*.16
   p.setXYZ(0,x,7.63,z);p.setXYZ(1,x+.54,7.63,z);p.setXYZ(2,x+3.3,.01,z+8.9);p.setXYZ(3,x+4.9,.01,z+8.9);p.needsUpdate=true;geo.computeBoundingSphere()
   const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,uniforms:{t:time},blending:T.AdditiveBlending,vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:common+`uniform float t;varying vec2 v;void main(){float edge=pow(sin(3.14159*v.x),1.25)*smoothstep(0.,.20,v.y)*(1.-smoothstep(.86,1.,v.y));float grain=.47+.53*noise(vec2(v.x*8.+t*.08,v.y*3.1));gl_FragColor=vec4(1.,.72,.38,edge*grain*.092);}`})
   const o=new T.Mesh(geo,mat);o.renderOrder=2;beams.add(o)
  }
  // Wisps move across the outer sand, not the dashboard surface.
  for(let i=0;i<3;i++){
   const mat=new T.ShaderMaterial({side:T.DoubleSide,transparent:true,depthWrite:false,uniforms:{t:time,off:{value:i*6.7}},vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:common+`uniform float t,off;varying vec2 v;
   void main(){float edge=smoothstep(0.,.13,v.x)*smoothstep(0.,.16,1.-v.x);float centre=.48+.13*sin(v.x*7.+off+t*.24);float w=pow(max(0.,1.-abs(v.y-centre)*2.5),2.);
   float n=noise(vec2(v.x*11.+off-t*.25,v.y*2.+t*.065))*.6+noise(vec2(v.x*26.-t*.49,v.y*3.+off))*.4;
   gl_FragColor=vec4(.96,.72,.48,w*edge*smoothstep(.22,.79,n)*.29);}`})
   const o=new T.Mesh(new T.PlaneGeometry(35+i*6,2.1+i*.75),mat);o.position.set(i*2-2,.94+i*.55,-12-i*7.5);o.renderOrder=1;root.add(o)
  }
 }
 return (t:number,dpr:number)=>{time.value=t;pixel.value=dpr}
}
