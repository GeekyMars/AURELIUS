import { useEffect, useSyncExternalStore } from 'react';
import { makeDemo } from './fixtures';
import { createTask, makeEmpty, parseWorkspace, patchTask, serializeWorkspace, type TaskInput, type TaskPatch, type Workspace } from './schema';
import {openWorkspaceDB, readSaved, writeSaved, type Provenance} from './persistence';

export type Durability = 'persisted' | 'memory';
export class PersistenceError extends Error {
  constructor(message:string) { super(message); this.name='PersistenceError'; }
}
interface Snapshot {
  data:Workspace; ready:boolean; pending:boolean; provenance:Provenance; storage:'loading'|'indexeddb'|'memory'; error:string|null;
}
let snapshot:Snapshot={data:makeDemo(),ready:false,pending:false,provenance:'demo',storage:'loading',error:null};
let db:IDBDatabase|null=null, loading:Promise<void>|null=null, revision:string|null=null;
let readFailed=false, blockedWrite=false;
let queue:Promise<void>=Promise.resolve(), pendingCount=0;
function onPendingExit(event:BeforeUnloadEvent){event.preventDefault();event.returnValue='';}
function startPending(){if(pendingCount++===0&&typeof window!=='undefined')window.addEventListener('beforeunload',onPendingExit);}
function endPending(){if(--pendingCount===0&&typeof window!=='undefined')window.removeEventListener('beforeunload',onPendingExit);publish({pending:pendingCount>0});}
const listeners=new Set<()=>void>();
function publish(patch:Partial<Snapshot>){ snapshot={...snapshot,...patch}; for(const l of listeners) l(); }
const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};};
function getSnapshot(){return snapshot;}
function start(){
  if(loading) return loading;
  loading=(async()=>{
    try {
      db=await openWorkspaceDB(globalThis.indexedDB);
      const saved=await readSaved(db);
      if(saved) {revision=saved.revision; publish({data:saved.data,provenance:saved.provenance});}
      publish({ready:true,storage:'indexeddb'});
    } catch {
      readFailed=!!db;
      publish({ready:true,storage:'memory',error:readFailed
        ? 'Сохранённые данные не удалось прочитать. Они не перезаписаны. Сейчас открыт образец; импорт или сброс заменит сохранённые данные.'
        : 'Хранилище браузера недоступно. Изменения останутся в этой вкладке; для сохранения экспортируйте JSON.'});
    }
  })();
  return loading;
}
function ensureReady(){if(!snapshot.ready) throw new Error('Подождите открытия локального хранилища.');}
function commit(data:Workspace,provenance:Provenance,replace=false):Promise<Durability>{
  ensureReady();
  serializeWorkspace(data); // apply same limits to UI edits, saves and exports
  const handle=db;
  if(!handle || ((readFailed || blockedWrite) && !replace && pendingCount===0)){
    publish({data,provenance});
    return Promise.resolve('memory');
  }
  startPending();
  publish({data,provenance,pending:true});
  // Queue writes; all callers resolve only when their actual transaction commits.
  // Never publish stored status as success prior to tx.oncomplete.
  const operation=queue.then(async():Promise<Durability>=>{
    if((readFailed || blockedWrite) && !replace) return 'memory';
    try{
      revision=await writeSaved(handle,data,provenance,revision,replace);readFailed=false;blockedWrite=false;
      publish({storage:'indexeddb',error:null});
      return 'persisted';
    } catch(e) {
      blockedWrite=true;
      const message=e instanceof Error?e.message:'Сохранить не удалось. Экспортируйте JSON.';
      publish({storage:'memory',error:message});
      throw new PersistenceError(message);
    }
  });
  const result=operation.finally(endPending);
  queue=result.then(()=>{},()=>{});
  return result;
}
const actions={
  async addTask(input:TaskInput){ensureReady();const task=createTask(input,crypto.randomUUID());const durability=await commit({...snapshot.data,tasks:[task,...snapshot.data.tasks]},'local');return {task,durability};},
  async updateTask(id:string,patch:TaskPatch){ensureReady();if(!snapshot.data.tasks.some(t=>t.id===id)) throw new Error('Задача не найдена.');
    return commit({...snapshot.data,tasks:snapshot.data.tasks.map(t=>t.id===id?patchTask(t,patch):t)},'local');},
  async removeTask(id:string){ensureReady();if(!snapshot.data.tasks.some(t=>t.id===id)) throw new Error('Задача не найдена.');
    return commit({...snapshot.data,tasks:snapshot.data.tasks.filter(t=>t.id!==id)},'local');},
  async importJson(text:string){ensureReady();return commit(parseWorkspace(text),'local',true);},
  exportJson(){ensureReady();return serializeWorkspace(snapshot.data);},
  async reset(){ensureReady();return commit(makeDemo(),'demo',true);},
  async clear(){ensureReady();return commit(makeEmpty(),'local',true);}
};
export function useWorkspace(){
  const state=useSyncExternalStore(subscribe,getSnapshot,getSnapshot);
  useEffect(()=>{void start();},[]);
  return {...state,...actions};
}
