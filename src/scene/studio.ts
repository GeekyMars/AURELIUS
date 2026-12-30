import * as T from 'three'

/** Geometry is authored in metres; +Y is up, the open desert is to the north (−Z). */
export type Quality = 'high' | 'balanced' | 'low'
export type Placement = {p:readonly [number,number,number];s?:readonly [number,number,number];r?:readonly [number,number,number]}
export function batch(parent:T.Object3D,g:T.BufferGeometry,m:T.Material,poses:Placement[],shadow=true){
  if(!poses.length){g.dispose();return}
  const out=new T.InstancedMesh(g,m,poses.length), o=new T.Object3D()
  poses.forEach(({p,r=[0,0,0],s=[1,1,1]},i)=>{o.position.set(...p);o.rotation.set(...r);o.scale.set(...s);o.updateMatrix();out.setMatrixAt(i,o.matrix)})
  out.instanceMatrix.needsUpdate=true;out.castShadow=shadow;out.receiveShadow=true;parent.add(out);return out
}
export function mesh(parent:T.Object3D,g:T.BufferGeometry,m:T.Material,x=0,y=0,z=0){
  const o=new T.Mesh(g,m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;parent.add(o);return o
}
export function cylinder(parent:T.Object3D,m:T.Material,top:number,bottom:number,height:number,y:number,n=72){return mesh(parent,new T.CylinderGeometry(top,bottom,height,n),m,0,y,0)}
export function torus(parent:T.Object3D,m:T.Material,r:number,w:number,z=0,steps=112){return mesh(parent,new T.TorusGeometry(r,w,8,steps),m,0,0,z)}
/** Real band cross section. Axle lies on local Z; two gold edges can catch light separately. */
export function band(parent:T.Object3D,m:T.Material,r:number,w:number,depth:number,steps=112){
 const b=.010
 const profile=[[r-w,-depth+b],[r-w+b,-depth],[r+w-b,-depth],[r+w,-depth+b],[r+w,depth-b],[r+w-b,depth],[r-w+b,depth],[r-w,depth-b],[r-w,-depth+b]]
 const g=new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),steps);g.rotateX(Math.PI/2)
 return mesh(parent,g,m)
}
export function atlas(base:string,quality:Quality,refresh:()=>void){
 let closed=false
 const textures=new Set<T.Texture>(),loader=new T.TextureLoader()
 function texture(file:string,srgb=false,repeat=1,ready?:(t:T.Texture)=>void){
   const t=loader.load(base+file,v=>{if(closed){v.dispose();return}if(ready)ready(v);refresh()},undefined,()=>{/* authored geometry keeps working if a material download fails */})
   t.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;t.anisotropy=quality==='high'?4:2;t.wrapS=t.wrapT=repeat===1?T.ClampToEdgeWrapping:T.RepeatWrapping;t.repeat.set(repeat,repeat);textures.add(t);return t
 }
 function pbr(kind:string,color:number,rough:number,metal:number,repeat:number){
   const m=new T.MeshStandardMaterial({color,roughness:rough,metalness:metal,normalScale:new T.Vector2(.45,.45)})
   texture('materials/'+kind+'-color.webp',true,repeat,t=>{m.map=t;m.color.set(kind==='basalt'?0x999faa:kind==='bronze'?0xb1b5b6:0xd9c2a8);m.needsUpdate=true})
   if(quality!=='low'){
    texture('materials/'+kind+'-normal.webp',false,repeat,t=>{m.normalMap=t;m.needsUpdate=true})
    texture('materials/'+kind+'-orm.webp',false,repeat,t=>{m.roughnessMap=m.metalnessMap=t;m.needsUpdate=true})
   }
   return m
 }
 const basalt=pbr('basalt',0x373738,.88,.12,3), bronze=pbr('bronze',0x876b4c,1,.83,2),sand=pbr('sand',0xb47c4c,.93,0,28)
 const gold=new T.MeshStandardMaterial({color:0xbba077,metalness:.78,roughness:.48,emissive:0x301c0e,emissiveIntensity:.13})
 const edge=new T.MeshStandardMaterial({color:0x48494a,metalness:.22,roughness:.72})
 const charcoal=new T.MeshStandardMaterial({color:0x202530,metalness:.15,roughness:.84})
 const slit=new T.MeshBasicMaterial({color:new T.Color(1.7,.73,.19),toneMapped:true})
 const ivory=new T.MeshStandardMaterial({color:0x997c5c,metalness:.68,roughness:.58})
 const materials=[basalt,bronze,sand,gold,edge,charcoal,slit,ivory]
 return {basalt,bronze,sand,gold,edge,charcoal,slit,ivory,texture,dispose(){closed=true;textures.forEach(t=>t.dispose());materials.forEach(m=>m.dispose())}}
}
export type Atlas=ReturnType<typeof atlas>
export function disposeObject(root:T.Object3D){
 const gs=new Set<T.BufferGeometry>(),ms=new Set<T.Material>()
 root.traverse(obj=>{const mesh=obj as T.Mesh;if(mesh.geometry)gs.add(mesh.geometry);if(mesh.material){for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material])ms.add(m)};if(obj instanceof T.InstancedMesh)obj.dispose()})
 gs.forEach(g=>g.dispose());ms.forEach(m=>m.dispose())
}
