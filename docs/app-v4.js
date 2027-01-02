import {addWindowHeader,keepFocusInWindow} from './window-controls.js?v=118';
import {driveFolderField,driveFolderChange,boardDriveYear} from './project-drive-field.js?v=118';
import {assigneeOptions,matchesAssignee} from './task-assignees.js?v=118';
import {bindDraft,draftKey} from './drafts.js?v=118';
import {dailyTasks,captureSurface,restoreSurface} from './journey-state.js?v=118';
import {createWorkflow} from './task-workflow.js?v=118';
import {greeting,gauge,accentMenu,bindAccentMenu} from './theme.js?v=118';
import {api,hosted,session,isAdmin,canEditTask,canonicalName,loadWorkspace,saveWorkspace,isPending,hasConflict,settle,TEAM_URL} from './workspace-store.js?v=118';
import {createTeamUI} from './team-ui.js?v=118'
import {authGate,openAccount} from './auth-ui.js?v=118'
import {createDocumentsUI} from './documents.js?v=119';
import {createProjectDirectory} from './project-directory.js?v=119';
import {openBackupManager} from './backup-ui.js?v=118';
import {slackByTask, criticalChain, projectProgress as computeProgress, wouldCreateCycle} from './schedule.js?v=118';

const DB_NAME='living-project-hq', STORE='workspace', KEY='main';
const STATUS=[['planned','Запланирована'],['doing','В работе'],['blocked','Заблокирована'],['approval','На проверке'],['done','Готово']];
const PRIORITY=[['low','Низкий'],['medium','Средний'],['high','Высокий']];
const REL_TYPES=[['blocks','Блокирует'],['depends','Зависит от'],['approval','Согласование'],['related','Связано']];
const COLORS=['#7ce7d5','#76a9ff','#bb91ff','#ffc857','#ff8c8f','#8fd3ff'];
const id=()=>crypto.randomUUID?.()||Math.random().toString(36).slice(2)+Date.now().toString(36);
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const iso=d=>{const x=new Date(d);x.setMinutes(x.getMinutes()-x.getTimezoneOffset());return x.toISOString().slice(0,10)};
const todayISO=()=>iso(new Date());
const addDays=(n,base=new Date())=>{const d=new Date(base);d.setDate(d.getDate()+n);return iso(d)};
const dateObj=s=>s?new Date(`${s}T12:00:00`):null;
const dayDiff=(a,b)=>Math.round((dateObj(b)-dateObj(a))/864e5);
const fmtDate=s=>s?dateObj(s).toLocaleDateString('ru-RU',{day:'2-digit',month:'short'}):'—';
const fmtLong=s=>s?dateObj(s).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'}):'Без срока';

function starter(){
  const org=id(), personal=id(), p1=id(),p2=id(),p3=id();
  const s11=id(),s12=id(),s13=id(),s21=id(),s22=id(),s23=id(),s31=id(),s32=id();
  const tasks=[];
  const mk=(projectId,stageId,title,status,priority,start,due,assignee,description,position)=>{const t={id:id(),projectId,stageId,title,status,priority,startDate:start,dueDate:due,assignee,description,progress:status==='done'?100:status==='doing'?55:status==='approval'?80:status==='blocked'?30:10,checklist:[],position,inbox:false,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};tasks.push(t);return t};
  const a=mk(p1,s11,'Утвердить концепцию','approval','high',addDays(-1),addDays(0),'Алия','Фиксируем финальную версию перед запуском',{x:-7.2,y:3.0});
  const b=mk(p1,s12,'Подготовить макеты','planned','high',addDays(1),addDays(2),'Дизайнер','Начинается после утверждения концепции',{x:-3.7,y:1.3});
  const c=mk(p1,s13,'Передать материалы подрядчику','planned','medium',addDays(3),addDays(4),'Мария','Финальная передача материалов',{x:-7.0,y:-1});
  const d=mk(p2,s21,'Собрать программу мероприятия','doing','high',addDays(-2),addDays(2),'Алексей','Проверить тайминг, участников и площадку',{x:4.0,y:3.0});
  const e=mk(p2,s21,'Подтвердить спикеров','approval','medium',addDays(-1),addDays(0),'Мария','Получить подтверждение участников',{x:7.2,y:1.2});
  const f=mk(p2,s22,'Печать программы','planned','medium',addDays(3),addDays(5),'Подрядчик','Запуск после финального тайминга',{x:4.2,y:-1});
  mk(p3,s31,'Подготовить аналитику за месяц','doing','medium',addDays(-2),addDays(5),'Алия','Собрать показатели и комментарии',{x:0,y:-5});
  return {
    version:4,
    meta:{demo:true,createdAt:new Date().toISOString()},
    organizations:[{id:org,name:'Рабочие проекты',color:'#7ce7d5'},{id:personal,name:'Личное',color:'#bb91ff'}],
    projects:[
      {id:p1,orgId:org,name:'Запуск кампании',status:'active',color:'#7ce7d5',description:'Подготовка и запуск коммуникационной кампании',owner:'Алия',startDate:addDays(-5),dueDate:addDays(8)},
      {id:p2,orgId:org,name:'Форум',status:'active',color:'#76a9ff',description:'Подготовка программы и проведение форума',owner:'Алексей',startDate:addDays(-8),dueDate:addDays(12)},
      {id:p3,orgId:personal,name:'Система отчётности',status:'active',color:'#bb91ff',description:'Упрощение регулярной отчётности',owner:'Алия',startDate:addDays(-3),dueDate:addDays(18)}
    ],
    stages:[
      {id:s11,projectId:p1,name:'Концепция',order:1},{id:s12,projectId:p1,name:'Производство',order:2},{id:s13,projectId:p1,name:'Запуск',order:3},
      {id:s21,projectId:p2,name:'Программа',order:1},{id:s22,projectId:p2,name:'Материалы',order:2},{id:s23,projectId:p2,name:'Проведение',order:3},
      {id:s31,projectId:p3,name:'Сбор данных',order:1},{id:s32,projectId:p3,name:'Выпуск',order:2}
    ],
    milestones:[
      {id:id(),projectId:p1,stageId:s11,title:'Концепция утверждена',dueDate:addDays(0),done:false},
      {id:id(),projectId:p1,stageId:s13,title:'Кампания запущена',dueDate:addDays(8),done:false},
      {id:id(),projectId:p2,stageId:s21,title:'Программа зафиксирована',dueDate:addDays(2),done:false},
      {id:id(),projectId:p2,stageId:s23,title:'Форум проведён',dueDate:addDays(12),done:false}
    ],
    tasks,
    relations:[
      {id:id(),sourceId:a.id,targetId:b.id,type:'blocks'},
      {id:id(),sourceId:b.id,targetId:c.id,type:'blocks'},
      {id:id(),sourceId:e.id,targetId:d.id,type:'blocks'},
      {id:id(),sourceId:d.id,targetId:f.id,type:'blocks'}
    ]
  };
}

function normalizeState(raw){
  const s=raw&&typeof raw==='object'?raw:starter();
  const knownDemo=!s.meta&&['Запуск кампании','Форум','Система отчётности'].every(name=>s.projects?.some(p=>p.name===name));
  s.version=5;s.meta=s.meta||{demo:knownDemo};s.organizations=s.organizations||[];s.projects=s.projects||[];s.tasks=s.tasks||[];s.relations=s.relations||[];s.stages=s.stages||[];s.milestones=s.milestones||[];s.events=s.events||[];
  if(!s.organizations.length)s.organizations.push({id:id(),name:'Рабочие проекты',color:COLORS[0]});
  for(const [i,p] of s.projects.entries()){
    p.description??='';p.owner??='';p.members??=[];p.startDate??='';p.dueDate??='';p.color??=COLORS[i%COLORS.length];p.status??='active';p.archived??=false;
    let stages=s.stages.filter(x=>x.projectId===p.id);
    if(!stages.length){stages=[{id:id(),projectId:p.id,name:'Подготовка',order:1},{id:id(),projectId:p.id,name:'Реализация',order:2},{id:id(),projectId:p.id,name:'Завершение',order:3}];s.stages.push(...stages)}
    for(const t of s.tasks.filter(x=>x.projectId===p.id)){t.stageId??=stages[0]?.id||''}
  }
  for(const t of s.tasks){t.startDate??='';t.dueDate??='';t.description??='';t.assignee??='';t.status??='planned';t.priority??='medium';t.progress??=0;t.checklist??=[];t.position??=null;t.inbox=!!t.inbox||!t.projectId}
  return s;
}

async function loadState(){const value=await loadWorkspace(),loaded=normalizeState(value||starter());if(!value&&isAdmin())await saveWorkspace(loaded);return loaded}
async function persist(){await saveWorkspace(state)}
let state;
await authGate();
try{state=await loadState()}catch(e){const root=document.querySelector('#app');root.innerHTML='<div class="connection-error"><h1>Не удалось открыть рабочее пространство</h1><p></p><button onclick="location.reload()">Попробовать ещё раз</button></div>';root.querySelector('p').textContent=e.message;throw e}
let dirty=false,editGeneration=0;
let lastWorkView='list',hqFocusId=null;
let view,calendarMode='month',scope='all',assigneeFilter='all',currentProject='all',selectedTaskId=null,selectedProjectId=null,search='',hq=null,saveTimer=null,monthAnchor=new Date(),timelineStart=new Date();
const initialHash=new URLSearchParams(location.hash.replace(/^#/,''));
const taskPeopleOptions=()=>assigneeOptions(state.tasks,hosted?session.team:[]);
const validAssignee=value=>taskPeopleOptions().some(o=>o.key===value)?value:'all';
assigneeFilter=validAssignee(initialHash.get('assignee'));
const defaultView=()=>isAdmin()?'projects':'home';
const VIEWS=['projects','docs','home','board','list','kanban','calendar','people','hq','problems','integrations','notifications','archive','mine','awaiting'];
function routeView(params){
  const requested=params.get('view');
  if(VIEWS.includes(requested))return ['docs','projects'].includes(requested)&&!isAdmin()?'home':requested;
  return ['project','task','focus','scope','assignee','q'].some(key=>params.has(key))?'home':defaultView();
}
view=routeView(initialHash);
if(isWorkView(view)&&view!=='board')lastWorkView=view;
if(initialHash.get('project')&&state.projects.some(p=>p.id===initialHash.get('project')))currentProject=initialHash.get('project');
if(initialHash.get('task')&&state.tasks.some(t=>t.id===initialHash.get('task')))selectedTaskId=initialHash.get('task');
if(initialHash.get('focus')&&state.projects.some(p=>p.id===initialHash.get('focus')))selectedProjectId=initialHash.get('focus');
timelineStart.setHours(12,0,0,0);timelineStart.setDate(timelineStart.getDate()-3);
const app=document.querySelector('#app');
const teamUI=createTeamUI({statusOf:t=>effectiveStatus(t),statusName:v=>statusName(v),getState:()=>state,getView:()=>view,flush:flushChanges,reload:reloadTeam,modal,toast,setView,rerender:()=>{renderMain();renderInspector()},updateTask,openData:openDataModal,openTask:(id)=>{selectedTaskId=id;selectedProjectId=null;renderInspector()}});
const documentsUI=createDocumentsUI({toast,getState:()=>state,getProject:()=>currentProject,showAll:()=>{currentProject='all';scope='all';search='';documentsUI.reset();renderAll(true);},routeChanged:updateDocumentRoute,openTask:async id=>{await setView('list');selectedTaskId=id;selectedProjectId=null;renderInspector()}});
documentsUI.restoreRoute(initialHash);
const renderProjectDirectory=createProjectDirectory({openDocument:openDocumentArea,openAction:openDirectoryAction});
const workflow=createWorkflow({getState:()=>state,getTasks:()=>dailyTasks(state.tasks,state.projects,search),getSearch:()=>search,clearSearch:()=>{search='';const input=document.querySelector('#search');if(input)input.value='';renderMain();updateUrl();},modal,toast,setView,updateTask,deleteTask,blockers:autoBlockers,help:(id,reason)=>teamUI.openProblem(id,reason),answerProblem:x=>teamUI.answer(x),documents:documentsUI,openTask:id=>{selectedTaskId=id;selectedProjectId=null;renderInspector()},closeTask:()=>{selectedTaskId=null;renderInspector()},flush:flushChanges,reload:reloadTeam,addTask});
async function flushChanges(){clearTimeout(saveTimer);await settle();if(dirty){await persist();dirty=false;}if(hasConflict())throw new Error('Обновите общую базу перед продолжением.');if(!dirty&&!isPending())setSaveState(hosted?'Общая база · сохранено':'На устройстве · сохранено');}
async function reloadTeam(){state=normalizeState(await loadWorkspace());scheduleCache.clear();if(!state.tasks.some(t=>t.id===selectedTaskId))selectedTaskId=null;renderAll(false);}
let refreshing=false,notificationSnapshot='';
if(hosted)setInterval(async()=>{if(refreshing||document.hidden||view==='board'||view==='docs'||dirty||isPending()||hasConflict())return;refreshing=true;try{const x=await api('/api/workspace');if(dirty||isPending()||view==='board')return;if(x.revision!==session.revision){if(document.querySelector('.modal-backdrop,[data-quick-form]')||document.querySelector('[data-add] input[name=title]')?.value.trim()||selectedTaskId||document.activeElement?.matches('input,textarea,select')||document.querySelector('[data-select]:checked')){setSaveState('Есть обновления · нажмите «Обновить»');return;}state=normalizeState(x.data);Object.assign(session,{me:x.me,team:x.team,revision:x.revision});scheduleCache.clear();renderAll(false);setSaveState('Общая база · обновлено');}const ns=await api('/api/notifications');const signal=ns.map(n=>n.id+':'+(n.read_at||'')).join('|');if(view==='awaiting'&&signal!==notificationSnapshot&&!selectedTaskId&&!document.querySelector('.modal-backdrop')&&!document.activeElement?.matches('input,textarea,select'))renderMain();notificationSnapshot=signal;const button=document.querySelector('[data-view="notifications"]');if(button){const count=ns.filter(n=>!n.read_at).length;button.querySelector('[data-unread]').textContent=count||'';button.setAttribute('aria-label',`Уведомления: ${count} непрочитанных`);}}catch{setSaveState('Нет связи · повторим обновление');}finally{refreshing=false;}},15000);
const projectBy=x=>state.projects.find(p=>p.id===x), taskBy=x=>state.tasks.find(t=>t.id===x), stageBy=x=>state.stages.find(s=>s.id===x);
const statusName=v=>STATUS.find(x=>x[0]===v)?.[1]||v, priorityName=v=>PRIORITY.find(x=>x[0]===v)?.[1]||v;
const projectStages=p=>state.stages.filter(s=>s.projectId===p).sort((a,b)=>a.order-b.order);
const projectTasks=p=>state.tasks.filter(t=>t.projectId===p);
const projectMilestones=p=>state.milestones.filter(m=>m.projectId===p).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));
function isOverdue(t){return !!t.dueDate&&effectiveStatus(t)!=='done'&&dateObj(t.dueDate)<new Date(new Date().setHours(0,0,0,0))}
function predecessors(t){const ids=[];for(const r of state.relations){if(r.type==='blocks'&&r.targetId===t.id)ids.push(r.sourceId);if(r.type==='depends'&&r.sourceId===t.id)ids.push(r.targetId)}return ids.map(taskBy).filter(Boolean)}
function autoBlockers(t){if(t.status==='done')return[];return predecessors(t).filter(p=>effectiveStatusBase(p)!=='done')}
function effectiveStatusBase(t){return t?.status||'planned'}
function effectiveStatus(t){if(!t)return'planned';if(t.status==='done')return'done';if(t.status==='blocked')return'blocked';return autoBlockers(t).length?'blocked':t.status}
function isRisk(t){const st=effectiveStatus(t);return st==='blocked'||isOverdue(t)||(t.priority==='high'&&st!=='done'&&t.dueDate&&dateObj(t.dueDate)-Date.now()<3*864e5)}
let scheduleCache=new Map();
function projectSchedule(projectId){if(!scheduleCache.has(projectId)){const tasks=projectTasks(projectId);scheduleCache.set(projectId,{slack:slackByTask(tasks,state.relations),chain:criticalChain(tasks,state.relations),progress:computeProgress(tasks)})}return scheduleCache.get(projectId)}
const projectProgress=p=>projectSchedule(p).progress.percent;
function slackChip(t){if(!t.projectId)return '';const s=projectSchedule(t.projectId).slack.get(t.id);if(s===undefined)return '';if(s===0)return '<span class="slack slack-none">без запаса</span>';return `<span class="slack">запас ${s} ${word(s,'день','дня','дней')}</span>`}
function projectRiskCount(p){return projectTasks(p).filter(isRisk).length}
function word(n,one,few,many){const a=Math.abs(n)%100,b=a%10;return a>10&&a<20?many:b===1?one:b>1&&b<5?few:many}
function setSaveState(text='Сохранено'){const el=document.querySelector('#saveState');if(el)el.textContent=text}
function scheduleSave(){scheduleCache.clear();dirty=true;const generation=++editGeneration;clearTimeout(saveTimer);setSaveState('Сохраняю…');saveTimer=setTimeout(async()=>{try{await persist();if(generation===editGeneration)dirty=false;setSaveState(hosted?'Общая база · сохранено':'На устройстве · сохранено')}catch(e){setSaveState('Не сохранено');toast(e.message);showSaveRecovery(e)}},180)}
function showSaveRecovery(e){if(document.querySelector('#saveRecovery'))return;const box=document.createElement('div');box.id='saveRecovery';box.className='save-recovery';box.innerHTML='<strong>Изменения не сохранены</strong><p></p><button class="btn" data-backup>Скачать мои изменения</button><button class="btn primary" data-reload>Обновить общую базу</button>';box.querySelector('p').textContent=e.message;box.querySelector('[data-backup]').onclick=exportWorkspace;box.querySelector('[data-reload]').onclick=()=>{if(confirm('Несохранённые изменения будут потеряны. Вы скачали копию?')){dirty=false;location.reload()}};document.body.append(box)}

function toast(msg,action){
  document.querySelector('.toast')?.remove();
  const el=document.createElement('div');
  el.className='toast';
  el.innerHTML=`<span role="status"></span>${action?'<button type="button">Отменить</button>':''}`;
  document.body.append(el);
  el.querySelector('span').textContent=msg;
  if(action)el.querySelector('button').onclick=()=>{action();el.remove();};
  const duration=Math.max(action?8000:4000,Math.min(16000,String(msg).length*90));
  let timer;
  const resume=()=>{
    clearTimeout(timer);
    if(!el.matches(':hover, :focus-within'))timer=setTimeout(()=>el.remove(),duration);
  };
  for(const name of ['pointerenter','focusin'])el.addEventListener(name,()=>clearTimeout(timer));
  el.addEventListener('pointerleave',resume);
  el.addEventListener('focusout',()=>queueMicrotask(resume));
  resume();
}
let restoringRoute=false,routeReady=false;
// Scrolling must never write History: Safari shares a rate limit across push/replace.
const routeScroll=new Map();
const routeState=()=>({hq:true,scroll:0,entry:crypto.randomUUID()});
function updateUrl(replace=false){
  if(restoringRoute)return;
  const q=new URLSearchParams;
  if(view!=='home'||defaultView()!=='home')q.set('view',view);
  if(currentProject!=='all')q.set('project',currentProject);
  if(scope!=='all')q.set('scope',scope);
  if(assigneeFilter!=='all')q.set('assignee',assigneeFilter);
  if(search)q.set('q',search);
  if(selectedTaskId)q.set('task',selectedTaskId);else if(selectedProjectId)q.set('focus',selectedProjectId);
  if(view==='docs')documentsUI.writeRoute(q);
  const url=location.pathname+location.search+(q.size?'#'+q:'');
  if(!routeReady){history.replaceState(routeState(),'',url);routeReady=true;}
  else if(url!==location.pathname+location.search+location.hash){
    const state=replace&&history.state?.hq?history.state:routeState();
    history[replace?'replaceState':'pushState'](state,'',url);
  }
}
function restoreRoute(){
  restoringRoute=true;
  const savedScroll=routeScroll.get(history.state?.entry)??history.state?.scroll??0;
  const q=new URLSearchParams(location.hash.slice(1));
  const previous=view;
  view=routeView(q);
  if(previous==='board'&&view!=='board')void boardModule?.then(module=>module.closeBoard());
  currentProject=q.get('project')==='inbox'||state.projects.some(p=>p.id===q.get('project'))?q.get('project'):'all';
  assigneeFilter=validAssignee(q.get('assignee'));
  scope=SCOPES.some(([k])=>k===q.get('scope'))?q.get('scope'):'all';search=q.get('q')||'';
  selectedTaskId=state.tasks.some(t=>t.id===q.get('task'))?q.get('task'):null;
  selectedProjectId=!selectedTaskId&&state.projects.some(p=>p.id===q.get('focus'))?q.get('focus'):null;
  if(isWorkView(view)&&view!=='board')lastWorkView=view;
  documentsUI.restoreRoute(q);const result=renderAll(true,{replaceDocumentRoute:true});restoringRoute=false;
  const entry=history.state?.entry;
  void Promise.resolve(result).then(()=>requestAnimationFrame(()=>{
    if(history.state?.entry!==entry)return;
    const area=document.querySelector('#main .main-scroll');if(area)area.scrollTop=savedScroll;
  }));
}
addEventListener('popstate',restoreRoute);
document.addEventListener('scroll',e=>{if(!restoringRoute&&e.target.matches?.('#main .main-scroll')){const entry=history.state?.entry;if(entry){routeScroll.set(entry,e.target.scrollTop);if(routeScroll.size>200)routeScroll.delete(routeScroll.keys().next().value);}}},true);
let boardModule,mainGeneration=0,replaceDocumentGeneration=-1;
function updateDocumentRoute(){
  const replace=replaceDocumentGeneration===mainGeneration;
  replaceDocumentGeneration=-1;
  updateUrl(replace);
}
function documentWorkspace(){return view==='projects'||view==='docs';}

async function setView(next,options={}){
  if((next==='docs'||next==='projects')&&!isAdmin())return false;
  if(next==='board'&&dirty){
    clearTimeout(saveTimer);
    try{await persist();dirty=false;}catch(error){showSaveRecovery(error);return false;}
  }
  if(view==='docs'&&(next!=='docs'||options.documentRoute)){
    try{await documentsUI.flush();}catch(error){toast(error.message);return false;}
  }
  if(options.documentRoute){
    currentProject='all';scope='all';assigneeFilter='all';search='';
    document.querySelector('#search').value='';
    documentsUI.restoreRoute(options.documentRoute);
  }
  if(isWorkView(next)&&next!=='board')lastWorkView=next;
  const previous=view;
  view=next;
  if(previous==='board'&&next!=='board')void boardModule?.then(module=>module.closeBoard());
  if(next==='home')workflow.resetHome();
  if(!isWorkView(next)){selectedTaskId=null;selectedProjectId=null;}
  syncShellNavigation();
  if(!documentWorkspace()&&(previous==='docs'||previous==='projects'))renderSidebar();
  const rendering=renderMain(),generation=mainGeneration;
  if(next==='docs'){
    await rendering;
    if(generation!==mainGeneration)return false;
    renderInspector();
  }else{
    renderInspector();
    await rendering;
  }
  return generation===mainGeneration;
}

async function openDocumentArea(params){
  if(await setView('docs',{documentRoute:params})){
    const heading=document.querySelector('#main h1');
    if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
    return true;
  }
  return false;
}

async function openDirectoryAction(action){
  const controls={project:'[data-folder-new]',deal:'[data-new-deal]',drive:'[data-open-drive]'};
  if(!controls[action]||!await openDocumentArea(new URLSearchParams()))return;
  const button=document.querySelector(`#main ${controls[action]}`);
  if(button){
    if(action==='deal')replaceDocumentGeneration=mainGeneration;
    button.focus({preventScroll:true});button.click();
  }
}

const criticalPath=p=>projectSchedule(p).chain;
function allCriticalIds(){const set=new Set();for(const p of state.projects)projectSchedule(p.id).chain.forEach(x=>set.add(x));return set}

function filteredTasks(){
  let items=[...state.tasks];
  if(isWorkView(view))items=items.filter(t=>matchesAssignee(t,assigneeFilter,hosted?session.team:[]));
  if(currentProject==='inbox')items=items.filter(t=>!t.projectId||t.inbox);
  else{if(currentProject!=='all')items=items.filter(t=>t.projectId===currentProject)}
  if(scope==='today')items=items.filter(t=>t.dueDate===todayISO()&&effectiveStatus(t)!=='done');
  if(scope==='overdue')items=items.filter(isOverdue);
  if(scope==='blocked')items=items.filter(t=>effectiveStatus(t)==='blocked');
  if(scope==='week'){const end=addDays(7);items=items.filter(t=>(t.dueDate&&t.dueDate>=todayISO()&&t.dueDate<=end)||isOverdue(t))}
  if(scope==='risks')items=items.filter(isRisk);
  if(scope==='approval')items=items.filter(t=>effectiveStatus(t)==='approval');
  if(scope==='critical'){const ids=allCriticalIds();items=items.filter(t=>ids.has(t.id))}
  if(search){const q=search.toLowerCase();items=items.filter(t=>`${t.title} ${t.description} ${t.assignee} ${projectBy(t.projectId)?.name||''} ${stageBy(t.stageId)?.name||''}`.toLowerCase().includes(q))}
  return items;
}
function updateTask(taskId,patch){
  const t=taskBy(taskId);if(!t)return;
  if(!canEditTask(t)||(!isAdmin()&&Object.keys(patch).some(k=>!['status','progress','checklist'].includes(k)))){toast('Можно отмечать только свои задачи');return;}
  if(hosted&&['done','approval'].includes(patch.status)&&t.status!=='done'){
    if(t.status==='approval'){if(isAdmin())workflow.review(t,'accept');return;}
    if(patch.status==='approval'||t.requiresReview===true||t.result?.review?.decision==='return'){workflow.submit(t);return;}
  }
  const next={...t,...patch};if(next.startDate&&next.dueDate&&next.dueDate<next.startDate){toast('Срок не может быть раньше даты начала');renderInspector();return;}
  if(patch.status==='done'&&t.status!=='done'){const previous={status:t.status,progress:t.progress};toast('Готово — задача закрыта',()=>updateTask(taskId,previous));}
  if(patch.status==='done')patch={...patch,progress:100};
  Object.assign(t,patch,{updatedAt:new Date().toISOString()});if(patch.projectId!==undefined)t.inbox=!patch.projectId;
  const scroll=document.querySelector('#main .main-scroll')?.scrollTop||0;
  scheduleSave();renderMain();renderSidebar();renderInspector();const area=document.querySelector('#main .main-scroll');if(area)area.scrollTop=scroll;
}
function addTask(data,{quick=false}={}){const p=projectBy(data.projectId);const t={id:id(),title:data.title||'Новая задача',description:data.description||'',projectId:p?.id||'',stageId:data.stageId||projectStages(p?.id)[0]?.id||'',status:data.status||'planned',priority:data.priority||'medium',startDate:data.startDate||'',dueDate:data.dueDate||'',assignee:data.assignee||'',lead:data.assignee||'',contributors:[],expectedResult:data.expectedResult||'',requiresReview:data.requiresReview===true,progress:0,checklist:data.checklist||[],position:null,inbox:!p,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};if(hosted){t.createdBy=session.me.email;t.assigneeEmail=isAdmin()?(session.team.find(m=>m.name===t.assignee)?.email||''):session.me.email;if(!isAdmin()){t.assignee=session.me.name;t.assignees=[session.me.name];t.assigneeEmails=[session.me.email];t.requiresReview=false;t.lead=session.me.name;t.contributors=[];}}state.tasks.unshift(t);selectedTaskId=quick?null:t.id;selectedProjectId=null;scheduleSave();renderAll(true);toast('Задача создана')}
function deleteTask(taskId){if(!isAdmin()){toast('Действие доступно администратору');return;}const task=taskBy(taskId),rels=state.relations.filter(r=>r.sourceId===taskId||r.targetId===taskId);if(!task||!confirm(`Удалить задачу «${task.title}»?`))return;state.tasks=state.tasks.filter(t=>t.id!==taskId);state.relations=state.relations.filter(r=>r.sourceId!==taskId&&r.targetId!==taskId);if(selectedTaskId===taskId)selectedTaskId=null;scheduleSave();renderAll(false);toast('Задача удалена',()=>{state.tasks.unshift(task);state.relations.push(...rels);scheduleSave();renderAll(false)})}
function deleteProject(projectId){if(!isAdmin()){toast('Действие доступно администратору');return;}const project=projectBy(projectId);if(!project||!confirm(`Удалить проект «${project.name}» вместе с его задачами?`))return;const pack={project,tasks:projectTasks(projectId),stages:projectStages(projectId),milestones:projectMilestones(projectId)},taskIds=new Set(pack.tasks.map(t=>t.id));pack.relations=state.relations.filter(r=>taskIds.has(r.sourceId)||taskIds.has(r.targetId));state.projects=state.projects.filter(p=>p.id!==projectId);state.tasks=state.tasks.filter(t=>t.projectId!==projectId);state.stages=state.stages.filter(s=>s.projectId!==projectId);state.milestones=state.milestones.filter(m=>m.projectId!==projectId);state.relations=state.relations.filter(r=>!taskIds.has(r.sourceId)&&!taskIds.has(r.targetId));currentProject='all';selectedProjectId=null;selectedTaskId=null;scheduleSave();renderAll(false);toast('Проект удалён',()=>{state.projects.push(pack.project);state.tasks.push(...pack.tasks);state.stages.push(...pack.stages);state.milestones.push(...pack.milestones);state.relations.push(...pack.relations);scheduleSave();renderAll(false)})}
function duplicateProject(projectId){if(!isAdmin()){toast('Действие доступно администратору');return;}const source=projectBy(projectId);if(!source)return;const pid=id(),now=new Date().toISOString(),stageMap=new Map(),taskMap=new Map();const copy={...source,id:pid,name:`${source.name} — копия`,archived:false,createdAt:now,updatedAt:now,members:[...(source.members||[])]};state.projects.push(copy);for(const stage of projectStages(projectId)){const next={...stage,id:id(),projectId:pid};stageMap.set(stage.id,next.id);state.stages.push(next)}for(const task of projectTasks(projectId)){const next={...task,id:id(),projectId:pid,stageId:stageMap.get(task.stageId)||'',checklist:(task.checklist||[]).map(x=>({...x})),position:null,createdAt:now,updatedAt:now};taskMap.set(task.id,next.id);state.tasks.push(next)}for(const milestone of projectMilestones(projectId))state.milestones.push({...milestone,id:id(),projectId:pid,stageId:stageMap.get(milestone.stageId)||''});for(const relation of state.relations.filter(r=>taskMap.has(r.sourceId)&&taskMap.has(r.targetId)))state.relations.push({...relation,id:id(),sourceId:taskMap.get(relation.sourceId),targetId:taskMap.get(relation.targetId)});currentProject=pid;scope='all';selectedProjectId=pid;selectedTaskId=null;scheduleSave();renderAll(false);toast('Проект скопирован')}
function addRelation(a,b,type='blocks'){if(!isAdmin()){toast('Действие доступно администратору');return;}if(a===b||state.relations.some(r=>r.sourceId===a&&r.targetId===b&&r.type===type))return;const cycle=wouldCreateCycle(state.tasks,state.relations,a,b,type);if(cycle){toast(`Связь создаст цикл: ${cycle.map(x=>taskBy(x)?.title||'?').join(' → ')}`);return}state.relations.push({id:id(),sourceId:a,targetId:b,type});scheduleSave();renderInspector();renderMain();toast('Связь создана')}

const WORK_VIEWS=[['list','Список'],['kanban','Доска'],['calendar','Календарь'],['board','Свободный холст'],['hq','Связи']];
function isWorkView(v){return['list','kanban','calendar','board','hq'].includes(v)}
const SCOPES=[['all','Все'],['overdue','Просрочено'],['today','Сегодня'],['week','Неделя'],['blocked','Заблокировано'],['approval','Ждут решения'],['risks','Риски'],['critical','Критический путь']];
function places(){
  if(isAdmin())return [['projects','Проекты'],['docs','Документы'],...(hosted?[['letters','Письма и макеты']]:[]),['home','Сегодня']];
  return [['home','Мои задачи'],['work','Проекты'],['people','Команда']];
}
function placeTab([key,label]){
  const attr=key==='work'?'data-place="work"':key==='letters'?'data-open-letters':`data-view="${key}"`;
  return `<button type="button" class="tab" ${attr}>${label}</button>`;
}
function syncKeyboardViewport(){
  const shell=document.querySelector('.document-workspace');
  if(!shell||!window.visualViewport)return;
  const field=document.activeElement;
  const editable=field?.matches('textarea,[contenteditable=true],input:not([type=button],[type=checkbox],[type=radio],[type=submit],[type=file],[readonly])');
  const keyboard=editable&&matchMedia('(max-width:760px)').matches&&visualViewport.scale===1&&innerHeight-visualViewport.height>130;
  shell.classList.toggle('keyboard-open',!!keyboard);
  if(keyboard)shell.style.setProperty('--directory-visible-height',`${Math.round(visualViewport.height)}px`);
  else shell.style.removeProperty('--directory-visible-height');
}
window.visualViewport?.addEventListener('resize',syncKeyboardViewport,{passive:true});
document.addEventListener('focusin',syncKeyboardViewport);
document.addEventListener('focusout',()=>queueMicrotask(syncKeyboardViewport));

function syncShellNavigation(){
  const shell=document.querySelector('.app-shell');
  shell.classList.toggle('document-workspace',documentWorkspace());
  if(documentWorkspace())syncKeyboardViewport();else shell.classList.remove('keyboard-open');
  for(const button of shell.querySelectorAll('.view-tabs [data-view], .view-tabs [data-place]')){
    const active=button.dataset.place==='work'?isWorkView(view):button.dataset.view===view;
    button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  }
}
async function openLetters(){
  try{await flushChanges();if(view==='docs')await documentsUI.flush();location.href=isAdmin()?'letters.html?tab=library':'letters.html';}
  catch(error){toast(error.message);}
}
function workBar(main){
  if(!isWorkView(view))return;const bar=document.createElement('div');bar.className='work-bar';
  bar.innerHTML=`<div class="work-views" aria-label="Как показать задачи">${WORK_VIEWS.slice(0,3).map(([v,n])=>`<button aria-pressed="${view===v}" class="${view===v?'active':''}" data-view="${v}">${n}</button>`).join('')}</div><label class="scope-select project-select">Проект <select data-project-select><option value="all">Все проекты</option><option value="inbox" ${currentProject==='inbox'?'selected':''}>Входящие</option>${state.projects.filter(p=>!p.archived).map(p=>`<option value="${esc(p.id)}" ${p.id===currentProject?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label><label class="scope-select assignee-select">Исполнитель <select data-assignee-select>${taskPeopleOptions().map(o=>`<option value="${esc(o.key)}" ${o.key===assigneeFilter?'selected':''}>${esc(o.label)}</option>`).join('')}</select></label><label class="scope-select">Показать <select data-scope>${SCOPES.filter(([v])=>!['risks','critical'].includes(v)||v===scope).map(([v,n])=>`<option value="${v}" ${scope===v?'selected':''}>${n}</option>`).join('')}</select></label><details class="work-tools"><summary>Дополнительно</summary><div><label>Инструмент <select data-more-view><option value="">Выберите</option>${WORK_VIEWS.slice(3).map(([v,n])=>`<option value="${v}" ${view===v?'selected':''}>${n}</option>`).join('')}</select></label>${isAdmin()?`<label>Анализ <select data-analysis><option value="all">Без фильтра</option>${SCOPES.filter(([v])=>['risks','critical'].includes(v)).map(([v,n])=>`<option value="${v}" ${scope===v?'selected':''}>${n}</option>`).join('')}</select></label>`:''}</div></details>${currentProject!=='all'&&currentProject!=='inbox'?'<button class="btn" data-project-info>О проекте</button>':''}${currentProject!=='all'&&currentProject!=='inbox'&&isAdmin()?'<button class="btn" data-project-docs>Документы проекта</button>':''}`;
  main.prepend(bar);main.classList.add('has-workbar');bar.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>setView(b.dataset.view));bar.querySelector('[data-analysis]')?.addEventListener('change',e=>{scope=e.target.value;renderSidebar();renderMain();updateUrl();});bar.querySelector('[data-more-view]').onchange=e=>{if(e.target.value)setView(e.target.value);};
  bar.querySelector('[data-project-select]').onchange=e=>{currentProject=e.target.value;scope='all';selectedTaskId=null;selectedProjectId=null;renderAll(false);};
  bar.querySelector('[data-assignee-select]').onchange=e=>{assigneeFilter=e.target.value;selectedTaskId=null;selectedProjectId=null;renderAll(false);};
  bar.querySelector('[data-scope]').onchange=e=>{scope=e.target.value;renderSidebar();renderMain();updateUrl();};
  bar.querySelector('[data-project-info]')?.addEventListener('click',()=>{selectedProjectId=currentProject;selectedTaskId=null;renderInspector();});
  bar.querySelector('[data-project-docs]')?.addEventListener('click',()=>{documentsUI.reset();setView('docs');});
}
function shell(){
  app.innerHTML=`<div class="app-shell ${isAdmin()?'administrator-shell':''}"><header class="topbar"><div class="brand"><div class="mark"></div><div><strong>Проектная</strong><small>${hosted?esc(session.me.name)+' · '+(isAdmin()?'Администратор':'Участник'):'Мои проекты · на этом устройстве'}</small></div></div><nav class="view-tabs" aria-label="Разделы">${places().map(placeTab).join('')}</nav><div class="top-search"><input id="search" aria-label="Поиск по задачам" placeholder="Поиск задач, проектов, людей…" value="${esc(search)}"></div><span class="save-state" id="saveState" role="status">${dirty?'Сохраняю…':hosted?'Общая база':'На устройстве'}</span><div class="top-actions">${!hosted&&TEAM_URL?`<a class="btn team-mode" href="${TEAM_URL}">Командный режим ↗</a>`:''}${hosted?'<button class="btn notification-button" data-view="notifications" title="Уведомления" aria-label="Уведомления"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span data-unread></span></button>':''}<button type="button" class="btn journey-menu" id="mobileMenu" aria-haspopup="dialog">${isAdmin()?'Ещё':'Меню'}</button><button class="btn primary" id="newTask" aria-label="Новая задача">+ Задача</button></div></header><aside class="sidebar" id="sidebar"></aside><main class="main" id="main"></main><aside class="inspector" id="inspector"></aside></div>`;
  app.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>{
    if(button.dataset.view==='docs'&&view!=='docs')return openDocumentArea(new URLSearchParams());
    return setView(button.dataset.view);
  });
  const work=app.querySelector('[data-place=work]');
  if(work)work.onclick=()=>setView(lastWorkView);
  app.querySelector('[data-open-letters]')?.addEventListener('click',openLetters);
  app.querySelector('#search').oninput=event=>{search=event.target.value;renderMain();updateUrl(true);};
  app.querySelector('#newTask').onclick=openTaskModal;
  app.querySelector('#mobileMenu').onclick=openMobileMenu;
  syncShellNavigation();
}
function renderSidebar(){
  const el=document.querySelector('#sidebar');if(!el||documentWorkspace())return;
  const inbox=state.tasks.filter(t=>!t.projectId||t.inbox).length;
  const activeProjects=state.projects.filter(p=>!p.archived);
  let html=`<div class="side-title"><b>Пространство</b><button class="icon-btn" id="newOrg" aria-label="Управление пространствами" title="Управление пространствами">⚙</button></div><div class="tree"><div class="project-link ${currentProject==='inbox'?'active':''}" data-project="inbox" role="button" tabindex="0"><span>📥 Входящие</span><span class="count-pill">${inbox}</span></div><div class="project-link all-projects ${currentProject==='all'?'active':''}" data-project="all" role="button" tabindex="0"><span>Все проекты</span><span class="count-pill">${activeProjects.length}</span></div>`;
  for(const org of state.organizations){const ps=activeProjects.filter(p=>p.orgId===org.id);html+=`<div class="org"><div class="org-head"><span class="dot" style="background:${org.color||COLORS[0]}"></span>${esc(org.name)}</div>${ps.map(p=>`<div class="project-link ${currentProject===p.id?'active':''}" data-project="${p.id}" role="button" tabindex="0"><span>${esc(p.name)}</span><span class="count-pill">${projectRiskCount(p.id)?`⚠ ${projectRiskCount(p.id)}`:projectTasks(p.id).length}</span></div>`).join('')}</div>`}
  html+=`</div><div class="side-sep"></div><div class="filter-set side-links"><button class="filter-btn ${view==='integrations'?'active':''}" data-side-view="integrations">Подключения</button></div>`;
  el.innerHTML=html;
  el.querySelectorAll('[data-project]').forEach(x=>{const go=async()=>{if(view==='docs'){try{await documentsUI.flush();}catch(e){toast(e.message);return;}}currentProject=x.dataset.project;scope='all';view=lastWorkView;documentsUI.reset();selectedTaskId=null;selectedProjectId=null;renderAll(false);updateUrl()};x.onclick=go;x.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}}});
  el.querySelectorAll('[data-side-view]').forEach(x=>x.onclick=()=>setView(x.dataset.sideView));el.querySelector('#newOrg').onclick=openOrgModal;if(!isAdmin())el.querySelector('#newOrg').hidden=true;
}
function summary(items){return{overdue:items.filter(isOverdue).length,today:items.filter(t=>t.dueDate===todayISO()&&effectiveStatus(t)!=='done').length,blocked:items.filter(t=>effectiveStatus(t)==='blocked').length,approval:items.filter(t=>effectiveStatus(t)==='approval').length}}
// The same four numbers, the same words and the same filters on every screen.
function kpiStrip(items,{withGauge=false}={}){const s=summary(items);const all=items.length,done=items.filter(t=>effectiveStatus(t)==='done').length,doing=items.filter(t=>['doing','approval'].includes(effectiveStatus(t))).length;return`<div class="kpi-strip ${withGauge?'with-gauge':''}">${[['overdue','Просрочено','срок прошёл',s.overdue],['today','Сегодня','срок сегодня',s.today],['blocked','Заблокировано','ждут другие задачи',s.blocked],['approval','Ждут решения','на согласовании',s.approval]].map(([k,n,d,v])=>`<button class="kpi kpi-${k} ${v?'has':''}" data-kpi="${k}"><span>${n}</span><i class="kpi-go" aria-hidden="true"></i><strong>${v}</strong><small>${d}</small></button>`).join('')}${withGauge?`<div class="kpi kpi-gauge"><span>Прогресс задач</span>${gauge(done,doing,all)}<div class="gauge-legend"><span class="l-done">Готово</span><span class="l-doing">В работе</span><span class="l-rest">Впереди</span></div></div>`:''}</div>`}
function bindKpis(main){main.querySelectorAll('[data-kpi]').forEach(x=>x.onclick=()=>{scope=x.dataset.kpi;setView(isWorkView(view)&&view!=='board'?view:lastWorkView)})}
function pageTitle(){if(currentProject==='inbox')return'Входящие';if(currentProject!=='all')return projectBy(currentProject)?.name||'Проект';if(scope==='today')return'Срок сегодня';if(scope==='overdue')return'Просрочено';if(scope==='blocked')return'Заблокировано';if(scope==='week')return'Неделя';if(scope==='risks')return'Риски';if(scope==='approval')return'Ждут решения';if(scope==='critical')return'Критический путь';return'Все проекты'}
function contextName(){if(currentProject==='inbox')return'Входящие';if(currentProject!=='all')return projectBy(currentProject)?.name||'Проект';return'Все проекты'}
function contextBar(main){if(view==='board')return;if(hosted&&['home','mine'].includes(view)){if(!isAdmin()||view==='mine'||!search)return;const bar=document.createElement('div');bar.className='context-bar';bar.innerHTML='<span>Поиск по всем проектам:</span><b></b><button class="btn mini">Сбросить поиск</button>';bar.querySelector('b').textContent=search;bar.querySelector('button').onclick=()=>{search='';document.querySelector('#search').value='';renderMain();updateUrl()};main.prepend(bar);return;}const names={today:'Срок сегодня',overdue:'Просрочено',blocked:'Заблокировано',week:'Ближайшие 7 дней',risks:'Риски',approval:'Ждут решения',critical:'Критический путь'};const active=currentProject!=='all'||(scope!=='all'&&!isWorkView(view))||!!search||(isWorkView(view)&&assigneeFilter!=='all');if(!active)return;const bar=document.createElement('div');bar.className='context-bar';bar.innerHTML=`<span>Показано:</span><b>${esc(contextName())}</b>${scope!=='all'?`<b>${esc(names[scope]||scope)}</b>`:''}${isWorkView(view)&&assigneeFilter!=='all'?`<b>${esc(taskPeopleOptions().find(o=>o.key===assigneeFilter)?.label||'Исполнитель')}</b>`:''}${search?`<b>Поиск: ${esc(search)}</b>`:''}<button class="btn mini" data-reset-context>Сбросить</button>`;main.prepend(bar);bar.querySelector('[data-reset-context]').onclick=()=>{currentProject='all';scope='all';assigneeFilter='all';search='';selectedTaskId=null;selectedProjectId=null;document.querySelector('#search').value='';renderAll(false);updateUrl()}}
let lastRenderedView=null;
function renderMain({replaceDocumentRoute=false}={}){
  const main=document.querySelector('#main');
  if(!main)return;
  const renderKey=[view,isWorkView(view)?currentProject:'',isWorkView(view)?scope:'',isWorkView(view)?assigneeFilter:'',search].join('|');
  const saved=lastRenderedView===renderKey?captureSurface(main):null,generation=++mainGeneration;
  if(replaceDocumentRoute&&view==='docs')replaceDocumentGeneration=generation;
  const isCurrent=()=>main.isConnected&&generation===mainGeneration;
  const result=renderMainContent(main,isCurrent);
  lastRenderedView=renderKey;
  if(result)return result.then(()=>{if(isCurrent())restoreSurface(main,saved);});
  restoreSurface(main,saved);
}
function renderMainContent(main,isCurrent){
  documentsUI.cancelRender();
  main.classList.remove('has-workbar');
  if(hq){hqSaved={key:hqKey(),view:hq.view};hq.destroy();hq=null;}
  if(view==='projects')return renderProjectDirectory(main,isCurrent);
  if(view==='docs'&&isAdmin())return documentsUI.render(main);
  if(view==='board')return renderBoardView(main,isCurrent);
  if(view==='home'&&hosted)workflow.home(main);
  else if(view==='mine'&&hosted)workflow.mine(main);
  else if(view==='awaiting'&&hosted)workflow.awaiting(main);
  else if(view==='notifications'&&hosted)workflow.notifications(main);
  else if(view==='archive'&&hosted)workflow.archive(main);
  else if(view==='problems')teamUI.problems(main);
  else if(view==='integrations')teamUI.integrations(main);
  else if(view==='hq')return renderHQView(main,isCurrent);
  else{
    const items=filteredTasks();
    if(view==='home')renderHome(main,items);
    else if(view==='list')renderList(main,items);
    else if(view==='kanban')renderKanban(main,items);
    else if(view==='calendar')renderCalendar(main,items);
    else renderPeople(main,items);
  }
  workBar(main);contextBar(main);
}
async function renderBoardView(main,isCurrent){
  main.innerHTML='<div class="loading-state" role="status">Открываю доску…</div>';
  try{
    boardModule??=import('./board-v8.js?v=119');
    const module=await boardModule;
    if(isCurrent())await module.openBoard(isCurrent);
  }catch(error){
    boardModule=null;
    if(!isCurrent())return;
    main.innerHTML='<div class="main-scroll"><h1>Не удалось открыть доску</h1><p role="alert"></p><button type="button" class="btn">Вернуться к задачам</button></div>';
    main.querySelector('p').textContent=error.message;
    main.querySelector('button').onclick=()=>setView(lastWorkView);
  }
}
async function renderHQView(main,isCurrent){
  main.innerHTML='<div class="loading-state" role="status">Открываю связи…</div>';
  try{
    const [{HQView},{LINKS}]=await Promise.all([import('./hq.js?v=118'),import('./corkboard.js?v=118')]);
    if(!isCurrent())return;
    renderHQ(main,HQView,LINKS);
  }catch{if(isCurrent())renderHQFallback(main);}
  if(isCurrent()){workBar(main);contextBar(main);}
}
function taskStatusChip(t){const st=effectiveStatus(t),auto=st==='blocked'&&t.status!=='blocked';return`<span class="status-chip status-${st}">${statusName(st)}${auto?' · авто':''}</span>`}
function nextAction(p){const tasks=projectTasks(p.id).filter(t=>effectiveStatus(t)!=='done').sort((a,b)=>{const ar=isRisk(a)?0:1,br=isRisk(b)?0:1;return ar-br||(a.dueDate||'9999').localeCompare(b.dueDate||'9999')});return tasks[0]}
// Each open task that needs someone becomes one sentence with the button that resolves it.
function actionFeed(items){
  const acts=[],who=t=>t.assignee||'без ответственного';
  for(const t of items){
    const st=effectiveStatus(t);if(st==='done')continue;const bl=autoBlockers(t);
    if(isOverdue(t)){const d=dayDiff(t.dueDate,todayISO());acts.push({w:0,t,kind:'late',text:`просрочена на ${d} ${word(d,'день','дня','дней')}`,btns:[['done','Готово'],['open','Открыть']]})}
    else if(st==='blocked'&&bl.length)acts.push({w:1,t,kind:'blocked',text:`ждёт «${bl[0].title}»${bl[0].assignee?` — ${bl[0].assignee}`:''}${bl.length>1?` и ещё ${bl.length-1}`:''}`,btns:[['chain','Показать цепочку'],['open:'+bl[0].id,'Открыть блокер']]});
    else if(st==='blocked')acts.push({w:1,t,kind:'blocked',text:'заблокирована вручную — узнайте, что мешает',btns:[['open','Открыть']]});
    else if(st==='approval')acts.push({w:2,t,kind:'approval',text:'ждёт решения',btns:[['approve','Согласовано'],['open','Открыть']]});
    else if(t.dueDate===todayISO())acts.push({w:3,t,kind:'today',text:'срок сегодня',btns:[['done','Готово'],['open','Открыть']]});
    else if(isRisk(t))acts.push({w:4,t,kind:'soon',text:`срочная, срок ${fmtDate(t.dueDate)}`,btns:[['open','Открыть']]});
    else if(!t.assignee)acts.push({w:5,t,kind:'owner',text:'нет ответственного',btns:[['open','Назначить']]});
  }
  return acts.sort((a,b)=>a.w-b.w||(a.t.dueDate||'9999').localeCompare(b.t.dueDate||'9999'));
}
let feedExpanded=false;
function renderHome(main,items){
  const open=items.filter(t=>effectiveStatus(t)!=='done'),acts=actionFeed(items),shown=feedExpanded?acts:acts.slice(0,7);
  const q=search.toLowerCase();const projects=state.projects.filter(p=>!p.archived&&(currentProject==='all'||p.id===currentProject)&&(!q||`${p.name} ${p.description} ${p.owner} ${(p.members||[]).join(' ')} ${projectTasks(p.id).map(t=>`${t.title} ${t.description} ${t.assignee}`).join(' ')}`.toLowerCase().includes(q))).map(p=>({p,risk:projectRiskCount(p.id),next:nextAction(p)})).sort((a,b)=>b.risk-a.risk||(a.p.dueDate||'9999').localeCompare(b.p.dueDate||'9999'));
  const kinds={late:'Просрочено',blocked:'Стоит',approval:'Решение',today:'Сегодня',soon:'Срочно',owner:'Назначить'};
  const dateLine=new Date().toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'});
  main.innerHTML=`<div class="main-scroll home-page">${state.meta?.demo?`<div class="demo-banner"><div><b>Это демонстрационное пространство</b><span>Можно изучить пример или начать со своих проектов.</span></div><button class="btn" data-keep-demo>Оставить пример</button><button class="btn danger" data-clean-start>Начать с чистого листа</button></div>`:''}<div class="page-head"><div><div class="greeting">${esc(greeting(hosted?session.me?.name:''))}</div><div class="eyebrow">${esc(dateLine)}${currentProject!=='all'?' · '+esc(contextName()):''}</div><h1>${acts.length?`${acts.length} ${word(acts.length,'дело требует','дела требуют','дел требуют')} внимания`:'Всё под контролем'}</h1><p>${acts.length?'Начните сверху: самое срочное — первым. Каждое дело закрывается одной кнопкой.':`Открыто ${open.length} ${word(open.length,'задача','задачи','задач')}, срочного нет.`}</p></div><button class="btn primary" id="homeQuick">+ Быстрая задача</button></div>${kpiStrip(items,{withGauge:true})}<section class="home-panel action-feed"><div class="home-panel-head"><div><span class="eyebrow">Что сделать сейчас</span><h2>Дела на сегодня</h2></div></div>${shown.map(a=>`<article class="act act-${a.kind}"><span class="act-kind">${kinds[a.kind]}</span><div class="act-body"><button class="act-title" data-task="${a.t.id}">${esc(a.t.title)}</button><span class="act-text">${esc(a.text)}</span><small>${esc(projectBy(a.t.projectId)?.name||'Входящие')} · ${esc(a.t.assignee||'без ответственного')}${a.t.dueDate?' · до '+fmtDate(a.t.dueDate):''}</small></div><div class="act-btns">${a.btns.map(([k,n],i)=>`<button class="btn ${i?'':'primary'}" data-act="${k}" data-id="${a.t.id}">${n}</button>`).join('')}</div></article>`).join('')||'<div class="home-empty act-empty"><b>Срочных дел нет</b><span>Можно спокойно заняться задачами из плана на неделю.</span></div>'}${acts.length>shown.length?`<button class="btn ghost act-more" data-more>Показать все (${acts.length})</button>`:''}</section><section class="home-panel project-pulse home-grid"><div class="home-panel-head"><div><span class="eyebrow">${currentProject==='all'?'Портфель':'Проект'}</span><h2>${currentProject==='all'?'Состояние проектов':'Состояние проекта'}</h2></div></div><div class="project-pulse-grid">${projects.map(({p,risk,next})=>`<button class="project-pulse-card" data-project-open="${p.id}"><div class="pulse-top"><span class="dot" style="background:${p.color}"></span><b>${esc(p.name)}</b><em class="${risk?'risk':''}">${risk?`⚠ ${risk}`:'Стабильно'}</em></div><div class="pulse-progress"><i style="width:${projectProgress(p.id)}%"></i></div><div class="pulse-meta"><span>${projectProgress(p.id)}% готово</span><span>${fmtDate(p.dueDate)}</span></div><div class="pulse-next"><small>Следующее действие</small><strong>${esc(next?.title||'Определить следующий шаг')}</strong></div></button>`).join('')||'<div class="home-empty">Ничего не найдено</div>'}</div></section></div>`;
  main.querySelector('#homeQuick').onclick=openQuickModal;bindKpis(main);
  main.querySelectorAll('[data-task]').forEach(x=>x.onclick=()=>{selectedTaskId=x.dataset.task;selectedProjectId=null;renderInspector()});
  main.querySelectorAll('[data-project-open]').forEach(x=>x.onclick=()=>{selectedProjectId=x.dataset.projectOpen;selectedTaskId=null;renderInspector()});
  main.querySelector('[data-more]')?.addEventListener('click',()=>{feedExpanded=true;renderMain()});
  main.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>runAction(b.dataset.act,b.dataset.id));
  main.querySelector('[data-keep-demo]')?.addEventListener('click',()=>{state.meta.demo=false;scheduleSave();renderMain()});main.querySelector('[data-clean-start]')?.addEventListener('click',startClean);teamUI.overview(main,items)
}
function runAction(kind,id){
  const t=taskBy(id);if(!t)return;
  if(kind==='open'||kind.startsWith('open:')){selectedTaskId=kind.startsWith('open:')?kind.slice(5):id;selectedProjectId=null;renderInspector();return}
  if(kind==='chain'){showChain(id);return}
  const before={status:t.status,progress:t.progress||0};
  updateTask(id,{status:'done',progress:100});
  if(taskBy(id)?.status==='done')toast(kind==='approve'?'Согласовано — задача закрыта':'Задача выполнена',()=>updateTask(id,before));
}
// Jump to «Связи» with the task's chain lit up.
function showChain(id){const t=taskBy(id);if(!t)return;scope='all';if(currentProject!=='all'&&t.projectId!==currentProject)currentProject='all';selectedTaskId=id;selectedProjectId=null;hqFocusId=id;renderSidebar();setView('hq')}
const taskAssignees=t=>[...new Set(String(t.assignee||'').split(/[;,]/).map(x=>canonicalName(x.trim())).filter(Boolean))];
function renderPeople(main,items){
  const names=[...new Set([...items.flatMap(t=>taskAssignees(t).length?taskAssignees(t):['Без ответственного']),...(hosted?session.team.map(m=>m.name):[])])].sort((a,b)=>a.localeCompare(b,'ru'));
  main.innerHTML=`<div class="main-scroll people-page"><div class="page-head"><div><div class="eyebrow">Команда</div><h1>Люди и загрузка</h1><p>У кого много задач, где появились риски и что ждёт решения.</p></div></div><div class="people-grid">${names.map(name=>{const ts=items.filter(t=>name==='Без ответственного'?!taskAssignees(t).length:taskAssignees(t).includes(name)),open=ts.filter(t=>effectiveStatus(t)!=='done'),risk=open.filter(isRisk),approval=open.filter(t=>effectiveStatus(t)==='approval'),load=Math.min(100,open.reduce((n,t)=>n+(t.priority==='high'?25:t.priority==='medium'?16:10),0));return`<article class="person-card"><div class="person-head"><div class="person-avatar">${esc(name.slice(0,1).toUpperCase())}</div><div><h2>${esc(name)}</h2><p>${open.length} ${word(open.length,'активная','активные','активных')} · ${risk.length} ${word(risk.length,'риск','риска','рисков')}</p></div></div><div class="person-load ${load>72?'lvl-high':load>45?'lvl-mid':'lvl-low'}"><span>Загрузка</span><b>${load}%</b><i><em style="width:${load}%"></em></i></div><div class="person-stats"><span><b>${ts.filter(t=>t.dueDate===todayISO()).length}</b> сегодня</span><span><b>${approval.length}</b> решений</span><span><b>${risk.length}</b> рисков</span></div><div class="person-tasks">${open.sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999')).slice(0,3).map(t=>`<button data-task="${t.id}"><span>${esc(t.title)}</span><small class="${isOverdue(t)?'overdue':''}">${fmtDate(t.dueDate)}</small></button>`).join('')||(ts.length?'<small>Все задачи завершены</small>':'<small>Нет задач в этой выборке</small>')}</div></article>`}).join('')||'<div class="empty-state"><h3>Пока нет исполнителей</h3><p>Назначьте ответственных в карточках задач.</p></div>'}</div></div>`;
  main.querySelectorAll('[data-task]').forEach(x=>x.onclick=()=>{selectedTaskId=x.dataset.task;selectedProjectId=null;renderInspector()});teamUI.people(main)
}
function renderList(main,items){main.innerHTML=`<div class="main-scroll"><div class="page-head"><div><h1>${esc(pageTitle())}</h1><p>${currentProject==='inbox'?'Быстро зафиксируйте задачу, проект назначите позже':'Откройте задачу по названию, чтобы посмотреть детали.'}</p></div>${currentProject==='inbox'?'<button class="btn primary" id="captureHere">+ Быстро добавить</button>':''}</div>${kpiStrip(items)}${items.length?`<div class="table-wrap"><table class="task-table"><thead><tr><th>Задача</th><th>Этап</th><th>Статус</th><th>Ответственный</th><th>Срок</th><th>Приоритет</th>${isAdmin()?'<th aria-label="Действия"></th>':''}</tr></thead><tbody>${items.map(t=>`<tr data-task="${t.id}"><td><button type="button" class="task-title task-title-link" data-open-task>${esc(t.title)}</button><div class="task-sub">${esc(projectBy(t.projectId)?.name||'Входящие')}</div></td><td>${esc(stageBy(t.stageId)?.name||'—')}</td><td>${taskStatusChip(t)}</td><td>${hosted&&isAdmin()?workflow.quickFields(t,'lead'):esc(t.assignee||'—')}</td><td class="${isOverdue(t)?'overdue':''}">${hosted&&isAdmin()?workflow.quickFields(t,'dueDate'):fmtDate(t.dueDate)}${slackChip(t)}</td><td><span class="priority-chip priority-${t.priority}">${priorityName(t.priority)}</span></td>${isAdmin()?`<td>${workflow.deleteButton(t)}</td>`:''}</tr>`).join('')}</tbody></table></div>`:`<div class="empty-state"><h3>${search?'По запросу ничего не найдено':scope!=='all'||assigneeFilter!=='all'?'Нет задач по выбранным фильтрам':'Задач пока нет'}</h3><p>${search?'Измените запрос или сбросьте поиск.':currentProject==='inbox'?'Бросьте сюда мысль или поручение — разберёте позже.':'Создайте задачу или измените фильтр.'}</p></div>`}</div>`;
  bindKpis(main);workflow.bindQuick(main);workflow.bindDelete(main);main.querySelectorAll('[data-task]').forEach(r=>r.onclick=e=>{if(!e.target.closest('[data-open-task]')&&e.target.closest('button,input,select,form'))return;selectedTaskId=r.dataset.task;selectedProjectId=null;renderInspector()});main.querySelector('#captureHere')?.addEventListener('click',openQuickModal)
}
// Kanban card: project tag, priority flag, progress line, relative due date, checklist count and people.
function relDue(t){if(!t.dueDate)return 'без срока';const d=dayDiff(todayISO(),t.dueDate);if(d===0)return 'сегодня';if(d===1)return 'завтра';if(d<0&&effectiveStatus(t)!=='done')return `просрочено на ${-d} ${word(-d,'день','дня','дней')}`;if(d>1&&d<15)return `через ${d} ${word(d,'день','дня','дней')}`;return fmtDate(t.dueDate)}
function avatars(t){const ns=taskAssignees(t);return ns.length?`<span class="avatars">${ns.slice(0,3).map(n=>`<b title="${esc(n)}">${esc(n.split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase())}</b>`).join('')}${ns.length>3?`<b>+${ns.length-3}</b>`:''}</span>`:'<span class="avatars empty" title="Без ответственного">—</span>'}
function kanCard(t){const st=effectiveStatus(t),p=projectBy(t.projectId),cl=t.checklist||[],pr=Math.max(0,Math.min(100,st==='done'?100:+t.progress||0));return`<article class="kan-card kan-st-${st} ${t.status!==st&&st==='blocked'?'auto-blocked-card':''} ${isOverdue(t)?'is-late':''}" draggable="true" data-task="${t.id}"><div class="kan-tags">${workflow.deleteButton(t)}<span class="kan-tag" style="--tag:${esc(p?.color||'#8a8a8a')}">${esc(p?.name||'Входящие')}</span>${t.priority==='high'?'<span class="kan-flag high">⚑ Высокий</span>':t.priority==='low'?'<span class="kan-flag low">⚑ Низкий</span>':''}</div><h3><button class="task-title-link" type="button" data-open-task>${esc(t.title)}</button></h3>${stageBy(t.stageId)?`<div class="task-sub">${esc(stageBy(t.stageId).name)}</div>`:''}<div class="kan-progress" aria-label="Прогресс ${pr}%"><i style="width:${pr}%"></i></div><div class="kan-meta"><span class="kan-due ${isOverdue(t)?'overdue':''}">◷ ${relDue(t)}</span>${cl.length?`<span class="kan-check">☑ ${cl.filter(c=>c.done).length}/${cl.length}</span>`:''}${slackChip(t)}${avatars(t)}</div></article>`}
function renderKanban(main,items){main.innerHTML=`<div class="main-scroll"><div class="page-head"><div><h1>${esc(pageTitle())}</h1><p>Перетаскивайте карточки между рабочими статусами</p></div></div><div class="kanban">${STATUS.map(([st,name])=>`<section class="kan-col" data-col="${st}"><div class="kan-head"><span><i class="kan-dot st-${st}"></i>${name}</span><span class="count-pill">${items.filter(t=>effectiveStatus(t)===st).length}</span></div>${items.filter(t=>effectiveStatus(t)===st).map(kanCard).join('')}</section>`).join('')}</div></div>`;
  workflow.bindDelete(main);main.querySelectorAll('.kan-card').forEach(c=>{c.ondragstart=e=>{e.dataTransfer.setData('text/plain',c.dataset.task);setTimeout(()=>c.style.opacity=.35,0)};c.ondragend=()=>c.style.opacity=1;c.onclick=()=>{selectedTaskId=c.dataset.task;selectedProjectId=null;renderInspector()}});main.querySelectorAll('.kan-col').forEach(col=>{col.ondragover=e=>{e.preventDefault();col.classList.add('drag-over')};col.ondragleave=()=>col.classList.remove('drag-over');col.ondrop=e=>{e.preventDefault();col.classList.remove('drag-over');const tid=e.dataTransfer.getData('text/plain');if(col.dataset.col!=='blocked'&&autoBlockers(taskBy(tid)).length){toast('Сначала завершите блокирующие задачи');return}updateTask(tid,{status:col.dataset.col})}})
}

// Right-hand agenda: today in detail and what is coming in the next two weeks.
function agendaPanel(items){const today=todayISO(),until=addDays(14),evOn=ds=>(state.events||[]).filter(e=>e.date<=ds&&(e.endDate||e.date)>=ds);
  const todayEv=evOn(today).sort((a,b)=>(a.time||'').localeCompare(b.time||'')),todayTasks=items.filter(t=>t.dueDate===today&&effectiveStatus(t)!=='done');
  const next=[...(state.events||[]).filter(e=>e.date>today&&e.date<=until).map(e=>({d:e.date,kind:'event',id:e.id,title:e.title,sub:[e.time,e.place].filter(Boolean).join(' · ')||'Событие'})),...items.filter(t=>t.dueDate>today&&t.dueDate<=until&&effectiveStatus(t)!=='done').map(t=>({d:t.dueDate,kind:'task',id:t.id,title:t.title,sub:(projectBy(t.projectId)?.name||'Входящие')+(t.assignee?' · '+t.assignee:'')}))].sort((a,b)=>a.d.localeCompare(b.d)).slice(0,8);
  const day=dateObj(today),badge=ds=>{const d=dateObj(ds);return`<span class="date-badge"><small>${d.toLocaleDateString('ru-RU',{month:'short'}).replace('.','')}</small><b>${d.getDate()}</b></span>`};
  return`<aside class="cal-side"><section class="home-panel cal-today"><div class="eyebrow">Сегодня · ${day.toLocaleDateString('ru-RU',{weekday:'long'})}</div><h2>${day.toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}</h2>${todayEv.map(e=>`<button class="agenda-item ev" data-event="${e.id}"><span class="agenda-time">${esc(e.time||'весь день')}</span><b>${esc(e.title)}</b>${e.place?`<small>${esc(e.place)}</small>`:''}</button>`).join('')}${todayTasks.map(t=>`<button class="agenda-item task" data-task="${t.id}"><span class="agenda-time">срок</span><b>${esc(t.title)}</b><small>${esc(projectBy(t.projectId)?.name||'Входящие')}${t.assignee?' · '+esc(t.assignee):''}</small></button>`).join('')||(todayEv.length?'':'<p class="home-empty">На сегодня ничего не запланировано.</p>')}</section><section class="home-panel cal-next"><h2>Ближайшие</h2>${next.map(x=>`<button class="agenda-row" ${x.kind==='event'?`data-event="${x.id}"`:`data-task="${x.id}"`}>${badge(x.d)}<span><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span><i class="kind-${x.kind}"></i></button>`).join('')||'<p class="home-empty">В ближайшие две недели пусто.</p>'}</section><div class="cal-legend"><span class="lg-event">Событие</span><span class="lg-task">Срок задачи</span><span class="lg-ms">Веха проекта</span></div></aside>`}
function renderCalendar(main,items){
  main.innerHTML=`<div class="main-scroll calendar-page"><div class="page-head"><div><h1>Календарь</h1><p>Сроки задач, вехи проектов и события команды</p></div>${isAdmin()?'<button class="btn primary" data-new-event>+ Событие</button>':''}<div class="segmented"><button class="btn ${calendarMode==='month'?'active':''}" data-calmode="month">Месяц</button><button class="btn ${calendarMode==='timeline'?'active':''}" data-calmode="timeline">Шкала времени</button></div></div>${calendarMode==='month'?`<div class="cal-layout"><div id="calendarBody"></div>${agendaPanel(items)}</div>`:'<div id="calendarBody"></div>'}</div>`;
  main.querySelectorAll('[data-calmode]').forEach(b=>b.onclick=()=>{calendarMode=b.dataset.calmode;renderCalendar(main,items)});main.querySelector('[data-new-event]')?.addEventListener('click',()=>openEventModal(null,todayISO()));main.querySelectorAll('.cal-side [data-task]').forEach(b=>b.onclick=()=>{selectedTaskId=b.dataset.task;selectedProjectId=null;renderInspector()});main.querySelectorAll('.cal-side [data-event]').forEach(b=>b.onclick=()=>openEventModal(state.events.find(x=>x.id===b.dataset.event)));calendarMode==='month'?renderMonth(main.querySelector('#calendarBody'),items):renderTimeline(main.querySelector('#calendarBody'),items)
}
function renderMonth(el,items){
  const a=new Date(monthAnchor);a.setDate(1);a.setHours(12,0,0,0);const start=new Date(a);const dow=(start.getDay()+6)%7;start.setDate(start.getDate()-dow);const monthName=a.toLocaleDateString('ru-RU',{month:'long',year:'numeric'});const visibleProjects=new Set(items.map(t=>t.projectId));const milestones=state.milestones.filter(m=>(currentProject==='all'||m.projectId===currentProject)&&(!visibleProjects.size||visibleProjects.has(m.projectId)));
  let html=`<div class="calendar-nav"><button class="btn" data-calnav="-1" aria-label="Предыдущий месяц" title="Предыдущий месяц">‹</button><strong>${monthName}</strong><button class="btn" data-calnav="1" aria-label="Следующий месяц" title="Следующий месяц">›</button><button class="btn ghost" data-calnav="0">Сегодня</button></div><div class="month-grid">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=>`<div class="dow">${d}</div>`).join('')}`;
  for(let i=0;i<42;i++){const d=new Date(start);d.setDate(start.getDate()+i);const ds=iso(d),inMonth=d.getMonth()===a.getMonth(),dayTasks=items.filter(t=>t.dueDate===ds),dayMs=milestones.filter(m=>m.dueDate===ds),dayEv=(state.events||[]).filter(e=>e.date<=ds&&(e.endDate||e.date)>=ds).sort((x,y)=>(x.time||'').localeCompare(y.time||''));html+=`<div class="day-cell ${inMonth?'':'outside'} ${ds===todayISO()?'today-cell':''}" data-day="${ds}"><div class="day-num">${d.getDate()}</div>${dayEv.map(e=>`<button class="event-chip" data-event="${e.id}" title="${esc([e.time,e.title,e.place].filter(Boolean).join(' · '))}">${e.time?`<b>${esc(e.time)}</b> `:''}${esc(e.title)}</button>`).join('')}${dayMs.map(m=>`<button class="milestone-chip" data-project-open="${m.projectId}" title="Веха">◆ ${esc(m.title)}</button>`).join('')}${dayTasks.slice(0,4).map(t=>`<button class="cal-task status-border-${effectiveStatus(t)}" data-task="${t.id}">${esc(t.title)}</button>`).join('')}${dayTasks.length>4?`<small>+ ещё ${dayTasks.length-4}</small>`:''}</div>`}html+='</div>';el.innerHTML=html;
  el.querySelectorAll('[data-calnav]').forEach(b=>b.onclick=()=>{const n=Number(b.dataset.calnav);if(n===0)monthAnchor=new Date();else monthAnchor.setMonth(monthAnchor.getMonth()+n);renderMonth(el,items)});el.querySelectorAll('[data-task]').forEach(b=>b.onclick=()=>{selectedTaskId=b.dataset.task;selectedProjectId=null;renderInspector()});el.querySelectorAll('[data-project-open]').forEach(b=>b.onclick=()=>{selectedProjectId=b.dataset.projectOpen;selectedTaskId=null;renderInspector()});el.querySelectorAll('[data-event]').forEach(b=>b.onclick=e=>{e.stopPropagation();openEventModal(state.events.find(x=>x.id===b.dataset.event))});if(isAdmin())el.querySelectorAll('[data-day]').forEach(c=>c.ondblclick=()=>openEventModal(null,c.dataset.day))
}
// Calendar events without tasks: meetings, performances, deadlines of partners. Managers add them, everyone sees them.
function openEventModal(ev,date){const edit=isAdmin(),e=ev||{title:'',date:date||todayISO(),endDate:'',time:'',place:'',note:''};
  if(!edit){const b=modal(`<h2>${esc(e.title)}</h2><p>${fmtLong(e.date)}${e.endDate&&e.endDate!==e.date?' — '+fmtLong(e.endDate):''}${e.time?' · '+esc(e.time):''}</p>${e.place?`<p><b>Где:</b> ${esc(e.place)}</p>`:''}${e.note?`<p>${esc(e.note)}</p>`:''}<div class="modal-actions"><button class="btn" data-close>Закрыть</button></div>`);b.querySelector('[data-close]').onclick=()=>b.remove();return}
  const b=modal(`<h2>${ev?'Событие':'Новое событие'}</h2><p class="data-note">Событие видно всей команде в календаре. Задачей оно не становится.</p><div class="field"><label>Название</label><input id="evTitle" maxlength="300" value="${esc(e.title)}" placeholder="Например: репетиция в КЦ «Чулпан»"></div><div class="grid2"><div class="field"><label>Дата</label><input type="date" id="evDate" value="${esc(e.date)}"></div><div class="field"><label>По (если несколько дней)</label><input type="date" id="evEnd" value="${esc(e.endDate)}"></div></div><div class="grid2"><div class="field"><label>Время</label><input type="time" id="evTime" value="${esc(e.time)}"></div><div class="field"><label>Место</label><input id="evPlace" maxlength="300" value="${esc(e.place)}"></div></div><div class="field"><label>Заметка</label><textarea id="evNote" maxlength="3000">${esc(e.note)}</textarea></div><p class="form-error" data-error role="alert"></p><div class="modal-actions">${ev?'<button class="btn danger" data-delete>Удалить</button>':''}<button class="btn ghost" data-close>Отмена</button><button class="btn primary" data-save>Сохранить</button></div>`);
  b.querySelector('[data-close]').onclick=()=>b.remove();
  b.querySelector('[data-delete]')?.addEventListener('click',()=>{if(!confirm('Удалить событие?'))return;state.events=state.events.filter(x=>x.id!==ev.id);scheduleSave();b.remove();renderMain();toast('Событие удалено')});
  b.querySelector('[data-save]').onclick=()=>{const v=k=>b.querySelector(k).value.trim(),next={title:v('#evTitle'),date:v('#evDate'),endDate:v('#evEnd'),time:v('#evTime'),place:v('#evPlace'),note:v('#evNote')};if(!next.title||!next.date){b.querySelector('[data-error]').textContent='Укажите название и дату';return}if(next.endDate&&next.endDate<next.date){b.querySelector('[data-error]').textContent='Дата окончания раньше даты начала';return}if(next.endDate===next.date)next.endDate='';if(ev)Object.assign(ev,next);else state.events.push({id:id(),...next,createdAt:new Date().toISOString()});scheduleSave();b.remove();if(next.date.slice(0,7)!==iso(monthAnchor).slice(0,7))monthAnchor=new Date(next.date+'T12:00:00');renderMain();toast(ev?'Событие сохранено':'Событие добавлено')};
  setTimeout(()=>b.querySelector('#evTitle').focus(),0)}
function renderTimeline(el,items){
  const days=21,start=new Date(timelineStart);const dates=Array.from({length:days},(_,i)=>{const d=new Date(start);d.setDate(d.getDate()+i);return d});
  const projectIds=currentProject==='all'?[...new Set(items.map(t=>t.projectId).filter(Boolean))]:[currentProject].filter(x=>x!=='inbox');
  let html=`<div class="calendar-nav"><button class="btn" data-tlnav="-7">← 7 дней</button><button class="btn ghost" data-tlnav="0">Сегодня</button><button class="btn" data-tlnav="7">7 дней →</button></div><div class="timeline" style="--days:${days}"><div class="timeline-head"><div class="tl-label">Проект / задача</div>${dates.map(d=>`<div class="tl-day ${iso(d)===todayISO()?'tl-today':''}"><b>${d.getDate()}</b><small>${d.toLocaleDateString('ru-RU',{weekday:'short'})}</small></div>`).join('')}</div>`;
  for(const pid of projectIds){const p=projectBy(pid);const pTasks=items.filter(t=>t.projectId===pid);if(!p)continue;html+=`<div class="tl-project"><div class="tl-project-title" data-project-open="${pid}">${esc(p.name)} <span>${projectProgress(pid)}%</span></div></div>`;for(const t of pTasks){const s=t.startDate||t.dueDate,e=t.dueDate||t.startDate;if(!s&&!e)continue;const startIdx=Math.max(0,dayDiff(iso(start),s)),endIdx=Math.min(days-1,dayDiff(iso(start),e));if(endIdx<0||startIdx>=days)continue;const left=startIdx+1,width=Math.max(1,endIdx-startIdx+1);html+=`<div class="tl-row"><button class="tl-label tl-task-label" data-task="${t.id}">${esc(t.title)}</button><div class="tl-track">${dates.map(d=>`<span class="${iso(d)===todayISO()?'tl-today-bg':''}"></span>`).join('')}<button class="tl-bar status-bg-${effectiveStatus(t)}" data-task="${t.id}" style="--start:${left};--span:${width}">${esc(stageBy(t.stageId)?.name||'')}</button></div></div>`}for(const m of projectMilestones(pid)){const idx=dayDiff(iso(start),m.dueDate);if(idx<0||idx>=days)continue;html+=`<div class="tl-row milestone-row"><div class="tl-label">◆ ${esc(m.title)}</div><div class="tl-track">${dates.map(()=>'<span></span>').join('')}<button class="tl-milestone" data-project-open="${pid}" style="--start:${idx+1}">◆</button></div></div>`}}
  html+='</div>';el.innerHTML=html;el.querySelectorAll('[data-tlnav]').forEach(b=>b.onclick=()=>{const n=Number(b.dataset.tlnav);timelineStart=n===0?new Date():new Date(timelineStart);if(n===0)timelineStart.setDate(timelineStart.getDate()-3);else timelineStart.setDate(timelineStart.getDate()+n);renderTimeline(el,items)});el.querySelectorAll('[data-task]').forEach(b=>b.onclick=()=>{selectedTaskId=b.dataset.task;selectedProjectId=null;renderInspector()});el.querySelectorAll('[data-project-open]').forEach(b=>b.onclick=()=>{selectedProjectId=b.dataset.projectOpen;selectedTaskId=null;renderInspector()})
}

let hqSaved=null;
const hqKey=()=>`${currentProject}|${scope}`;
function renderHQ(main,HQView,LINKS){
  main.innerHTML=`<div class="hq-shell"><div class="hq-canvas" id="hqCanvas"></div><div class="hq-toolbar"><span class="hq-title" title="Тяните фон — двигать доску · колесо — масштаб · двойной клик — открыть задачу · клик по нити — выбрать связь">Связи</span><button class="btn active" data-hqmode="select">Выбор</button><button class="btn" data-hqmode="connect">Протянуть нить</button><button class="btn" id="fitHQ">Показать всё</button><button class="btn ${scope==='critical'?'active':''}" id="criticalHQ">Критический путь</button></div><aside class="ib-legend"><h4>Нити</h4>${REL_TYPES.map(([v,n])=>`<div><i class="${v==='related'?'dash':''}" style="--c:${LINKS[v].color}"></i>${esc(n.toLowerCase())}</div>`).join('')}</aside><div class="ib-linkbar" hidden></div><div class="ib-choice" hidden></div></div>`;
  const linkbar=main.querySelector('.ib-linkbar'),choice=main.querySelector('.ib-choice');
  const showLink=l=>{if(!l){linkbar.hidden=true;return}const a=taskBy(l.a),b=taskBy(l.b),label=(REL_TYPES.find(x=>x[0]===l.type)?.[1]||'Связано').toLowerCase();linkbar.innerHTML=`<span class="ib-linkbar-text"><b>${esc(a?.title||'Задача')}</b> <em style="--c:${LINKS[l.type]?.color||LINKS.related.color}">${esc(label)}</em> <b>${esc(b?.title||'Задача')}</b></span>${isAdmin()?'<button class="danger" data-del-link>Удалить связь</button>':''}<button data-close-link aria-label="Закрыть">✕</button>`;linkbar.hidden=false;linkbar.querySelector('[data-close-link]').onclick=()=>{linkbar.hidden=true;hq?.select(null)};const del=linkbar.querySelector('[data-del-link]');if(del)del.onclick=()=>{state.relations=state.relations.filter(r=>l.id?r.id!==l.id:!(r.sourceId===l.a&&r.targetId===l.b&&r.type===l.type));scheduleSave();renderInspector();renderMain();toast('Связь удалена')}};
  const chooseType=(a,b)=>{const ta=taskBy(a),tb=taskBy(b),hint={blocks:'вторая ждёт первую',depends:'первая ждёт вторую',approval:'вторая ждёт решения по первой',related:'без влияния на статус'};choice.innerHTML=`<div class="ib-choice-box" role="dialog" aria-modal="true"><h3>Протянуть нить</h3><p><b>${esc(ta?.title||'Задача')}</b> → <b>${esc(tb?.title||'Задача')}</b></p><div class="opts">${REL_TYPES.map(([v,n])=>`<button data-type="${v}" style="--c:${LINKS[v].color}"><i></i><span>${esc(n)}<small>${hint[v]||''}</small></span></button>`).join('')}</div><button class="cancel" data-cancel>Отмена</button></div>`;choice.hidden=false;
    const panel=choice.querySelector('.ib-choice-box'),trigger=document.activeElement;
    const close=()=>{choice.hidden=true;trigger?.focus();};
    addWindowHeader(panel,close).focus();
    choice.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}else keepFocusInWindow(e,panel);};
    choice.onclick=e=>{if(e.target===choice||e.target.closest('[data-cancel]'))close();};
    choice.querySelectorAll('[data-type]').forEach(x=>x.onclick=()=>{choice.hidden=true;addRelation(a,b,x.dataset.type)})};
  try{
    hq=new HQView(document.querySelector('#hqCanvas'),{onSelect:taskId=>{if(taskId)linkbar.hidden=true;selectedTaskId=taskId;selectedProjectId=null;renderInspector()},onOpen:taskId=>{selectedTaskId=taskId;selectedProjectId=null;renderInspector()},onMove:(taskId,pos)=>{const t=taskBy(taskId);if(t){t.relationsPos=pos;scheduleSave()}},onCreateRelation:chooseType,onLink:showLink,onMode:mode=>main.querySelectorAll('[data-hqmode]').forEach(x=>x.classList.toggle('active',x.dataset.hqmode===mode))});
    renderHQData();
    main.querySelectorAll('[data-hqmode]').forEach(b=>b.onclick=()=>hq.setMode(b.dataset.hqmode==='connect'&&hq.mode==='connect'?'select':b.dataset.hqmode));
    main.querySelector('#fitHQ').onclick=()=>hq.fit();main.querySelector('#criticalHQ').onclick=()=>{scope=scope==='critical'?'all':'critical';renderAll(false)};
    if(hqFocusId){const id=hqFocusId;hqFocusId=null;requestAnimationFrame(()=>hq?.focus(id))}else if(hqSaved&&hqSaved.key===hqKey())hq.restore(hqSaved.view);else requestAnimationFrame(()=>hq?.fit());
  }catch(e){console.warn('Relations board unavailable',e);renderHQFallback(main)}
}
function renderHQFallback(main){const items=filteredTasks(),ids=new Set(items.map(t=>t.id)),rels=state.relations.filter(r=>ids.has(r.sourceId)&&ids.has(r.targetId));main.innerHTML=`<div class="main-scroll relation-fallback"><div class="page-head"><div><div class="eyebrow">Упрощённый режим</div><h1>Связи задач</h1><p>Не удалось открыть доску связей. Все зависимости остаются доступны в списке.</p></div><button class="btn" data-try-3d>Открыть доску снова</button></div><div class="relation-projects">${state.projects.filter(p=>!p.archived&&(currentProject==='all'||p.id===currentProject)).map(p=>`<section class="relation-project"><h2>${esc(p.name)}</h2>${items.filter(t=>t.projectId===p.id).map(t=>`<button data-task="${t.id}" class="relation-task"><b>${esc(t.title)}</b>${taskStatusChip(t)}<small>${esc(t.assignee||'Без ответственного')} · ${fmtDate(t.dueDate)}</small></button>`).join('')||'<div class="home-empty">Нет задач</div>'}</section>`).join('')}</div><section class="relation-list"><h2>Зависимости</h2>${rels.map(r=>`<button data-task="${r.sourceId}"><b>${esc(taskBy(r.sourceId)?.title||'Задача')}</b><span>${esc(REL_TYPES.find(x=>x[0]===r.type)?.[1]||r.type).toLowerCase()} →</span><b>${esc(taskBy(r.targetId)?.title||'Задача')}</b></button>`).join('')||'<div class="home-empty">Связей пока нет</div>'}</section></div>`;main.querySelectorAll('[data-task]').forEach(x=>x.onclick=()=>{selectedTaskId=x.dataset.task;selectedProjectId=null;renderInspector()});main.querySelector('[data-try-3d]').onclick=()=>renderMain()}
function renderHQData(){if(!hq)return;const tasks=filteredTasks().map(t=>({...t,status:effectiveStatus(t)})),ids=new Set(tasks.map(t=>t.id)),projects=currentProject==='all'||currentProject==='inbox'?state.projects:state.projects.filter(p=>p.id===currentProject);hq.setData({projects,tasks,stages:state.stages,relations:state.relations.filter(r=>ids.has(r.sourceId)&&ids.has(r.targetId))});if(selectedTaskId&&ids.has(selectedTaskId))hq.select(selectedTaskId)}

function renderInspector(){const el=document.querySelector('#inspector');if(!el)return;updateUrl();if(selectedTaskId){const task=taskBy(selectedTaskId);if(hosted&&task)return workflow.inspector(el,task,renderTaskInspector);renderTaskInspector(el,task);if(task&&isAdmin())documentsUI.mountLinks(el,task);return;}if(selectedProjectId){renderProjectInspector(el,projectBy(selectedProjectId));if(isAdmin())documentsUI.mountLinks(el,{projectId:selectedProjectId});if(!isAdmin())el.querySelectorAll('input,textarea,select,button:not(#closeInspector)').forEach(c=>c.disabled=true);return;}el.className='inspector empty';el.innerHTML='<div><b>Выберите задачу или проект</b><p>Здесь появятся детали, этапы, вехи и зависимости.</p></div>'}
let inspectorEditOpen=false;
function renderTaskInspector(el,t){if(!t){selectedTaskId=null;return renderInspector()}el.className='inspector';const rels=state.relations.filter(r=>r.sourceId===t.id||r.targetId===t.id), blockers=autoBlockers(t),stages=projectStages(t.projectId);el.innerHTML=`<div class="inspector-inner"><div class="inspector-head"><div><div class="eyebrow">${esc(projectBy(t.projectId)?.name||'Входящие')}</div><h2>${esc(t.title)}</h2></div><button class="icon-btn close-inspector" id="closeInspector" aria-label="Закрыть карточку">×</button></div>${(()=>{const st=effectiveStatus(t),waits=state.tasks.filter(x=>x.id!==t.id&&autoBlockers(x).some(b=>b.id===t.id)),link=x=>`<button class="ins-link" data-goto="${x.id}"><span>${esc(x.title)}</span><small>${esc(x.assignee||'без ответственного')} · ${statusName(effectiveStatus(x)).toLowerCase()}</small></button>`;return`<div class="ins-read"><div class="ins-chips">${taskStatusChip(t)}<span class="priority-chip priority-${t.priority}">${priorityName(t.priority)}</span></div><dl class="ins-facts"><div><dt>Ответственный</dt><dd>${esc(t.assignee||'не назначен')}</dd></div><div><dt>Срок</dt><dd class="${isOverdue(t)?'overdue':''}">${t.dueDate?fmtLong(t.dueDate):'без срока'}${isOverdue(t)?' · просрочено':''}</dd></div><div><dt>Этап</dt><dd>${esc(stageBy(t.stageId)?.name||'—')}</dd></div><div><dt>Готовность</dt><dd><span class="ins-progress"><i style="width:${t.progress||0}%"></i></span>${t.progress||0}%</dd></div></dl>${t.description?`<p class="ins-desc">${esc(t.description)}</p>`:''}${blockers.length?`<div class="ins-waits is-blocked"><b>Ждёт — сначала нужно завершить</b>${blockers.map(link).join('')}</div>`:''}${waits.length?`<div class="ins-waits"><b>От неё зависят</b>${waits.map(link).join('')}</div>`:''}<div class="ins-quick">${st!=='done'&&!blockers.length&&canEditTask(t)?'<button class="btn primary" data-quick-done>Готово</button>':''}${rels.length?'<button class="btn" data-quick-chain>Показать цепочку</button>':''}</div></div>`})()}<details class="ins-edit" ${inspectorEditOpen?'open':''}><summary>Изменить задачу</summary><div class="field"><label>Название</label><input id="iTitle" value="${esc(t.title)}"></div><div class="field"><label>Описание</label><textarea id="iDesc">${esc(t.description||'')}</textarea></div><div class="grid2"><div class="field"><label>Статус</label><select id="iStatus">${STATUS.map(([v,n])=>`<option value="${v}" ${t.status===v?'selected':''}>${n}</option>`).join('')}</select></div><div class="field"><label>Приоритет</label><select id="iPriority">${PRIORITY.map(([v,n])=>`<option value="${v}" ${t.priority===v?'selected':''}>${n}</option>`).join('')}</select></div></div><div class="grid2"><div class="field"><label>Начало</label><input type="date" id="iStart" value="${esc(t.startDate||'')}"></div><div class="field"><label>Срок</label><input type="date" id="iDue" value="${esc(t.dueDate||'')}"></div></div><div class="field"><label>Ответственный</label><input id="iAssignee" value="${esc(t.assignee||'')}"></div><div class="field"><label>Проект</label><select id="iProject"><option value="">Входящие</option>${state.projects.map(p=>`<option value="${p.id}" ${t.projectId===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></div><div class="field"><label>Этап</label><select id="iStage"><option value="">Без этапа</option>${stages.map(s=>`<option value="${s.id}" ${t.stageId===s.id?'selected':''}>${esc(s.name)}</option>`).join('')}</select></div><div class="field"><label>Прогресс · ${t.progress||0}%</label><input type="range" min="0" max="100" step="5" id="iProgress" value="${t.progress||0}"></div></details><div class="ins-section"><h3>Чек-лист</h3>${(t.checklist||[]).map((c,i)=>`<label class="check-row"><input type="checkbox" data-check="${i}" ${c.done?'checked':''}><span>${esc(c.text)}</span></label>`).join('')||'<div class="task-sub">Пока пусто</div>'}<div class="add-check"><input id="newCheck" placeholder="Добавить пункт"><button class="btn" id="addCheck">+</button></div></div><div class="ins-section"><h3>Зависимости</h3>${rels.map(r=>{const other=taskBy(r.sourceId===t.id?r.targetId:r.sourceId);return`<div class="relation"><div>${esc(other?.title||'Удалённая задача')}<br><small>${REL_TYPES.find(x=>x[0]===r.type)?.[1]||r.type}</small></div><button class="icon-btn danger" aria-label="Удалить связь" data-delrel="${r.id}">×</button></div>`}).join('')||'<div class="task-sub">Связей пока нет</div>'}<button class="btn" id="addRelationBtn" style="margin-top:8px">+ Добавить зависимость</button></div><div class="ins-section"><button class="danger-btn" id="deleteTask">Удалить задачу</button></div></div>`;
  const bind=(q,key,evt='change',map=v=>v)=>el.querySelector(q)?.addEventListener(evt,e=>updateTask(t.id,{[key]:map(e.target.value)}));bind('#iTitle','title','change');bind('#iDesc','description','change');bind('#iStatus','status');bind('#iPriority','priority');bind('#iStart','startDate');bind('#iDue','dueDate');bind('#iAssignee','assignee','change');el.querySelector('#iProject').onchange=e=>{const pid=e.target.value;updateTask(t.id,{projectId:pid,stageId:projectStages(pid)[0]?.id||''})};bind('#iStage','stageId');bind('#iProgress','progress','input',Number);el.querySelectorAll('[data-check]').forEach(x=>x.onchange=()=>{t.checklist[Number(x.dataset.check)].done=x.checked;scheduleSave()});el.querySelector('#addCheck').onclick=()=>{const inp=el.querySelector('#newCheck');if(!inp.value.trim())return;t.checklist.push({text:inp.value.trim(),done:false});scheduleSave();renderInspector()};el.querySelectorAll('[data-delrel]').forEach(x=>x.onclick=()=>{state.relations=state.relations.filter(r=>r.id!==x.dataset.delrel);scheduleSave();renderInspector();renderMain()});el.querySelector('#addRelationBtn').onclick=()=>openRelationModal(t.id);el.querySelector('#deleteTask').onclick=()=>deleteTask(t.id);const help=document.createElement('button');help.className='btn';help.textContent='Сообщить о проблеме';help.onclick=()=>teamUI.openProblem(t.id);el.querySelector('.inspector-inner').append(help);if(!isAdmin()){el.querySelectorAll('input,textarea,select,button').forEach(c=>{if(c===help||c.id==='closeInspector'||c.closest('.ins-read'))return;if((c.id==='iStatus'||c.id==='iProgress'||c.hasAttribute('data-check'))&&canEditTask(t))return;c.disabled=true});el.querySelector('#deleteTask').hidden=true;el.querySelector('#addRelationBtn').hidden=true;}el.querySelector('#closeInspector')?.addEventListener('click',()=>{selectedTaskId=null;renderInspector()});el.querySelector('.ins-edit').ontoggle=e=>{inspectorEditOpen=e.target.open};el.querySelectorAll('[data-goto]').forEach(x=>x.onclick=()=>{selectedTaskId=x.dataset.goto;renderInspector()});el.querySelector('[data-quick-done]')?.addEventListener('click',()=>runAction('done',t.id));el.querySelector('[data-quick-chain]')?.addEventListener('click',()=>showChain(t.id))
}
function renderProjectInspector(el,p){if(!p){selectedProjectId=null;return renderInspector()}el.className='inspector';const stages=projectStages(p.id),ms=projectMilestones(p.id),tasks=projectTasks(p.id),critical=criticalPath(p.id).map(taskBy).filter(Boolean);el.innerHTML=`<div class="inspector-inner"><div class="inspector-head"><div><div class="eyebrow">Проект</div><h2>${esc(p.name)}</h2></div><button class="icon-btn close-inspector" id="closeInspector" aria-label="Закрыть">×</button></div><div class="project-health"><div><strong>${projectSchedule(p.id).progress.percent}%</strong><span>${projectSchedule(p.id).progress.doneDays} из ${projectSchedule(p.id).progress.totalDays} ${word(projectSchedule(p.id).progress.totalDays,'дня','дней','дней')} работы</span></div><div><strong>${tasks.length}</strong><span>${word(tasks.length,'задача','задачи','задач')}</span></div><div><strong>${projectRiskCount(p.id)}</strong><span>${word(projectRiskCount(p.id),'риск','риска','рисков')}</span></div></div><div class="field"><label>Название</label><input id="pName" value="${esc(p.name)}"></div><div class="field"><label>Цель и результат</label><textarea id="pDesc">${esc(p.description||'')}</textarea></div><div class="field"><label>Руководитель</label><input id="pOwner" value="${esc(p.owner||'')}"></div><div class="field"><label>Участники через запятую</label><input id="pMembers" value="${esc((p.members||[]).join(', '))}"></div><div class="grid2"><div class="field"><label>Начало</label><input type="date" id="pStart" value="${esc(p.startDate||'')}"></div><div class="field"><label>Дедлайн</label><input type="date" id="pDue" value="${esc(p.dueDate||'')}"></div></div><div class="ins-section"><div class="section-head"><h3>Этапы</h3><button class="btn mini" id="addStage">+ Этап</button></div>${stages.map((s,i)=>`<div class="stage-row"><span><b>${i+1}</b>${esc(s.name)}</span><small>${tasks.filter(t=>t.stageId===s.id).length} ${word(tasks.filter(t=>t.stageId===s.id).length,'задача','задачи','задач')}</small></div>`).join('')||'<div class="task-sub">Нет этапов</div>'}</div><div class="ins-section"><div class="section-head"><h3>Вехи</h3><button class="btn mini" id="addMilestone">+ Веха</button></div>${ms.map(m=>`<label class="milestone-row-ins"><input type="checkbox" data-msdone="${m.id}" ${m.done?'checked':''}><span><b>${esc(m.title)}</b><small>${fmtLong(m.dueDate)}</small></span><button class="icon-btn danger" aria-label="Удалить веху" data-delms="${m.id}">×</button></label>`).join('')||'<div class="task-sub">Нет вех</div>'}</div><div class="ins-section"><h3>Критический путь</h3>${critical.length?`<div class="critical-chain">${critical.map((t,i)=>`<button data-task="${t.id}">${i+1}. ${esc(t.title)}</button>`).join('<span>→</span>')}</div>`:'<div class="task-sub">Недостаточно зависимостей для расчёта</div>'}</div><div class="ins-section project-actions"><button class="btn" id="duplicateProject">Создать копию</button><button class="btn" id="archiveProject">${p.archived?'Вернуть из архива':'Архивировать'}</button><button class="danger-btn" id="deleteProject">Удалить проект</button></div></div>`;
  const upd=(key,val)=>{const next={...p,[key]:val};if(next.startDate&&next.dueDate&&next.dueDate<next.startDate){toast('Дедлайн не может быть раньше даты начала');renderInspector();return}p[key]=val;p.updatedAt=new Date().toISOString();scheduleSave();renderSidebar();renderMain()};['Name','Desc','Owner','Start','Due'].forEach(s=>el.querySelector(`#p${s}`)?.addEventListener('change',e=>upd({Name:'name',Desc:'description',Owner:'owner',Start:'startDate',Due:'dueDate'}[s],e.target.value)));el.querySelector('#pMembers').onchange=e=>upd('members',e.target.value.split(',').map(x=>x.trim()).filter(Boolean));el.querySelector('#addStage').onclick=()=>openStageModal(p.id);el.querySelector('#addMilestone').onclick=()=>openMilestoneModal(p.id);el.querySelectorAll('[data-msdone]').forEach(x=>x.onchange=()=>{const m=state.milestones.find(m=>m.id===x.dataset.msdone);if(m)m.done=x.checked;scheduleSave()});el.querySelectorAll('[data-delms]').forEach(x=>x.onclick=e=>{e.preventDefault();state.milestones=state.milestones.filter(m=>m.id!==x.dataset.delms);scheduleSave();renderProjectInspector(el,p);renderMain()});el.querySelectorAll('[data-task]').forEach(x=>x.onclick=()=>{selectedTaskId=x.dataset.task;selectedProjectId=null;renderInspector();hq?.focus?.(x.dataset.task)});el.querySelector('#duplicateProject').onclick=()=>duplicateProject(p.id);el.querySelector('#archiveProject').onclick=()=>{p.archived=!p.archived;if(p.archived&&currentProject===p.id)currentProject='all';selectedProjectId=null;scheduleSave();renderAll(false);toast(p.archived?'Проект перемещён в архив':'Проект возвращён')};el.querySelector('#deleteProject').onclick=()=>deleteProject(p.id);el.querySelector('#closeInspector')?.addEventListener('click',()=>{selectedProjectId=null;renderInspector()})
}

function closeModal(b){
  if(b.dataset.changed==='true'&&!confirm('Закрыть окно без сохранения введённых данных?'))return;
  b.remove();
  b.returnFocus?.focus();
}
function modal(content){
  document.querySelector('.modal-backdrop')?.remove();
  const b=document.createElement('div');
  b.returnFocus=document.activeElement;
  b.className='modal-backdrop';
  b.innerHTML=`<div class="modal" role="dialog" aria-modal="true">${content}</div>`;
  const panel=b.firstElementChild;
  const close=addWindowHeader(panel,()=>closeModal(b));
  document.body.appendChild(b);
  b.onclick=e=>{if(e.target===b)closeModal(b)};
  b.addEventListener('input',()=>{b.dataset.changed='true'});
  b.addEventListener('change',()=>{b.dataset.changed='true'});
  b.addEventListener('click',e=>{
    if(e.target.closest('[data-close]')&&b.dataset.changed==='true'&&!confirm('Закрыть окно без сохранения введённых данных?')){
      e.preventDefault();e.stopImmediatePropagation();
    }
  },true);
  b.addEventListener('keydown',e=>keepFocusInWindow(e,panel));
  queueMicrotask(()=>{if(panel.isConnected)(panel.querySelector('input:not([disabled],[type=hidden]),textarea,select')||close).focus();});
  b.querySelectorAll('.field').forEach((f,i)=>{
    const label=f.querySelector('label'),control=f.querySelector('input,textarea,select');
    if(label&&control){control.id||=`modalField${i}`;label.htmlFor=control.id}
  });
  return b;
}
function openQuickModal(){openTaskModal();}
function openTaskModal(){
  const defaultProject=state.projects.some(p=>p.id===currentProject&&!p.archived)?currentProject:'';
  const names=hosted?session.team.filter(m=>m.active||m.pending).map(m=>m.name):[...new Set(state.tasks.flatMap(t=>String(t.assignee||'').split(',').map(x=>x.trim())).filter(Boolean))];
  const b=modal(`<h2>Новая задача</h2><p>Достаточно названия. Остальное можно добавить позже.</p><form data-task-form><div class="field"><label>Что должно быть сделано</label><input id="mTitle" required maxlength="300" placeholder="Например: согласовать программу форума"></div><div class="grid2"><div class="field"><label>Кто отвечает</label>${hosted?`<select id="mAssignee" ${!isAdmin()?'disabled':''}><option value="">Не назначен</option>${names.map(n=>`<option ${!isAdmin()&&n===session.me.name?'selected':''}>${esc(n)}</option>`).join('')}</select>`:`<input id="mAssignee" list="taskPeople"><datalist id="taskPeople">${names.map(n=>`<option value="${esc(n)}">`).join('')}</datalist>`}</div><div class="field"><label>К какому сроку</label><input id="mDue" type="date"></div></div><details class="task-options"><summary>${defaultProject?esc(projectBy(defaultProject)?.name)+' · подробности':'Проект и подробности'}</summary><div class="field"><label>Проект</label><select id="mProject"><option value="">Без проекта · Входящие</option>${state.projects.filter(p=>!p.archived).map(p=>`<option value="${p.id}" ${p.id===defaultProject?'selected':''}>${esc(p.name)}</option>`).join('')}</select></div>${isAdmin()?`<div class="field"><label>Описание</label><textarea id="mDescription" maxlength="5000" placeholder="Подробности, которые помогут выполнить задачу"></textarea></div><div class="field"><label>Ожидаемый результат</label><textarea id="mResult" maxlength="5000" placeholder="Что нужно передать: файл, ссылка, согласованная программа…"></textarea></div>${hosted?'<label class="check-row"><input type="checkbox" id="mReview"> Нужна проверка руководителя</label><p class="review-explanation" data-review-explanation>Без проверки: достаточно отметить задачу выполненной. Файлы и отчёт не нужны.</p>':''}<div class="field"><label>Что проверить / шаги — каждый пункт с новой строки</label><textarea id="mChecklist"></textarea></div>`:''}</details><div class="modal-actions"><button type="button" class="btn ghost" data-close>Отмена</button><button class="btn primary" type="submit">Создать задачу</button></div></form>`);
  const draft=bindDraft(b.querySelector('[data-task-form]'),draftKey(session.me?.email,'new-task'));b.querySelector('#mReview')?.addEventListener('change',e=>{b.querySelector('[data-review-explanation]').textContent=e.target.checked?'С проверкой: исполнитель сдаст результат комментарием, ссылкой или файлом.':'Без проверки: достаточно отметить задачу выполненной. Файлы и отчёт не нужны.';});
  b.querySelector('form').onsubmit=e=>{e.preventDefault();const title=b.querySelector('#mTitle').value.trim();if(!title){b.querySelector('#mTitle').focus();return;}addTask({title,projectId:b.querySelector('#mProject').value,dueDate:b.querySelector('#mDue').value,assignee:hosted&&!isAdmin()?session.me.name:b.querySelector('#mAssignee').value,description:b.querySelector('#mDescription')?.value.trim()||'',expectedResult:b.querySelector('#mResult')?.value.trim()||'',requiresReview:!!b.querySelector('#mReview')?.checked,checklist:(b.querySelector('#mChecklist')?.value||'').split('\n').map(x=>x.trim()).filter(Boolean).map(text=>({text,done:false}))},{quick:true});b.remove();flushChanges().then(()=>draft.clear()).catch(e=>toast('Черновик сохранён: '+e.message));};
  b.querySelector('[data-close]').onclick=()=>b.remove();setTimeout(()=>b.querySelector('#mTitle').focus(),0);
}
function openOrgModal(){if(!isAdmin()){toast('Действие доступно администратору');return;}const b=modal(`<h2>Пространства</h2><p class="data-note">Переименуйте рабочие области или добавьте новую. Пространство с проектами удалить нельзя.</p><div class="org-editor">${state.organizations.map(o=>`<div class="org-edit-row"><span class="dot" style="background:${o.color||COLORS[0]}"></span><input aria-label="Название пространства" data-org-name="${o.id}" value="${esc(o.name)}"><button class="icon-btn danger" aria-label="Удалить пространство" data-org-delete="${o.id}">×</button></div>`).join('')}</div><div class="field"><label>Новое пространство</label><input id="oName" placeholder="Название"></div><div class="form-error" data-error role="alert"></div><div class="modal-actions"><button class="btn ghost" data-close>Отмена</button><button class="btn primary" id="oSave">Сохранить</button></div>`);b.querySelectorAll('[data-org-delete]').forEach(btn=>btn.onclick=()=>{const oid=btn.dataset.orgDelete;if(state.projects.some(p=>p.orgId===oid)){b.querySelector('[data-error]').textContent='Сначала перенесите или удалите проекты из этого пространства.';return}if(state.organizations.length===1){b.querySelector('[data-error]').textContent='Нужно оставить хотя бы одно пространство.';return}if(!confirm('Удалить пустое пространство?'))return;state.organizations=state.organizations.filter(o=>o.id!==oid);scheduleSave();b.remove();renderAll(true);openOrgModal()});b.querySelector('#oSave').onclick=()=>{b.querySelectorAll('[data-org-name]').forEach(inp=>{const org=state.organizations.find(o=>o.id===inp.dataset.orgName),name=inp.value.trim();if(org&&name)org.name=name});const name=b.querySelector('#oName').value.trim();if(name)state.organizations.push({id:id(),name,color:COLORS[state.organizations.length%COLORS.length]});scheduleSave();b.remove();renderAll(true);toast('Пространства сохранены')};b.querySelector('[data-close]').onclick=()=>b.remove()}
function openProjectModal(){if(!isAdmin()){toast('Действие доступно администратору');return;}
  const b=modal(`<div class="wizard-head"><div><div class="eyebrow" data-wizard-step>Шаг 1 из 3 · Основные сведения</div><h2>Новый проект</h2></div><div class="wizard-progress"><i class="active">1</i><i>2</i><i>3</i></div></div><button class="btn return-link wizard-prev" data-prev hidden>На предыдущий шаг</button><section class="wizard-step active" data-step="1"><div class="field"><label>Название проекта</label><input id="prName" autofocus placeholder="Например: Молодёжный форум"></div><div class="field"><label>Цель и ожидаемый результат</label><textarea id="prDesc" placeholder="Что должно измениться или быть готово"></textarea></div><div class="field"><label>Пространство</label><select id="prOrg">${state.organizations.map(o=>`<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select></div><div class="grid2"><div class="field"><label>Начало</label><input type="date" id="prStart"></div><div class="field"><label>Дедлайн</label><input type="date" id="prDue"></div></div>${hosted?driveFolderField('',new Date().getFullYear()):''}</section><section class="wizard-step" data-step="2"><div class="field"><label>Руководитель</label><input id="prOwner" placeholder="Имя"></div><div class="field"><label>Участники через запятую</label><input id="prMembers" placeholder="Алия, Мария, Алексей"></div><div class="field"><label>Этапы — каждый с новой строки</label><textarea id="prStages">Подготовка\nРеализация\nЗавершение</textarea></div></section><section class="wizard-step" data-step="3"><div class="field"><label>Первые задачи — каждая с новой строки</label><textarea id="prTasks" placeholder="Утвердить концепцию\nСобрать команду"></textarea></div><div class="field"><label>Первая контрольная точка</label><input id="prMilestone" placeholder="Например: Концепция утверждена"></div><div class="field"><label>Дата контрольной точки</label><input type="date" id="prMilestoneDue"></div><div class="wizard-review">После создания все поля можно изменить в карточке проекта.</div></section><div class="form-error" data-error role="alert"></div><div class="modal-actions wizard-actions"><button class="btn ghost" data-close>Отмена</button><button class="btn primary" data-next>Далее</button><button class="btn primary" data-create hidden>Создать проект</button></div>`);
  const driveInput=b.querySelector('[name=driveFolder]');
  const driveYear=()=>boardDriveYear({startDate:b.querySelector('#prStart').value,dueDate:b.querySelector('#prDue').value});
  if(driveInput)for(const date of b.querySelectorAll('#prStart,#prDue'))date.addEventListener('input',()=>{b.querySelector('[data-drive-year]').textContent=driveYear();});
  let step=1;const show=()=>{b.querySelector('[data-wizard-step]').textContent='Шаг '+step+' из 3 · '+['Основные сведения','Команда и этапы','Первые задачи'][step-1];b.querySelector('.modal').scrollTop=0;b.querySelectorAll('[data-step]').forEach(x=>x.classList.toggle('active',Number(x.dataset.step)===step));b.querySelectorAll('.wizard-progress i').forEach((x,i)=>x.classList.toggle('active',i<step));b.querySelector('[data-prev]').hidden=step===1;b.querySelector('[data-next]').hidden=step===3;b.querySelector('[data-create]').hidden=step!==3;b.querySelector('[data-error]').textContent=''};const validFirst=()=>{const name=b.querySelector('#prName').value.trim(),start=b.querySelector('#prStart').value,due=b.querySelector('#prDue').value;if(!name)return'Укажите название проекта';if(driveInput){try{driveFolderChange(driveInput,'',driveYear());}catch(err){return err.message;}}if(start&&due&&due<start)return'Дедлайн не может быть раньше даты начала';return''};b.querySelector('[data-next]').onclick=()=>{const error=step===1?validFirst():'';if(error){b.querySelector('[data-error]').textContent=error;return}step=Math.min(3,step+1);show()};b.querySelector('[data-prev]').onclick=()=>{step=Math.max(1,step-1);show()};b.querySelector('[data-close]').onclick=()=>b.remove();b.querySelector('[data-create]').onclick=async()=>{if(b.inert)return;const error=validFirst();if(error){step=1;show();b.querySelector('[data-error]').textContent=error;return}const pid=id(),stageNames=b.querySelector('#prStages').value.split(/\n+/).map(x=>x.trim()).filter(Boolean),names=stageNames.length?stageNames:['Подготовка','Реализация','Завершение'],stages=names.map((name,i)=>({id:id(),projectId:pid,name,order:i+1})),owner=b.querySelector('#prOwner').value.trim(),members=b.querySelector('#prMembers').value.split(',').map(x=>x.trim()).filter(Boolean);state.projects.push({id:pid,orgId:b.querySelector('#prOrg').value,name:b.querySelector('#prName').value.trim(),status:'active',archived:false,color:COLORS[state.projects.length%COLORS.length],description:b.querySelector('#prDesc').value.trim(),owner,members,startDate:b.querySelector('#prStart').value,dueDate:b.querySelector('#prDue').value});state.stages.push(...stages);const taskNames=b.querySelector('#prTasks').value.split(/\n+/).map(x=>x.trim()).filter(Boolean);taskNames.forEach(title=>state.tasks.push({id:id(),title,description:'',projectId:pid,stageId:stages[0]?.id||'',status:'planned',priority:'medium',startDate:'',dueDate:'',assignee:owner,progress:0,checklist:[],position:null,inbox:false,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}));const milestone=b.querySelector('#prMilestone').value.trim();if(milestone)state.milestones.push({id:id(),projectId:pid,stageId:stages[0]?.id||'',title:milestone,dueDate:b.querySelector('#prMilestoneDue').value,done:false});state.meta.demo=false;currentProject=pid;scope='all';selectedProjectId=pid;selectedTaskId=null;scheduleSave();
  const link=driveInput&&driveFolderChange(driveInput,pid,driveYear());
  let message='Проект создан';
  if(link){
    b.inert=true;
    try{await flushChanges();await documentsUI.bindNewBoardProject(projectBy(pid),link);message='Проект создан, папка Google Диска привязана';}
    catch(err){message='Папка Google Диска не привязана. '+err.message;}
  }
  b.remove();renderAll(true);toast(message)};setTimeout(()=>b.querySelector('#prName').focus(),0)
}
function blankWorkspace(){const org=id();return normalizeState({version:5,meta:{demo:false,createdAt:new Date().toISOString()},organizations:[{id:org,name:'Рабочие проекты',color:COLORS[0]}],projects:[],stages:[],milestones:[],tasks:[],relations:[]})}
function startClean(){if(!isAdmin()){toast('Действие доступно администратору');return;}if(!confirm('Удалить демонстрационные проекты и начать с чистого листа?'))return;state=blankWorkspace();currentProject='all';scope='all';search='';selectedTaskId=null;selectedProjectId=null;scheduleSave();renderAll(true);openProjectModal()}
function exportWorkspace(){const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`proektnaya-${todayISO()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('Резервная копия сохранена')}
function openDataModal(){if(hosted&&isAdmin())return openBackupManager({getState:()=>state,flush:async()=>{await flushChanges();await documentsUI.flush();},restoreProject:async pid=>{const p=projectBy(pid);if(!p)throw Error('Проект больше не найден. Обновите общую базу.');p.archived=false;scheduleSave();await flushChanges();renderAll(true);},toast,onRestored:()=>{dirty=false;location.reload();},importWorkspace:async incoming=>{state=normalizeState(incoming);currentProject='all';scope='all';search='';selectedTaskId=null;selectedProjectId=null;await persist();dirty=false;renderAll(true);toast('Проекты и задачи восстановлены');}});const archived=state.projects.filter(p=>p.archived);const b=modal(`<h2>Данные и резервная копия</h2><p class="data-note">${hosted?'Проекты хранятся в общей базе команды. Импорт заменит все общие проекты и задачи. Сначала скачайте копию.':'Проекты хранятся на этом устройстве. Для переноса в командную версию скачайте копию и загрузите её там от имени руководителя.'}</p><div class="data-actions"><button class="btn primary" data-export>Скачать копию</button><label class="btn file-btn">Загрузить копию<input type="file" accept="application/json,.json" data-import></label></div>${archived.length?`<div class="ins-section"><h3>Архив</h3>${archived.map(p=>`<button class="archive-row" data-restore="${p.id}">${esc(p.name)}<span>Восстановить</span></button>`).join('')}</div>`:''}<div class="modal-actions"><button class="btn ghost" data-close>Закрыть</button></div>`);b.querySelector('[data-export]').onclick=exportWorkspace;b.querySelector('[data-import]').onchange=e=>{const file=e.target.files?.[0];if(!file)return;const reader=new FileReader;reader.onload=()=>{try{const incoming=JSON.parse(reader.result);if(!incoming||!Array.isArray(incoming.projects)||!Array.isArray(incoming.tasks))throw new Error;if(!isAdmin()){toast('Импорт доступен администратору');return;}if(!confirm('Заменить все проекты и задачи содержимым копии?'))return;state=normalizeState(incoming);currentProject='all';scope='all';search='';selectedTaskId=null;selectedProjectId=null;scheduleSave();b.remove();renderAll(true);toast('Резервная копия загружена')}catch{b.querySelector('.data-note').textContent='Файл не похож на резервную копию Проектная.'}};reader.readAsText(file)};b.querySelectorAll('[data-restore]').forEach(x=>x.onclick=()=>{const p=projectBy(x.dataset.restore);if(p)p.archived=false;scheduleSave();b.remove();renderAll(true);toast('Проект восстановлен')});b.querySelector('[data-close]').onclick=()=>b.remove()}
function openMobileMenu(){
  const admin=isAdmin();
  const groups=[
    ['Задачи',[
      ...(admin?[['home','Сегодня'],['project','Проект на доске']]:[]),
      ...(hosted&&admin?[['mine','Мои задачи']]:[]),
      ['all','Задачи проектов'],
      ...(hosted?[['awaiting','Ждут моего ответа']]:[]),
      ...(hosted&&admin?[['archive','Архив задач']]:[])
    ]],
    ['Рабочее пространство',[
      ...(admin?[['people','Команда'],['data','Данные и резервная копия']]:[]),
      ...(hosted&&!admin?[['letters','Письма и макеты']]:[]),
      ['problems','Помощь и вопросы'],['integrations','Подключения'],
      ...(hosted?[['notifications','Уведомления'],['account','Аккаунт и пароль'],['refresh','Обновить данные']]:[])
    ]]
  ];
  const b=modal(`<h2>${admin?'Дополнительно':'Меню'}</h2><div class="workspace-menu">${groups.map(([label,entries])=>`<section><h3>${label}</h3><div class="mobile-action-list">${entries.map(([key,title])=>`<button type="button" class="btn" data-menu-action="${key}">${title}</button>`).join('')}</div></section>`).join('')}</div>${accentMenu()}<div class="modal-actions"><button class="btn ghost" data-close>Закрыть</button></div>`);
  bindAccentMenu(b);
  b.querySelectorAll('[data-menu-action]').forEach(button=>button.onclick=()=>{
    const key=button.dataset.menuAction;
    closeModal(b);
    if(key==='project')openProjectModal();
    else if(key==='data')openDataModal();
    else if(key==='letters')void openLetters();
    else if(key==='account')openAccount(modal,toast);
    else if(key==='refresh'){
      if(!dirty&&!isPending()&&!documentsUI.isPending())location.reload();
      else toast('Дождитесь сохранения изменений.');
    }else if(key==='all'){currentProject='all';scope='all';setView('list');}
    else setView(key);
  });
  b.querySelector('[data-close]').onclick=()=>closeModal(b);
}
function openStageModal(projectId){const b=modal(`<h2>Новый этап</h2><div class="field"><label>Название</label><input id="sName" autofocus placeholder="Например: Закупки"></div><div class="modal-actions"><button class="btn ghost" data-close>Отмена</button><button class="btn primary" id="sSave">Добавить</button></div>`);b.querySelector('#sSave').onclick=()=>{const name=b.querySelector('#sName').value.trim();if(!name)return;state.stages.push({id:id(),projectId,name,order:projectStages(projectId).length+1});scheduleSave();b.remove();renderInspector();renderMain()};b.querySelector('[data-close]').onclick=()=>b.remove()}
function openMilestoneModal(projectId){const stages=projectStages(projectId);const b=modal(`<h2>Новая веха</h2><div class="field"><label>Название</label><input id="msTitle" autofocus placeholder="Например: Программа утверждена"></div><div class="grid2"><div class="field"><label>Дата</label><input type="date" id="msDue"></div><div class="field"><label>Этап</label><select id="msStage"><option value="">Без этапа</option>${stages.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div></div><div class="modal-actions"><button class="btn ghost" data-close>Отмена</button><button class="btn primary" id="msSave">Добавить</button></div>`);b.querySelector('#msSave').onclick=()=>{const title=b.querySelector('#msTitle').value.trim();if(!title)return;state.milestones.push({id:id(),projectId,stageId:b.querySelector('#msStage').value,title,dueDate:b.querySelector('#msDue').value,done:false});scheduleSave();b.remove();renderInspector();renderMain()};b.querySelector('[data-close]').onclick=()=>b.remove()}
function openRelationModal(sourceId){if(!isAdmin()){toast('Действие доступно администратору');return;}const options=state.tasks.filter(t=>t.id!==sourceId).map(t=>`<option value="${t.id}">${esc(t.title)} — ${esc(projectBy(t.projectId)?.name||'Входящие')}</option>`).join('');const b=modal(`<h2>Добавить зависимость</h2><div class="field"><label>Связать с задачей</label><select id="rTask">${options}</select></div><div class="field"><label>Тип</label><select id="rType">${REL_TYPES.map(([v,n])=>`<option value="${v}">${n}</option>`).join('')}</select></div><div class="modal-actions"><button class="btn ghost" data-close>Отмена</button><button class="btn primary" id="rSave">Связать</button></div>`);b.querySelector('#rSave').onclick=()=>{addRelation(sourceId,b.querySelector('#rTask').value,b.querySelector('#rType').value);b.remove()};b.querySelector('[data-close]').onclick=()=>b.remove()}

function renderAll(rebuild=true,{replaceDocumentRoute=false}={}){
  if(rebuild)shell();else syncShellNavigation();
  renderSidebar();const rendering=renderMain({replaceDocumentRoute});renderInspector();return rendering;
}
addEventListener('keydown',e=>{if(e.defaultPrevented||document.querySelector('dialog[open],.board8-modal'))return;if(e.key==='Escape'){const m=document.querySelector('.modal-backdrop');if(m){closeModal(m);return}if((selectedTaskId||selectedProjectId)&&view!=='board'&&!e.target.closest?.('input,textarea,select')){selectedTaskId=null;selectedProjectId=null;renderInspector();return}}if(!documentWorkspace()&&(e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();openQuickModal()}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();document.querySelector('.directory-search input, .app-shell:not(.document-workspace) #search')?.focus()}});
addEventListener('living-hq:board-closed',()=>{if(view==='board')setView(lastWorkView)});
addEventListener('beforeunload',e=>{if(dirty||isPending()||documentsUI.isPending()){e.preventDefault();e.returnValue=''}});
addEventListener('unhandledrejection',e=>{if(e.reason?.message){toast(e.reason.message);setSaveState('Ошибка сохранения')}});
scope=SCOPES.some(([k])=>k===initialHash.get('scope'))?initialHash.get('scope'):'all';search=initialHash.get('q')||'';
if(initialHash.get('project')==='inbox')currentProject='inbox';
renderAll(true,{replaceDocumentRoute:true});

addEventListener('living-hq:member-task',e=>{setTimeout(()=>{setView('home');if(e.detail.id){selectedTaskId=e.detail.id;selectedProjectId=null;renderInspector()}else openTaskModal()},0)});
