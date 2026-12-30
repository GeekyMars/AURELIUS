import {Component,useCallback,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,type ReactNode,type MutableRefObject} from 'react'
import {Canvas,useFrame,useThree} from '@react-three/fiber'
import * as T from 'three'
import {atlas,disposeObject,type Quality} from './studio'
import {hall,desert,sky,SUN} from './observatory'
import {instrument} from './instrument'
import {atmosphere} from './atmosphere'
import './cinema.css'

export interface CinemaProps {active:boolean;section:string;quality:Quality;immersive:boolean;onReady?:()=>void}
type Focus={yaw:number;lift:number;last:number}
type Props=CinemaProps&{reduced:boolean;focus:MutableRefObject<Focus>;fail:()=>void}
const ASSETS=import.meta.env.BASE_URL+'assets/'
const media=()=>window.matchMedia('(prefers-reduced-motion: reduce)')
const subscribeMotion=(f:()=>void)=>{const m=media();m.addEventListener('change',f);return ()=>m.removeEventListener('change',f)}
const clamp=(x:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,x))

// Azimuth, eye-height offset, aim offset, dolly radius offset. The initial
// plate remains art-directed; every public section has a unique camera stop.
const STOPS:Record<string,readonly [number,number,number,number]>={
 overview:[0,0,0,0],tasks:[-.21,.24,-.14,-.38],'dot-tasks':[.19,-.12,.19,.28],
 projects:[-.25,.53,.06,.65],planner:[.14,.66,-.16,-.16],mcp:[-.10,-.24,.17,-.65],
 events:[.23,.38,-.04,.89],chats:[.074,-.20,-.26,-.46],device:[-.16,.72,.24,.31],
}
function Chamber({quality,section,immersive,reduced,focus,active,fail,onReady}:Props){
 const {scene,gl,camera,invalidate,size}=useThree()
 const tick=useRef<null|((t:number,yaw:number)=>void)>(null),t=useRef(0),phase=useRef(0),smoothYaw=useRef(0)
 const ready=useRef(onReady);ready.current=onReady
 const look=useRef(new T.Vector3()),stop=useRef(new T.Vector4(...(STOPS[section]??STOPS.overview))),goal=useRef(new T.Vector4())
 useLayoutEffect(()=>{
   let closed=false
   const root=new T.Group();root.name='Aurelius • Imperial Observatory';scene.add(root)
   const prevFog=scene.fog,prevBG=scene.background,prevEnv=scene.environment,prevEnvIntensity=scene.environmentIntensity
   scene.fog=new T.FogExp2(0x997d75,.010);scene.background=new T.Color(0xd49d72)
   const a=atlas(ASSETS,quality,()=>{if(!closed)invalidate()})
   const skyCleanup=sky(root,a,scene),hallCleanup=hall(root,a,ASSETS,()=>{if(!closed)invalidate()})
   desert(root,a,quality);const orbit=instrument(root,a,quality),wind=atmosphere(root,quality)
   const hemi=new T.HemisphereLight(0xb8c6ce,0x50403a,.94);root.add(hemi)
   const sun=new T.DirectionalLight(0xffce98,2.38);sun.position.copy(SUN).multiplyScalar(23);sun.position.y+=5
   sun.target.position.set(0,1.1,0);root.add(sun,sun.target)
   sun.castShadow=quality!=='low'
   const map=quality==='high'?1536:1024;sun.shadow.mapSize.set(map,map);sun.shadow.camera.left=-10;sun.shadow.camera.right=10;sun.shadow.camera.top=11;sun.shadow.camera.bottom=-9;sun.shadow.camera.near=.5;sun.shadow.camera.far=56
   sun.shadow.bias=-.0002;sun.shadow.normalBias=.028
   const fill=new T.DirectionalLight(0xc0cfdd,.69);fill.position.set(4,4,7);root.add(fill)
   const edge=new T.DirectionalLight(0xd3a680,.56);edge.position.set(-5,5,3);root.add(edge)
   const lose=(e:Event)=>{e.preventDefault();if(!closed)fail()}
   gl.domElement.addEventListener('webglcontextlost',lose)
   let frame=0
   // Fire readiness only after the sky mesh was drawn; asset completion still
   // invalidates independently (also in the static reduced-motion mode).
   const skyMesh=root.children.find(o=>o.renderOrder===-10) as T.Mesh|undefined
   if(skyMesh){skyMesh.onAfterRender=()=>{skyMesh.onAfterRender=()=>{};frame=requestAnimationFrame(()=>{if(!closed)ready.current?.()})}}
   tick.current=(time,turn)=>{orbit(time,turn);wind(time,gl.getPixelRatio())}
   t.current=0;phase.current=0;smoothYaw.current=0
   invalidate()
   return ()=>{closed=true;cancelAnimationFrame(frame);tick.current=null;gl.domElement.removeEventListener('webglcontextlost',lose);hallCleanup();skyCleanup();scene.remove(root);disposeObject(root);a.dispose();sun.shadow.dispose();scene.fog=prevFog;scene.background=prevBG;scene.environment=prevEnv;scene.environmentIntensity=prevEnvIntensity}
 },[scene,gl,quality,invalidate,fail])
 useEffect(()=>{if(active)invalidate()},[active,section,immersive,reduced,invalidate])
 useFrame((_state,delta)=>{
   if(!active||!tick.current)return
   const dt=Math.min(.05,Math.max(0,delta))
   if(!reduced){t.current+=dt;phase.current=Math.min(1,phase.current+dt/.95)}else phase.current=1
   const portrait=size.width/Math.max(1,size.height)<.98
   const target=STOPS[section]??STOPS.overview;goal.current.set(...target);stop.current.lerp(goal.current,reduced?1:1-Math.exp(-dt*3.35))
   const desired=clamp(focus.current.yaw,-1.2,1.2),alpha=reduced?1:1-Math.exp(-dt*5)
   smoothYaw.current=T.MathUtils.lerp(smoothYaw.current,desired,alpha)
   const turn=smoothYaw.current,route=stop.current
   const dolly=(1-phase.current)**3
   const ang=(portrait?.010125:.013875)+route.x*(portrait?.82:1)+turn*.33+(reduced?0:Math.sin(t.current*.085)*.017)
   const distance=(portrait?Math.max(10.7,6.95/Math.max(.35,size.width/size.height)):immersive?10.3:10.45)+route.w+dolly*.8
   camera.position.set(Math.sin(ang)*distance, (portrait?2.42:2.32)+route.y+focus.current.lift*.38+dolly*.23,Math.cos(ang)*distance)
   look.current.set((portrait?.14:.03)+route.z,(portrait?2.81:2.74)+route.y*.16,-.40);camera.lookAt(look.current);camera.updateMatrixWorld()
   tick.current(t.current,turn)
 },-1)
 return null
}

class RenderBoundary extends Component<{children:ReactNode;fallback:ReactNode},{failed:boolean}> {
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?this.props.fallback:this.props.children}
}
function StaticPlate({onReady}:{onReady?:()=>void}){
 const ref=useRef(onReady);ref.current=onReady;useEffect(()=>{ref.current?.()},[])
 return <div className="ar-cinema-fallback" data-renderer="still" style={{backgroundImage:'linear-gradient(180deg,rgba(17,16,24,.12),rgba(31,20,20,.17) 58%,#231a18),url('+ASSETS+'sky.webp)'}}><div className="ar-static-orrery" aria-hidden="true"><i/><i/><i/><b/></div><span>Режим без WebGL · Статичная композиция</span></div>
}
export default function CinemaScene(props:CinemaProps) {
 const reduced=useSyncExternalStore(subscribeMotion,()=>media().matches,()=>false)
 const [failed,setFailed]=useState(false),[gesture,setGesture]=useState(0)
 const focus=useRef<Focus>({yaw:0,lift:0,last:0}),origin=useRef<{x:number;y:number;yaw:number;lift:number;id:number}|null>(null)
 const fail=useCallback(()=>setFailed(true),[])
 const fallback=<StaticPlate onReady={props.onReady}/>
 const refresh=()=>{if(reduced)setGesture(i=>i+1)}
 return <div className="ar-cinema" role="region" aria-label="Интерактивная трёхмерная обсерватория" tabIndex={0}
   data-renderer={failed?'still':'three'} data-motion={reduced?'reduced':'full'} data-quality={props.quality}
   onPointerDown={e=>{if(e.button!==0||!e.isPrimary)return;origin.current={x:e.clientX,y:e.clientY,yaw:focus.current.yaw,lift:focus.current.lift,id:e.pointerId}}}
   onPointerMove={e=>{const p=origin.current;if(!p||e.pointerId!==p.id)return;const dx=e.clientX-p.x,dy=e.clientY-p.y;if(e.pointerType==='touch'&&Math.abs(dy)>Math.abs(dx)+6)return
     if(Math.abs(dx)>5&&!e.currentTarget.hasPointerCapture(e.pointerId)){try{e.currentTarget.setPointerCapture(e.pointerId)}catch{/* ended */}}
     focus.current.yaw=clamp(p.yaw+dx/Math.max(100,e.currentTarget.clientWidth)*2.65,-1.2,1.2);focus.current.lift=clamp(p.lift-dy/Math.max(100,e.currentTarget.clientHeight),-.8,.8);refresh()}}
   onPointerUp={()=>{origin.current=null}} onPointerCancel={()=>{origin.current=null}} onLostPointerCapture={()=>{origin.current=null}}
   onKeyDown={e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key))return;e.preventDefault()
    if(e.key==='Home'){focus.current.yaw=0;focus.current.lift=0}else if(e.key==='ArrowLeft'||e.key==='ArrowRight')focus.current.yaw=clamp(focus.current.yaw+(e.key==='ArrowLeft'?-.18:.18),-1.2,1.2)
    else focus.current.lift=clamp(focus.current.lift+(e.key==='ArrowUp'?.15:-.15),-.8,.8);refresh()}}
   >
   {failed?fallback:<RenderBoundary fallback={fallback}><Canvas fallback={fallback} frameloop={!props.active?'never':reduced?'demand':'always'} shadows={props.quality!=='low'?'percentage':false}
    dpr={[1,props.quality==='high'?1.85:props.quality==='balanced'?1.4:1]}
    camera={{position:[.9,2.4,9.3],fov:43,near:.1,far:240}}
    gl={{antialias:props.quality!=='low',alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:false}}
    onCreated={({gl})=>{gl.toneMapping=T.ACESFilmicToneMapping;gl.toneMappingExposure=.98;gl.outputColorSpace=T.SRGBColorSpace}}
    ><Chamber {...props} section={props.section} reduced={reduced} focus={focus} fail={fail}/>{reduced&&<Invalidate gesture={gesture}/>}</Canvas></RenderBoundary>}
 </div>
}
function Invalidate({gesture}:{gesture:number}){const invalid=useThree(s=>s.invalidate);useEffect(()=>invalid(),[gesture,invalid]);return null}
