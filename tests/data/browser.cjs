/** Optional real browser test. Requires Playwright (QA tool, not a runtime dependency). */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const http=require('node:http'),path=require('node:path');
const esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('vite'))]}));
(async()=>{
const harness=await esbuild.build({stdin:{contents:`import React from "react";import {createRoot} from "react-dom/client";import {useWorkspace} from "./src/data";function Harness(){const state=useWorkspace(); window.workspace=state; return React.createElement("span",{},String(state.ready))};createRoot(document.getElementById("root")).render(React.createElement(Harness));`,resolveDir:path.resolve(__dirname,'../..')},bundle:true,format:'iife',write:false,define:{'process.env.NODE_ENV':'"production"'}});
const js=harness.outputFiles[0].contents;
const server=http.createServer((req,res)=>{if(req.url==='/test.js'){res.writeHead(200,{'content-type':'application/javascript'}).end(js);return};if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'}).end('<!doctype html><meta charset="utf-8"><div id="root"></div><script src="test.js"></script>');return;}res.writeHead(404).end();});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.AURELIUS_CHROMIUM || undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const ctx=await browser.newContext(),p=await ctx.newPage();const go=async(page)=>{await page.goto(url);await page.waitForFunction(()=>window.workspace?.ready);};
try {
await go(p);assert.equal(await p.evaluate(()=>workspace.storage),'indexeddb');assert.equal(await p.evaluate(()=>workspace.provenance),'demo');
const result=await p.evaluate(async()=>{
  const write=workspace.addTask({title:'Browser check'});
  const pendingExit=new Event('beforeunload',{cancelable:true}); window.dispatchEvent(pendingExit);
  if(!pendingExit.defaultPrevented)throw Error('Pending write lacked unload warning');
  const r=await write;
  const completedExit=new Event('beforeunload',{cancelable:true});window.dispatchEvent(completedExit);
  if(completedExit.defaultPrevented)throw Error('Completed write left unload warning');
  return r;
});
const task=result.task;assert.equal(result.durability,'persisted');
await go(p);assert.equal(await p.evaluate(()=>workspace.data.tasks[0].title),'Browser check');
assert.equal(await p.evaluate(id=>workspace.updateTask(id,{status:'done'}),task.id),'persisted');
// Deliberately reload immediately after the acknowledged durable update; do not wait or read DB first.
await go(p);assert.equal(await p.evaluate(id=>workspace.data.tasks.find(t=>t.id===id).status,task.id),'done');
const q=await ctx.newPage();await go(q);
assert.equal((await p.evaluate(()=>workspace.addTask({title:'Concurrent tab'}))).durability,'persisted');
const conflict=await q.evaluate(async()=>{try{await workspace.addTask({title:'Should not replace'});return 'incorrect-success';}catch(e){return e.name;}});
assert.equal(conflict,'PersistenceError');
await q.waitForFunction(()=>workspace.storage==='memory'&&!workspace.pending&&workspace.error.includes('другой вкладке'));
assert.equal((await q.evaluate(()=>workspace.addTask({title:'Memory after conflict'}))).durability,'memory');
await go(p);assert.equal(await p.evaluate(()=>workspace.data.tasks.some(t=>t.title==='Should not replace')),false);
const old=await p.evaluate(()=>workspace.exportJson());await p.evaluate(async()=>{try{await workspace.importJson('{"bad":0}')}catch{return;}throw Error('accepted invalid input')});
assert.equal(await p.evaluate(()=>workspace.exportJson()),old);
assert.equal(await p.evaluate(()=>workspace.clear()),'persisted');await go(p);assert.equal(await p.evaluate(()=>workspace.data.tasks.length),0);
assert.equal(await p.evaluate(txt=>workspace.importJson(txt),old),'persisted');await go(p);assert.equal(await p.evaluate(()=>workspace.exportJson()),old);
assert.equal(await p.evaluate(()=>workspace.reset()),'persisted');await go(p);assert.equal(await p.evaluate(()=>workspace.provenance),'demo');
const fallback=await browser.newContext();const f=await fallback.newPage();await f.addInitScript(()=>Object.defineProperty(window,'indexedDB',{value:undefined}));
await go(f);assert.equal(await f.evaluate(()=>workspace.storage),'memory');assert.equal((await f.evaluate(()=>workspace.addTask({title:'Ephemeral'}))).durability,'memory');assert.ok(await f.evaluate(()=>workspace.exportJson().includes('Ephemeral')));await go(f);assert.equal(await f.evaluate(()=>workspace.data.tasks.some(t=>t.title==='Ephemeral')),false);
console.log('PASS: real Chromium isolated data-harness launch, IndexedDB pending unload guard, add/reload, acknowledged update immediate reload, conflict protection between tabs, invalid import retains state, persistent clear, export/import round trip, demo reset, inaccessible storage memory fallback.');await fallback.close();
} finally {await browser.close();await new Promise(r=>server.close(r));}
})().catch(err=>{console.error(err);process.exitCode=1;});
