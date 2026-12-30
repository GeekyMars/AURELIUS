import test from 'node:test'
import assert from 'node:assert/strict'
import {SandPhysics,grainCount,MAX_SURFACES} from '../../src/atmosphere/sandPhysics.ts'

const W=440,H=760
const tile={id:7,left:20,right:420,top:150,bottom:275}
const make=(seed=82119)=>new SandPhysics(W,H,'high',seed)
function isolate(sim,changes={}){
 const chosen=sim.grains[0]
 // Keep the remaining particles away from the rectangle for these assertions.
 for(const p of sim.grains){p.x=30;p.y=500;p.vx=50;p.vy=1}
 Object.assign(chosen,{x:190,y:145,vx:42,vy:94,radius:.8,depth:.61,phase:0,anchor:-1,tone:0,...changes})
 return chosen
}
const tick=(sim,n,dt=1/60)=>{for(let i=0;i<n;i++)sim.advance(dt)}

test('specified quality densities have hard bounds on giant & tiny canvases',()=>{
 assert.equal(grainCount(10,10,'high'),270)
 assert.equal(grainCount(100000,100000,'high'),940)
 assert.ok(grainCount(1000,700,'high')>grainCount(1000,700,'balanced'))
 assert.ok(grainCount(1000,700,'balanced')>grainCount(1000,700,'low'))
})
test('actual top-edge crossing settles above the tile and records an impact',()=>{
 const sim=make();sim.setSurfaces([tile]);const p=isolate(sim)
 tick(sim,8)
 assert.equal(p.anchor,tile.id)
 assert.equal(sim.impacts,1)
 assert.equal(sim.deposits,1)
 assert.equal(sim.settled,1)
 assert.ok(p.x>tile.left&&p.x<tile.right)
 assert.ok(p.y<tile.top&&p.y>tile.top-3)
 const stable={x:p.x,y:p.y};tick(sim,4)
 assert.deepEqual({x:p.x,y:p.y},stable)
})
test('settled grain follows measured surface through scroll and resize',()=>{
 const sim=make();sim.setSurfaces([tile]);const p=isolate(sim);tick(sim,8)
 const u=p.u;sim.resize(660,970)
 sim.setSurfaces([{...tile,left:70,right:630,top:84,bottom:218}])
 assert.equal(p.anchor,7)
 assert.ok(Math.abs(p.x-(70+560*u))<1e-10)
 assert.ok(p.y>81&&p.y<84)
 assert.equal(sim.settled,1)
 sim.setSurfaces([]);assert.equal(p.anchor,-1);assert.equal(sim.settled,0);assert.ok(sim.releases>0)
})
test('wind/elapsed dwell eventually re-entrains deposited grains',()=>{
 const sim=make();sim.setSurfaces([tile]);const p=isolate(sim);tick(sim,8)
 assert.equal(p.anchor,7);p.rest=.01;sim.advance(.02,{x:p.x,y:p.y,age:0})
 assert.equal(p.anchor,-1);assert.equal(sim.settled,0);assert.equal(sim.releases,1)
 assert.ok(p.vy<0&&p.vx>0)
})
test('windward tile side deflects motion instead of depositing on its face',()=>{
 const sim=make();sim.setSurfaces([tile]);const p=isolate(sim,{x:16,y:208,vx:155,vy:0})
 sim.advance(.04)
 assert.ok(sim.impacts>0)
 assert.equal(p.anchor,-1)
 assert.ok(p.x<tile.left&&p.vx<0)
 assert.equal(sim.deposits,0)
})
test('random seed is reproducible and cursor gust is local',()=>{
 const a=make(),b=make();a.setSurfaces([tile]);b.setSurfaces([tile]);tick(a,120);tick(b,120)
 assert.deepEqual(a.grains,b.grains);assert.equal(a.deposits,b.deposits)
 const p=a.grains.find(g=>g.anchor<0);const q=b.grains[a.grains.indexOf(p)]
 a.advance(.05,{x:p.x+5,y:p.y-5,age:0});b.advance(.05)
 assert.notEqual(p.vx,q.vx)
})
test('rejects invalid/offscreen rectangles and bounds collider count',()=>{
 const sim=make();sim.setSurfaces([{...tile,id:1,top:800,bottom:922},{...tile,id:2,left:50,right:48},{...tile,id:3,left:NaN},...Array.from({length:300},(_,i)=>({...tile,id:i+100}))])
 assert.equal(sim.surfaces.length,MAX_SURFACES)
 assert.ok(sim.surfaces.every(x=>x.id>=100))
})
test('long stress maintains finite state, bounded occupancy and real landings',()=>{
 const sim=new SandPhysics(1060,870,'high',15433)
 sim.setSurfaces(Array.from({length:24},(_,i)=>({id:i,left:12+(i%4)*254,right:242+(i%4)*254,top:64+Math.floor(i/4)*124,bottom:160+Math.floor(i/4)*124})))
 tick(sim,3600)
 assert.ok(sim.impacts>100&&sim.deposits>25&&sim.releases>20)
 assert.equal(sim.settled,sim.grains.filter(p=>p.anchor>=0).length)
 assert.ok(sim.settled<=Math.ceil(sim.grains.length*.16))
 assert.ok(sim.grains.every(p=>Number.isFinite(p.x+p.y+p.vx+p.vy+p.rest)))
 assert.ok(sim.grains.length<=940)
 const off=sim.settled;sim.advance(0);assert.equal(sim.settled,off)
})
