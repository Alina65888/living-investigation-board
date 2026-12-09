import {api} from './workspace-store.js?v=106';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const countNames={projects:'проектов',tasks:'задач',events:'событий',deals:'договоров',parties:'контрагентов',estimates:'смет',paymentOrders:'ПП',templates:'шаблонов документов',templateAssets:'файлов шаблонов',letters:'писем',letter_templates:'макетов',letter_signatures:'подписей',letter_template_signatures:'подписей макетов',letter_events:'событий истории',google_drive_state:'привязок',users:'участников',files:'вложений',thread:'комментариев',problems:'вопросов',problem_requests:'запросов',problem_reads:'отметок прочтения',notifications:'уведомлений',festival_diploma_drafts:'черновиков'};
const date=value=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Moscow'}).format(new Date(value));
function downloadBackup(backup){
  const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow'}).format(new Date()).replaceAll('-','.');
  a.href=url;a.download=`${day} Резервная копия Проектная.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
export function openBackupManager(ctx={}){
  const dialog=document.createElement('dialog');dialog.className='backup-window';dialog.setAttribute('aria-labelledby','backup-title');
  dialog.innerHTML=`<form method="dialog" class="backup-heading"><h2 id="backup-title">Данные и резервная копия</h2><button class="window-close" aria-label="Закрыть">×</button></form>
    <div class="backup-body"><p>Полная копия включает проекты и задачи, договоры, ПП, сметы, карточки контрагентов, письма, шаблоны, подписи, вложения и привязки Google Диска.</p>
    <p class="muted">Файлы на самом Google Диске остаются на Диске. Пароли и ключи подключения в файл копии не входят. Новым участникам после переноса потребуется задать пароль.</p>
    <div class="backup-actions"><button class="btn primary" data-backup-export>Скачать полную копию</button><label class="btn file-btn">Проверить копию для восстановления<input type="file" accept="application/json,.json" data-backup-import></label></div>
    <p data-backup-state role="status" aria-live="polite"></p><p data-backup-error class="docs-warn" role="alert"></p>
    <section data-backup-preview hidden></section><section class="backup-snapshots"><h3>Копии на сервере</h3><p class="muted">Сохраняются перед первым изменением за день, удалением записей и восстановлением. Хранятся последние 20 копий.</p><div data-backup-snapshots>Загружаем список…</div></section></div>`;
  if(!document.getElementById('backup-style')){const style=document.createElement('style');style.id='backup-style';style.textContent='.backup-window{width:min(760px,calc(100vw - 24px));max-height:90dvh;padding:0;border:1px solid var(--line,#ddd);border-radius:16px;background:var(--paper,#fff);color:var(--ink,#222)}.backup-window::backdrop{background:#0005}.backup-heading{display:flex;align-items:center;justify-content:space-between;padding:18px 22px;border-bottom:1px solid #ddd;margin:0}.backup-heading h2{margin:0;font-size:21px}.backup-body{padding:10px 22px 22px;overflow:auto;max-height:calc(90dvh - 82px)}.backup-body p{line-height:1.55}.backup-actions{display:flex;flex-wrap:wrap;gap:10px;margin:18px 0}.backup-section{display:flex;gap:10px;align-items:flex-start;padding:12px 0;border-bottom:1px solid #eee}.backup-section input{margin-top:5px}.backup-section span{display:grid;gap:5px}.backup-section small,.backup-window .muted{color:var(--muted,#666);font-size:13px}.backup-section small{line-height:1.5}.backup-snapshots{border-top:1px solid #ddd;margin-top:24px;padding-top:10px}.backup-snapshot{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0}.backup-window [hidden]{display:none!important}.backup-window button:disabled,.backup-window input:disabled{opacity:.55}.backup-window [data-backup-preview]{border:1px solid #ddd;border-radius:12px;padding:16px}.backup-window .file-btn input{max-width:1px;opacity:0;position:absolute}.backup-window .file-btn:focus-within{outline:2px solid currentColor;outline-offset:3px}';document.head.append(style);}
  document.body.append(dialog);dialog.showModal();let busy=false,preview=null,backup=null;
  const state=dialog.querySelector('[data-backup-state]'),error=dialog.querySelector('[data-backup-error]'),area=dialog.querySelector('[data-backup-preview]');
  function setBusy(value,text=''){busy=value;state.textContent=text;dialog.querySelectorAll('button,input').forEach(el=>el.disabled=value);}
  async function run(fn,text){if(busy)return;setBusy(true,text);error.textContent='';try{await fn();}catch(e){error.textContent=e.message||'Не удалось выполнить действие.';}finally{setBusy(false);}}
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.querySelector('[data-backup-export]').onclick=()=>run(async()=>{await ctx.flush?.();downloadBackup(await api('/api/backup'));ctx.toast?.('Полная резервная копия скачана');},'Собираем данные и вложения…');
  async function inspect(value){
    preview=null;backup=null;area.hidden=true;area.innerHTML='';
    if(value&&Array.isArray(value.projects)&&Array.isArray(value.tasks)&&!value.format){
      area.hidden=false;area.innerHTML='<h3>Копия проектов и задач прежнего формата</h3><p>Этот файл содержит только рабочее пространство. Договоры, ПП, сметы, письма и привязки Диска сохранятся.</p><button class="btn" data-backup-legacy>Восстановить проекты и задачи</button>';
      area.querySelector('button').onclick=()=>run(async()=>{if(!ctx.importWorkspace)throw Error('Для старого формата используйте импорт проектов и задач.');if(!confirm('Заменить проекты и задачи данными из этой копии?'))return;await ctx.importWorkspace(value);dialog.close();},'Восстанавливаем проекты и задачи…');return;
    }
    const checked=await api('/api/backup/preview',{backup:value});backup=value;preview=checked;area.hidden=false;
    area.innerHTML=`<h3>Копия от ${esc(date(checked.createdAt))}</h3><p>Выберите разделы для восстановления. Данные выбранных разделов будут заменены содержимым копии. Перед записью сайт сохранит страховочную копию.</p>${checked.sections.map(section=>`<label class="backup-section"><input type="checkbox" value="${esc(section.id)}" data-backup-section><span><strong>${esc(section.label)}</strong><small>${Object.entries(section.counts).map(([name,n])=>esc(n+' '+(countNames[name]||'записей'))).join(' · ')}</small></span></label>`).join('')}<p class="muted">После восстановления документов синхронизация связанных договоров и смет приостановится до сверки и повторной привязки оригиналов. Содержимое Google Диска при восстановлении не меняется.</p><button class="btn primary" data-backup-restore>Восстановить выбранные разделы</button>`;
    area.querySelector('[data-backup-restore]').onclick=()=>run(async()=>{
      const sections=[...area.querySelectorAll('[data-backup-section]:checked')].map(el=>el.value);if(!sections.length)throw Error('Выберите хотя бы один раздел.');
      const labels=preview.sections.filter(s=>sections.includes(s.id)).map(s=>s.label).join('\n');
      if(!confirm('Восстановить выбранные разделы?\n\n'+labels+'\n\nТекущее содержимое этих разделов заменится.'))return;
      const result=await api('/api/backup/restore',{backup,sections,backupDigest:preview.backupDigest,currentFingerprint:preview.currentFingerprint,confirm:true});
      dialog.close();ctx.toast?.('Выбранные разделы восстановлены');if(ctx.onRestored)await ctx.onRestored(result);else location.reload();
    },'Создаем страховочную копию и восстанавливаем данные…');
  }
  dialog.querySelector('[data-backup-import]').onchange=event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;run(async()=>{if(file.size>100*1024*1024)throw Error('Копия больше 100 МБ.');let value;try{value=JSON.parse(await file.text());}catch{throw Error('Не удалось прочитать файл JSON.');}await ctx.flush?.();await inspect(value);},'Проверяем состав и целостность копии…');};
  const archived=ctx.getState?.()?.projects?.filter(project=>project.archived)||[];
  if(archived.length&&ctx.restoreProject){
    const archive=document.createElement('section');archive.className='backup-snapshots';
    archive.innerHTML=`<h3>Архив проектов</h3>${archived.map(project=>`<div class="backup-snapshot"><span>${esc(project.name)}</span><button class="btn" data-restore-project="${esc(project.id)}">Восстановить</button></div>`).join('')}`;
    archive.querySelectorAll('[data-restore-project]').forEach(button=>button.onclick=()=>run(async()=>{await ctx.flush?.();await ctx.restoreProject(button.dataset.restoreProject);dialog.close();ctx.toast?.('Проект восстановлен');},'Возвращаем проект из архива…'));
    dialog.querySelector('.backup-body').append(archive);
  }
  const snapshots=dialog.querySelector('[data-backup-snapshots]');
  api('/api/backup/snapshots').then(result=>{
    if(!dialog.isConnected)return;if(result.lastError?.message)error.textContent='Последняя автоматическая копия не создана: '+result.lastError.message;snapshots.innerHTML=result.snapshots.length?result.snapshots.map(s=>`<div class="backup-snapshot"><span>${esc(date(s.createdAt))} · ${esc(Math.max(1,Math.round(s.bytes/1024)))} КБ</span><button class="btn" data-snapshot="${esc(s.id)}">Проверить</button></div>`).join(''):'Сервер создаст первую копию перед следующим сохранением.';
    snapshots.querySelectorAll('[data-snapshot]').forEach(button=>button.onclick=()=>run(async()=>{await ctx.flush?.();await inspect(await api('/api/backup/snapshot?id='+encodeURIComponent(button.dataset.snapshot)));},'Проверяем серверную копию…'));
  }).catch(e=>{if(dialog.isConnected)snapshots.textContent=e.message;});
  return dialog;
}
