import { parseWorkspace, serializeWorkspace, type Workspace } from './schema';

export type Provenance = 'demo' | 'local';
interface RecordSnapshot { text:string; provenance:Provenance; revision:string; }
interface Saved { data:Workspace; provenance:Provenance; revision:string }
const DB='aurelius-reborn.workspace.v1', STORE='state', KEY='current';
const conflict='Данные изменились в другой вкладке. Экспортируйте несохранённые изменения и перезагрузите страницу.';
export function openWorkspaceDB(factory: IDBFactory | undefined): Promise<IDBDatabase> {
  if(!factory) return Promise.reject(new Error('IndexedDB недоступна.'));
  return new Promise((resolve,reject)=>{
    const req=factory.open(DB,1);
    let expired=false;
    const timeout=setTimeout(()=>{expired=true; reject(new Error('Истекло время открытия локальной базы.'));},4500);
    req.onupgradeneeded=()=>{const db=req.result; if(!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);};
    req.onblocked=()=>{expired=true; clearTimeout(timeout);reject(new Error('Локальная база занята другой вкладкой.'));};
    req.onerror=()=>{clearTimeout(timeout);reject(new Error('Локальная база недоступна.'));};
    req.onsuccess=()=>{clearTimeout(timeout);const db=req.result;if(expired){db.close();return;} db.onversionchange=()=>db.close();resolve(db);};
  });
}
export async function readSaved(db:IDBDatabase):Promise<Saved | null>{
  const record=await new Promise<unknown>((resolve,reject)=>{
    const tx=db.transaction(STORE,'readonly'), req=tx.objectStore(STORE).get(KEY);
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(new Error('Не удалось прочитать данные на устройстве.'));
  });
  if(record === undefined) return null;
  if (!record || typeof record!=='object') throw new Error('Локальная запись повреждена.');
  const r=record as Partial<RecordSnapshot>;
  if(typeof r.revision!=='string' || (r.provenance!=='demo' && r.provenance!=='local') || typeof r.text!=='string') throw new Error('Локальная запись повреждена.');
  return {data:parseWorkspace(r.text),provenance:r.provenance,revision:r.revision};
}
export function writeSaved(db:IDBDatabase, data:Workspace, provenance:Provenance, expected:string|null, replace:boolean):Promise<string>{
  const text=serializeWorkspace(data);
  const revision=crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    let tx:IDBTransaction;
    try {tx=db.transaction(STORE,'readwrite',{durability:'strict'});}catch(e){if(!(e instanceof TypeError))throw e;tx=db.transaction(STORE,'readwrite');}
    const store=tx.objectStore(STORE);
    const read=store.get(KEY);
    let collided=false;
    read.onsuccess=()=>{
      const current=read.result as Partial<RecordSnapshot>|undefined;
      if(!replace && (current?.revision ?? null)!==expected){collided=true;tx.abort();return;}
      store.put({text,provenance,revision} satisfies RecordSnapshot,KEY);
    };
    tx.oncomplete=()=>resolve(revision);
    tx.onabort=()=>reject(new Error(collided ? conflict : 'Локальные изменения не сохранены. Экспортируйте копию JSON.'));
  });
}
