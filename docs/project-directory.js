import {api,hosted,loadDocs} from './workspace-store.js?v=118';
import {DEFAULT_FOLDERS,documentFilename,projectCode} from './document-library.js?v=118';
import {projectDocumentYear} from './project-cards.js?v=118';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const normalize=value=>String(value??'').normalize('NFC').toLocaleLowerCase('ru').replaceAll('ё','е').trim();
const byName=(a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true});
const docRoute=params=>'#'+new URLSearchParams({view:'docs',...params});
const dateYear=value=>/^\d{4}$/.test(String(value))?String(value):'';
const personName=party=>party?.name||party?.fio||party?.shortName||'';
const chev='<span class="directory-chevron" aria-hidden="true"></span>';
const searchIcon='<span class="directory-search-icon" aria-hidden="true"></span>';

function indexDocuments({data,contractLinks=[]}, generatedFiles=[]){
  const trashed=new Set((data?.documentTrash||[]).filter(entry=>entry.kind==='folder').map(entry=>entry.entityId));
  const projects=(data?.folders??DEFAULT_FOLDERS).filter(project=>!trashed.has(project.id)).map(project=>({
    ...project,code:projectCode(project),count:0,years:new Set(Object.keys(project.profiles||{}).map(dateYear).filter(Boolean))
  }));
  const folders=new Map(projects.map(project=>[project.id,project]));
  const parties=new Map((data?.parties||[]).map(party=>[party.id,party]));
  const estimates=new Map((data?.estimates||[]).map(estimate=>[estimate.id,estimate]));
  const deals=new Map();
  const entries=[];
  const fileIds=new Set();
  const addFile=(id,name,url,detail,organization,year)=>{
    if(!name||!url||(id&&fileIds.has(id)))return;
    if(id)fileIds.add(id);
    entries.push({name,url,detail,type:'Файл',organization,year});
  };
  for(const estimate of estimates.values()){
    const project=folders.get(estimate.folderId),year=dateYear(estimate.year);
    if(!project)continue;
    if(year)project.years.add(year);
    addFile(estimate.driveFile,estimate.driveTitle,docRoute({folder:project.id,year,estimate:estimate.id}),project.name,project.organization,year);
  }
  for(const deal of data?.deals||[]){
    if(trashed.has(deal.folderId))continue;
    const project=folders.get(deal.folderId),year=dateYear(projectDocumentYear(deal));
    if(project){if(year)project.years.add(year);project.count++;}
    const party=parties.get(deal.executorId),counterparty=personName(party);
    const name=deal.number?`Договор № ${deal.number}`:'Договор без номера';
    const detail=[deal.subject,counterparty,project?.name,year].filter(Boolean).join(' · ');
    const url=docRoute({folder:project?.id||'unfiled',year,deal:deal.id});
    const entry={name,detail,url,type:'Договор',organization:project?.organization,year,
      match:[party?.shortName,party?.inn,personName(parties.get(deal.customerId))].filter(Boolean).join(' ')};
    entries.push(entry);
    deals.set(deal.id,{...entry,deal,party,project});
  }
  for(const link of contractLinks){
    const entry=deals.get(link.deal);
    if(!entry)continue;
    const deal={...entry.deal,date:typeof entry.deal.date==='string'?entry.deal.date:''};
    const name=documentFilename('contract',deal,entry.party,entry.project,data?.parties||[]);
    addFile(link.file,name,entry.url,[link.archiveName,entry.detail].filter(Boolean).join(' · '),entry.organization,entry.year);
  }
  for(const file of generatedFiles){
    const entry=deals.get(file.deal),project=folders.get(file.project),year=dateYear(file.year);
    const estimate=estimates.get(file.documentId);
    const url=entry?(file.kind==='payment'?`${entry.url}&${new URLSearchParams({step:'3',payment:file.documentId})}`:entry.url):
      (project&&estimate?docRoute({folder:project.id,year,estimate:estimate.id,docMode:file.kind==='register'?'register':'estimate'}):
      (file.kind==='payment'&&data?.paymentOrders?.some(record=>record.id===file.documentId)?docRoute({docsTab:'payments'}):''));
    addFile(file.file,file.name,url,entry?.detail||project?.name,project?.organization||entry?.organization,year||entry?.year);
  }
  for(const party of parties.values()){
    const name=personName(party);
    if(name)entries.push({name,type:'Контрагент',detail:party.shortName!==name?party.shortName:'',match:party.inn,url:docRoute({party:party.id})});
  }
  for(const project of projects){
    project.years=[...project.years].sort().reverse();
    project.type='Проект';
    project.match=[project.name,project.code,project.organization,...project.years].join(' ');
  }
  const sortedProjects=projects.sort(byName);
  const searchable=[...sortedProjects,...entries.sort(byName)];
  for(const entry of searchable)entry.searchText=normalize([entry.name,entry.detail,entry.match].join(' '));
  return {projects:sortedProjects,searchable,years:[...new Set(sortedProjects.flatMap(project=>project.years))].sort().reverse()};
}

const projectRoute=(project,year)=>docRoute(year?{folder:project.id,year}:{folder:project.id});
function projectRow(project,year){
  const currentYear=year||project.years[0];
  return `<li class="directory-project-row">
    <a class="directory-project-link" href="${esc(projectRoute(project,year))}" data-document-route>
      <span class="directory-folder" aria-hidden="true"></span><span><strong>${esc(project.name||'Проект без названия')}</strong>${project.code?`<small>${esc(project.code)}</small>`:''}</span>
    </a>
    <span class="directory-organization">${esc(project.organization||'—')}</span>
    <span class="directory-year">${currentYear?`<a href="${esc(projectRoute(project,currentYear))}" data-document-route aria-label="${esc(project.name||'Проект')}, ${currentYear} год">${currentYear}</a>`:'—'}</span>
    <span class="directory-count">${project.count}<span> дог.</span></span>
    ${chev}
  </li>`;
}

export function createProjectDirectory({openDocument,openAction}){
  let query='',organization='',year='',visibleLimit=40;
  return async function render(main,isCurrent){
    main.innerHTML=`<div class="main-scroll project-directory"><div class="directory-content">
      <header class="directory-heading"><h1 tabindex="-1">Проекты</h1><button type="button" class="directory-button directory-primary" data-directory-action="project"><span aria-hidden="true">+</span> Новый проект</button></header>
      <div class="directory-controls">
        <label class="directory-search"><span class="directory-label">Поиск по документам</span>${searchIcon}<input type="search" value="${esc(query)}" placeholder="Проект, договор, контрагент или файл" title="Поиск по карточкам и связанным файлам" spellcheck="false" autocomplete="off"></label>
        <label><span class="directory-label">Организация</span><select data-directory-organization><option value="">Все организации</option>${['МАНТ','ЦКД'].map(org=>`<option value="${org}" ${org===organization?'selected':''}>${org}</option>`).join('')}</select></label>
        <label><span class="directory-label">Год</span><select data-directory-year><option value="">Все годы</option></select></label>
      </div>
      <div class="directory-shortcuts" aria-label="Быстрые действия">
        <button type="button" class="directory-button" data-directory-action="deal">Новый договор</button>
        <a class="directory-button" href="${docRoute({docsTab:'payments'})}" data-document-route>Реестр ПП</a>
        ${hosted?'<button type="button" class="directory-button" data-directory-action="drive">Google Диск</button>':''}
      </div>
      <section class="directory-section" aria-labelledby="directory-section-heading">
        <div class="directory-section-head"><h2 id="directory-section-heading">Папки проектов</h2><p class="directory-status" role="status">Загрузка…</p></div>
        <div data-directory-results aria-busy="true"></div>
      </section>
    </div></div>`;
    const surface=main.firstElementChild,field=surface.querySelector('input'),sectionTitle=surface.querySelector('h2');
    const results=surface.querySelector('[data-directory-results]'),status=surface.querySelector('.directory-status');
    const orgInput=surface.querySelector('[data-directory-organization]'),yearInput=surface.querySelector('[data-directory-year]');
    let records,driveRequested=false,driveError=false;
    const current=()=>isCurrent()&&surface.isConnected;
    const resetLimit=()=>{visibleLimit=40;};
    function draw(){
      if(!records)return;
      const terms=normalize(query).split(/\s+/).filter(Boolean);
      const hasSearch=terms.length>0;
      sectionTitle.textContent=hasSearch?'Результаты поиска':'Папки проектов';
      const filtered=(hasSearch?records.searchable:records.projects).filter(entry=>{
        if(organization&&entry.organization!==organization)return false;
        if(year&&(entry.years?!entry.years.includes(year):entry.year!==year))return false;
        return terms.every(term=>entry.searchText.includes(term));
      });
      status.textContent=`${hasSearch?'Найдено':'Всего'}: ${filtered.length}`;
      const visible=filtered.slice(0,visibleLimit);
      if(!visible.length){
        results.innerHTML=`<p class="directory-empty">${hasSearch?'Совпадений нет. Измените запрос или фильтры.':(year||organization)?'Нет проектов с этими фильтрами.':'Пока нет проектов.'}</p>`;
      }else if(hasSearch){
        results.innerHTML=`<ul class="directory-results">${visible.map(entry=>`<li><a href="${esc(entry.url||projectRoute(entry,year))}" data-document-route><span class="directory-result-type">${esc(entry.type)}</span><span><strong>${esc(entry.name)}</strong>${entry.detail?`<small>${esc(entry.detail)}</small>`:''}</span>${chev}</a></li>`).join('')}</ul>`;
      }else{
        results.innerHTML=`<div class="directory-columns" aria-hidden="true"><span>Проект</span><span>Организация</span><span>Год</span><span>Договоры</span></div><ul class="directory-projects">${visible.map(project=>projectRow(project,year)).join('')}</ul>`;
      }
      if(filtered.length>visible.length)results.insertAdjacentHTML('beforeend','<div class="directory-more"><button type="button" class="directory-button" data-directory-more>Показать ещё</button></div>');
      if(hasSearch&&driveError)results.insertAdjacentHTML('beforeend','<p class="directory-empty">Имена файлов с Диска недоступны. <button type="button" class="directory-button" data-directory-retry-drive>Повторить</button></p>');
    }
    let snapshot;
    async function readDriveIndex(){
      if(!hosted||driveRequested||!snapshot||!normalize(query))return;
      driveRequested=true;
      try{
        const {generatedFiles}=await api('/api/google-drive/status');
        if(!current())return;
        records=indexDocuments(snapshot,generatedFiles);driveError=false;
      }catch{driveError=true;}
      if(current())draw();
    }
    async function load(){
      results.setAttribute('aria-busy','true');status.textContent='Загрузка…';results.replaceChildren();
      try{
        snapshot=hosted?await api('/api/docs'):{data:await loadDocs()};
        if(!current())return;
        records=indexDocuments(snapshot);
        yearInput.replaceChildren(new Option('Все годы',''),...records.years.map(value=>new Option(value,value)));
        if(!records.years.includes(year))year='';
        yearInput.value=year;
        draw();
        void readDriveIndex();
      }catch(error){
        if(!current())return;
        status.textContent='';results.innerHTML='<div class="directory-empty" role="alert"><p>Не удалось открыть список проектов.</p><button type="button" class="directory-button" data-directory-retry>Повторить</button></div>';
        results.querySelector('p').textContent=error.message||'Не удалось открыть список проектов.';
      }finally{if(current())results.setAttribute('aria-busy','false');}
    }
    field.addEventListener('input',()=>{query=field.value;resetLimit();draw();void readDriveIndex();});
    orgInput.addEventListener('change',()=>{organization=orgInput.value;resetLimit();draw();});
    yearInput.addEventListener('change',()=>{year=yearInput.value;resetLimit();draw();});
    surface.addEventListener('click',event=>{
      const link=event.target.closest('[data-document-route]');
      if(link&&!event.button&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){event.preventDefault();void openDocument(new URLSearchParams(link.hash.slice(1)));return;}
      const action=event.target.closest('[data-directory-action]');
      if(action){void openAction(action.dataset.directoryAction);return;}
      if(event.target.closest('[data-directory-more]')){
        const last=results.querySelectorAll('li').length;
        visibleLimit+=40;draw();results.querySelectorAll('li')[last]?.querySelector('a')?.focus();
      }
      if(event.target.closest('[data-directory-retry]'))void load();
      if(event.target.closest('[data-directory-retry-drive]')){driveRequested=false;void readDriveIndex();}
    });
    await load();
  };
}
