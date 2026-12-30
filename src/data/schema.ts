/** Public, versioned workspace schema. It contains display data, never credentials. */
export type TaskStatus = 'todo' | 'doing' | 'done';
export type Priority = 'low' | 'normal' | 'high';
export interface Task { id: string; title: string; status: TaskStatus; priority: Priority; due: string | null }
export interface DotTask extends Task { stage: string; progress: number; blocker: string | null }
export interface Project { id: string; title: string; description: string; status: 'active' | 'paused' | 'done'; version: string }
export interface PlanEntry { id: string; title: string; date: string; time: string | null }
export interface Mcp { id: string; title: string; description: string; status: 'available' | 'offline' | 'unknown' }
export interface EventItem { id: string; title: string; detail: string; at: string }
export interface Chat { id: string; title: string; summary: string; updatedAt: string }
export interface Workspace {
  version: 1;
  tasks: Task[];
  dotTasks: DotTask[];
  projects: Project[];
  planner: PlanEntry[];
  mcps: Mcp[];
  events: EventItem[];
  chats: Chat[];
}
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const limits = { tasks: 2000, dotTasks: 1000, projects: 500, planner: 2000, mcps: 250, events: 3000, chats: 500 } as const;
export type TaskInput = { title: string; priority?: Priority; status?: TaskStatus; due?: string | null };
export type TaskPatch = Partial<Omit<Task, 'id'>>;

function fail(where: string, reason: string): never { throw new Error(`Некорректные данные (${where}): ${reason}.`); }
function obj(x: unknown, where: string): Record<string, unknown> {
  if (!x || typeof x !== 'object' || Array.isArray(x)) fail(where, 'ожидался объект');
  return x as Record<string, unknown>;
}
function keys(x: Record<string, unknown>, fields: readonly string[], where: string) {
  if (Object.keys(x).some(k => !fields.includes(k))) fail(where, 'неизвестное поле');
  if (fields.some(k => !Object.hasOwn(x, k))) fail(where, 'пропущено обязательное поле');
}
function str(x: unknown, max: number, where: string): string {
  if (typeof x !== 'string' || x.length > max || !x.trim() || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(x)) fail(where, 'недопустимый текст');
  return x.trim();
}
function choose<T extends string>(x: unknown, choices: readonly T[], where: string): T {
  if (typeof x !== 'string' || !choices.includes(x as T)) fail(where, 'неизвестное значение');
  return x as T;
}
function date(x: unknown, where: string): string {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(x)) fail(where, 'ожидалась дата YYYY-MM-DD');
  const d = new Date(x + 'T00:00:00Z');
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== x) fail(where, 'несуществующая дата');
  return x;
}
function instant(x: unknown, where: string): string {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/u.test(x)) fail(where, 'ожидалось время UTC с суффиксом Z');
  date(x.slice(0, 10), where);
  return x;
}
function time(x: unknown, where: string): string {
  if (typeof x !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(x)) fail(where, 'ожидалось время HH:mm');
  return x;
}
function id(x: unknown, where: string): string {
  if (typeof x !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/u.test(x)) fail(where, 'недопустимый ID');
  return x;
}
const fields = ['id','title','priority','status','due'] as const;
function taskFields(v: Record<string, unknown>, path: string): Task {
  return {id:id(v.id,path),title:str(v.title,180,path),status:choose(v.status,['todo','doing','done'] as const,path),
    priority:choose(v.priority,['low','normal','high'] as const,path),due:v.due === null ? null : date(v.due,path)};
}
function readTask(x: unknown, where: string): Task { const v=obj(x,where); keys(v,fields,where); return taskFields(v,where); }
function readDot(x: unknown, where: string): DotTask {
  const v=obj(x,where); keys(v,[...fields,'stage','progress','blocker'],where);
  if (typeof v.progress !== 'number' || !Number.isInteger(v.progress) || v.progress < 0 || v.progress > 100) fail(where,'прогресс вне 0–100');
  return {...taskFields(v,where),stage:str(v.stage,180,where),progress:v.progress,blocker:v.blocker===null?null:str(v.blocker,500,where)};
}
function rows<T extends {id:string}>(v: unknown, group: keyof typeof limits, parser: (x:unknown,path:string)=>T): T[] {
  if (!Array.isArray(v) || v.length > limits[group]) fail(group,'слишком много строк или ожидался массив');
  const ids=new Set<string>();
  return v.map((x, i) => {const path=group+'['+i+']'; const item=parser(x,path); if(ids.has(item.id)) fail(path,'повторяющийся ID'); ids.add(item.id); return item;});
}
/** Return new allowlisted objects; never merge arbitrary imported keys into state. */
export function validateWorkspace(x: unknown): Workspace {
  const w=obj(x,'workspace'); keys(w,['version',...Object.keys(limits)],'workspace');
  if(w.version!==1) fail('version','неподдерживаемая версия формата');
  return {
    version:1, tasks:rows(w.tasks,'tasks',readTask), dotTasks:rows(w.dotTasks,'dotTasks',readDot),
    projects:rows(w.projects,'projects',(x,p)=>{const v=obj(x,p); keys(v,['id','title','description','status','version'],p); return {id:id(v.id,p),title:str(v.title,180,p),description:str(v.description,800,p),status:choose(v.status,['active','paused','done'] as const,p),version:str(v.version,40,p)};}),
    planner:rows(w.planner,'planner',(x,p)=>{const v=obj(x,p); keys(v,['id','title','date','time'],p); return {id:id(v.id,p),title:str(v.title,180,p),date:date(v.date,p),time:v.time===null?null:time(v.time,p)};}),
    mcps:rows(w.mcps,'mcps',(x,p)=>{const v=obj(x,p); keys(v,['id','title','description','status'],p);return {id:id(v.id,p),title:str(v.title,180,p),description:str(v.description,800,p),status:choose(v.status,['available','offline','unknown'] as const,p)};}),
    events:rows(w.events,'events',(x,p)=>{const v=obj(x,p);keys(v,['id','title','detail','at'],p);return {id:id(v.id,p),title:str(v.title,180,p),detail:str(v.detail,800,p),at:instant(v.at,p)};}),
    chats:rows(w.chats,'chats',(x,p)=>{const v=obj(x,p);keys(v,['id','title','summary','updatedAt'],p);return {id:id(v.id,p),title:str(v.title,180,p),summary:str(v.summary,800,p),updatedAt:instant(v.updatedAt,p)};})
  };
}
export function serializeWorkspace(data: Workspace): string {
  const text=JSON.stringify(validateWorkspace(data));
  if(new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) fail('workspace','превышен лимит 2 МиБ');
  return text;
}
export function parseWorkspace(text: string): Workspace {
  if(typeof text !== 'string' || text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) fail('JSON','превышен лимит 2 МиБ');
  let value: unknown;
  try { value=JSON.parse(text); } catch { fail('JSON','ошибка синтаксиса'); }
  return validateWorkspace(value);
}
export function makeEmpty(): Workspace {return {version:1,tasks:[], dotTasks:[],projects:[],planner:[],mcps:[],events:[],chats:[]};}
export function createTask(input: TaskInput, newId:string): Task {return readTask({id:newId,title:input.title,status:input.status??'todo',priority:input.priority??'normal',due:input.due??null},'задача');}
export function patchTask(task:Task, patch:TaskPatch): Task { const v=obj(patch,'задача'); if(Object.keys(v).some(k=>!['title','due','priority','status'].includes(k))) fail('задача','поле нельзя менять'); return readTask({...task,...v},'задача'); }
