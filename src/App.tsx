import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type MouseEvent as ReactMouseEvent } from 'react';
import { flushSync } from 'react-dom';
import Dashboard from './ui/Dashboard';

// A split point, rather than a CSS-hidden canvas: plain mode never fetches the renderer.
const CinemaScene = lazy(() => import('./scene/CinemaScene'));
const DesertBackdrop = lazy(() => import('./atmosphere/DesertBackdrop'));
const SandField = lazy(() => import('./atmosphere/SandField'));
const pages = [
 ['overview','Обзор'], ['tasks','Личные задачи'], ['dot-tasks','Задачи Дота'],
 ['projects','Проекты'], ['planner','Планировщик'], ['mcp','MCP'], ['events','События'],
 ['chats','Чаты'], ['device','Устройство'],
] as const;
const valid = (s: string) => pages.some(([key]) => key === s);
const route = () => { const s = location.hash.replace(/^#\/?/, ''); return valid(s) ? s : 'overview'; };
type Quality = 'high'|'balanced'|'low';
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)');
function allowRouteMotion() {
 return !document.hidden && !reduceMotion().matches && !matchMedia('(forced-colors: active)').matches;
}

function Compass({small=false}:{small?:boolean}) {
 return <svg viewBox="0 0 42 42" width={small?22:34} height={small?22:34} fill="none" aria-hidden="true"><circle cx="21" cy="21" r="16" stroke="currentColor" strokeWidth="1"/><path d="M21 0v9m0 24v9M0 21h9m24 0h9M10 31 21 7l11 24-11-8Z" stroke="currentColor" strokeWidth="1.6"/><path d="m21 23 0-16 5 15Z" fill="currentColor"/></svg>;
}
function Plate() {
 // Original engraved elevation. Inline SVG: no download or GPU animation in plain mode.
 const contour=(z:number)=>Array.from({length:111},(_,i)=>{const x=i*6;const y=154+z*2.25+15*Math.sin(x/135+z/19)+8*Math.sin(x/58-z/14)+3*Math.sin(x/28+z/25);return (i?'L':'M')+x.toFixed(1)+','+y.toFixed(1);}).join(' ');
 return <svg className="arb-plate" viewBox="0 0 660 256" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
 <defs><pattern id="arb-grid" width="22" height="22" patternUnits="userSpaceOnUse"><path d="M22 0H0V22" fill="none" stroke="#c5ac75" strokeOpacity=".12" strokeWidth=".6"/></pattern><clipPath id="arb-sun"><circle cx="419" cy="105" r="63"/></clipPath></defs>
 <rect width="660" height="256" fill="#181b18"/><rect width="660" height="256" fill="url(#arb-grid)"/>
 <g fill="none" stroke="#d5b97c" strokeWidth=".8" opacity=".8"><circle cx="419" cy="105" r="72" strokeDasharray="1 5"/><circle cx="419" cy="105" r="63"/><path d="M294 105h250M419 13v181" strokeDasharray="8 5 1 4"/><g clipPath="url(#arb-sun)">{Array.from({length:44},(_,i)=><path key={i} d={`M340 ${39+i*3.1}h160`} opacity={.35+i/100}/>)}</g></g>
 <path d="M0 178 47 157 114 163 163 147 207 155 245 142 300 145 352 132 387 137 437 121 477 127 519 115 564 122 612 105 660 108V256H0Z" fill="#1c211c" stroke="#877552" strokeWidth="1"/>
 <g fill="none" stroke="#b69b6b">{Array.from({length:43},(_,i)=><path key={i} d={contour(i)} strokeWidth={i%6===0?1.15:.56} opacity={i%6===0?.85:.57}/>)}</g>
 <g transform="translate(248 98)" fill="none" stroke="#dbc28f"><path d="M-7 58 0 0 9 59-2 62Z" fill="#131613"/><path d="M0 0-2 62"/><circle cy="-10" r="2"/></g><g stroke="#dfc68f" strokeWidth=".9">{[42,616].map(x=><path key={x} d={`M${x-4} 31h8m-4-4v8`}/>)}</g>
 </svg>;
}
class SceneBoundary extends Component<{children:ReactNode;leave:()=>void},{failed:boolean}> {
 state={failed:false}; static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?<div className="arb-fault" role="alert"><Compass/><h2>Сцена недоступна</h2><p>Не удалось загрузить графику. Разделы панели работают без неё.</p><button className="arb-button" onClick={this.props.leave}>Выключить кинорежим</button></div>:this.props.children;}
}
// Ambient art is decorative and never a dependency of the actual workspace.
class AtmosphereBoundary extends Component<{children:ReactNode},{failed:boolean}> {
 state={failed:false}; static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?null:this.props.children;}
}
function QualityControl({quality,setQuality}:{quality:Quality;setQuality:(q:Quality)=>void}){
 return <label className="arb-quality">Качество <select aria-label="Качество сцены" value={quality} onChange={e=>setQuality(e.target.value as Quality)}><option value="high">Высокое</option><option value="balanced">Сбалансированное</option><option value="low">Низкое</option></select></label>;
}
export default function App(){
 const [section,setSection]=useState(route), [cinema,setCinema]=useState(false), [immersive,setImmersive]=useState(false), [ready,setReady]=useState(false), [quality,setQuality]=useState<Quality>('high');
 const [visible,setVisible]=useState(()=>!document.hidden);
 const content=useRef<HTMLElement>(null),nav=useRef<HTMLElement>(null),toggle=useRef<HTMLButtonElement>(null), openFull=useRef<HTMLButtonElement>(null),closeFull=useRef<HTMLButtonElement>(null),theater=useRef<HTMLDivElement>(null);
 const sceneReady=useCallback(()=>setReady(true),[]);
 const committed=useRef(section), inTheater=useRef(immersive), focusSection=useRef<string|null>(null);
 const cancelRoute=useRef<()=>void>(()=>{});
 inTheater.current=immersive;
 useEffect(()=>{
  const reduced=reduceMotion(), forced=window.matchMedia('(forced-colors: active)');
  let transition: ViewTransition|null=null, fallbackTimer=0, generation=0, alive=true;
  function clearVisual(){
   content.current?.removeAttribute('data-route-transition');
   document.documentElement.removeAttribute('data-arb-route-native');
  }
  function cancel(){
   ++generation;
   if(transition){const previous=transition;transition=null;previous.skipTransition();}
   if(fallbackTimer){window.clearTimeout(fallbackTimer);fallbackTimer=0;}
   clearVisual();
  }
  function commit(){
   const next=route();
   if(!alive || next===committed.current){focusSection.current=null;return;}
   const moveFocus=focusSection.current===next;
   focusSection.current=null;committed.current=next;
   // Only the route value changes. The Dashboard and its workspace subscription
   // stay mounted; no timer, async data gate or key-based reset accompanies navigation.
   flushSync(()=>setSection(next));
   if(moveFocus && !inTheater.current){
    content.current?.focus({preventScroll:true});
    content.current?.scrollIntoView({block:'start',behavior:'instant'});
   }
  }
  function navigate(){
   if(route()===committed.current && !transition)return;
   cancel();
   if(route()===committed.current){focusSection.current=null;return;}
   const el=content.current, epoch=generation;
   if(!el || !allowRouteMotion() || inTheater.current){commit();return;}
   // Named snapshots cover only the dashboard. Never snapshot the document,
   // live sand, navigation or theater. Limit capture on exceptionally long lists.
   const box=el.getBoundingClientRect();
   const cheapCapture=box.height<=Math.max(1,window.innerHeight)*3 && box.bottom>0 && box.top<window.innerHeight;
   if(typeof document.startViewTransition==='function' && cheapCapture){
    el.dataset.routeTransition='native';document.documentElement.setAttribute('data-arb-route-native','');
    try{
     const nextTransition=document.startViewTransition(()=>{if(alive && epoch===generation)commit();});
     transition=nextTransition;
     // A skipped or unsupported snapshot is not a routing failure. A superseded
     // update callback has no authority to commit an obsolete hash.
     void nextTransition.ready.catch(()=>{});
     void nextTransition.updateCallbackDone.catch(()=>{if(alive && epoch===generation)commit();});
     const finish=()=>{if(alive && epoch===generation){transition=null;clearVisual();}};
     void nextTransition.finished.then(finish,finish);
     return;
    }catch{clearVisual();}
   }
   // Lightweight entrance for unsupported browsers / tall workspaces. No layout
   // movement of live collision surfaces and no dependence on animationend.
   el.dataset.routeTransition='fallback';commit();
   fallbackTimer=window.setTimeout(()=>{if(alive&&epoch===generation){fallbackTimer=0;clearVisual();}},340);
  }
  const finishImmediately=()=>{
   if(route()!==committed.current || transition || fallbackTimer){cancel();commit();}
  };
  cancelRoute.current=finishImmediately;
  const visibility=()=>{setVisible(!document.hidden);if(document.hidden)finishImmediately();};
  const motion=()=>{if(!allowRouteMotion())finishImmediately();};
  window.addEventListener('hashchange',navigate);document.addEventListener('visibilitychange',visibility);
  reduced.addEventListener('change',motion);forced.addEventListener('change',motion);
  // Hash change while React was mounting still gets applied, without animation.
  if(route()!==committed.current)queueMicrotask(()=>{if(alive)commit();});
  return()=>{alive=false;cancel();cancelRoute.current=()=>{};window.removeEventListener('hashchange',navigate);document.removeEventListener('visibilitychange',visibility);reduced.removeEventListener('change',motion);forced.removeEventListener('change',motion);};
 },[]);
 const measureNav=useCallback((reveal:boolean)=>{
  const bar=nav.current, active=bar?.querySelector<HTMLAnchorElement>('a[aria-current="page"]');
  if(!bar || !active)return;
  const pad=11, left=active.offsetLeft, width=active.offsetWidth;
  bar.style.setProperty('--arb-indicator-x',`${left+pad}px`);
  bar.style.setProperty('--arb-indicator-w',`${Math.max(6,width-pad*2)}px`);
  bar.dataset.indicatorReady='true';
  if(reveal){
   const current=bar.scrollLeft;
   if(left<current || left+width>current+bar.clientWidth){
    const target=Math.max(0,Math.min(bar.scrollWidth-bar.clientWidth,left+width/2-bar.clientWidth/2));
    bar.scrollTo({left:target,behavior:allowRouteMotion()?'smooth':'instant'});
   }
  }
 },[]);
 useLayoutEffect(()=>{measureNav(true);},[section,cinema,measureNav]);
 useEffect(()=>{
  const bar=nav.current;if(!bar)return;
  const resize=()=>measureNav(false);
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(resize);
  observer?.observe(bar);bar.querySelectorAll('a').forEach(el=>observer?.observe(el));
  window.addEventListener('resize',resize,{passive:true});
  return()=>{observer?.disconnect();window.removeEventListener('resize',resize);};
 },[measureNav]);
 // A short visual acknowledgement, with no synthetic click, duplicate action or
 // blocking handler. Delegation covers both native mouse and keyboard clicks.
 const flashTimers=useRef(new Map<HTMLElement,number>());
 const clearFlashes=useCallback(()=>{
  for(const [el,id] of flashTimers.current){window.clearTimeout(id);el.removeAttribute('data-aur-flash');}
  flashTimers.current.clear();
 },[]);
 const flashClick=useCallback((e:ReactMouseEvent<HTMLDivElement>)=>{
  if(!allowRouteMotion() || !(e.target instanceof Element))return;
  const el=e.target.closest<HTMLElement>('button:not(:disabled), a[href]');
  if(!el || !el.matches('.arb-button,.arb-switch,.arb-nav a,.ar-metrics button,.ar-btn,.ar-btn-primary,.ar-icon-btn,.ar-link,.ar-checkbox,.ar-calendar-nav button,.ar-cal-grid button,.ar-chat button') || !e.currentTarget.contains(el) || el.closest('[inert]') || el.getAttribute('aria-disabled')==='true')return;
  const previous=flashTimers.current.get(el);
  if(previous)window.clearTimeout(previous);
  el.setAttribute('data-aur-flash','');
  flashTimers.current.set(el,window.setTimeout(()=>{el.removeAttribute('data-aur-flash');flashTimers.current.delete(el);},340));
 },[]);
 useEffect(()=>{
  const reduced=reduceMotion(),forced=matchMedia('(forced-colors: active)');
  const stop=()=>{if(!allowRouteMotion())clearFlashes();};
  reduced.addEventListener('change',stop);forced.addEventListener('change',stop);document.addEventListener('visibilitychange',stop);
  return()=>{clearFlashes();reduced.removeEventListener('change',stop);forced.removeEventListener('change',stop);document.removeEventListener('visibilitychange',stop);};
 },[clearFlashes]);
 useEffect(()=>{document.title=`${pages.find(p=>p[0]===section)?.[1]??'Обзор'} · AURELIUS`;},[section]);
 useEffect(()=>{if(!immersive)return;const orig=document.body.style.overflow;document.body.style.overflow='hidden';closeFull.current?.focus();
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();setImmersive(false);setReady(false);return;}if(e.key!=='Tab')return;const el=theater.current;if(!el)return;const nodes=Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(n=>n.getClientRects().length);if(!nodes.length)return;const a=nodes[0],b=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===a){e.preventDefault();b.focus();}else if(!e.shiftKey&&document.activeElement===b){e.preventDefault();a.focus();}};
  document.addEventListener('keydown',key);return()=>{document.body.style.overflow=orig;document.removeEventListener('keydown',key);if(openFull.current)openFull.current.focus();else toggle.current?.focus();};},[immersive]);
 const setPage=useCallback((s:string)=>{if(valid(s)&&s!==route()){focusSection.current=s;location.hash='/'+s;}},[]);
 const leave=()=>{cancelRoute.current();setCinema(false);setImmersive(false);setReady(false);};
 const enterScene=()=>{cancelRoute.current();setReady(false);setImmersive(true);};
 const exitScene=()=>{setImmersive(false);setReady(false);};
 const goContent=()=>{content.current?.focus({preventScroll:true});content.current?.scrollIntoView({block:'start'});};
 return <div className="arb-shell" onClickCapture={flashClick} data-cinema={cinema?'on':'off'} data-immersive={immersive?'on':'off'}>
 {cinema && <AtmosphereBoundary><Suspense fallback={null}><DesertBackdrop/></Suspense></AtmosphereBoundary>}
 {cinema && !immersive && <AtmosphereBoundary><Suspense fallback={null}><SandField active={visible} quality={quality} section={section}/></Suspense></AtmosphereBoundary>}
 <button className="arb-skip" onClick={goContent} inert={immersive}>К содержимому</button>
 <header className="arb-topbar" inert={immersive} data-sand-surface><a href="#/overview" className="arb-logo" aria-label="Aurelius — обзор"><Compass/><span>AURELIUS</span></a><span className="arb-bar-rule"/><span className="arb-edition">REBORN <i>/</i> 03</span><span className="arb-local"><i/>Локальная панель</span></header>
 <main className="arb-main" inert={immersive}>
 <div className="arb-heading"><div><div className="arb-kicker"><span/>{cinema?'РУБЕЖ ПУСТЫНИ · II':'АТЛАС НАБЛЮДЕНИЙ · I'}</div><h1>Обсерватория<span>.</span></h1></div><div className="arb-mode"><span className="arb-mode-caption">Режим отображения</span><button ref={toggle} role="switch" aria-checked={cinema} aria-label="Кинорежим" className="arb-switch" onClick={()=>{if(cinema)leave();else{cancelRoute.current();setReady(false);setCinema(true);}}}><span className="arb-switch-track"><i/></span> Кинорежим</button></div></div>
 {!cinema && <section className="arb-atlas" aria-label="Чертёж обсерватории"><div className="arb-atlas-copy"><span className="arb-kicker">AURELIUS / АТЛАС 01</span><h2>Имперская<br/><em>обсерватория</em></h2><p>Задачи, проекты и время под одним небом. Включи кинорежим, чтобы открыть горизонт.</p></div><div className="arb-atlas-art"><Plate/><span className="arb-fig">I — ЛИНИЯ ГОРИЗОНТА</span></div></section>}
 {cinema && <section className="arb-expedition" aria-label="Пустынная обсерватория" data-sand-surface>
 <div className="arb-expedition-copy"><Compass/><div><div className="arb-kicker">ЗАПАДНЫЙ ГОРИЗОНТ / 02</div><h2>Там, где солнце гаснет.</h2><p>Ветер несёт песок над обсерваторией. Войти в зал можно в любой момент.</p></div></div>
 <div className="arb-expedition-actions">{!immersive && <QualityControl quality={quality} setQuality={setQuality}/>}<button className="arb-button arb-enter-scene" ref={openFull} onClick={enterScene}>Развернуть сцену <span aria-hidden="true">↗</span></button></div>
 </section>}
 <nav ref={nav} className="arb-nav" aria-label="Разделы панели" data-sand-surface>{pages.map(([s,label])=><a key={s} href={'#/'+s} aria-current={section===s?'page':undefined}>{label}</a>)}<span className="arb-nav-indicator" aria-hidden="true"/></nav>
 <section className="arb-dashboard" ref={content} tabIndex={-1} aria-label={pages.find(p=>p[0]===section)?.[1]}><Dashboard section={section} onSection={setPage}/></section>
 </main><footer className="arb-footer" inert={immersive}><span>AURELIUS / REBORN</span><span>Пункт наблюдения 02</span></footer>
 {/* Keep the optional theater out of the dashboard stacking context. Ambient particles
    unmount in the theater; they cannot touch its controls or consume frames. */}
 {cinema && immersive && <div ref={theater} className="arb-theater is-immersive" role="dialog" aria-modal="true" aria-label="Обсерватория">
 <div className="arb-stage" data-ready={ready?'true':'false'}>
 <SceneBoundary leave={leave}><Suspense fallback={<div className="arb-load" role="status">Загрузка графического модуля…</div>}><CinemaScene active={visible} section={section} quality={quality} immersive={immersive} onReady={sceneReady}/>{!ready && <div className="arb-loading-ribbon" role="status">Подготовка сцены…</div>}</Suspense></SceneBoundary></div>
 <div className="arb-scene-bar"><div className="arb-scene-id"><Compass small/><span>Зал обсерватории</span></div><QualityControl quality={quality} setQuality={setQuality}/><button className="arb-button" ref={closeFull} onClick={exitScene}>Закрыть сцену <span aria-hidden="true">↙</span></button></div></div>}
 </div>;
}
