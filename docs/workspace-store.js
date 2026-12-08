import {contractSnapshots} from './deal-archive.js?v=101';
// One storage contract for the personal board (GitHub Pages, IndexedDB) and the team server (server/, /api/*).
// Address of the deployed team server; leave empty until it is published (the "team mode" links stay hidden).
export const TEAM_URL='https://zadachimantckd.ru';
// Team mode = this page is served by the team server (PHP hosting). GitHub Pages and plain static hosting answer 404 on /api/me.
// On the team domain itself never fall back to the personal board: explain what is wrong instead, so the login screen is not silently skipped.
const teamHost=TEAM_URL?new URL(TEAM_URL).hostname:'';
const onTeamHost=!!teamHost&&location.hostname.replace(/^www\./,'')===teamHost;
const broken=why=>onTeamHost?{team:true,serverError:why}:null;
// Hosting where the /api/* rewrite does not work (403/404) still reaches PHP directly as /api/index.php/<route>.
let apiBase='/api/';
export const apiUrl=p=>p.startsWith('/api/')?apiBase+p.slice(5):p;
async function probe(url){try{const r=await fetch(url,{cache:'no-store',credentials:'same-origin'});let x=null;try{x=await r.json()}catch{}return {status:r.status,x}}catch{return null}}
async function detectTeam(){if(location.protocol==='file:'||/\.github\.io$/.test(location.hostname))return null;
  const main=await probe('/api/me');if(!main)return broken('Не удалось связаться с сервером сайта. Проверьте интернет и обновите страницу.');
  if(main.x?.team===true)return main.x;
  if(main.x?.error)return broken(`Сервер ответил ошибкой (код ${main.status}): ${main.x.error}`);
  if(!onTeamHost&&main.status===404)return null;
  const direct=await probe('/api/index.php/me');
  if(direct?.x?.team===true){apiBase='/api/index.php/';return direct.x}
  if(direct?.x?.error)return broken(`Сервер ответил ошибкой (код ${direct.status}): ${direct.x.error}`);
  if(main.status===404&&direct?.status===404)return broken('На хостинге нет папки api. Запустите в GitHub выкладку Deploy to hosting с галочкой «Загрузить все файлы заново».');
  return broken(`Хостинг не пускает к серверной части сайта (код ${main.status}, напрямую — ${direct?.status??'нет ответа'}). Проверьте в панели хостинга, что для сайта выбран PHP 8.1 или новее, а у папки api и её файлов права 755 и 644.`)}
export const auth=await detectTeam();
export const hosted=!!auth;
export const session={me:null,team:[],revision:0};
let database,queue=Promise.resolve(),pending=0,conflict=false;
function localDb(){return database||(database=new Promise((resolve,reject)=>{const r=indexedDB.open('living-project-hq',1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('workspace'))r.result.createObjectStore('workspace')};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}))}
export async function api(path,body){const r=await fetch(apiUrl(path),{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,cache:'no-store'});let result;try{result=await r.json()}catch{throw new Error('Не удалось подключиться. Обновите страницу и войдите в аккаунт.')}if(!r.ok){const e=new Error(result.error||'Не удалось выполнить действие');e.status=r.status;if(r.status===401&&hosted&&!path.startsWith('/api/login')&&!path.startsWith('/api/setup'))setTimeout(()=>location.reload(),1200);throw e}return result}
export async function loadWorkspace(){if(hosted){const x=await api('/api/workspace');Object.assign(session,{me:x.me,team:x.team,revision:x.revision});return x.data}const d=await localDb();return new Promise((res,rej)=>{const r=d.transaction('workspace','readonly').objectStore('workspace').get('main');r.onsuccess=()=>res(r.result||null);r.onerror=()=>rej(r.error)})}
// Same rule as the server: an exact account name, or a first name that belongs to exactly one active account.
export function canonicalName(name){const n=String(name||'').trim(),low=n.toLowerCase();if(!hosted||!n)return n;const team=session.team.filter(m=>m.active);const exact=team.find(m=>m.name.trim().toLowerCase()===low);if(exact)return exact.name;if(low.includes(' '))return n;const same=team.filter(m=>m.name.trim().toLowerCase().split(' ')[0]===low);return same.length===1?same[0].name:n}
export function isAdmin(){return !hosted||session.me?.role==='admin'}
export function canEditTask(t){return isAdmin()||t.assigneeEmail===session.me?.email||t.assigneeEmails?.includes(session.me?.email)||t.createdBy===session.me?.email}
export function isPending(){return pending>0}
export function hasConflict(){return conflict}
export function saveWorkspace(state){const data=structuredClone(state);pending++;const run=queue.catch(()=>{}).then(async()=>{if(hosted){if(conflict)throw new Error('Сначала обновите общую базу: есть конфликт изменений.');try{const x=await api('/api/workspace',{action:'sync',data,revision:session.revision});session.revision=x.revision;if(x.data){if(JSON.stringify(state)===JSON.stringify(data))Object.assign(state,x.data);else{for(const t of state.tasks){const sent=data.tasks.find(n=>n.id===t.id),saved=x.data.tasks.find(n=>n.id===t.id);if(sent&&saved)for(const k of ['assignees','assigneeEmails','assigneeEmail','createdAt','createdBy','requiresReview','lead','contributors'])if(JSON.stringify(t[k])===JSON.stringify(sent[k]))t[k]=saved[k];}if(JSON.stringify(state.archive)===JSON.stringify(data.archive))state.archive=x.data.archive;}}}catch(e){if(e.status===409)conflict=true;throw e}}else{const d=await localDb();await new Promise((res,rej)=>{const tx=d.transaction('workspace','readwrite');tx.objectStore('workspace').put(data,'main');tx.oncomplete=res;tx.onerror=()=>rej(tx.error)})}}).finally(()=>pending--);queue=run;return run}
export async function settle(){await queue;}
// Contract-generator data (parties with bank and passport details, deals). Team mode: admins only on the server.
let docsRevision=0,driveBindings=[];
let contractLinks=[];
export const contractLink=id=>contractLinks.find(link=>link.deal===id);
let contractStatusTimer;
let sentContracts=new Map();
export function rememberContractLinks(links){
  if(!Array.isArray(links))return;
  contractLinks=links;
  for(const el of document.querySelectorAll('[data-contract-status]')){
    const link=contractLink(el.dataset.contractStatus);
    if(link?.message)el.textContent=link.message;
  }
  clearTimeout(contractStatusTimer);
  if(links.some(link=>link.state==='pending')){
    const refresh=()=>api('/api/google-drive/contract-status').then(result=>rememberContractLinks(result.contractLinks))
      .catch(()=>{contractStatusTimer=setTimeout(refresh,15000);});
    contractStatusTimer=setTimeout(refresh,4000);
  }
}
export function rememberDriveBindings(bindings){if(Array.isArray(bindings))driveBindings=bindings;}
export function projectDriveBinding(project,year){return driveBindings.find(b=>b.project===project&&String(b.year)===String(year))||null;}
export const currentDocsRevision=()=>docsRevision;
export async function refreshIdleDocs(ready){
 const previous=docsRevision, result=await api('/api/docs');
 if(previous!==docsRevision||!ready())return null;
 docsRevision=result.revision;rememberDriveBindings(result.driveBindings);rememberContractLinks(result.contractLinks);return result.data;
}
export async function loadDocs(){if(hosted){const x=await api('/api/docs');docsRevision=x.revision;rememberDriveBindings(x.driveBindings);rememberContractLinks(x.contractLinks);return x.data}const d=await localDb();return new Promise((res,rej)=>{const r=d.transaction('workspace','readonly').objectStore('workspace').get('docs');r.onsuccess=()=>res(r.result||null);r.onerror=()=>rej(r.error)})}
export async function saveDocs(data,driveBinding){if(hosted){const cached=new Map(sentContracts);const contractUpdates=contractLinks.length?await contractSnapshots(data,contractLinks,cached):undefined;const x=await api('/api/docs',{data,revision:docsRevision,driveBinding,contractUpdates});sentContracts=cached;rememberContractLinks(x.contractLinks);docsRevision=x.revision;rememberDriveBindings(x.driveBindings);return}const d=await localDb();await new Promise((res,rej)=>{const tx=d.transaction('workspace','readwrite');tx.objectStore('workspace').put(structuredClone(data),'docs');tx.oncomplete=res;tx.onerror=()=>rej(tx.error)})}


export async function checkPaymentNumber(id){if(hosted)return api('/api/docs/payment-check',{id,revision:docsRevision});return {ok:true};}
