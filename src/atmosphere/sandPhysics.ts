/**
 * Deterministic screen-space saltation. Coordinates/velocities are CSS-pixels
 * and seconds (the atmosphere is an artistic, not meteorological, simulation).
 * The only external facts used by the engine are immutable visible rectangles.
 */
export type SandQuality = 'high' | 'balanced' | 'low'
export interface Surface { id:number; left:number; right:number; top:number; bottom:number }
export interface WindDisturbance { x:number; y:number; age:number }
export interface Grain {
  x:number; y:number; vx:number; vy:number; radius:number; depth:number; phase:number; tone:number;
  anchor:number; u:number; rest:number; shaded:boolean
}
export const MAX_SURFACES=60
export const GUST_SECONDS=.620
const BIN=72, EDGE=-24, MAX_GRAINS=940
const LIMITS={
  high:{density:.00083,min:270,max:MAX_GRAINS},
  balanced:{density:.00055,min:205,max:680},
  low:{density:.00029,min:130,max:400},
} as const
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x))
export function grainCount(w:number,h:number,q:SandQuality){
  const limit=LIMITS[q];return clamp(Math.round(w*h*limit.density),limit.min,limit.max)
}
const capacity=(s:Surface)=>clamp(Math.round((s.right-s.left)/22),3,22)
export class SandPhysics {
  readonly grains:Grain[]=[]
  readonly quality:SandQuality
  readonly seed:number
  width:number
  height:number
  time=0
  impacts=0
  deposits=0
  releases=0
  settled=0
  // Only transient, mount-local counters and scalars. No navigation history.
  gusts=0
  releasedByGust=0
  gustCoalesced=0
  gustDirection:1|-1=1
  private gustRemaining=0
  get gustActive(){return this.gustRemaining>0}
  get gustStrength(){
    if(!this.gustActive)return 0
    const age=1-this.gustRemaining/GUST_SECONDS
    return Math.max(0,Math.sin(Math.PI*age))**.62
  }
  surfaces:Surface[]=[]
  private state:number
  private bins:Surface[][]=[]
  private byId=new Map<number,Surface>()
  private occupancy=new Map<number,number>()
  constructor(width:number,height:number,quality:SandQuality,seed=43910){
    this.width=Math.max(1,width);this.height=Math.max(1,height);this.quality=quality;this.seed=seed>>>0||1;this.state=this.seed
    this.resize(this.width,this.height)
  }
  private random(){
    let x=this.state;x^=x<<13;x^=x>>>17;x^=x<<5;this.state=x>>>0
    return this.state/4294967296
  }
  private populate(p:Grain,initial=false){
    const d=this.random(),r=this.random(),entry=this.random()
    p.x=initial?this.random()*this.width:entry>.14?EDGE+this.random()*9:this.random()*this.width
    p.y=initial?this.random()*this.height:entry>.14?this.random()*this.height:EDGE+this.random()*8
    p.depth=d;p.radius=.32+d*.64+r*.24;p.phase=this.random()*Math.PI*2;p.tone=Math.floor(this.random()*3)
    p.vx=24+d*90+this.random()*23;p.vy=11+d*32+this.random()*25
    p.anchor=-1;p.u=0;p.rest=0;p.shaded=false
    // During the brief reverse wind, returning grains enter from its actual
    // upwind boundary instead of teleporting to the normal windward edge.
    if(!initial&&this.gustActive&&this.gustDirection<0){
      p.x=entry>.14?this.width+18-this.random()*7:p.x
      p.vx=-Math.abs(p.vx)
    }
  }
  resize(width:number,height:number){
    const w=Math.max(1,width),h=Math.max(1,height)
    const oldW=this.width,oldH=this.height;this.width=w;this.height=h
    for(const p of this.grains){if(p.anchor<0){p.x*=w/oldW;p.y*=h/oldH}}
    const n=grainCount(w,h,this.quality)
    while(this.grains.length>n){
      const p=this.grains.pop()!
      if(p.anchor>=0)this.leave(p,false)
    }
    while(this.grains.length<n){
      const p:Grain={x:0,y:0,vx:0,vy:0,radius:0,depth:0,phase:0,tone:0,anchor:-1,u:0,rest:0,shaded:false}
      this.populate(p,true);this.grains.push(p)
    }
    this.indexSurfaces()
  }
  setSurfaces(next:readonly Surface[]){
    // Stable external ids let a stationary grain ride the measured top edge
    // through reflow and scrolling, rather than leaving a phantom screen stain.
    const unique=new Set<number>();this.surfaces=[]
    for(const s of next){
      if(this.surfaces.length>=MAX_SURFACES)break
      if(s.id<0||unique.has(s.id)||!Number.isFinite(s.top+s.right+s.bottom+s.left)||s.right-s.left<6||s.bottom-s.top<6||s.right<0||s.left>this.width||s.bottom<0||s.top>this.height)continue
      this.surfaces.push(s);unique.add(s.id)
    }
    this.indexSurfaces()
    this.occupancy.clear();this.settled=0
    for(const p of this.grains)if(p.anchor>=0){
      const s=this.byId.get(p.anchor)
      if(!s||s.top < -2||s.top>this.height+2||this.count(p.anchor)>=capacity(s)){
        p.anchor=-1;p.shaded=false;p.vx=45+p.depth*55;p.vy=7;this.releases++
      }else{
        this.occupancy.set(p.anchor,this.count(p.anchor)+1);this.settled++;this.pin(p,s)
      }
    }
  }
  private indexSurfaces(){
    this.byId.clear()
    // 72px vertical grid: narrow collision band instead of per-grain DOM reads
    // or an O(numGrains*numVisibleCards) traversal of the whole page.
    this.bins=Array.from({length:Math.max(1,Math.ceil(this.height/BIN)+2)},()=>[])
    for(const s of this.surfaces){
      this.byId.set(s.id,s)
      const lo=clamp(Math.floor((s.top-3)/BIN)+1,0,this.bins.length-1)
      const hi=clamp(Math.floor((s.bottom+3)/BIN)+1,0,this.bins.length-1)
      for(let j=lo;j<=hi;j++)this.bins[j].push(s)
    }
  }
  private count(id:number){return this.occupancy.get(id)??0}
  private pin(p:Grain,s:Surface){
    p.x=s.left+(s.right-s.left)*p.u;p.y=s.top-p.radius-(.22+.46*p.depth);p.vx=p.vy=0;p.shaded=false
  }
  private restOn(p:Grain,s:Surface,atX:number){
    p.anchor=s.id;p.u=clamp((atX-s.left)/(s.right-s.left),.012,.988)
    p.rest=.70+this.random()*2.9+p.depth*.9
    this.occupancy.set(s.id,this.count(s.id)+1);this.settled++;this.deposits++
    this.pin(p,s)
  }
  private leave(p:Grain,stat=true){
    if(p.anchor<0)return
    const n=this.count(p.anchor)
    if(n<=1)this.occupancy.delete(p.anchor);else this.occupancy.set(p.anchor,n-1)
    this.settled=Math.max(0,this.settled-1);p.anchor=-1;p.shaded=false
    p.vx=35+p.depth*95;p.vy=-(12+p.depth*42);p.y-=2
    if(stat)this.releases++
  }
  /** Re-entrain existing deposits before the next layout measurement. A rapid
   * route sequence coalesces into this pulse; it never restarts its deadline. */
  startGust(direction:number){
    if(this.gustActive){this.gustCoalesced++;return false}
    this.gustDirection=direction<0?-1:1
    this.gustRemaining=GUST_SECONDS;this.gusts++
    for(const p of this.grains)if(p.anchor>=0){
      this.leave(p);this.releasedByGust++
      p.vx=this.gustDirection*(113+p.depth*144)
      p.vy=-(42+p.depth*37)
    }
    return true
  }
  cancelGust(){this.gustRemaining=0}
  private localWind(p:Grain,pointer?:WindDisturbance):number{
    if(!pointer||pointer.age>.65)return 0
    // A very local ephemeral deviation; no pointer trace or historical samples.
    const dx=p.x-pointer.x,dy=p.y-pointer.y,r2=dx*dx+dy*dy
    return r2<110*110?(1-r2/(110*110))*(1-pointer.age/.65):0
  }
  advance(elapsed:number,pointer?:WindDisturbance){
    const dt=clamp(Number.isFinite(elapsed)?elapsed:0,0,.05)
    if(dt===0)return
    this.time+=dt
    const t=this.time,gust=Math.sin(t*.58)*.64+Math.sin(t*1.41)*.36
    this.gustRemaining=Math.max(0,this.gustRemaining-dt)
    const pulse=this.gustStrength
    const gustWind=this.gustDirection*pulse

    for(const p of this.grains){
      const wake=this.localWind(p,pointer)
      if(p.anchor>=0){
        const s=this.byId.get(p.anchor)
        if(!s){this.leave(p);continue}
        this.pin(p,s)
        p.rest-=dt*(1+Math.max(0,gust)*.72+wake*3.2)
        if(p.rest<=0||(wake>.7&&p.rest<1.6)){this.leave(p)}
        continue
      }
      // Air drag tends toward a slowly gusting horizontal wind while gravity,
      // eddies & turbulence give the small grains independently curved paths.
      const wind=28+p.depth*94+gust*(17+p.depth*38)+9*Math.sin(p.phase+t*1.3+p.y*.021)
      const eddy=18*Math.sin(t*.76+p.phase+p.x*.010)-9*Math.sin(t*1.29+p.y*.017)
      const away=pointer&&wake>0?(p.x<pointer.x?-1:1)*wake:0
      const pulseWind=pulse>0?gustWind*(198+p.depth*170)-wind*pulse*.92:0
      // Preserve the original wind clamp in normal operation. Velocity
      // admitted by the short pulse can decay naturally afterward.
      const minX=pulse>0?-276:Math.min(-38,p.vx),maxX=pulse>0?276:Math.max(220,p.vx)
      const minY=pulse>0?-83:Math.min(-74,p.vy)
      p.vx+=(wind+p.depth*2+away*108+pulseWind-p.vx)*Math.min(1,dt*(1.75+pulse*5.2))
      p.vy+=(23+p.depth*26+eddy-48*pulse+(pointer&&wake>0?(p.y<pointer.y?-85:44)*wake:0)-p.vy)*Math.min(1,dt*(2+pulse*1.4))
      p.vx=clamp(p.vx,minX,maxX);p.vy=clamp(p.vy,minY,108)
      const ox=p.x,oy=p.y,dx=p.vx*dt,dy=p.vy*dt,nx=ox+dx,ny=oy+dy
      // Only nearby y bands. Deduplicate their shared collider by id-independent
      // min-impact selection; no set allocation for each moving grain.
      const lo=clamp(Math.floor((Math.min(oy,ny)-2)/BIN)+1,0,this.bins.length-1)
      const hi=clamp(Math.floor((Math.max(oy,ny)+2)/BIN)+1,0,this.bins.length-1)
      let hit:Surface|undefined,at=1.00001,side=0;p.shaded=false
      for(let j=lo;j<=hi;j++)for(const r of this.bins[j]){
        if(nx>r.left&&nx<r.right&&ny>r.top+1&&ny<r.bottom)p.shaded=true
        const top=r.top-p.radius
        if(dy>0&&oy<=top&&ny>=top){
          const q=(top-oy)/dy,x=ox+dx*q
          if(q<at&&x>=r.left+p.radius&&x<=r.right-p.radius){hit=r;at=q;side=0}
        }
        // Windward wall: deflect a grain at the actual side. A portion of the
        // rising eddy goes above the lip, not through the surface boundary.
        if(Math.abs(dx)>.01){
          const left=dx>0?r.left-p.radius:r.right+p.radius
          if((dx>0&&ox<=left&&nx>=left)||(dx<0&&ox>=left&&nx<=left)){
            const q=(left-ox)/dx,y=oy+dy*q
            if(q<at&&y>=r.top&&y<=r.bottom){hit=r;at=q;side=dx>0?1:-1}
          }
        }
      }
      if(hit){
        // Some fine grains are at a visibly higher, non-contact depth. They
        // pass by the surface while near-plane saltating grains hit & settle.
        if(p.depth<.12){p.x=nx;p.y=ny}
        else {
          this.impacts++;p.x=ox+dx*at;p.y=oy+dy*at;p.shaded=false
          if(side===0&&p.vy<100&&pulse<.74&&this.count(hit.id)<capacity(hit)&&this.settled<this.grains.length*.16&&(gust<.82||this.random()<.54)){
            this.restOn(p,hit,p.x)
          }else if(side===0){
            p.y-=.8;p.vy=-Math.max(14,p.vy*.42)*(1+p.depth*.6);p.vx*=.81
          }else{
            // The grain loses its wall-normal momentum and slips along the
            // side until the slow gust draws it back around the tile.
            p.x-=side*.9;p.vx=-side*(12+p.depth*28);p.vy=(p.y-hit.top<18)?-24-p.depth*24:Math.max(35,p.vy+26)
            // Escape the upstream wake gradually: don't allow endless wall
            // collisions at one exact coordinate.
            if(this.random()<.055){p.x=nx;p.y=ny;p.shaded=true}
          }
        }
      } else {p.x=nx;p.y=ny}
      if(p.anchor<0&&(p.x>this.width+18||p.y>this.height+17||p.x<EDGE-28||p.y<EDGE-25))this.populate(p)
    }
  }
}
