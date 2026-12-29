import {apiUrl,hosted,rememberDriveBindings} from './workspace-store.js?v=118';
import {safeFilename} from './document-library.js?v=118';
// Server-owned Google connection; secrets and OAuth tokens never reach this module.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let generatedFiles=[];
export const generatedFileLinks=()=>generatedFiles.map(file=>({...file}));
export async function driveApi(path,body){
 const response=await fetch(apiUrl('/api/google-drive/'+path),{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json','X-HQ-Drive':'1'},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await response.json().catch(()=>({error:'Сервер Google Диска недоступен. Проверьте публикацию обновления.'}));
 if(!response.ok||data.error){const error=new Error(data.error||'Не удалось выполнить запрос.');Object.assign(error,{status:response.status,code:data.code,conflict:data.conflict});throw error;}
 if(Array.isArray(data.generatedFiles))generatedFiles=data.generatedFiles;
 return data;
}
export function resolveDriveFileConflict(conflict,message){
 return new Promise(resolve=>{
  const dialog=document.createElement('dialog');dialog.className='drive-manager';dialog.style.cssText='box-sizing:border-box;max-width:620px;width:calc(100% - 32px);max-height:85vh;overflow:auto;overflow-wrap:anywhere;border:1px solid #ddd;border-radius:20px;padding:24px';
  dialog.setAttribute('aria-labelledby','drive-file-conflict-title');
  const file=String(conflict.file||'');const url=/^[A-Za-z0-9_-]{10,200}$/.test(file)?'https://drive.google.com/file/d/'+file+'/view':'';
  dialog.innerHTML=`<header class="window-heading"><h2 id="drive-file-conflict-title">Сверьте файл на Google Диске</h2><button type="button" class="window-close" data-choice="cancel" aria-label="Закрыть окно">×</button></header><p>${esc(message)}</p><p><strong>${esc(conflict.name||'Существующий файл')}</strong>${url?` · <a href="${esc(url)}" target="_blank" rel="noopener">Открыть файл ↗</a>`:''}</p><p>Отдельная копия сохранит прежний файл без изменений.${conflict.canReplace?' При обновлении файла его ссылка сохранится, а предыдущая редакция останется в истории версий Google Диска.':''}</p><div class="docs-buttons"><button type="button" class="btn" data-choice="cancel">Отмена</button><button type="button" class="btn primary" data-choice="copy">Сохранить отдельную копию</button>${conflict.canReplace?'<button type="button" class="btn" data-choice="replace">Обновить этот файл</button>':''}</div>`;
  let choice=null;
  dialog.querySelectorAll('[data-choice]').forEach(button=>button.onclick=()=>{choice=button.dataset.choice==='cancel'?null:button.dataset.choice;dialog.close();});
  dialog.addEventListener('close',()=>{dialog.remove();resolve(choice);},{once:true});
  document.body.append(dialog);dialog.showModal();
 });
}
export async function saveToDrive(blob,name,project,year,archive){
 if(!hosted||!project)return {skipped:true};
 const status=await driveApi('status');
 const bound=status.bindings?.some(b=>b.project===project&&b.year===String(year));
 if(!bound)return {skipped:true};
 if(!status.connected)throw new Error('Google Диск отключён. Подключите его в разделе «Документы».');
 if(blob.size>10*1024*1024)throw new Error('Для Google Диска документ должен быть до 10 МБ.');
 const content=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(new Error('Не удалось прочитать файл.'));r.readAsDataURL(blob);});
 const request={project,year:String(year),name,content,...archive};
 for(let attempt=0;attempt<4;attempt++){
  try{
   const result=await driveApi('upload',request);
   if(result.id&&result.kind&&result.kind!=='contract'){
    const same=file=>['kind','documentId','project','year','party'].every(key=>file[key]===result[key]);
    generatedFiles=[...generatedFiles.filter(file=>!same(file)),{...result,file:result.id}];
   }
   if(result.id&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('document-drive-saved',{detail:{project,year:String(year),kind:archive?.kind,documentId:archive?.documentId||archive?.deal,file:result.id,name,...result}}));
   return result;
  }catch(error){
   if(error.code!=='drive_file_changed'||!error.conflict||typeof document==='undefined')throw error;
   if(attempt===3)throw new Error('Файл на Диске продолжает меняться. Дождитесь окончания редактирования и повторите сохранение.');
   const action=await resolveDriveFileConflict(error.conflict,error.message);
   if(!action)throw new Error('Сохранение отменено. Файл на Google Диске не изменен.');
   request.resolveConflict={file:error.conflict.file,version:error.conflict.version,action};
  }
 }
}
// Route each generated file to the one destination selected by the administrator.
export async function deliverDocument(destination, blob, name, project, year, archive) {
  if (destination === 'computer') {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const localName = safeFilename(name);
    link.download = localName;
    document.body.append(link);
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(link.href);
      link.remove();
    }, 2000);
    return 'Скачивание началось: ' + localName;
  }
  if (destination !== 'drive') throw new Error('Выберите, куда сохранить документ.');
  const result = await saveToDrive(blob, name, project, year, archive);
  if (result.skipped) {
    throw new Error('Для этого проекта за ' + year + ' год не привязана папка. Укажите ссылку в поле «Папка Google Диска» в карточке проекта.');
  }
  if (!result.id) throw new Error('Google Диск не подтвердил сохранение файла.');
  return (result.unchanged?'Эта редакция уже сохранена на Google Диске: ':result.updated?'Файл обновлен на Google Диске: ':'Файл сохранен на Google Диске: ') + (result.name||name);
}

export function openDriveManager({folders,flush,toast}){
 const dialog=document.createElement('dialog');dialog.className='drive-manager';dialog.style.cssText='max-width:680px;width:calc(100% - 32px);max-height:85vh;overflow:auto;border:1px solid #ddd;border-radius:20px;padding:24px';dialog.setAttribute('aria-label','Google Диск');
 dialog.innerHTML='<header class="window-heading"><h2>Google Диск</h2><button type="button" class="window-close" data-close aria-label="Закрыть окно" title="Закрыть окно">×</button></header><div data-drive-body></div>';
 const body=dialog.querySelector('[data-drive-body]');
 dialog.querySelector('[data-close]').onclick=()=>dialog.close();
 document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove());dialog.showModal();
 let busy=false;
 const run=async fn=>{if(busy)return;busy=true;body.querySelectorAll('button,input,select').forEach(b=>b.disabled=true);try{await fn();}catch(e){const error=dialog.querySelector('[data-error]');if(error)error.textContent=e.message;else toast(e.message);}finally{busy=false;body.querySelectorAll('button,input,select').forEach(b=>b.disabled=false);}};
 async function render(){
  body.innerHTML='<p>Проверяю подключение…</p><p data-error role="alert"></p>';
  const s=await driveApi('status');rememberDriveBindings(s.bindings);if(!dialog.isConnected)return;
  const projects=folders.filter(f=>f.organization==='МАНТ');
  s.bindings=(s.bindings||[]).filter(b=>projects.some(f=>f.id===b.project));
  body.innerHTML=`<p>${s.connected?'Подключён: '+esc(s.account):'Google Диск не подключён'}</p><p><a target="_blank" rel="noopener" href="https://drive.google.com/drive/folders/${esc(s.root)}">Общая папка МАНТ ↗</a></p>${!s.configured?'<p class="docs-warn">На сервере ещё не настроен секретный ключ Google. Добавьте его в закрытые настройки хостинга по инструкции server/GOOGLE-DRIVE.md.</p>':`<p>Google запрашивает доступ ко всему Диску. Сайт использует его для работы внутри папки МАНТ. Для связанной сметы сайт обновляет таблицу расходов в выбранном оригинале. <a href="privacy.html" target="_blank" rel="noopener">Какие данные получает и хранит приложение</a>.</p><button class="btn primary" data-connect>${s.connected?'Подключить заново / другой аккаунт':'Подключить Google Диск'}</button>${s.connected?' <button class="btn" data-disconnect>Отключить от сайта</button>':''}`}<h3>Папки проектов</h3><p>Чтобы сохранить документ в привязанную папку проекта, нажмите «Сохранить на Google Диск». Для фонового обмена откройте смету проекта и выберите «Связать с Google Документом».</p>${(s.bindings||[]).map((b,i)=>`<p>${esc(projects.find(f=>f.id===b.project)?.name||b.project)} · ${esc(b.year)} — <a target="_blank" rel="noopener" href="https://drive.google.com/drive/folders/${esc(b.folder)}">${esc(b.name)}</a> <button class="btn ghost" data-unbind="${i}">Отвязать</button></p>`).join('')}${s.connected?`<form data-bind class="docs-grid"><label class="field"><span>Проект МАНТ</span><select name="project" required>${projects.map(f=>`<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</select></label><label class="field"><span>Год</span><input name="year" type="number" min="2000" max="9999" value="2026" required></label><label class="field wide"><span>Ссылка на папку проекта внутри МАНТ</span><input name="folder" type="url" required placeholder="https://drive.google.com/drive/folders/…"></label><button class="btn primary" type="submit">Привязать папку</button></form>`:''}<p data-error role="alert" class="docs-warn"></p><small>В тестовом режиме Google подключение действует до 7 дней. При истечении доступа подключитесь заново. Отключение от сайта не удаляет файлы и не отзывает разрешение в Google-аккаунте.</small>`;
  const issuesPanel=document.createElement('section');issuesPanel.className='home-panel';issuesPanel.setAttribute('aria-label','Проверка связанных смет');
  const issuesHeading=document.createElement('h3');issuesHeading.textContent='Проверка связанных смет';issuesPanel.append(issuesHeading);
  const issueList=document.createElement('div');issueList.setAttribute('role','status');issueList.textContent='Загружаю результаты последней сверки…';issuesPanel.append(issueList);
  body.insertBefore(issuesPanel,body.querySelector('h3'));
  driveApi('budget-issues').then(({issues})=>{
    if(!issuesPanel.isConnected)return;
    issueList.replaceChildren();
    if(!issues.length){issueList.textContent='Нет смет с зафиксированными ошибками.';return;}
    const summary=document.createElement('p');summary.textContent='Требуют внимания: '+issues.length;issueList.append(summary);
    for(const issue of issues){
      const row=document.createElement('div');row.className='docs-warn';
      const title=document.createElement('strong');title.textContent=(projects.find(f=>f.id===issue.project)?.name||'Проект')+' · '+issue.year+' · '+issue.title;row.append(title);
      const message=document.createElement('p');message.textContent=issue.error;row.append(message);
      if(issue.available){
        const link=document.createElement('a');link.className='btn';link.textContent='Открыть смету';
        link.href='#'+new URLSearchParams({view:'docs',folder:issue.project,year:issue.year,estimate:issue.id}).toString();
        link.addEventListener('click',()=>dialog.close());row.append(link);
      }
      issueList.append(row);
    }
  }).catch(()=>{if(issuesPanel.isConnected)issueList.textContent='Не удалось загрузить результаты сверки. Откройте карточку сметы или повторите позже.';});
  dialog.querySelector('[data-connect]')?.addEventListener('click',()=>run(async()=>{await flush();const r=await driveApi('connect',{});location.assign(r.url);}));
  dialog.querySelector('[data-disconnect]')?.addEventListener('click',()=>run(async()=>{await driveApi('disconnect',{});await render();}));
  dialog.querySelector('[data-bind]')?.addEventListener('submit',ev=>{ev.preventDefault();const form=Object.fromEntries(new FormData(ev.target));run(async()=>{await flush();await driveApi('bind',form);await render();});});
  dialog.querySelectorAll('[data-unbind]').forEach(b=>b.onclick=()=>run(async()=>{const binding=s.bindings[+b.dataset.unbind];await driveApi('unbind',{project:binding.project,year:binding.year});await render();}));
 }
 run(render);
}
