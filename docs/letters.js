import {addWindowHeader,keepFocusInWindow} from './window-controls.js?v=118';
import {api,apiUrl,auth,hosted} from './workspace-store.js?v=118';
import {signatureLayoutDialog} from './letter-signature-ui.js?v=118';
import {authGate} from './auth-ui.js?v=118';
import {recipientImportDialog} from './letter-recipient-ui.js?v=118';
import {nameLines,MAX_RECIPIENTS,checkNames} from './letter-recipients.js?v=118';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const root=document.querySelector('#app'),labels={draft:'Черновик',pending:'На согласовании',returned:'Нужны правки',approved:'Подписано'};
let templates=[],letters=[],me=null,current=null,dirty=false,previewTimer,previewGeneration=0,tab='letters',signature=null,working=false,reviewLetterId=null;
const admin=()=>me?.role==='admin';
const date=v=>v?new Date(v).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}):'';
function toast(text){document.querySelector('.toast')?.remove();const e=document.createElement('div');e.className='toast';e.setAttribute('role','status');e.textContent=text;document.body.append(e);setTimeout(()=>e.remove(),4000)}
function showError(e){const el=document.querySelector('[data-error]');if(el)el.textContent=e.message||String(e);else toast(e.message||String(e))}
async function busy(button,fn){if(working||button?.disabled)return;working=true;root.inert=true;if(button)button.disabled=true;try{await fn()}catch(e){showError(e)}finally{working=false;root.inert=false;if(button?.isConnected)button.disabled=false}}
function leave(){return !dirty||confirm('Есть несохраненные изменения. Покинуть письмо?')}
function shell(){root.innerHTML=`<header class="letter-header"><div><strong>Проектная</strong><small>${esc(me.name)} · ${admin()?'Администратор':'Участник'}</small></div><a class="button" href="index.html" data-home>← ${admin()?'К проектам':'К задачам'}</a></header><main class="letter-main">${current?`<nav class="letter-return" aria-label="Возврат"><button class="back" data-back>‹ ${tab==='library'?'К библиотеке макетов':tab==='pending'?'К письмам на согласовании':'К списку писем'}</button></nav>`:tab==='library'&&reviewLetterId?'<nav class="letter-return" aria-label="Возврат"><button class="back" data-back-review>‹ К согласованию</button></nav>':''}<div class="page-heading ${tab==='library'&&!current?'gallery-heading':''}"><div><h1>Благодарственные письма</h1><p class="muted">${tab==='library'&&!current?'Нажмите на изображение, чтобы рассмотреть макет крупнее.':'Письма, сертификаты и дипломы проектов.'}</p></div><button class="primary" data-new>Создать письмо</button></div><nav class="tabs" role="tablist"><button role="tab" data-tab="letters" aria-selected="${tab==='letters'}">${admin()?'Все письма':'Мои письма'}</button><button role="tab" data-tab="library" aria-selected="${tab==='library'}">Библиотека макетов</button>${admin()?`<button role="tab" data-tab="pending" aria-selected="${tab==='pending'}">На согласовании · ${letters.filter(l=>l.status==='pending').length}</button><button role="tab" data-tab="signature" aria-selected="${tab==='signature'}">Подпись</button>`:''}</nav><div data-content></div></main>`;
 root.querySelector('[data-home]').onclick=e=>{if(!leave())e.preventDefault()};root.querySelector('[data-new]').onclick=()=>{if(leave()){dirty=false;current=null;tab='library';render()}};
 root.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{if(leave()){dirty=false;current=null;tab=b.dataset.tab;render()}});
}
const content=()=>root.querySelector('[data-content]');
async function refresh(){[templates,letters,signature]=await Promise.all([api('/api/letter-templates'),api('/api/letters'),admin()?api('/api/letter-signature'):null]);}
function updateAddress(){
 const url=new URL(location.href);
 url.searchParams.delete('letter');
 url.searchParams.delete('tab');
 if(tab!=='letters')url.searchParams.set('tab',tab);
 if(current)url.searchParams.set('letter',current.id);
 history.replaceState(null,'',url);
}
function render(){observer?.disconnect();updateAddress();clearTimeout(previewTimer);previewGeneration++;shell();if(current)editor();else if(tab==='library')library();else if(tab==='signature')signaturePage();else list();}
function list(){
 const byId=new Map(templates.map(t=>[t.id,projectOf(t)]));
 let project='',q='',status='all';const draw=()=>{const ls=letters.filter(l=>(!project||byId.get(l.template_id)===project)&&(tab!=='pending'||l.status==='pending')&&(status==='all'||l.status===status)&&[l.title,...l.fields.recipients,l.author].join(' ').toLocaleLowerCase('ru').includes(q));content().querySelector('[data-list]').innerHTML=ls.length?`<div class="cards">${ls.map(l=>`<article class="letter-card"><span class="status ${l.status}">${labels[l.status]}</span><h2>${esc(l.title)}</h2><p>${esc(l.fields.recipients.slice(0,2).join(', ')||'Получатели еще не добавлены')}${l.fields.recipients.length>2?` и еще ${l.fields.recipients.length-2}`:''}</p><p class="author muted">${l.fields.recipients.length} листов · ${date(l.updated_at)}${admin()?'<br>Автор: '+esc(l.author):''}</p>${l.note?`<p class="note">${esc(l.note)}</p>`:''}<div class="actions"><button data-open="${esc(l.id)}">${l.status==='pending'&&admin()?'Проверить':'Открыть'}</button>${['draft','returned'].includes(l.status)?`<button class="danger" data-delete-letter="${esc(l.id)}">Удалить</button>`:''}</div></article>`).join('')}</div>`:q||project||status!=='all'?'<div class="empty"><h2>Писем по этим условиям нет</h2><button data-reset-filters>Сбросить фильтры</button></div>':tab==='pending'?'<div class="empty"><h2>Писем на согласовании нет</h2></div>':'<div class="empty"><h2>Писем пока нет</h2><p class="muted">Выберите макет в библиотеке, чтобы подготовить первое письмо.</p></div>';
 const reset=content().querySelector('[data-reset-filters]');
 if(reset)reset.onclick=()=>{const search=content().querySelector('[data-search]'),filter=content().querySelector('[data-status]');search.value=q='';content().querySelector('[data-project]').value=project='';status='all';if(filter)filter.value=status;draw();search.focus();};content().querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>busy(b,()=>openLetter(b.dataset.open)));content().querySelectorAll('[data-delete-letter]').forEach(b=>b.onclick=()=>deleteLetter(letters.find(l=>l.id===b.dataset.deleteLetter)));};
 content().innerHTML=`<div class="list-tools"><input class="filter-search" aria-label="Поиск писем" placeholder="Название или получатель" data-search><select class="list-project" aria-label="Проект" data-project>${projectOptions(templates)}</select>${tab!=='pending'?`<select style="max-width:220px" aria-label="Статус письма" data-status><option value="all">Все статусы</option>${Object.entries(labels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>`:''}<button data-refresh>Обновить</button></div><p data-error class="error" role="alert"></p><div data-list></div>`;
 content().querySelector('[data-project]').onchange=e=>{project=e.target.value;draw()};
 content().querySelector('[data-search]').oninput=e=>{q=e.target.value.toLocaleLowerCase('ru');draw()};content().querySelector('[data-status]')?.addEventListener('change',e=>{status=e.target.value;draw()});content().querySelector('[data-refresh]').onclick=e=>busy(e.target,async()=>{await refresh();render()});draw();
}

function deleteLetter(l){
 if(!l)return;
 const m=dialog(`<h2>Удалить черновик?</h2><p>«${esc(l.title)}» и список получателей будут удалены. Макет останется в библиотеке.</p><p class="error" role="alert"></p><div class="actions"><button data-close>Отмена</button><button class="danger" data-confirm-delete>Удалить черновик</button></div>`);
 m.querySelector('[data-confirm-delete]').onclick=async e=>{e.target.disabled=true;try{await api('/api/letters',{action:'delete',id:l.id,revision:l.revision});m.remove();if(current?.id===l.id){current=null;dirty=false;}await refresh();render();toast('Черновик удален');}catch(x){m.querySelector('.error').textContent=x.message;e.target.disabled=false;}};
}
async function openLetter(id){[current,signature]=await Promise.all([api('/api/letters?id='+encodeURIComponent(id)),admin()?api('/api/letter-signature'):null]);dirty=false;render();}
const diploma={id:'festival-diploma',name:'Диплом · День иностранного студента — 2026',project:'День иностранного студента — 2026',orientation:'portrait'};
let selectedProject='',templateSearch='',observer;
const previews=new Map();
const projectOf=t=>t?.project||'Без проекта';
const projectNames=items=>[...new Set(items.map(projectOf))].sort((a,b)=>a.localeCompare(b,'ru'));
function projectOptions(items,selected=''){
 return '<option value="">Все проекты</option>'+projectNames(items).map(p=>`<option value="${esc(p)}" ${p===selected?'selected':''}>${esc(p)}</option>`).join('');
}
function cardTitle(t){
 const [title,project]=t.name.split(/\s+·\s+/);
 if(project&&t.project&&project.startsWith(t.project.split(' — 20')[0])&&/^(Благодарственное письмо|Сертификат участника|Диплом)$/.test(title))return title;
 return t.id==='mant-v1'?'Благодарственное письмо':t.name;
}
function templateCard(t){
 const isDiploma=t===diploma;
 const year=t.name.match(/\b20\d\d\b/)?.[0];
 const project=projectOf(t);
 const caption=t.id==='mant-v1'?'МАНТ · '+project:year&&!project.includes(year)?project+' · '+year:project;
 return `<article class="letter-card template-card" data-card="${esc(t.id)}">
   <div class="template-art template-thumb">
     ${isDiploma?'<img src="letter-diploma.webp" loading="lazy" alt="">':`<span class="thumb-label">Загружаю макет…</span><iframe sandbox="allow-scripts" tabindex="-1" aria-hidden="true" title="${esc(t.name)}" data-template-thumb="${esc(t.id)}"></iframe>`}
     <button type="button" class="view-template" data-template-preview="${esc(t.id)}" aria-label="Увеличить макет. ${esc(t.name)}" title="Увеличить макет"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/></svg></button>
   </div>
   <div class="template-info">
     <h3>${esc(cardTitle(t))}</h3>
     <p class="template-project">${esc(caption)}</p>
     <p class="template-meta muted" data-signature-status="${esc(t.id)}">А4 · ${t.orientation==='landscape'?'альбомный':'книжный'} · ${isDiploma?'без согласования':t.signatureReady?'Общая подпись настроена':'Подпись не настроена'}</p>
     <div class="actions">${useAction(t)}</div>
     ${!isDiploma&&admin()?`<details class="template-settings" ${reviewLetterId?'open':''}><summary>Настройки подписи</summary><button data-template-signature="${esc(t.id)}">Настроить подпись</button><button data-template-signature-image="${esc(t.id)}">Заменить изображение подписи</button></details>`:''}
   </div>
 </article>`;
}
function useAction(t){
 return t===diploma?`<a class="button primary" href="${esc(apiUrl('/api/festival-diploma'))}">Открыть дипломы</a>`:`<button class="primary" data-use="${esc(t.id)}">Использовать макет</button>`;
}
async function createFromTemplate(t){
 current=await api('/api/letters',{action:'create',templateId:t.id});dirty=false;render();
}
async function loadThumbnail(frame){
 const id=frame.dataset.templateThumb;
 try{
  if(!previews.has(id)){
   const request=api('/api/letter-preview',{templateId:id,thumbnail:true}).then(r=>r.html);
   previews.set(id,request);
   if(previews.size>12)previews.delete(previews.keys().next().value);
  }
  const html=await previews.get(id);
  if(!frame.isConnected)return;
  frame.onload=()=>frame.previousElementSibling.hidden=true;
  frame.srcdoc=html;
 }catch{
  previews.delete(id);
  if(frame.isConnected)frame.previousElementSibling.textContent='Нажмите, чтобы открыть макет';
 }
}
async function showTemplate(t){
 const m=dialog(`<h2>${esc(t.name)}</h2>
  ${t===diploma?'<img class="diploma-example" src="letter-diploma.webp" alt="Образец диплома"><p>В редакторе доступны 24 исходных диплома. Можно добавить получателей и печать организации.</p>':'<iframe class="preview" title="Предпросмотр макета" sandbox="allow-scripts"></iframe>'}
  <p class="error" role="alert"></p><div class="actions">${useAction(t)}<button data-close>Закрыть</button></div>`);
 m.querySelector('.dialog').classList.add('template-dialog');
 if(t===diploma)return;
 m.querySelector('[data-use]').onclick=e=>busy(e.currentTarget,async()=>{
  try{await createFromTemplate(t);m.remove()}catch(err){m.querySelector('.error').textContent=err.message}
 });
 const frame=m.querySelector('iframe');
 if(t.orientation==='portrait')frame.classList.add('portrait');
 try{
  const x=await api('/api/letter-preview',{templateId:t.id,fields:{recipients:['Имя Фамилия'],body:t.defaults.body||'',orderNumber:'',orderDate:'',showOrder:true}});
  if(m.isConnected)frame.srcdoc=x.html;
 }catch(e){frame.hidden=true;m.querySelector('.error').textContent=e.message}
}
function library(){
 observer?.disconnect();
 const items=[...templates,diploma];
 if(!items.some(t=>projectOf(t)===selectedProject))selectedProject='';
 content().innerHTML=`<div class="gallery-controls library-tools">
   <label class="field"><span>Проект</span><select data-library-project>${projectOptions(items,selectedProject)}</select></label>
   <label class="field"><span>Поиск по макетам</span><input type="search" data-library-search value="${esc(templateSearch)}" placeholder="Например, ДИС или сертификат"></label>
   <span class="gallery-count muted" data-library-count role="status"></span>
   ${admin()?'<button data-upload>Загрузить HTML</button>':''}
  </div>
  <p data-error class="error" role="alert"></p>
  <div class="cards template-grid library-grid">${items.map(templateCard).join('')}</div>
  <div class="empty" hidden><h2>Макетов по этим условиям нет</h2><button data-library-reset>Сбросить фильтры</button></div>`;
 const grid=content().querySelector('.template-grid');
 const project=content().querySelector('[data-library-project]'),search=content().querySelector('[data-library-search]');
 if('IntersectionObserver' in window)observer=new IntersectionObserver((entries,io)=>{
  for(const entry of entries)if(entry.isIntersecting){
   io.unobserve(entry.target);loadThumbnail(entry.target);
  }
 },{rootMargin:'250px'});
 function filter(){
  const q=templateSearch.toLocaleLowerCase('ru').trim().split(/\s+/);
  let count=0;
  items.forEach((t,index)=>{
   const card=grid.children[index],p=projectOf(t);
   const aliases=p===diploma.project?'дис':p.startsWith('Дружба народов')?'днбт форум':'';
   const haystack=[t.name,p,aliases].join(' ').toLocaleLowerCase('ru');
   card.hidden=!!(selectedProject&&p!==selectedProject)||!q.every(word=>haystack.includes(word));
   if(card.hidden)return;
   count++;
   const frame=card.querySelector('[data-template-thumb]');
   if(frame&&!frame.dataset.requested){
    frame.dataset.requested='1';
    if(observer)observer.observe(frame);else loadThumbnail(frame);
   }
  });
  content().querySelector('.gallery-count').textContent=`Показано ${count} из ${items.length}`;
  content().querySelector('.empty').hidden=count!==0;
 }
 project.onchange=()=>{selectedProject=project.value;filter()};
 search.oninput=()=>{templateSearch=search.value;filter()};
 content().querySelector('[data-library-reset]').onclick=()=>{search.value=templateSearch=project.value=selectedProject='';filter();project.focus()};
 filter();
 grid.querySelectorAll('[data-template-preview]').forEach(b=>b.onclick=()=>showTemplate(items.find(t=>t.id===b.dataset.templatePreview)));
 grid.querySelectorAll('[data-use]').forEach(b=>b.onclick=()=>busy(b,()=>createFromTemplate(items.find(t=>t.id===b.dataset.use))));
 content().querySelector('[data-upload]')?.addEventListener('click',uploadDialog);
 root.querySelector('[data-back-review]')?.addEventListener('click',e=>busy(e.target,async()=>{const id=reviewLetterId;reviewLetterId=null;tab='pending';await openLetter(id)}));
 content().querySelectorAll('[data-template-signature]').forEach(b=>b.onclick=()=>busy(b,()=>configureTemplateSignature(templates.find(t=>t.id===b.dataset.templateSignature))));
 content().querySelectorAll('[data-template-signature-image]').forEach(b=>b.onclick=()=>busy(b,async()=>{
  const template=templates.find(t=>t.id===b.dataset.templateSignatureImage);
  signature=await api('/api/letter-signature?templateId='+encodeURIComponent(template.id));
 if(!signature?.image)signature={...template.defaults,...signature};
  signatureDialog(()=>configureTemplateSignature(template),template);
 }));
}
async function configureTemplateSignature(template){
 signature=await api('/api/letter-signature?templateId='+encodeURIComponent(template.id));
 if(!signature?.image)signature={...template.defaults,...signature};
 const arrange=()=>signatureLayoutDialog({dialog,api,template,onSave:async settings=>{
  await api('/api/letter-signature-layout',{templateId:template.id,...settings});
  await refresh();if(tab==='library'&&!current)library();toast('Подпись настроена для всех пользователей макета');
 }});
 if(!signature?.image){signatureDialog(arrange,template);return;}await arrange();
}
function approvalControls(template){
 const ready=!!template?.signatureReady;
 return ready?'<p class="muted">Подпись будет вставлена автоматически по настройкам макета.</p><button class="primary" data-approve disabled>Согласовать и подписать</button>':'<p class="note">Один раз настройте подпись на этом макете в библиотеке. Затем все письма можно согласовывать одним нажатием.</p><button data-open-library>Открыть библиотеку макетов</button>';
}
function dialog(html){
 const trigger=document.activeElement,back=document.createElement('div');
 back.className='dialog-backdrop';
 back.innerHTML=`<section class="dialog" role="dialog" aria-modal="true">${html}</section>`;
 const panel=back.firstElementChild,cancel=panel.querySelector('[data-close]');
 const close=()=>{back.remove();trigger?.focus();};
 panel.querySelectorAll('[data-close]').forEach(button=>button.onclick=close);
 const dismiss=()=>{if(cancel)cancel.click();else close();};
 const cross=addWindowHeader(panel,dismiss);
 document.body.append(back);
 back.addEventListener('keydown',e=>{
   if(e.key==='Escape'){e.preventDefault();dismiss();}
   else keepFocusInWindow(e,panel);
 });
 (panel.querySelector('input:not([disabled],[type=hidden])')||cross).focus();
 return back;
}
function uploadDialog(){const m=dialog(`<h2>Добавить макет</h2><form><label class="field"><span>Название</span><input name="name" required maxlength="200" placeholder="Например: Благодарность волонтерам МАНТ"></label><label class="field"><span>Проект</span><input name="project" maxlength="120" list="letter-project-names" placeholder="Выберите из списка или введите название"><datalist id="letter-project-names">${projectNames([...templates,diploma]).filter(p=>p!=='Без проекта').map(p=>`<option value="${esc(p)}"></option>`).join('')}</datalist></label><label class="field"><span>HTML-файл</span><input type="file" name="file" required accept=".html,.htm,text/html"><small>До 2 МБ. Изображения и шрифты должны быть встроены в файл.</small></label><label class="field"><span>Формат А4</span><select name="orientation"><option value="landscape">Альбомный</option><option value="portrait">Книжный</option></select></label><details class="template-help"><summary>Как подготовить HTML-макет</summary><p>Используйте поля <code>{{recipient}}</code> (получатель), <code>{{body}}</code> (текст), <code>{{order}}</code> (приказ), <code>{{signerName}}</code> (подписант), <code>{{signerRole}}</code> (должность), <code>{{signature}}</code> (место подписи). Обязательны получатель, подписант, должность и место подписи.</p><p>Вместо маркеров подходят элементы с <code>data-field="recipient"</code> и аналогичными именами. Ваш исходный бланк МАНТ распознается автоматически. Скрипты макета и внешние ресурсы не запускаются.</p></details><p class="error" role="alert"></p><div class="actions"><button type="button" data-close>Отмена</button><button class="primary" type="submit">Добавить в библиотеку</button></div></form>`);
 m.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('[type=submit]');b.disabled=true;try{const f=new FormData(e.target),file=f.get('file');if(file.size>2*1024*1024)throw Error('Размер HTML должен быть до 2 МБ.');if(!/\.html?$/i.test(file.name))throw Error('Выберите HTML-файл');await api('/api/letter-templates',{name:f.get('name'),project:f.get('project'),orientation:f.get('orientation'),html:await file.text()});selectedProject=templateSearch='';m.remove();await refresh();render();toast('Макет добавлен в библиотеку')}catch(x){m.querySelector('.error').textContent=x.message;b.disabled=false}};
}
function getFields(){const f=new FormData(content().querySelector('[data-letter-form]'));return {title:f.get('title'),fields:{recipients:nameLines(f.get('recipients')||''),body:f.get('body')||'',showOrder:f.has('showOrder'),orderNumber:f.get('orderNumber')||'',orderDate:f.get('orderDate')||''}};}
async function save(){if(!current)return;clearTimeout(previewTimer);previewGeneration++;const data=getFields();if(data.fields.recipients.length)checkNames(data.fields.recipients);current=await api('/api/letters',{action:'save',id:current.id,revision:current.revision,...data});dirty=false;return current;}
async function change(action,extra={}){current=await api('/api/letters',{action,id:current.id,revision:current.revision,...extra});const warning=current.mailWarning;dirty=false;current=await api('/api/letters?id='+encodeURIComponent(current.id));await refresh();render();return warning;}
function editor(){const l=current,t=templates.find(t=>t.id===l.template_id),editable=['draft','returned'].includes(l.status);content().innerHTML=`<div class="page-heading"><div><h2>${esc(l.title)}</h2><p class="muted">Макет: ${esc(t?.name||'')}</p></div><div class="actions"><span class="status ${l.status}">${labels[l.status]}</span>${l.status==='approved'?`<a class="button primary" href="${esc(apiUrl('/api/letter-render'))}?id=${encodeURIComponent(l.id)}&revision=${l.revision}&mode=print" target="_blank" rel="noopener" data-print>Печать / PDF</a>`:''}</div></div>${l.note?`<p class="note"><strong>Комментарий администратора:</strong> ${esc(l.note)}</p>`:''}<p data-error class="error" role="alert"></p><div class="editor ${l.status==='approved'?'is-approved':''}"><section class="panel"><form data-letter-form class="fields"><label class="field"><span>Название комплекта</span><input name="title" maxlength="200" value="${esc(l.title)}" ${editable?'':'disabled'}></label><label class="field"><span>Кому вручается</span><textarea name="recipients" rows="5" placeholder="Ивану Иванову\nАнне Петровой" ${editable?'':'disabled'}>${esc(l.fields.recipients.join('\n'))}</textarea><small>Формат «Имя Фамилия». Каждый получатель с новой строки. Составные имена и фамилии сохраняются. До ${MAX_RECIPIENTS} листов в комплекте.</small></label>${editable?'<div class="recipient-tools"><button type="button" data-import-recipients>Загрузить список</button><small data-recipient-count></small></div>':''}<label class="field"><span>За что благодарим</span><textarea name="body" rows="7" maxlength="2200" ${editable?'':'disabled'}>${esc(l.fields.body)}</textarea><small>Проверьте, что текст полностью помещается на листе.</small></label><label class="order-choice"><input type="checkbox" name="showOrder" ${(l.fields.showOrder??(!!l.fields.orderNumber||!!l.fields.orderDate||l.status==='approved'))?'checked':''} ${editable?'':'disabled'}>Указать приказ</label><div class="two-fields" data-order-fields><label class="field"><span>Номер приказа</span><input name="orderNumber" maxlength="80" value="${esc(l.fields.orderNumber)}" ${editable?'':'disabled'}></label><label class="field"><span>Дата приказа</span><input type="date" name="orderDate" value="${esc(l.fields.orderDate)}" ${editable?'':'disabled'}></label></div><p class="save-info" data-save-info>Все изменения сохранены</p><div class="editor-actions">${editable?'<button type="button" data-save>Сохранить черновик</button><button class="primary" type="submit" disabled>Отправить на согласование</button>':''}${editable?'<button type="button" class="danger" data-delete-draft>Удалить черновик</button>':''}${l.status==='pending'?'<button type="button" data-revise>Отозвать и исправить</button>':''}${l.status==='approved'?`<button type="button" data-revise>Внести правки</button>`:''}</div></form>${l.approval?`<p class="note">Подписант: ${esc(l.approval.signerName)}<br>${esc(l.approval.signerRole)}<br><small>Согласовал(а): ${esc(l.approval.approvedName)} · ${date(l.approval.approvedAt)}</small></p>`:''}${admin()&&l.status==='pending'?`<section class="review"><h3>Решение администратора</h3><p class="muted">Проверьте получателей, текст, приказ и макет. Общая подпись макета показана в предпросмотре. Подтвердите согласование для печати.</p>${approvalControls(t)}<label class="field" style="margin-top:16px"><span>Что исправить</span><textarea rows="3" maxlength="2000" data-review-note></textarea></label><button data-return>Вернуть на доработку</button></section>`:''}</section><section class="preview-panel"><h3>Как будет выглядеть письмо</h3><p class="preview-caption">Показан первый получатель. При печати каждый получатель будет на отдельном листе.</p><iframe class="preview" title="Предпросмотр благодарственного письма" sandbox="allow-scripts" data-preview></iframe><p class="preview-caption" data-preview-status>Загрузка макета…</p>${l.history?.length?`<details class="history"><summary>История согласования</summary><ol>${l.history.map(h=>`<li>${date(h.created_at)} · ${esc(h.actor)}: ${esc(({save:'сохранил(а)',submit:'отправил(а) на согласование',approve:'согласовал(а) и подписал(а)',return:'вернул(а) на доработку',revise:'вернул(а) в черновики'})[h.action]||h.action)}${h.note?' · '+esc(h.note):''}</li>`).join('')}</ol></details>`:''}</section></div>`;
 root.querySelector('[data-back]').onclick=()=>{if(leave()){dirty=false;current=null;render()}};
 const frame=content().querySelector('[data-preview]');frame.src=apiUrl('/api/letter-render')+'?id='+encodeURIComponent(l.id)+'&revision='+l.revision;frame.style.aspectRatio=t?.orientation==='portrait'?'0.707':'1.414';
 const form=content().querySelector('form');
 const updateOrder=()=>{form.querySelector('[data-order-fields]').hidden=!form.elements.showOrder.checked};
 updateOrder();form.elements.showOrder.addEventListener('input',updateOrder);
 if(editable&&['student-day-thank-you-v1','golosa-povolzhya-thank-you-v1'].includes(t?.id)&&!l.fields.body)form.elements.body.value=t.defaults.body||'';if(!Object.hasOwn(t?.defaults||{},'body'))form.querySelector('[name=body]').closest('label').hidden=true;const countRecipients=()=>{const el=form.querySelector('[data-recipient-count]');if(el)el.textContent='Писем в комплекте: '+nameLines(form.elements.recipients.value).length;};countRecipients();form.querySelector('[data-import-recipients]')?.addEventListener('click',()=>recipientImportDialog({dialog,existing:nameLines(form.elements.recipients.value),onApply:names=>{form.elements.recipients.value=names.join('\n');form.elements.recipients.dispatchEvent(new Event('input',{bubbles:true}));}}));form.oninput=e=>{if(!editable)return;countRecipients();dirty=true;content().querySelector('[data-save-info]').textContent='Есть несохраненные изменения';clearTimeout(previewTimer);const gen=++previewGeneration;form.querySelector('[type=submit]').disabled=true;previewTimer=setTimeout(async()=>{try{const x=await api('/api/letter-preview',{templateId:l.template_id,...getFields()});if(gen===previewGeneration&&frame.isConnected){frame.removeAttribute('src');frame.srcdoc=x.html;}}catch(e){if(gen===previewGeneration)content().querySelector('[data-preview-status]').textContent=e.message;}},e.target.name==='showOrder'?0:650);};
 content().querySelector('[data-save]')?.addEventListener('click',e=>busy(e.target,async()=>{await save();await refresh();render();toast('Черновик сохранен')}));
 form.onsubmit=e=>{e.preventDefault();busy(e.submitter,async()=>{await save();const failed=await change('submit');if(failed)showError(new Error('Документ на согласовании. Уведомления на сайте сохранены, но отправить почту всем администраторам не удалось.'));else toast('Документ отправлен на согласование')})};
 content().querySelector('[data-revise]')?.addEventListener('click',e=>{if(l.status!=='approved'||confirm('Подпись будет снята. После правок потребуется новое согласование.'))busy(e.target,()=>change('revise'))});
 content().querySelector('[data-return]')?.addEventListener('click',e=>busy(e.target,()=>change('return',{note:content().querySelector('[data-review-note]').value})));
 content().querySelector('[data-delete-draft]')?.addEventListener('click',()=>deleteLetter(l));
 content().querySelector('[data-open-library]')?.addEventListener('click',()=>{reviewLetterId=l.id;selectedProject=projectOf(t);templateSearch='';current=null;tab='library';render()});
 content().querySelector('[data-approve]')?.addEventListener('click',e=>busy(e.target,async()=>{
  const fresh=await api('/api/letter-signature?templateId='+encodeURIComponent(l.template_id));
  if(fresh?.version!==t?.signatureVersion){await refresh();render();toast('Настройки подписи изменились. Проверьте их перед согласованием.');return;}
  await change('approve',{signatureVersion:fresh?.version});toast('Комплект согласован и подписан');
 }));
}
function signatureForm(){return `<form class="signature-form"><label class="field"><span>Имя подписанта на письме</span><input name="signerName" required maxlength="120" value="${esc(signature?.signerName||'В. В. Шаталов')}"></label><label class="field"><span>Должность</span><input name="signerRole" required maxlength="160" value="${esc(signature?.signerRole||'Председатель Совета')}"></label><label class="field"><span>Изображение подписи</span><input type="file" name="file" accept="image/png,image/jpeg" ${signature?.image?'':'required'}><small>PNG с прозрачным фоном или JPEG. До 1 МБ. Загрузите подпись уполномоченного подписанта.</small></label>${signature?.image?`<img class="signature-image" src="${esc(signature.image)}" alt="Сохраненная подпись">`:''}<p class="error" role="alert"></p><div class="actions"><button class="primary" type="submit">Сохранить подпись</button><button type="button" data-close>Отмена</button></div></form>`;}
function bindSignature(parent,after,template=null){parent.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const f=new FormData(e.target),file=f.get('file');let image=signature?.image;if(file?.size){if(file.size>1024*1024)throw Error('Изображение должно быть до 1 МБ');image=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('Не удалось прочитать файл'));r.readAsDataURL(file)});}const saved=await api('/api/letter-signature',{image,signerName:f.get('signerName'),signerRole:f.get('signerRole'),...(template?{templateId:template.id,signatureVersion:signature.version}:{})});signature=await api('/api/letter-signature'+(template?'?templateId='+encodeURIComponent(template.id):''));await after();}catch(x){parent.querySelector('.error').textContent=x.message;b.disabled=false}};}
function signatureDialog(after,template=null){const m=dialog('<h2>Добавьте подпись для макетов</h2><p class="muted">Подпись, ее размер и положение сохраняются для всех пользователей этого макета. Документ проходит согласование перед печатью.</p>'+signatureForm());m.querySelector('[type=submit]').textContent='Сохранить и настроить положение';bindSignature(m,async()=>{await after();m.remove()},template)}
async function signaturePage(){content().innerHTML='<p class="muted">Загружаю настройки…</p>';try{signature=await api('/api/letter-signature');if(tab!=='signature'||current)return;content().innerHTML='<section class="panel"><h2>Подпись для писем</h2><p class="muted">Загрузите изображение, чтобы использовать его при настройке новых макетов. Общая подпись каждого макета настраивается в библиотеке кнопками «Настроить подпись» и «Заменить изображение подписи».</p>'+signatureForm()+'</section>';content().querySelector('[data-close]').onclick=()=>{tab='letters';render()};bindSignature(content(),async()=>{toast('Подпись сохранена');signaturePage()});}catch(e){content().innerHTML=`<p class="error">${esc(e.message)}</p>`;}}
addEventListener('message',e=>{const frame=content()?.querySelector('[data-preview]');if(e.source!==frame?.contentWindow||e.data?.type!=='letter-layout')return;const fits=e.data.fits===true;if(e.data.ready===false){content().querySelector('[data-preview-status]').textContent='Загружаю шрифты макета…';return;}content().querySelector('[data-preview-status]').textContent=e.data.collision?'Подпись пересекает текст. Проверьте макет и настройки подписи.':fits?(current?.status==='approved'?'Согласованная версия с подписью.':'Макет готов. Печать будет доступна после согласования.'):'Текст не помещается на лист. Сократите его или выберите другой макет.';content().querySelectorAll('[data-letter-form] [type=submit],[data-approve]').forEach(b=>b.disabled=!fits);});
addEventListener('beforeunload',e=>{if(dirty||working){e.preventDefault();e.returnValue=''}});
await authGate();
if(!hosted){root.innerHTML='<main class="letter-main"><h1>Благодарственные письма</h1><p>Для согласования и подписи откройте командный сайт.</p><a class="button primary" href="https://zadachimantckd.ru/letters.html">Открыть страницу писем</a></main>';}else{me=auth.me;try{await refresh();const params=new URLSearchParams(location.search);const requested=params.get('tab');if(requested==='library'||(admin()&&['pending','signature'].includes(requested)))tab=requested;const id=params.get('letter');if(id)await openLetter(id);else render();}catch(e){root.innerHTML=`<main class="letter-main"><h1>Не удалось открыть письма</h1><p class="error">${esc(e.message)}</p><a class="button" href="letters.html">Попробовать снова</a><a class="button" href="index.html">${admin()?'К проектам':'К задачам'}</a></main>`;}}
