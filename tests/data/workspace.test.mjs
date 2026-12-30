import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDemo} from '../../src/data/fixtures.ts';
import {validateWorkspace, serializeWorkspace, parseWorkspace, makeEmpty, MAX_IMPORT_BYTES, createTask, patchTask} from '../../src/data/schema.ts';
import {detectDevice} from '../../src/data/device.ts';
const fixed = () => makeDemo(new Date(2026,1,1,12));
test('synthetic dataset round-trips without network, links, or platform IDs',()=>{
  const w=fixed(); assert.deepEqual(parseWorkspace(serializeWorkspace(w)),w);
  for(const rows of Object.values(w).filter(Array.isArray)) for(const row of rows) assert.match(row.id,/^sample-/);
  assert.doesNotMatch(serializeWorkspace(w),/https?:\/\/|@|bearer |github\.com/i);
});
test('neutral first-run fixtures use visitor calendar day and cross month boundaries deterministically',()=>{
  const w=fixed();assert.equal(w.tasks[0].due,'2026-02-01');assert.equal(w.events[0].at,'2026-01-31T12:10:00Z');assert.deepEqual(w,fixed());
});
test('clear/export has no residual history',()=>{const x=makeEmpty();assert.equal(serializeWorkspace(x),'{"version":1,"tasks":[],"dotTasks":[],"projects":[],"planner":[],"mcps":[],"events":[],"chats":[]}');});
test('unsupported versions, unknown root keys and missing groups fail closed',()=>{
  for(const invalid of [{...fixed(),version:2},{...fixed(),extra:1},{...fixed(),mcps:undefined}])assert.throws(()=>validateWorkspace(invalid));
});
test('unknown record keys rejected; prototype-like keys cannot influence objects',()=>{
  const w=fixed(); w.projects[0].token='not-a-real-credential'; assert.throws(()=>validateWorkspace(w));assert.throws(()=>parseWorkspace(serializeWorkspace(makeEmpty()).replace('{"version"','{"__proto__":{},"version"')));
});
test('ID syntax, duplicate IDs and invalid row shape rejected per group',()=>{
  const a=fixed();a.tasks[1].id=a.tasks[0].id;assert.throws(()=>validateWorkspace(a));a.tasks[1].id='https://invalid';assert.throws(()=>validateWorkspace(a));
  for (const bad of [false,null,[],1]) {const w=fixed();w.chats[0]=bad;assert.throws(()=>validateWorkspace(w));}
});
test('invalid enum, text, bidi override and length rejected',()=>{
  for(const patch of [{status:'paused'},{priority:'top'},{title:' '},{title:'a'.repeat(181)},{title:'a\u202Eb'},{title:'line\nbreak'}]){const w=fixed();Object.assign(w.tasks[0],patch);assert.throws(()=>validateWorkspace(w));}
});
test('calendar, UTC instants and time ranges strictly checked',()=>{
  for(const bad of ['2025-02-29','2026-04-31','2026-1-2','2026-13-10']){let w=fixed();w.planner[0].date=bad;assert.throws(()=>validateWorkspace(w));}
  let w=fixed();w.planner[0].date='2024-02-29';assert.doesNotThrow(()=>validateWorkspace(w));
  for(const bad of ['25:00','13:60','1:00']){w=fixed();w.planner[0].time=bad;assert.throws(()=>validateWorkspace(w));}
  for(const bad of ['2026-02-30T12:00:00Z','2026-01-01T24:00:00Z','now']){w=fixed();w.events[0].at=bad;assert.throws(()=>validateWorkspace(w));}
});
test('bounded input includes actual UTF-8 bytes, not character count',()=>{
  assert.throws(()=>parseWorkspace('я'.repeat(MAX_IMPORT_BYTES / 2 + 1)), /лимит/);assert.throws(()=>parseWorkspace('not json'),/синтаксиса/);
  const x=makeEmpty();x.tasks=Array(2001).fill({});assert.throws(()=>validateWorkspace(x),/строк/);
});
test('invalid progress cannot create dishonest display',()=>{for(const n of [101,-1,50.7,null]){const w=fixed();w.dotTasks[0].progress=n;assert.throws(()=>validateWorkspace(w));}});
test('task create/update copies data, preserves immutable IDs, normalizes titles',()=>{
  const t=createTask({title:'  Проверка  '},'local-1');assert.deepEqual(t,{id:'local-1',title:'Проверка',priority:'normal',due:null,status:'todo'});
  const changed=patchTask(t,{status:'done'});assert.equal(changed.status,'done');assert.equal(t.status,'todo');assert.throws(()=>patchTask(t,{id:'x'}));
});
test('browser detection does not guess Android model from generic K',()=>{
  const generic=detectDevice('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36');assert.deepEqual(generic,{type:'Телефон',os:'Android',browser:'Chrome / Chromium',model:null});
  const named=detectDevice('Mozilla/5.0 (Linux; Android 14; SM-A123B Build/SAMPLE) SamsungBrowser/22.0 Chrome/116.0 Mobile Safari/537.36');assert.equal(named.model,'SM-A123B');assert.equal(named.browser,'Samsung Internet');
  assert.equal(detectDevice('').model,null);
  assert.equal(detectDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/130.0').os,'Windows');
});
