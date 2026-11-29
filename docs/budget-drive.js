import {driveApi} from './google-drive.js?v=72';
import {currentDocsRevision} from './workspace-store.js?v=72';

export function mountBudgetDrive(el,{estimate,flush,reopen,refresh}){
 if(!el)return;
 const e=estimate;
 if(!e.driveFile){
  el.innerHTML='<details><summary>Связать с Google Документом</summary><form class="docs-grid"><label class="field wide"><span>Ссылка на рабочую смету в папке проекта</span><input name="url" required type="url" placeholder="https://docs.google.com/document/d/…"></label><label class="field wide"><span>Куда загрузить позиции</span><select name="mode"><option value="new">В отдельную смету проекта</option><option value="existing">В эту смету вместо текущих позиций</option></select></label><small>При первом подключении позиции берутся из Google Документа. Затем изменения в таблице расходов передаются в обе стороны.</small><button class="btn primary" type="submit">Привязать и загрузить смету</button></form><p role="status"></p></details>';
  const form=el.querySelector('form'),message=el.querySelector('[role=status]');
  form.onsubmit=async ev=>{
   ev.preventDefault();
   const {url,mode}=Object.fromEntries(new FormData(form));
   if(mode==='existing'&&e.items.length&&!confirm('Заменить позиции этой сметы строками из Google Документа? Существующие договоры сохранятся.'))return;
   const button=form.querySelector('button');button.disabled=true;message.textContent='Проверяем оригинал и подписку на изменения…';
   try{await flush();const result=await driveApi('budget-link',{project:e.folderId,year:String(e.year),estimate:mode==='existing'?e.id:'',url,revision:currentDocsRevision()});reopen(result.id);}
   catch(err){message.textContent=err.message;}finally{button.disabled=false;}
  };
  return;
 }
 el.innerHTML='<div class="home-panel-head"><h2>Связанный Google Документ</h2><a target="_blank" rel="noopener">Открыть оригинал</a></div><p data-source-title></p><p role="status">Проверяем связь…</p><div class="docs-buttons"><button class="btn" data-check>Сверить сейчас</button><button class="btn ghost" data-unlink>Отвязать смету</button></div>';
 el.querySelector('a').href='https://docs.google.com/document/d/'+encodeURIComponent(e.driveFile)+'/edit';
 el.querySelector('[data-source-title]').textContent=e.driveTitle;
 const status=el.querySelector('[role=status]');
 async function check(){
  const state=await driveApi('budget-status',{estimate:e.id});
  status.textContent=state.error||((state.watching?'Фоновый обмен включён.':'Ожидаем продления подписки.')+' Последняя сверка '+new Date(state.checked).toLocaleString('ru-RU')+'.');
  if(state.revision!==currentDocsRevision())await refresh();
 }
 async function act(action){
  for(const button of el.querySelectorAll('button'))button.disabled=true;
  try{await flush();await driveApi(action,{estimate:e.id});if(action==='budget-unlink')reopen(e.id);else await check();}
  catch(err){status.textContent=err.message;}finally{for(const button of el.querySelectorAll('button'))button.disabled=false;}
 }
 el.querySelector('[data-check]').onclick=()=>act('budget-sync');
 el.querySelector('[data-unlink]').onclick=()=>{if(confirm('Остановить обмен с оригиналом? Обе версии сметы сохранятся.'))act('budget-unlink');};
 async function poll(){
  if(!el.isConnected)return;
  try{if(!document.hidden)await check();}catch(err){status.textContent=err.message;}
  if(el.isConnected)setTimeout(poll,10000);
 }
 poll();
}
