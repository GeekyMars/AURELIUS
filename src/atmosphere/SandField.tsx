import {useEffect,useLayoutEffect,useRef} from 'react'
import {SandPhysics,type SandQuality,type Surface,type WindDisturbance,MAX_SURFACES,GUST_SECONDS} from './sandPhysics'
import './sand.css'

type Props={active:boolean;quality:SandQuality;section:string}
const SECTION_ORDER=['overview','tasks','dot-tasks','projects','planner','mcp','events','chats','device']
const PIXELS={high:1_550_000,balanced:1_050_000,low:670_000}
const RATES={high:60,balanced:45,low:30}
const COLORS=['#f5c48a','#e79b54','#ffd5a1'] as const
const shade=(d:number)=>.32+.43*d

/**
 * Decorative foreground only. Actual screen-space collisions happen against
 * measured card bounds; neither text nor user data are inspected. The simulation
 * and cursor location exist only for this mount. No network, persistence, or
 * pointer capture.
 */
export default function SandField({active,quality,section}:Props){
  const element=useRef<HTMLCanvasElement>(null)
  const sectionNow=useRef(section);sectionNow.current=section
  const onSection=useRef<((next:string)=>void)|undefined>(undefined)
  // This effect does not recreate the field. The initial (ordinary, resumed,
  // or immersive-return) section is recorded by the renderer setup below.

  useEffect(()=>{
    const canvas=element.current
    if(!canvas||!active)return
    const context=canvas.getContext('2d',{alpha:true})
    if(!context)return
    const ctx=context
    const root=canvas.closest('.arb-shell')??document.documentElement
    const prefers=window.matchMedia('(prefers-reduced-motion: reduce)')
    const forced=window.matchMedia('(forced-colors: active)')
    const paused=()=>document.hidden||forced.matches
    let stopped=false,dirty=true,surfaceListDirty=true,request=0,frameCount=0,nextId=1
    let width=1,height=1,left=0,top=0,scale=1,lastPaint=0,lastStats=0,lastMeasure=0
    let physics:SandPhysics|undefined
    let currentSection=sectionNow.current,gustDeadline=0,pendingDirection=0
    const wrapper=canvas.parentElement
    let pointer:WindDisturbance|undefined,pointerAt=0,pointerListening=false
    const ids=new WeakMap<Element,number>()
    let tiles:Element[]=[]
    let observed=new Set<Element>()
    const actualFps=RATES[quality]
    function statistics(force=false,now=performance.now()){
      if(!canvas||!physics||(!force&&now-lastStats<160))return
      lastStats=now
      canvas.dataset.frame=String(frameCount)
      canvas.dataset.impacts=String(physics.impacts)
      canvas.dataset.deposits=String(physics.deposits)
      canvas.dataset.settled=String(physics.settled)
      canvas.dataset.releases=String(physics.releases)
      canvas.dataset.gusts=String(physics.gusts)
      canvas.dataset.releasedByGust=String(physics.releasedByGust)
      canvas.dataset.gustCoalesced=String(physics.gustCoalesced)
      canvas.dataset.gustActive=String(physics.gustActive)
      canvas.dataset.gustDirection=physics.gustDirection<0?'left':'right'
      canvas.dataset.surfaces=String(physics.surfaces.length)
      canvas.dataset.particles=String(physics.grains.length)
      canvas.dataset.pixels=String(canvas.width*canvas.height)
      canvas.dataset.motion=prefers.matches?'reduced':'full'
      canvas.dataset.active=String(!paused())
      if(canvas.parentElement)canvas.parentElement.dataset.paused=String(paused())
    }
    function queue(){
      if(!stopped&&!paused()&&!request)request=requestAnimationFrame(render)
    }
    function invalidate(){
      dirty=true
      queue()
    }
    function stopGust(){
      gustDeadline=0;pendingDirection=0;physics?.cancelGust()
      if(wrapper)wrapper.dataset.gust='false'
    }
    function startGust(direction:number){
      if(!physics){pendingDirection=direction;return}
      if(!physics.startGust(direction)){statistics(true);return}
      gustDeadline=performance.now()+GUST_SECONDS*1000
      if(wrapper){wrapper.dataset.gustDirection=direction<0?'left':'right';wrapper.dataset.gust='true'}
      statistics(true)
    }
    function sectionChanged(next:string){
      if(next===currentSection)return
      const previous=currentSection;currentSection=next
      surfaceListDirty=true
      if(!paused()&&!prefers.matches){
        if(gustDeadline&&performance.now()>=gustDeadline)stopGust()
        startGust(SECTION_ORDER.indexOf(next)<SECTION_ORDER.indexOf(previous)?-1:1)
      }else stopGust()
      invalidate()
    }
    onSection.current=sectionChanged
    const resizeObserver=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(invalidate)
    function updateTileList(){
      surfaceListDirty=false
      // Only marked structural surfaces, not controls/rows/text. Bound the
      // observed DOM set even if a future dashboard imports very many cards.
      tiles=Array.from(root.querySelectorAll('[data-sand-surface]')).slice(0,240)
      const next=new Set(tiles)
      if(resizeObserver){
        for(const e of observed)if(!next.has(e)&&e!==root)resizeObserver.unobserve(e)
        for(const e of tiles)if(!observed.has(e)&&e!==root)resizeObserver.observe(e)
      }
      observed=next
    }
    function readLayout(now:number){
      if(!canvas)return
      const box=canvas.getBoundingClientRect(),w=Math.max(1,box.width),h=Math.max(1,box.height)
      left=box.left;top=box.top
      scale=Math.min(window.devicePixelRatio||1,quality==='high'?1.65:quality==='balanced'?1.4:1,Math.sqrt(PIXELS[quality]/(w*h)))
      if(!Number.isFinite(scale))scale=1
      const px=Math.max(1,Math.floor(w*scale)),py=Math.max(1,Math.floor(h*scale))
      if(canvas.width!==px||canvas.height!==py){canvas.width=px;canvas.height=py}
      ctx.setTransform(scale,0,0,scale,0,0)
      if(!physics)physics=new SandPhysics(w,h,quality)
      else if(width!==w||height!==h)physics.resize(w,h)
      width=w;height=h
      if(surfaceListDirty)updateTileList()
      const surfaces:Surface[]=[]
      for(const tile of tiles){
        const r=tile.getBoundingClientRect()
        if(r.width<6||r.height<6||r.bottom<top||r.top>top+h||r.right<left||r.left>left+w)continue
        let id=ids.get(tile);if(id===undefined){id=nextId++;ids.set(tile,id)}
        surfaces.push({id,left:r.left-left,right:r.right-left,top:r.top-top,bottom:r.bottom-top})
        if(surfaces.length>=MAX_SURFACES)break
      }
      physics.setSurfaces(surfaces);dirty=false;lastMeasure=now
      // Only a genuine route change after mount but before the first frame
      // can leave a pending direction (there are no old anchors in that case).
      if(pendingDirection){const d=pendingDirection;pendingDirection=0;if(!prefers.matches&&!paused())startGust(d)}
    }
    function paint(){
      if(!physics)return
      ctx.clearRect(0,0,width,height)
      const pulse=physics.gustStrength
      // Fill tiny grains (no per-grain gradient, shadow, path or allocation).
      // Long streaks are only the same subpixel grains at higher wind speed;
      // edge deposits stay still at the measured tile top.
      for(const p of physics.grains){
        if(p.x< -3||p.x>width+3||p.y< -3||p.y>height+3)continue
        const anchored=p.anchor>=0
        ctx.fillStyle=COLORS[p.tone]
        ctx.globalAlpha=anchored?.72:shade(p.depth)*(p.shaded?.50:1)
        const d=p.radius*1.65
        if(anchored){
          ctx.fillRect(p.x-d*.5,p.y-d*.35,d,Math.max(.58,d*.8))
        }else{
          const len=d+(p.depth>.75?Math.min(1.05,Math.abs(p.vx)*.007):0)+pulse*Math.min(1.8,Math.abs(p.vx)*.006)
          ctx.fillRect(p.x-len*.55,p.y-d*.42,len,Math.max(.42,d*.72))
        }
      }
      ctx.globalAlpha=1
    }
    function render(now:number){
      request=0
      if(stopped||paused())return
      const reduced=prefers.matches
      // A wall-clock deadline prevents a slow browser extending a gust across
      // multiple seconds; the simulation still integrates bounded time steps.
      if(gustDeadline&&(now>=gustDeadline||reduced)){stopGust();statistics(true,now)}
      // Scroll/resize and route changes update bounds in one batched layout
      // read before physics. Animating transformed tiles are remeasured at a
      // low rate (not 60 DOM scans/s), while scrolling always invalidates.
      const remeasure=dirty||(!reduced&&now-lastMeasure>260)
      if(remeasure)readLayout(now)
      if(!physics)return
      if(reduced||remeasure||lastPaint===0||now-lastPaint>=1000/actualFps-1){
        if(!reduced){
          const elapsed=lastPaint?Math.min(.05,(now-lastPaint)/1000):1/actualFps
          if(pointer){pointer.age=(now-pointerAt)/1000;if(pointer.age>.65)pointer=undefined}
          physics.advance(elapsed,pointer)
          if(gustDeadline&&!physics.gustActive){stopGust();statistics(true,now)}
        }
        paint();lastPaint=now;frameCount++;statistics(reduced||remeasure,now)
      }
      if(!reduced)queue()
    }
    function moved(e:PointerEvent){
      if(e.isPrimary===false)return
      // Keep exactly one current coordinate, never a trace. Passive; don't
      // interfere with click, focus, selection, gestures or page scrolling.
      pointer={x:e.clientX-left,y:e.clientY-top,age:0};pointerAt=performance.now()
    }
    function departed(){pointer=undefined;pointerAt=0}
    function listenPointer(enable:boolean){
      if(enable===pointerListening)return
      pointerListening=enable
      if(enable){
        window.addEventListener('pointermove',moved,{passive:true})
        document.documentElement.addEventListener('pointerleave',departed,{passive:true})
        window.addEventListener('pointercancel',departed,{passive:true})
        window.addEventListener('blur',departed,{passive:true})
      }else{
        window.removeEventListener('pointermove',moved)
        document.documentElement.removeEventListener('pointerleave',departed)
        window.removeEventListener('pointercancel',departed)
        window.removeEventListener('blur',departed)
        departed()
      }
    }
    function visibility(){
      if(paused()){
        if(request)cancelAnimationFrame(request)
        request=0;lastPaint=0;listenPointer(false);stopGust();statistics(true)
        canvas!.parentElement?.setAttribute('data-paused','true')
      }else{
        lastPaint=0;listenPointer(!prefers.matches);invalidate()
      }
    }
    function motionChanged(){
      if(request)cancelAnimationFrame(request)
      request=0;lastPaint=0;stopGust();listenPointer(!paused()&&!prefers.matches);invalidate()
    }
    const mutation=typeof MutationObserver==='undefined'?undefined:new MutationObserver(()=>{
      surfaceListDirty=true;invalidate()
    })
    mutation?.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['data-sand-surface','hidden']})
    resizeObserver?.observe(root)
    window.addEventListener('resize',invalidate,{passive:true})
    // Capture listens to nested scroll containers too, without capturing input.
    window.addEventListener('scroll',invalidate,{passive:true,capture:true})
    window.visualViewport?.addEventListener('resize',invalidate,{passive:true})
    window.visualViewport?.addEventListener('scroll',invalidate,{passive:true})
    document.addEventListener('visibilitychange',visibility)
    prefers.addEventListener('change',motionChanged)
    forced.addEventListener('change',visibility)
    listenPointer(!paused()&&!prefers.matches)
    if(paused())canvas.parentElement?.setAttribute('data-paused','true')
    queue()
    return ()=>{
      stopped=true;if(request)cancelAnimationFrame(request);request=0
      onSection.current=undefined;stopGust()
      listenPointer(false);mutation?.disconnect();resizeObserver?.disconnect()
      window.removeEventListener('resize',invalidate)
      window.removeEventListener('scroll',invalidate,true)
      window.visualViewport?.removeEventListener('resize',invalidate)
      window.visualViewport?.removeEventListener('scroll',invalidate)
      document.removeEventListener('visibilitychange',visibility)
      prefers.removeEventListener('change',motionChanged)
      forced.removeEventListener('change',visibility)
      ctx.clearRect(0,0,width,height);canvas.width=canvas.height=1
      physics=undefined;tiles=[];observed.clear();departed()
    }
  },[active,quality])
  // Layout-effect timing releases old measured anchors before the next RAF
  // can read the newly committed dashboard geometry.
  useLayoutEffect(()=>{onSection.current?.(section)},[section])
  if(!active)return null
  return <div className="ar-sand-field" aria-hidden="true">
    <div className="ar-sand-haze"/>
    <canvas ref={element} className="ar-sand-grains" data-testid="sand-field" data-active="true" data-frame="0" data-impacts="0" data-deposits="0" data-settled="0" data-releases="0" data-surfaces="0" data-gusts="0" data-released-by-gust="0" data-gust-coalesced="0" data-gust-active="false"/>
  </div>
}
