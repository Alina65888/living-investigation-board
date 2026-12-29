import * as G from './docgen.js?v=117';
import {paymentIssues} from './payment-orders.js?v=117';
import {paymentRecordView,paymentRecordParties} from './payment-records.js?v=117';
import {safeFilename,shortCounterpartyName} from './document-library.js?v=117';
import {documentSyncStatus,contractSyncMessage,contractCount} from './document-sync.js?v=117';
export {documentSyncStatus,contractSyncMessage};

// Document tools operate on an explicit snapshot. The caller owns persistence,
// revision checks and opening the existing editors; nothing here writes to Drive.
const collections={deal:'deals',estimate:'estimates',party:'parties',payment:'paymentOrders',folder:'folders'};
const kindNames={deal:'Договор',estimate:'Смета',party:'Контрагент',payment:'ПП',folder:'Проект'};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=value=>structuredClone(value);
const text=value=>String(value??'').trim();
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const normalize=value=>text(value).normalize('NFC').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/∕/g,'/').replace(/\s+/gu,' ');
const equal=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const actorName=actor=>typeof actor==='object'&&actor?text(actor.name||actor.email):text(actor);
const timeLabel=value=>{const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}):text(value);};
const find=(data,kind,id)=>(data[collections[kind]]||[]).find(entry=>entry.id===id);
const folderFor=(data,entry)=>data.folders?.find(folder=>folder.id===entry.folderId);
const yearFor=entry=>text(entry.year||(entry.projectBinding?.folderId===entry.folderId&&entry.projectBinding?.year)||entry.date?.slice(0,4));
const partyLabel=party=>party?text(G.partyTitle(party))||'Без названия':'Не выбран';
const projectLabel=(data,entry)=>folderFor(data,entry)?.name||entry.projectInfo?.name||'Без проекта';

function paymentContext(data,record){
  const deal=paymentRecordView(data,record)||{},parties=paymentRecordParties(data,record);
  return {deal,...parties,project:deal.projectInfo||{}};
}

export function documentEntityLabel(data,kind,entry){
  if(kind==='folder')return entry.name||'Проект без названия';
  if(kind==='party')return partyLabel(entry);
  if(kind==='payment'){
    const {executor}=paymentContext(data,entry);
    return ['ПП'+(entry.paymentNumber?' № '+entry.paymentNumber:' без номера'),executor?shortCounterpartyName(executor):''].filter(Boolean).join(' · ');
  }
  if(kind==='estimate')return ['Смета',projectLabel(data,entry),entry.year].filter(Boolean).join(' · ');
  const executor=data.parties?.find(party=>party.id===entry.executorId);
  return ['Договор'+(entry.number?' № '+entry.number:' без номера'),executor?shortCounterpartyName(executor):''].filter(Boolean).join(' · ');
}

export function documentReadiness(deal,data){
  const customer=data.parties?.find(party=>party.id===deal.customerId);
  const executor=data.parties?.find(party=>party.id===deal.executorId);
  const issue=G.contractIssue(deal,customer,executor);
  const issues=[...new Set([issue,...G.checkDeal(deal,customer,executor).filter(message=>!/черновик|НДФЛ/.test(message))].filter(Boolean))];
  const missing=!customer||!executor||!text(deal.number)||!deal.date||!text(deal.subject)||!deal.items?.length||deal.items.some(item=>!text(item.name)||!(Number(item.qty)>0)||!(Number(item.price)>0));
  return {state:missing||issue?'incomplete':issues.length?'review':'ready',label:missing||issue?'Нужно заполнить':issues.length?'Нужно проверить':'Готов к скачиванию',issues};
}

export function paymentReadiness(record,data){
  const {deal,customer,executor,project}=paymentContext(data,record);
  const issues=paymentIssues(deal,customer,executor,project);
  return {state:issues.length?'incomplete':'ready',label:issues.length?'Нужно заполнить':'Готово к скачиванию',issues};
}

function searchRecord(data,kind,entry){
  let context=entry,parties=[],extra=[],status=null;
  if(kind==='payment'){
    const payment=paymentContext(data,entry);context=payment.deal;parties=[payment.customer,payment.executor];
    extra=[entry.paymentNumber,entry.paymentDate,entry.paymentPurpose,context.number,context.date,payment.project.name,payment.project.code];
    status=paymentReadiness(entry,data);
  }else if(kind==='deal'){
    parties=[data.parties?.find(p=>p.id===entry.customerId),data.parties?.find(p=>p.id===entry.executorId)];
    extra=[entry.number,entry.date,entry.invoiceNumber,entry.invoiceDate,entry.updNumber,entry.subject,entry.period,...(entry.items||[]).flatMap(item=>[item.name,item.description])];
    status=documentReadiness(entry,data);
  }else if(kind==='estimate'){
    parties=[data.parties?.find(p=>p.id===entry.customerId)];
    extra=[entry.title,entry.subtitle,entry.heading,entry.sourceTitle,entry.driveTitle,entry.officialName,...(entry.items||[]).flatMap(item=>[item.name,item.description])];
  }else if(kind==='party')parties=[entry];
  else extra=[entry.code,entry.organization,...Object.keys(entry.profiles||{}),...Object.values(entry.profiles||{}).flatMap(profile=>[profile.officialName,profile.contractName])];
  const folder=kind==='payment'?context.projectInfo:folderFor(data,context),year=kind==='payment'?text(entry.paymentDate?.slice(0,4))||yearFor(context):yearFor(context);
  const title=documentEntityLabel(data,kind,entry);
  const subtitle=kind==='party'?[entry.kind==='org'?'Организация':G.PARTY_KINDS[entry.kind],entry.inn?'ИНН '+entry.inn:''].filter(Boolean).join(' · '):kind==='folder'?[entry.organization,entry.code].filter(Boolean).join(' · '):[folder?.name||context.projectInfo?.name,year,kind==='payment'&&context.number?'Договор № '+context.number:entry.date].filter(Boolean).join(' · ');
  const searchText=normalize([title,subtitle,kindNames[kind],folder?.name,folder?.code,folder?.organization,year,...extra,...parties.filter(Boolean).flatMap(p=>[p.name,p.shortName,p.fio,p.inn,shortCounterpartyName(p)])].filter(Boolean).join(' '));
  return {kind,id:entry.id,dealId:kind==='payment'?entry.dealId:undefined,folderId:context.folderId,year,title,subtitle,status,searchText};
}

export function buildDocumentSearch(data,query='',{kind='',limit=100}={}){
  const tokens=normalize(query).split(' ').filter(Boolean);
  const rows=[];
  for(const [entryKind,collection] of Object.entries(collections)){
    if(kind&&kind!==entryKind)continue;
    for(const entry of data[collection]||[]){
      const record=searchRecord(data,entryKind,entry);
      if(tokens.every(token=>record.searchText.includes(token)))rows.push(record);
    }
  }
  if(tokens.length)rows.sort((a,b)=>Number(normalize(b.title).includes(normalize(query)))-Number(normalize(a.title).includes(normalize(query)))||a.title.localeCompare(b.title,'ru'));
  return {total:rows.length,results:rows.slice(0,Math.max(1,Math.min(500,limit)))};
}

const fieldLabels={number:'Номер',date:'Дата',type:'Вид договора',subject:'Предмет договора',customerId:'Заказчик',executorId:'Исполнитель',folderId:'Проект',deadline:'Срок исполнения',period:'Период',paid:'Отметка об оплате',payDays:'Срок оплаты',invoiceNumber:'Номер счета',invoiceDate:'Дата счета',actDate:'Дата акта',updNumber:'Номер УПД',updDate:'Дата УПД',archiveFolderName:'Папка на Google Диске',items:'Позиции',paymentNumber:'Номер ПП',paymentDate:'Дата ПП',paymentAmount:'Сумма ПП',paymentBasis:'Основание ПП',paymentPurpose:'Назначение ПП',paymentIncomeCode:'Код дохода',paymentUin:'УИН',source:'Реквизиты ПП',name:'Название',shortName:'Краткое название',fio:'ФИО',kind:'Статус',own:'Наша организация',inn:'ИНН',kpp:'КПП',ogrn:'ОГРН / ОГРНИП',address:'Адрес',bank:'Банк',bik:'БИК',account:'Счет',corr:'Корреспондентский счет',passport:'Паспортные данные',snils:'СНИЛС',signer:'Подписант',signerPosition:'Должность',vat:'НДС',vatRate:'Ставка НДС',year:'Год',format:'Форма сметы',heading:'Заголовок',subtitle:'Подзаголовок',registryTitle:'Название реестра',officialName:'Официальное название',externalCustomer:'Внешний заказчик',code:'Код проекта',organization:'Организация',profiles:'Карточки по годам',agreementNumber:'Номер соглашения',agreementDate:'Дата соглашения'};
const observed={deal:['number','date','type','subject','customerId','executorId','folderId','deadline','period','paid','payDays','invoiceNumber','invoiceDate','actDate','updNumber','updDate','archiveFolderName','items'],payment:['paymentNumber','paymentDate','paymentAmount','paymentBasis','paymentPurpose','paymentIncomeCode','paymentUin','source'],party:['name','shortName','fio','kind','own','inn','kpp','ogrn','address','bank','bik','account','corr','passport','snils','signer','signerPosition','vat','vatRate'],estimate:['year','folderId','customerId','format','heading','subtitle','registryTitle','officialName','externalCustomer','agreementNumber','agreementDate','items'],folder:['name','code','organization','profiles']};
const trimHistory=value=>String(value??'').slice(0,1600);
function historyValue(data,key,value){
  if(value===undefined||value===null||value==='')return 'Не указано';
  if(['customerId','executorId'].includes(key))return partyLabel(data.parties?.find(p=>p.id===value));
  if(key==='folderId')return data.folders?.find(f=>f.id===value)?.name||String(value);
  if(['passport','snils','account','corr'].includes(key))return 'Заполнено'+(['account','corr'].includes(key)?' · …'+String(value).replace(/\s/g,'').slice(-4):'');
  if(key==='source')return 'Снимок договора и реквизитов сторон';
  if(key==='items')return (value||[]).length+' поз. · '+(value||[]).map(item=>[text(item.name)||'Без названия',item.qty!==undefined?'× '+item.qty:'',item.price!==undefined?'по '+item.price+' ₽':''].filter(Boolean).join(' ')).join('; ');
  if(key==='profiles')return Object.entries(value||{}).map(([year,profile])=>year+': '+Object.entries(profile).filter(([field])=>!['updatedAt','createdAt'].includes(field)).map(([field,v])=>(fieldLabels[field]||field)+' – '+(typeof v==='object'?'изменено':v)).join(', ')).join('; ');
  if(typeof value==='boolean')return value?'Да':'Нет';
  return typeof value==='object'?'Изменено':String(value);
}

export function documentChanges(before,after,{actor='',at=new Date().toISOString()}={}){
  if(!before)return [];
  const events=[];
  for(const [kind,collection] of Object.entries(collections)){
    const oldMap=new Map((before[collection]||[]).map(entry=>[entry.id,entry]));
    const newMap=new Map((after[collection]||[]).map(entry=>[entry.id,entry]));
    for(const id of new Set([...oldMap.keys(),...newMap.keys()])){
      const previous=oldMap.get(id),next=newMap.get(id);
      let action=!previous?'created':!next?'deleted':'updated';
      const inTrash=data=>(data.documentTrash||[]).some(item=>item.kind===kind&&item.entityId===id||kind==='payment'&&item.kind==='deal'&&item.related?.paymentOrders?.some(record=>record.id===id));
      if(!previous&&inTrash(before))action='restored';
      if(!next&&inTrash(after))action='trashed';
      const fields=previous&&next?observed[kind].filter(field=>!equal(previous[field],next[field])).map(field=>({field,label:fieldLabels[field]||field,before:trimHistory(historyValue(before,field,previous[field])),after:trimHistory(historyValue(after,field,next[field]))})):[];
      if(action==='updated'&&!fields.length)continue;
      const entry=next||previous,source=next?after:before;
      events.push({id:uid(),at,actor:actorName(actor),action,kind,entityId:id,label:documentEntityLabel(source,kind,entry),folderId:entry.folderId||entry.source?.deal?.folderId||'',year:kind==='payment'?entry.paymentDate?.slice(0,4)||'':yearFor(entry),fields});
    }
  }
  return events;
}

export function appendDocumentHistory(data,events,{maxEntries=500,maxBytes=500000}={}){
  const all=[...(data.documentHistory||[]),...events],ids=new Set();
  const unique=all.filter(event=>{if(ids.has(event.id))return false;ids.add(event.id);return true;}).slice(-maxEntries);
  const encoder=new TextEncoder();
  while(unique.length&&encoder.encode(JSON.stringify(unique)).length>maxBytes)unique.shift();
  data.documentHistory=unique;
  return unique;
}

function requireRecord(data,kind,id){
  if(!collections[kind])throw Error('Неизвестный тип документа.');
  const entry=find(data,kind,id);if(!entry)throw Error('Запись уже удалена или недоступна. Обновите список.');
  return entry;
}

export function folderRemovalBlock(data,id){
  const counts=[
    ['сметы',data.estimates?.filter(e=>e.folderId===id).length],
    ['договоры',data.deals?.filter(d=>d.folderId===id).length],
    ['ПП',data.paymentOrders?.filter(p=>p.folderId===id||p.source?.deal?.folderId===id).length]
  ].filter(([,n])=>n);
  return counts.length?'Удалить можно только пустую папку. В проекте за все годы есть '+counts.map(([what,n])=>what+' ('+n+')').join(', ')+'.':'';
}

export function moveToDocumentTrash(data,kind,id,{actor='',at=new Date().toISOString(),id:trashId=uid()}={}){
  const entry=requireRecord(data,kind,id);
  if((data.documentTrash||[]).some(record=>record.id===trashId))throw Error('Это действие удаления уже сохранено. Обновите список.');
  if(kind==='folder'){const block=folderRemovalBlock(data,id);if(block)throw Error(block);}
  if(kind==='party'&&(data.deals?.some(d=>d.customerId===id||d.executorId===id)||data.estimates?.some(e=>e.customerId===id)))throw Error('Контрагент используется в документах. Сначала измените стороны этих документов.');
  const record={id:trashId,kind,entityId:id,deletedAt:at,deletedBy:actorName(actor),label:documentEntityLabel(data,kind,entry),project:kind==='payment'?paymentContext(data,entry).project.name||projectLabel(data,entry.source?.deal||entry):projectLabel(data,entry),record:clone(entry),related:{}};
  if(kind==='folder')record.project=[entry.organization,entry.code].filter(Boolean).join(' · ');
  if(kind==='deal'){
    record.related.paymentOrders=clone((data.paymentOrders||[]).filter(payment=>payment.dealId===id));
    data.paymentOrders=(data.paymentOrders||[]).filter(payment=>payment.dealId!==id);
  }
  if(kind==='estimate'){
    record.related.estimateLinks=[];
    for(const deal of data.deals||[]){
      const link={dealId:deal.id,deal:deal.estimateId===id,items:(deal.items||[]).filter(item=>item.estimateId===id).map(item=>({id:item.id,estimateId:item.estimateId,estimateItemId:item.estimateItemId}))};
      if(!link.deal&&!link.items.length)continue;
      record.related.estimateLinks.push(clone(link));
      if(link.deal)delete deal.estimateId;
      for(const item of deal.items||[])if(item.estimateId===id){delete item.estimateId;delete item.estimateItemId;}
    }
  }
  data[collections[kind]]=data[collections[kind]].filter(value=>value.id!==id);
  (data.documentTrash??=[]).unshift(record);
  return record;
}

export function documentRestorePreview(data,trashId){
  const item=data.documentTrash?.find(entry=>entry.id===trashId),errors=[],warnings=[];
  if(!item||!collections[item.kind]||!item.record||item.record.id!==item.entityId)return {ok:false,errors:['Запись в корзине не найдена или повреждена.'],warnings};
  if(find(data,item.kind,item.entityId))errors.push('Запись с этим идентификатором уже существует. Восстановление не перезапишет ее.');
  if(item.related?.paymentOrders&&!Array.isArray(item.related.paymentOrders)||item.related?.estimateLinks&&!Array.isArray(item.related.estimateLinks))return {ok:false,errors:['Связи записи в корзине повреждены. Восстановление остановлено.'],warnings};
  if((item.related?.estimateLinks||[]).some(link=>!link||!text(link.dealId)||!Array.isArray(link.items)||link.items.some(row=>!row||!text(row.id)||row.estimateId!==item.entityId)))return {ok:false,errors:['Связи сметы в корзине повреждены. Восстановление остановлено.'],warnings};
  const records=item.kind==='deal'?(item.related?.paymentOrders||[]):[];
  if(records.some(payment=>!payment||!text(payment.id)))return {ok:false,errors:['Платежное поручение в корзине повреждено.'],warnings};
  if(new Set(records.map(payment=>payment.id)).size!==records.length)errors.push('В сохраненном комплекте повторяются идентификаторы ПП.');
  if(records.some(payment=>payment.dealId!==item.entityId))errors.push('Платежное поручение в корзине связано с другим договором.');
  if(records.some(payment=>find(data,'payment',payment.id)))errors.push('Одно из платежных поручений комплекта уже существует.');
  if(item.kind==='payment'&&!find(data,'deal',item.record.dealId))errors.push('Сначала восстановите договор, к которому относится это ПП.');
  const parent=item.record.folderId||item.record.source?.deal?.folderId;
  if(['deal','estimate','payment'].includes(item.kind)&&parent&&!find(data,'folder',parent)){
    const removed=data.documentTrash.find(row=>row.kind==='folder'&&row.entityId===parent);
    if(removed)errors.push('Сначала восстановите папку проекта «'+removed.label+'».');
    else warnings.push('Папка проекта недоступна. Запись можно найти через общий поиск документов.');
  }
  if(item.kind==='deal')for(const [field,label] of [['customerId','Заказчик'],['executorId','Исполнитель']])if(item.record[field]&&!find(data,'party',item.record[field]))warnings.push(label+' недоступен. Выберите карточку стороны после восстановления.');
  if(item.kind==='estimate')for(const link of item.related?.estimateLinks||[]){
    const deal=find(data,'deal',link.dealId);
    if(!deal){warnings.push('Один из связанных договоров удален. Его связь со сметой не восстановится автоматически.');continue;}
    if(link.deal&&deal.estimateId&&deal.estimateId!==item.entityId)warnings.push('Один из договоров уже связан с другой сметой. Эта новая связь сохранится.');
    for(const saved of link.items||[]){const current=deal.items?.find(row=>row.id===saved.id);if(!current||current.estimateId&&current.estimateId!==item.entityId)warnings.push('Некоторые позиции удалены или связаны с другой сметой. Новые связи сохранятся.');}
  }
  return {ok:!errors.length,errors:[...new Set(errors)],warnings:[...new Set(warnings)],item};
}

export function restoreDocumentTrash(data,trashId){
  const preview=documentRestorePreview(data,trashId);if(!preview.ok)throw Error(preview.errors.join(' '));
  const item=preview.item,record=clone(item.record);
  (data[collections[item.kind]]??=[]).unshift(record);
  if(item.kind==='deal')(data.paymentOrders??=[]).push(...clone(item.related?.paymentOrders||[]));
  if(item.kind==='estimate')for(const link of item.related?.estimateLinks||[]){
    const deal=find(data,'deal',link.dealId);if(!deal)continue;
    if(link.deal&&!deal.estimateId)deal.estimateId=item.entityId;
    for(const saved of link.items||[]){const current=deal.items?.find(row=>row.id===saved.id);if(current&&!current.estimateId){current.estimateId=saved.estimateId;current.estimateItemId=saved.estimateItemId;}}
  }
  data.documentTrash=data.documentTrash.filter(entry=>entry.id!==trashId);
  return {kind:item.kind,id:item.entityId,record,warnings:preview.warnings};
}

// Build a complete ZIP only after every requested file has been generated.
// Slashes inside contract numbers must not become archive directories.
export async function buildDocumentBundle(entries,{maxBytes=100*1024*1024}={}){
  if(!Array.isArray(entries)||!entries.length)throw Error('В комплекте нет документов.');
  const files=Object.create(null),names=new Set();let bytes=0;
  for(const entry of entries){
    if(!entry||!text(entry.name)||!entry.blob||typeof entry.blob.arrayBuffer!=='function')throw Error('Не удалось подготовить один из документов. Комплект не скачан.');
    const original=safeFilename(entry.name);if(!original||/^\.+$/.test(original))throw Error('У документа нет допустимого имени файла.');
    let name=original,index=2;
    while(names.has(normalize(name))){const dot=original.lastIndexOf('.');name=(dot>0?original.slice(0,dot):original)+' ('+(index++)+')'+(dot>0?original.slice(dot):'');}
    names.add(normalize(name));
    const body=new Uint8Array(await entry.blob.arrayBuffer());
    if(!body.length)throw Error('Файл «'+original+'» пуст. Комплект не скачан.');
    bytes+=body.length;if(bytes>maxBytes)throw Error('Комплект превышает 100 МБ. Скачайте документы по отдельности.');
    files[name]=body;
  }
  return new Blob([G.zip(files)],{type:'application/zip'});
}

function style(){
  if(document.querySelector('link[data-document-tools-css]'))return;
  const link=document.createElement('link'),url=new URL('./document-tools.css',import.meta.url);url.search=new URL(import.meta.url).search;
  link.rel='stylesheet';link.href=url.href;link.dataset.documentToolsCss='';document.head.append(link);
}
function dialog(title,{trigger=document.activeElement,wide=false}={}){
  style();const element=document.createElement('dialog'),id='document-tools-'+uid();element.className='document-tools-dialog'+(wide?' document-tools-wide':'');element.setAttribute('aria-labelledby',id);
  element.innerHTML=`<header><h2 id="${esc(id)}">${esc(title)}</h2><button type="button" class="document-tools-close" aria-label="Закрыть">×</button></header><div class="document-tools-body"></div>`;
  document.body.append(element);element.querySelector('.document-tools-close').onclick=()=>element.close();
  element.addEventListener('close',()=>{element.remove();if(trigger?.isConnected)trigger.focus({preventScroll:true});},{once:true});
  element.showModal();return {element,body:element.querySelector('.document-tools-body')};
}
const badge=status=>status?`<span class="document-ready" data-state="${esc(status.state)}" title="${esc(status.issues?.join('\n')||status.label)}">${esc(status.label)}</span>`:'';

export function openDocumentSearch({getData,data,open,trigger}={}){
  const snapshot=()=>getData?.()||data||{},view=dialog('Поиск по документам',{trigger,wide:true});
  view.body.innerHTML='<form class="document-search-controls"><label><span>Номер, проект, год, контрагент или предмет</span><input type="search" data-document-search autocomplete="off" placeholder="Например: МТ 2026 Иванова"></label><label><span>Документы</span><select data-document-kind><option value="">Все</option>'+Object.entries(kindNames).map(([kind,label])=>`<option value="${kind}">${label}</option>`).join('')+'</select></label></form><p class="document-tools-note" data-document-count role="status"></p><div class="document-search-results"></div>';
  const input=view.body.querySelector('input'),select=view.body.querySelector('select'),results=view.body.querySelector('.document-search-results');
  function draw(){
    const found=buildDocumentSearch(snapshot(),input.value,{kind:select.value});
    view.body.querySelector('[data-document-count]').textContent=found.total?'Найдено: '+found.total+(found.total>found.results.length?' · показаны первые '+found.results.length:''):'Ничего не найдено. Попробуйте другое название или номер.';
    results.innerHTML=found.results.map((entry,index)=>`<button type="button" class="document-search-result" data-document-result="${index}"><span><strong>${esc(entry.title)}</strong><small>${esc(entry.subtitle||kindNames[entry.kind])}</small></span>${badge(entry.status)}<span aria-hidden="true">›</span></button>`).join('');
    results.querySelectorAll('[data-document-result]').forEach(button=>button.onclick=()=>{const result=found.results[Number(button.dataset.documentResult)];view.element.close();open?.(result);});
  }
  view.body.querySelector('form').onsubmit=event=>{event.preventDefault();results.querySelector('button')?.click();};input.oninput=draw;select.onchange=draw;draw();input.focus();return view.element;
}

const actionLabels={created:'Создано',updated:'Изменено',deleted:'Удалено',trashed:'Перемещено в корзину',restored:'Восстановлено'};
export function openDocumentHistory({getData,data,entityId='',open,trigger}={}){
  const snapshot=()=>getData?.()||data||{},view=dialog(entityId?'История документа':'История изменений',{trigger,wide:true});
  view.body.innerHTML='<label class="document-history-search"><span>Найти в истории</span><input type="search" placeholder="Номер документа, автор или изменение" autocomplete="off"></label><p class="document-tools-note">Последние сохраненные изменения документов. Время московское.</p><div class="document-history-list"></div>';
  const input=view.body.querySelector('input'),list=view.body.querySelector('.document-history-list');
  function draw(){
    const current=snapshot(),query=normalize(input.value),events=(current.documentHistory||[]).filter(event=>(!entityId||event.entityId===entityId)&&(!query||normalize([event.label,event.actor,actionLabels[event.action],...(event.fields||[]).flatMap(field=>[field.label,field.before,field.after])].join(' ')).includes(query))).slice().reverse();
    list.innerHTML=events.length?events.map((event,index)=>`<article class="document-history-entry"><div class="document-history-meta"><time datetime="${esc(event.at)}">${esc(timeLabel(event.at))}</time><span>${esc(event.actor||'Пользователь')}</span></div><strong>${esc(event.label)}</strong><p>${esc(actionLabels[event.action]||'Изменено')}</p>${event.fields?.length?`<details><summary>Что изменилось · ${event.fields.length}</summary><dl>${event.fields.map(field=>`<div><dt>${esc(field.label)}</dt><dd><span class="document-history-before">${esc(field.before)}</span><span aria-hidden="true"> → </span><span>${esc(field.after)}</span></dd></div>`).join('')}</dl></details>`:''}${open&&find(current,event.kind,event.entityId)?`<button type="button" class="btn mini" data-history-open="${index}">Открыть</button>`:''}</article>`).join(''):'<p class="document-tools-empty">История пока пуста. Здесь появятся следующие сохраненные изменения.</p>';
    list.querySelectorAll('[data-history-open]').forEach(button=>button.onclick=()=>{const event=events[Number(button.dataset.historyOpen)],entry=find(current,event.kind,event.entityId);view.element.close();open?.({kind:event.kind,id:event.entityId,dealId:entry?.dealId,folderId:entry?.folderId,year:yearFor(entry||{})});});
  }
  input.oninput=draw;draw();input.focus();return view.element;
}

export function openDocumentTrash({getData,data,commit,onRestored,toast,trigger}={}){
  const snapshot=()=>getData?.()||data||{},view=dialog('Корзина документов',{trigger,wide:true});let busy=false;
  view.body.innerHTML='<p class="document-tools-note">Удаленные с сайта документы можно восстановить вместе с их данными. Файлы на Google Диске остаются в своих папках.</p><p class="document-tools-error" role="alert"></p><div class="document-trash-list"></div>';
  view.element.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  function draw(){
    const current=snapshot(),entries=current.documentTrash||[],list=view.body.querySelector('.document-trash-list');
    list.innerHTML=entries.length?entries.map((entry,index)=>{const preview=documentRestorePreview(current,entry.id);return `<article class="document-trash-entry"><div><strong>${esc(entry.label)}</strong><p>${esc([entry.project,timeLabel(entry.deletedAt),entry.deletedBy].filter(Boolean).join(' · '))}</p>${(entry.related?.paymentOrders||[]).length?`<small>ПП в комплекте: ${entry.related.paymentOrders.length}</small>`:''}${[...preview.errors,...preview.warnings].map(message=>`<p class="document-tools-note">${esc(message)}</p>`).join('')}</div><button type="button" class="btn" data-restore-document="${index}" ${!preview.ok?'disabled':''}>Восстановить</button></article>`;}).join(''):'<p class="document-tools-empty">В корзине нет документов.</p>';
    list.querySelectorAll('[data-restore-document]').forEach(button=>button.onclick=async()=>{
      if(busy)return;busy=true;const error=view.body.querySelector('[role=alert]');error.textContent='';view.element.querySelector('.document-tools-close').disabled=true;list.querySelectorAll('button').forEach(element=>element.disabled=true);
      const entry=entries[Number(button.dataset.restoreDocument)];let restored;
      try{if(typeof commit!=='function')throw Error('Сохранение недоступно. Обновите страницу.');await commit(next=>{restored=restoreDocumentTrash(next,entry.id);});toast?.((restored.kind==='folder'?'Карточка проекта восстановлена.':'Документ восстановлен.')+(restored.warnings.length?' '+restored.warnings.join(' '):''));onRestored?.(restored);draw();}catch(err){error.textContent=err.message;draw();}finally{busy=false;view.element.querySelector('.document-tools-close').disabled=false;}
    });
  }
  draw();return view.element;
}

export async function chooseDocumentBundle(documents,{trigger=document.activeElement,title='Комплект документов'}={}){
  if(!Array.isArray(documents)||!documents.length)throw Error('В комплекте нет документов.');
  if(documents.some(item=>!item||!text(item.id))||new Set(documents.map(item=>item.id)).size!==documents.length)throw Error('Не удалось определить состав комплекта. Обновите страницу.');
  const view=dialog(title,{trigger,wide:true});
  view.body.innerHTML='<p class="document-tools-note">Выберите файлы для скачивания. В архив попадут только отмеченные документы. Замечания указаны рядом с каждым файлом.</p><form class="document-bundle-form"><div class="document-bundle-list">'+documents.map((item,index)=>`<article class="document-bundle-entry" ${item.blocked?'data-blocked="true"':''}><label><input type="checkbox" data-bundle-entry="${index}" ${item.blocked?'disabled':'checked'}><span><strong>${esc(item.title||item.name)}</strong><small>${esc(item.name||'')}</small></span></label>${item.blocked?'<span class="document-ready" data-state="incomplete">Нужно заполнить</span>':''}${(item.issues||[]).length?`<ul class="document-bundle-issues">${item.issues.map(issue=>`<li>${esc(issue)}</li>`).join('')}</ul>`:item.blocked?'<p class="document-bundle-issues">Заполните обязательные поля документа перед скачиванием.</p>':''}</article>`).join('')+'</div><div class="document-bundle-actions"><p class="document-tools-note" data-bundle-count role="status"></p><button type="button" class="btn" data-bundle-cancel>Отмена</button><button type="submit" class="btn primary" data-bundle-download>Скачать ZIP</button></div></form>';
  const selected=()=>Array.from(view.body.querySelectorAll('[data-bundle-entry]:checked:not(:disabled)'),input=>documents[Number(input.dataset.bundleEntry)].id);
  const update=()=>{const count=selected().length;view.body.querySelector('[data-bundle-count]').textContent='Выбрано файлов: '+count+' из '+documents.length;view.body.querySelector('[data-bundle-download]').disabled=!count;};
  view.body.querySelectorAll('[data-bundle-entry]').forEach(input=>input.onchange=update);update();
  return new Promise(resolve=>{
    let done=false;const finish=value=>{if(done)return;done=true;resolve(value);};
    view.element.addEventListener('close',()=>finish(null),{once:true});
    view.body.querySelector('[data-bundle-cancel]').onclick=()=>view.element.close();
    view.body.querySelector('form').onsubmit=event=>{event.preventDefault();const ids=selected();if(!ids.length)return;finish(ids);view.element.close();};
  });
}

// The dialog is scoped to the original issue. A status refresh can replace
// the toolbar while the reviewer is comparing the versions on a phone.
export async function openContractReview(issue,trigger,prepare,toast){
  const view=dialog('Сверка договора',{trigger,wide:true});
  const {body,element}=view,close=element.querySelector('.document-tools-close');
  body.innerHTML='<strong data-review-title></strong><p class="document-tools-note" data-context></p><p role="status">Сравниваем версии на сайте и на Google Диске…</p>';
  body.querySelector('[data-review-title]').textContent=issue.title;
  body.querySelector('[data-context]').textContent=issue.context||'';
  const status=body.querySelector('[role=status]');
  let busy=false;
  element.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  try{
    const {preview,confirm}=await prepare(issue);
    if(!element.open)return;
    if(!preview?.snapshot||typeof preview.sameText!=='boolean')throw Error('Не удалось получить версии договора.');
    const different=!preview.sameText;
    status.textContent=different?'Тексты различаются. Перед подтверждением проверьте обе версии.':'Основной текст совпадает без учета пробелов и переносов строк. Проверьте также оформление и приложения.';
    const controls=document.createElement('div');controls.className='document-review';
    if(different){
      const {siteText,driveText}=preview;
      if(!siteText||!driveText)throw Error('Не удалось сравнить текст договора.');
      let i=0;while(i<siteText.length&&siteText[i]===driveText[i])i++;
      const pair=document.createElement('div');pair.className='document-review-pair';
      for(const [label,str] of [['На сайте',siteText],['На Google Диске',driveText]]){
        const block=document.createElement('section');
        block.innerHTML='<strong></strong><p></p><details><summary>Весь текст</summary><p></p></details>';
        block.querySelector('strong').textContent=label;
        const highlight=document.createElement('mark');highlight.textContent=str.slice(i,i+42)||'Конец текста';
        block.querySelector('p').append((i>72?'…':'')+str.slice(Math.max(0,i-72),i),highlight,str.slice(i+42,i+144)+(str.length>i+144?'…':''));
        block.querySelector('details p').textContent=str;
        pair.append(block);
      }
      controls.append(pair);
    }
    controls.insertAdjacentHTML('beforeend','<p>Подтверждение сохранит текущую версию как основу для следующих изменений. Текст, оформление и ссылка на Диске останутся прежними. Отложенные правки с сайта не отправятся.</p>'+
      (different?'<label><input type="checkbox" data-keep-differences> Версии сверены. Оставить различия в силе</label>':'')+
      '<p class="document-tools-error" role="alert"></p><div class="document-sync-actions"><button class="btn" type="button" data-cancel-review>Отмена</button><button class="btn primary" type="button" data-confirm-review>Подтвердить сверку</button></div>');
    body.append(controls);
    const accept=controls.querySelector('[data-confirm-review]'),cancel=controls.querySelector('[data-cancel-review]'),keep=controls.querySelector('input');
    cancel.onclick=()=>element.close();
    if(keep){accept.disabled=true;keep.onchange=()=>{accept.disabled=!keep.checked;};}
    accept.onclick=async()=>{
      if(busy||different&&!keep.checked)return;
      busy=true;close.disabled=cancel.disabled=accept.disabled=true;
      if(keep)keep.disabled=true;
      accept.textContent='Проверяем версии…';
      try{
        await confirm(!!keep?.checked);
        element.close();toast?.('Сверка подтверждена. Файл на Google Диске не менялся.');
      }catch(error){
        controls.querySelector('[role=alert]').textContent=error.message;
        accept.hidden=true;cancel.textContent='Закрыть';
      }finally{busy=false;close.disabled=cancel.disabled=false;}
    };
  }catch(error){status.textContent=error.message;status.className='document-tools-error';}
}

export function renderDocumentStatus(element,status,{open,prepareReview,toast}={}){
  const wasOpen=element.querySelector('[data-sync-review]')?.getAttribute('aria-expanded')==='true';
  const focused=element.contains(document.activeElement)?document.activeElement:null;
  const focusKey=focused?.hasAttribute('data-sync-review')?{kind:'review'}:focused?.dataset.syncConfirm?{kind:'confirm',id:focused.dataset.syncConfirm}:focused?.dataset.syncOpen?{kind:'open',id:focused.dataset.syncOpen}:focused?.hasAttribute('data-sync-file')?{kind:'file',id:focused.closest('[data-sync-issue]')?.dataset.syncIssue}:null;
  const issues=(status.issues||[]).filter(issue=>issue.deal),panelId=element.dataset.syncPanelId||'document-sync-'+uid();element.dataset.syncPanelId=panelId;
  element.className='document-sync-status';element.dataset.state=status.state;element.removeAttribute('role');
  element.innerHTML=`<div class="document-sync-fact" data-sync-site data-state="${esc(status.siteState||status.site||'saved')}" role="status"><span class="document-sync-dot" aria-hidden="true"></span><span><strong>${esc(status.siteLabel)}</strong>${status.detail?`<small class="document-tools-error">${esc(status.detail)}</small>`:''}</span></div>
    <div class="document-sync-fact" data-sync-drive data-state="${esc(status.driveState||'unknown')}"><span class="document-sync-dot" aria-hidden="true"></span><span><small role="status">${esc(status.driveLabel)}</small>${status.driveDetail?`<small class="document-sync-note">${esc(status.driveDetail)}</small>`:''}${issues.length?`<button type="button" class="document-sync-review" data-sync-review aria-expanded="${wasOpen}" aria-controls="${esc(panelId)}">${status.single?'Сверить договор':'Показать договоры'} <span aria-hidden="true">${wasOpen?'⌃':'⌄'}</span></button>`:''}</span></div>
    ${issues.length?`<section class="document-sync-issues" data-sync-issues id="${esc(panelId)}" ${wasOpen?'':'hidden'} aria-label="Договоры для сверки"><p data-sync-scope-note>${status.single?'Проверка касается только этого договора.':'Проверка касается только перечисленных договоров.'} Другие договоры обрабатываются независимо.${status.counts?.pending?' Ожидают отправки: '+contractCount(status.counts.pending)+'.':''}</p>${issues.map(issue=>{
      const url=/^[A-Za-z0-9_-]{10,200}$/.test(issue.file||'')?'https://docs.google.com/document/d/'+issue.file+'/edit':'';
      return `<article data-sync-issue="${esc(issue.deal)}"><strong>${esc(issue.title||'Договор без номера')}</strong>${issue.context?`<small>${esc(issue.context)}</small>`:''}<p>${esc(issue.reason||contractSyncMessage(issue))}</p><div class="document-sync-actions">${open?`<button type="button" class="btn" data-sync-open="${esc(issue.deal)}">Открыть на сайте</button>`:''}${url?`<a class="btn" data-sync-file href="${esc(url)}" target="_blank" rel="noopener">Открыть на Google Диске ↗</a>`:''}${url&&issue.canReview&&prepareReview?`<button class="btn" type="button" data-sync-confirm="${esc(issue.deal)}" ${status.siteState==='saved'?'':'disabled'}>Подтвердить сверку</button>`:''}</div></article>`;
    }).join('')}</section>`:''}`;
  const review=element.querySelector('[data-sync-review]'),panel=element.querySelector('[data-sync-issues]');
  review?.addEventListener('click',()=>{const expanded=review.getAttribute('aria-expanded')!=='true';review.setAttribute('aria-expanded',String(expanded));panel.hidden=!expanded;review.querySelector('span').textContent=expanded?'⌃':'⌄';});
  element.querySelectorAll('[data-sync-open]').forEach(button=>button.onclick=()=>{const issue=issues.find(item=>item.deal===button.dataset.syncOpen);if(issue)open?.({kind:'deal',id:issue.deal,folderId:issue.folderId,year:issue.year});});
  element.querySelectorAll('[data-sync-confirm]').forEach(button=>button.onclick=()=>{
    const issue=issues.find(item=>item.deal===button.dataset.syncConfirm);
    if(issue)openContractReview(issue,button,prepareReview,toast);
  });
  if(focusKey?.kind==='confirm')[...element.querySelectorAll('[data-sync-confirm]')].find(button=>button.dataset.syncConfirm===focusKey.id)?.focus({preventScroll:true});
  else if(focusKey?.kind==='review')review?.focus({preventScroll:true});
  else if(focusKey?.kind==='open')[...element.querySelectorAll('[data-sync-open]')].find(button=>button.dataset.syncOpen===focusKey.id)?.focus({preventScroll:true});
  else if(focusKey?.kind==='file')[...element.querySelectorAll('[data-sync-issue]')].find(row=>row.dataset.syncIssue===focusKey.id)?.querySelector('[data-sync-file]')?.focus({preventScroll:true});
}

export function mountDocumentTools(host,{getData,open,commit,onRestored,toast,entityId='',getStatus,generateBundle,onRetry,prepareReview}={}){
  style();const bar=document.createElement('section');bar.className='document-tools-bar';bar.setAttribute('aria-label','Инструменты документов');
  bar.innerHTML='<div class="document-tools-actions"><button type="button" class="btn" data-document-tool="search">Поиск</button><button type="button" class="btn" data-document-tool="history">История</button><button type="button" class="btn" data-document-tool="trash">Корзина</button>'+(generateBundle?'<button type="button" class="btn" data-document-tool="bundle">Скачать комплект ZIP</button>':'')+(onRetry?'<button type="button" class="btn" data-document-tool="retry" hidden>Повторить сохранение</button>':'')+'</div><div data-document-sync></div><p class="document-tools-error" data-document-tool-error role="alert"></p>';
  host.append(bar);
  const options={getData,open,commit,onRestored,toast};
  bar.querySelector('[data-document-tool=search]').onclick=event=>openDocumentSearch({...options,trigger:event.currentTarget});
  bar.querySelector('[data-document-tool=history]').onclick=event=>openDocumentHistory({...options,entityId,trigger:event.currentTarget});
  bar.querySelector('[data-document-tool=trash]').onclick=event=>openDocumentTrash({...options,trigger:event.currentTarget});
  for(const [action,run] of [['bundle',generateBundle],['retry',onRetry]])if(run)bar.querySelector('[data-document-tool='+action+']').onclick=async event=>{const button=event.currentTarget,error=bar.querySelector('[data-document-tool-error]');button.disabled=true;error.textContent='';try{await run();refresh();}catch(err){error.textContent=err.message;}finally{button.disabled=false;}};
  function refresh(){
    const current=getData?.()||{},count=current.documentTrash?.length||0;bar.querySelector('[data-document-tool=trash]').textContent='Корзина'+(count?' · '+count:'');
    const status=getStatus?.();bar.querySelector('[data-document-sync]').hidden=!status;
    if(status){renderDocumentStatus(bar.querySelector('[data-document-sync]'),status.siteLabel?status:documentSyncStatus(status),{open,prepareReview,toast});const retry=bar.querySelector('[data-document-tool=retry]');if(retry)retry.hidden=!['error','offline'].includes(status.site||status.state);}
  }
  refresh();return {element:bar,refresh,dispose:()=>bar.remove()};
}
