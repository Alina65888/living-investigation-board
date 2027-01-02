import {driveApi} from './google-drive.js?v=120';
import {currentDocsRevision,projectDriveBinding,contractLink} from './workspace-store.js?v=120';
import {projectDocumentYear} from './project-cards.js?v=120';
import {shortCounterpartyName} from './document-library.js?v=120';

function el(parent,tag,text='',className=''){
  const e=document.createElement(tag);e.textContent=text;e.className=className;parent.append(e);return e;
}
function btn(parent,text,action,style=''){
  const b=el(parent,'button',text,'btn '+style);b.type='button';b.onclick=action;return b;
}
function link(parent,folder){
  const a=el(parent,'a',folder.name+' ↗');a.href='https://drive.google.com/drive/folders/'+encodeURIComponent(folder.id);
  a.target='_blank';a.rel='noopener';return a;
}
function panel(title){
  const d=el(document.body,'dialog','','drive-manager document-links');
  d.setAttribute('aria-label',title);
  const head=el(d,'header','','window-heading');el(head,'h2',title);
  btn(head,'×',()=>d.close(),'window-close').setAttribute('aria-label','Закрыть окно');
  d.onclose=()=>d.remove();d.showModal();return d;
}
function select(parent,label,options,first){
  const field=el(parent,'label','','field');el(field,'span',label);
  const s=el(field,'select');s.add(new Option(first,''));
  for(const item of options)s.add(new Option(item.name,item.id));
  return s;
}
function withStatus(panel,err,action){
  if(panel.inert)return;
  panel.inert=true;err.textContent='';
  panel.oncancel=e=>e.preventDefault();
  return Promise.resolve().then(action).catch(e=>{err.textContent=e.message;})
    .finally(()=>{panel.inert=false;panel.oncancel=null;});
}
function displayName(folder,year){
  const binding=projectDriveBinding(folder,year);
  if(!binding)return null;
  return {project:folder,year:String(year),yearFolder:binding.folder};
}

// The project picker only browses existing folders inside the organization's root.
// It fills the same URL field as pasting a reference and never creates a year.
export function mountProjectDirectory(field,project,year){
  if(!field)return;
  const input=field.querySelector('[name=driveFolder]');
  const line=el(field,'div','','docs-buttons');
  const live=el(line,'small');
  const query=displayName(project,year);
  if(query){
    live.textContent='Проверяю папку…';
    driveApi('directory',query).then(x=>{
      if(!field.isConnected||input.value!==input.defaultValue||!x.project)return;
      live.replaceChildren();link(live,x.project);
      const saved=projectDriveBinding(project,year);if(saved?.folder===x.project.id)saved.name=x.project.name;
    }).catch(e=>{if(input.value===input.defaultValue)live.textContent=e.message;});
  }
  input.addEventListener('input',()=>live.replaceChildren());
  btn(line,'Выбрать существующую папку',()=>{
    const modal=panel('Папка проекта за '+year+' год'),stack=[];
    const crumb=el(modal,'p'),body=el(modal,'div'),error=el(modal,'p','','docs-warn');
    function show(parent){
      return withStatus(modal,error,async()=>{
        const response=await driveApi('browse-folders',{parent});
        crumb.textContent=[...stack.map(x=>x.name),response.name].join(' → ');body.replaceChildren();
        const s=select(body,'Вложенные папки',response.choices,'Выберите папку');
        const controls=el(body,'div','','docs-buttons');
        if(stack.length)btn(controls,'Назад',()=>show(stack.pop().id));
        const open=btn(controls,'Открыть',()=>{stack.push(response);show(s.value);});
        const use=btn(controls,'Подставить ссылку',()=>{
          input.value='https://drive.google.com/drive/folders/'+s.value;
          field.querySelector('[data-drive-root]').checked=false;
          input.dispatchEvent(new Event('input',{bubbles:true}));
          live.textContent=s.selectedOptions[0].textContent+' · сохраните карточку для привязки';
          modal.close();
        },'primary');
        s.onchange=()=>{open.disabled=!s.value;use.disabled=!response.choices.find(x=>x.id===s.value)?.writable;};s.onchange();
      });
    }
    show();
  });
}

function context(deal){
  const request=displayName(deal.folderId,projectDocumentYear(deal));
  if(!request)throw Error('Выберите папку проекта за этот год.');
  return {...request,deal:deal.id,revision:currentDocsRevision()};
}
function showFolder(place,deal,party,folder){
  place.replaceChildren();
  if(!folder){place.textContent='Привязки по ID пока нет. Выберите существующую папку перед выгрузкой.';return;}
  place.append(projectDocumentYear(deal)+' → '+(party.kind==='npd'?'СЗН → ':''));
  link(place,folder);
  const bound=contractLink(deal.id);if(bound?.party===deal.executorId)bound.archiveName=folder.name;
}
function pickFolder(deal,party,onChoice){
  const modal=panel('Папка контрагента');
  el(modal,'p',shortCounterpartyName(party)+' · '+projectDocumentYear(deal)+(party.kind==='npd'?' → СЗН':''));
  const area=el(modal,'div'),error=el(modal,'p','','docs-warn');error.setAttribute('role','alert');
  withStatus(modal,error,async()=>{
    const query=context(deal),data=await driveApi('directory',{...query,action:'list'});
    if(!data.choices?.length)throw Error('В этом разделе нет доступных папок.');
    const selected=select(area,'Папка на Диске',data.choices,'Выберите папку по имени и ссылке');
    const dest=el(area,'p');
    el(area,'small','Сохранится только связь на сайте. Договор и файлы останутся на своих местах.');
    const apply=btn(area,'Привязать папку',()=>withStatus(modal,error,async()=>{
      const picked=data.choices.find(f=>f.id===selected.value);
      const result=await driveApi('directory',{...query,action:'select',folder:picked.id,name:picked.name,previous:data.previous});
      if(result.folder?.id!==picked.id)throw Error('Привязка не подтверждена. Обновите страницу.');
      onChoice(result.folder);modal.close();
    }),'primary');
    selected.onchange=()=>{
      const folder=data.choices.find(f=>f.id===selected.value);
      dest.replaceChildren();apply.disabled=!folder?.writable;
      if(folder)link(dest,folder);
    };
    selected.value=data.current||'';selected.onchange();
  });
}
export function mountDealDirectory(archive,deal,party){
  const path=archive.querySelector('p'),input=archive.querySelector('input');
  const cmds=el(archive,'div','','docs-buttons'),status=el(archive,'small');
  let generation=0;
  async function check(){
    const token=++generation;status.textContent='Проверяю папку по ID…';
    try{
      const result=await driveApi('directory',context(deal));
      if(token!==generation||!archive.isConnected||!result.project)return;
      if(result.folder)showFolder(path,deal,party,result.folder);
      status.textContent=result.folder?'Связь проверена по ID папки.':'Показан предполагаемый путь. Постоянная папка пока не выбрана.';
    }catch(e){if(generation===token)status.textContent='Путь не подтвержден. '+e.message;}
  }
  archive.addEventListener('toggle',()=>{if(archive.open)check();});
  input.addEventListener('input',()=>{generation++;status.textContent='После изменения имени проверьте привязку.';});
  btn(cmds,'Выбрать существующую папку',()=>{generation++;pickFolder(deal,party,f=>{
    showFolder(path,deal,party,f);status.textContent='Связь сохранена на сайте.';
  });});
  btn(cmds,'Проверить папку',check);
}

// Explicit admin review. No background reconciliation, Drive export, or
// automatic selection of an obsolete project based on name similarity.
export function openProjectLinks({folder,year,projects,data,ready,reload}){
  const dialog=panel('Связи проекта');
  el(dialog,'h3',folder.name+' · '+year);
  const board=select(dialog,'Проект задач',projects,'Выберите проект задач');
  board.value=folder.workspaceProjectId||'';
  const options=data.folders.filter(f=>f.organization===folder.organization&&f.id!==folder.id)
    .map(f=>({...f,name:f.name+(f.code?' · '+f.code:'')}));
  const dup=select(dialog,'Устаревшая карточка за все годы (необязательно)',options,'Не перемещать документы в корзину');
  el(dialog,'small','Рабочая карточка сохранится. Изменения затронут только связи и корзину сайта.');
  const buttons=el(dialog,'div','','docs-buttons');
  const err=el(dialog,'p','','docs-warn');err.setAttribute('role','alert');
  const summary=el(dialog,'div'),paths=el(dialog,'div');
  const invalidate=()=>{summary.replaceChildren();err.textContent='';};
  board.onchange=dup.onchange=invalidate;
  const check=()=>{if(!ready())throw Error('Дождитесь сохранения изменений и откройте окно снова.');};
  btn(buttons,'Проверить связи',()=>withStatus(dialog,err,async()=>{
    invalidate();check();
    if(!board.value)throw Error('Выберите проект задач.');
    const query={project:folder.id,year,board:board.value,duplicate:dup.value,revision:currentDocsRevision()};
    const result=await driveApi('project-links',query),s=result.summary;
    el(summary,'h3','Рабочая карточка');
    el(summary,'p',s.name+' · '+s.year+' → '+s.board);
    el(summary,'p','Договоров – '+s.deals+'. ПП – '+s.payments+' на '+s.amount.toLocaleString('ru-RU')+' ₽.'+(s.orders.length?' Номера ПП – '+s.orders.join(', ')+'.':''));
    if(s.drive)link(summary,{name:'Папка проекта на Диске',id:s.drive});
    let guard;
    if(query.duplicate){
      el(summary,'h3','В корзину сайта');
      el(summary,'p','«'+s.duplicate+'» · договоров – '+s.oldDeals+', смет – '+s.oldEstimates+', ПП – 0. Годы – '+s.oldYears.join(', ')+'.');
      el(summary,'p','Номера договоров – '+s.oldNumbers.join(', ')+'.');
      const field=el(summary,'label','','field');
      el(field,'span','Для подтверждения введите название «'+s.duplicate+'»');
      guard=el(field,'input');guard.autocomplete='off';
    }
    const save=btn(summary,query.duplicate?'Связать проект и переместить дубликат в корзину':'Связать проект и договоры',()=>withStatus(dialog,err,async()=>{
      check();
      if(guard&&guard.value!==s.duplicate)throw Error('Проверьте название дубликата.');
      const saved=await driveApi('project-links',{...query,apply:true,token:result.token,confirmName:guard?.value||''});
      if(!saved.saved)throw Error('Проверьте сохранение на сайте.');
      save.remove();
      await reload();dialog.close();
    }),'primary');
    if(guard){save.disabled=true;guard.oninput=()=>{save.disabled=guard.value!==s.duplicate;};}
  }),'primary');
  if(folder.organization==='МАНТ')btn(buttons,'Сверить папки договоров',async event=>{
    const run=event.currentTarget;run.disabled=true;paths.replaceChildren();
    try{
      for(const deal of data.deals.filter(d=>d.folderId===folder.id&&String(projectDocumentYear(d))===year)){
        if(!dialog.isConnected)break;
        const party=data.parties.find(p=>p.id===deal.executorId);if(!party)continue;
        const row=el(paths,'div','','directory-row');el(row,'strong','№ '+(deal.number||'б/н')+' · '+shortCounterpartyName(party));
        const path=el(row,'div','Проверяю…');const draw=f=>showFolder(path,deal,party,f);
        try{draw((await driveApi('directory',context(deal))).folder);}
        catch(e){path.textContent=e.message;}
        btn(row,'Выбрать существующую папку',()=>pickFolder(deal,party,draw),'mini');
      }
    }finally{run.disabled=false;}
  });
}
