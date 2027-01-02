import {mountProjectDirectory,mountDealDirectory,openProjectLinks} from './document-links.js?v=120';
import {archivePath,archiveNameForDeal,resetArchiveDestination,contractParagraphs,contractSnapshots} from './deal-archive.js?v=120';
import {driveFolderField,driveFolderChange,boardDocumentFolders,boardDriveYear} from './project-drive-field.js?v=120';
import {openDriveManager,deliverDocument,driveApi,saveToDrive,generatedFileLinks} from './google-drive.js?v=120';
// «Документы»: party cards + deals → contract, invoice, act and UPD (docgen.js builds the files in the browser).
import {contractLink,rememberContractLinks,currentDocsRevision,hosted,loadDocs,saveDocs,checkPaymentNumber,refreshIdleDocs,projectDriveBinding,session,saveDocumentDraft,loadDocumentDraft,clearDocumentDraft} from './workspace-store.js?v=120';
import * as G from './docgen.js?v=120';
import * as PP from './payment-orders.js?v=120';
import * as PR from './payment-records.js?v=120';
import * as DT from './document-tools.js?v=120';
import {createDocumentSaveQueue,transientSaveError,applyConfirmedDocumentChange} from './document-save-queue.js?v=120';
import {composeSubject,dictionaryKey,rememberSubjectForm} from './subject-grammar.js?v=120';
import {buildDocumentPreview} from './document-preview.js?v=120';
import {renderTemplateManager,templateBytes} from './template-editor.js?v=120';
import {persistTemplateRecords,templateRecordsEqual} from './template-storage.js?v=120';
import {DEFAULT_FOLDERS,dealYear,documentFilename,projectCode,fillProjectCodes,shortCounterpartyName} from './document-library.js?v=120';

import {projectCard,projectDocumentYear,resolvedProject,estimateWithProjectCard,synchronizeProjectDocuments,applyEstimateProjectDefaults,projectCardFields,readProjectCard,applyProjectDefaults,nextContractNumber,enableAutomaticSubject,resetProjectField} from './project-cards.js?v=120';
import {seedPearlBudget} from './pearl-budget.js?v=120';
import {renderProjectBudget} from './project-budget-ui.js?v=120';
import {BUDGET_FORMATS,budgetGroups,withEstimateSections,itemsForDeal,refreshEstimateItems,budgetIssues} from './project-budget.js?v=120';

const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const uid=()=>crypto.randomUUID?.()||Math.random().toString(36).slice(2)+Date.now().toString(36);
const today=()=>{const d=new Date();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,10)};
const TYPE_HINT={services:'результат — само действие: ведущий, аренда, логистика, консультация',works:'результат — созданная вещь или итог работы: изготовление, ремонт, монтаж',supply:'готовый товар: цветы, наборы, сувениры, канцелярия'};
const KIND_HINT={org:'ООО, НКО, общественная организация — ИНН из 10 цифр',ip:'индивидуальный предприниматель — ИНН из 12 цифр и ОГРНИП',npd:'самозанятый — договор, акт и чек из «Мой налог», без счёта и УПД',person:'физлицо без статуса ИП или СЗН — договор ГПХ, спецификация и акт'};
const UNITS=['услуга','штука','комплект','набор','упаковка','час','килограмм','метр','литр','лист','экземпляр','пара'];

export function createDocumentsUI(ctx){
  let folderId='',folderYear='',folderOrg='';
  let projectSave=null,paymentRegisterOpen=false,disposePaymentRegister=()=>{};
  let data=null,tab='deals',editing=null,saveTimer=null,loadError='',loading=null,saving=Promise.resolve(),dirty=false,renderGeneration=0,pendingSaves=0,saveFailed=false;
  let confirmedData=null,forceSave=false,lastMain=null,toolsBar=null,draftRecord=null,draftTimer=null,draftWrites=Promise.resolve(),retryTimer=null,retryAttempt=0;
  let lastSaveError=null,driveStatusLoaded=false,driveStatusLoading=false,driveStatusError='';
  const workspace=()=>ctx.getState?.()||{projects:[],tasks:[],organizations:[]};
  const currentProject=()=>ctx.getProject?.()||'all';
  const visibleDeals=()=>deals().filter(d=>!['all','inbox'].includes(currentProject())?d.projectId===currentProject():true);
  const parties=()=>data.parties,deals=()=>data.deals,party=id=>data.parties.find(p=>p.id===id);
  const title=p=>p?G.partyTitle(p):'—';
  const shortTitle=p=>p?shortCounterpartyName(p):'—';
  const partyLabel=p=>'<span class="pp-party-label" title="'+esc(title(p))+'" aria-label="'+esc(title(p))+'">'+esc(shortTitle(p))+'</span>';
  const paymentDeleteButton=(entry,scope)=>'<button type="button" class="pp-remove" data-'+scope+'-delete="'+esc(entry.id)+'" title="Удалить ПП" aria-label="Удалить ПП'+(entry.paymentNumber?' № '+esc(entry.paymentNumber):' без номера')+'"><span aria-hidden="true">×</span></button>';
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const actor=()=>session.me?.name||session.me?.email||'Пользователь';
  const writer=createDocumentSaveQueue({write:saveDocs,onCommit:async snapshot=>{
    confirmedData=structuredClone(snapshot);data.documentHistory=structuredClone(snapshot.documentHistory||[]);
    loadError='';lastSaveError=null;saveFailed=false;retryAttempt=0;clearTimeout(retryTimer);
    await draftWrites.catch(()=>{});
    if(same(data,snapshot)){dirty=false;clearTimeout(draftTimer);if(!draftRecord)await clearDocumentDraft().catch(()=>{});}
    else{dirty=true;rememberDraft();}
    toolsBar?.refresh();
  }});
  async function ensure(){
    if(data)return;
    if(!loading)loading=loadDocs().then(async x=>{
      data=x||{};data.version=1;data.parties??=[];data.deals??=[];data.folders??=structuredClone(DEFAULT_FOLDERS);data.estimates??=[];data.subjectDictionary??=[];
      fillProjectCodes(data.folders);const migrated=PR.migratePaymentOrders(data),seeded=seedPearlBudget(data),synced=synchronizeProjectDocuments(data);
      confirmedData=structuredClone(data);
      draftRecord=await loadDocumentDraft().catch(()=>null);
      if(draftRecord&&same(draftRecord.data,data)){draftRecord=null;await clearDocumentDraft().catch(()=>{});}
      if(migrated||seeded||synced){forceSave=true;persist();}
    }).catch(e=>{loadError=e.message;throw e;}).finally(()=>loading=null);
    await loading;
  }
  function saveState(text){document.querySelectorAll('[data-doc-save]').forEach(el=>el.textContent=text);toolsBar?.refresh();}
  function rememberDraft(){
    if(draftRecord)return;
    clearTimeout(draftTimer);
    draftTimer=setTimeout(()=>{
      const snapshot=structuredClone(data),base=structuredClone(confirmedData),revision=currentDocsRevision();
      draftWrites=draftWrites.catch(()=>{}).then(()=>saveDocumentDraft(snapshot,base,revision)).catch(()=>{});
    },150);
  }
  function persist(){
    dirty=true;retryAttempt=0;rememberDraft();saveState('Сохраняем…');clearTimeout(saveTimer);
    saveTimer=setTimeout(()=>flush().catch(e=>ctx.toast(e.message)),500);
  }
  function withHistory(snapshot){
    snapshot.documentHistory=structuredClone(confirmedData?.documentHistory||[]);
    DT.appendDocumentHistory(snapshot,DT.documentChanges(confirmedData,snapshot,{actor:actor()}));
    return snapshot;
  }
  function savingFailed(error){
    dirty=true;lastSaveError=error;saveFailed=error.status===409;loadError=error.message;rememberDraft();
    saveState('Не сохранено · '+error.message);mountRecovery(lastMain);
    if(transientSaveError(error)&&retryAttempt<3){clearTimeout(retryTimer);const delay=[2000,5000,15000][retryAttempt++];retryTimer=setTimeout(()=>flush().catch(()=>{}),delay);}
  }
  async function flush(){
    if(projectSave)await projectSave.catch(()=>{});
    clearTimeout(saveTimer);
    if(saveFailed)throw lastSaveError||new Error(loadError);
    if(data&&synchronizeProjectDocuments(data))dirty=true;
    if(!dirty&&!writer.hasRetry())return writer.settle();
    pendingSaves++;
    const run=writer.save(()=>{
      if(!dirty&&!forceSave)return null;
      if(!forceSave&&same(data,confirmedData)){dirty=false;return null;}
      const snapshot=withHistory(structuredClone(data));dirty=false;forceSave=false;return snapshot;
    });
    saving=run.catch(()=>{});
    try{await run;loadError='';lastSaveError=null;saveState(dirty?'Сохраняем…':'Сохранено');mountRecovery(lastMain);}
    catch(error){savingFailed(error);throw error;}
    finally{pendingSaves--;toolsBar?.refresh();}
  }
  async function commitDocuments(change,binding,{allowCapacityRecovery=false,alreadyApplied}={}){
    try{await flush();}catch(error){if(!allowCapacityRecovery||error.status!==413)throw error;}
    if(alreadyApplied?.(data))return;
    pendingSaves++;let failedOnce=false,base;
    const run=writer.save(()=>{base=structuredClone(data);const next=structuredClone(base);change(next);return withHistory(next);},binding,snapshot=>{
      applyConfirmedDocumentChange(data,base,snapshot);
      // The merge may append a new previous-version field in a different key
      // order. Adopt the acknowledged order only when every value still matches.
      if(Object.hasOwn(snapshot,'templates')&&templateRecordsEqual(data.templates,snapshot.templates))data.templates=structuredClone(snapshot.templates);
      if(failedOnce&&lastMain?.isConnected)queueMicrotask(()=>render(lastMain));
    });
    projectSave=run;saving=run.catch(()=>{});
    try{await run;}catch(error){failedOnce=true;savingFailed(error);throw error;}
    finally{if(projectSave===run)projectSave=null;pendingSaves--;saveState(loadError?'Не сохранено · '+loadError:dirty?'Сохраняем…':'Сохранено');}
  }
  function downloadDraft(){
    const value=draftRecord||{data,base:confirmedData,revision:currentDocsRevision(),at:Date.now()};
    const url=URL.createObjectURL(new Blob([JSON.stringify({format:'proektnaya-document-draft',version:1,...value},null,2)],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download='Черновик документов '+today()+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function mountRecovery(main){
    if(!main?.isConnected)return;
    main.querySelector('[data-document-recovery]')?.remove();
    if(!draftRecord&&!loadError)return;
    const box=document.createElement('section');box.className='home-panel document-recovery';box.dataset.documentRecovery='';box.setAttribute('role','status');
    const canRestore=draftRecord&&same(draftRecord.base,confirmedData);
    box.innerHTML='<h2>'+(draftRecord?'Есть несохраненный черновик':'Изменения ожидают сохранения')+'</h2><p></p><div class="docs-buttons"><button type="button" class="btn" data-draft-download>Скачать мои изменения</button>'+(draftRecord?'<button type="button" class="btn primary" data-draft-restore '+(canRestore?'':'disabled')+'>Восстановить черновик</button><button type="button" class="btn" data-draft-discard>Убрать черновик</button>':'<button type="button" class="btn" data-save-retry '+(saveFailed?'disabled':'')+'>Повторить сохранение</button>')+(saveFailed?'<button type="button" class="btn" data-conflict-reload>Загрузить общую версию</button>':'')+'</div>';
    box.querySelector('p').textContent=draftRecord?(canRestore?'Можно вернуть введенные данные. Общая версия с момента черновика не менялась.':'Общая версия уже изменилась. Скачайте черновик для сверки: он сохранен отдельно и не заменит чужие изменения.'):(loadError+(saveFailed?' Черновик остается в этом браузере.':' Повторим после восстановления связи.'));
    const anchor=main.querySelector('.document-tools-host')||main.querySelector('.page-head');if(anchor)anchor.after(box);else main.querySelector('.main-scroll')?.prepend(box);
    box.querySelector('[data-draft-download]').onclick=downloadDraft;
    box.querySelector('[data-save-retry]')?.addEventListener('click',()=>{retryAttempt=0;flush().then(()=>{box.remove();ctx.toast('Изменения сохранены.');}).catch(e=>ctx.toast(e.message));});
    box.querySelector('[data-draft-restore]')?.addEventListener('click',async()=>{if(!canRestore)return;data=structuredClone(draftRecord.data);PR.migratePaymentOrders(data);draftRecord=null;dirty=true;persist();await render(main);});
    box.querySelector('[data-draft-discard]')?.addEventListener('click',async()=>{if(!confirm('Убрать несохраненный черновик из этого браузера?'))return;await clearDocumentDraft();draftRecord=null;box.remove();});
    box.querySelector('[data-conflict-reload]')?.addEventListener('click',async()=>{await draftWrites.catch(()=>{});await saveDocumentDraft(data,confirmedData,currentDocsRevision());location.reload();});
  }
  function openDocumentResult(result){
    if(result.folderId)folderId=result.folderId;if(result.year)folderYear=String(result.year);
    if(result.kind==='folder'){folderId=result.id;folderYear='';editing=null;tab='deals';}
    else if(result.kind==='payment'){editing={kind:'deal',id:result.dealId,step:3,paymentId:result.id};}
    else editing={kind:result.kind,id:result.id,...(result.kind==='deal'?{step:3}:{})};
    if(['deal','payment','estimate'].includes(result.kind))tab='deals';
    if(lastMain)render(lastMain);
  }
  function documentStatus(selected){
    const scopedDeals=selected?[selected]:folderDeals(),ids=new Set(scopedDeals.map(deal=>deal.id));
    const workspaceProject=workspace().projects.find(project=>project.id===currentProject());
    const workspaceFolders=['all','inbox'].includes(currentProject())?null:new Set(workspaceProject?boardDocumentFolders(workspaceProject,data).map(folder=>folder.id):[]);
    const links=scopedDeals.map(deal=>{
      const link=contractLink(deal.id);if(!link)return null;
      const folder=data.folders.find(item=>item.id===deal.folderId),executor=party(deal.executorId),year=projectDocumentYear(deal);
      return {...link,folderId:deal.folderId||'unfiled',year,
        title:['Договор'+(deal.number?' № '+deal.number:' без номера')+(deal.date?' от '+G.shortDate(deal.date):''),executor?shortCounterpartyName(executor):'Контрагент не выбран'].join(' · '),
        context:[folder?.name||'Без проекта',folder?.organization,year].filter(Boolean).join(' · ')};
    }).filter(Boolean);
    const exported=generatedFileLinks().filter(file=>file.deal?ids.has(file.deal):!selected&&(!workspaceFolders||workspaceFolders.has(file.project))&&(!folderId||file.project===folderId)&&(!folderYear||String(file.year)===folderYear)&&(!folderOrg||data.folders.find(folder=>folder.id===file.project)?.organization===folderOrg));
    const status=DT.documentSyncStatus({site:saveFailed?'conflict':lastSaveError?(transientSaveError(lastSaveError)?'offline':'error'):dirty||pendingSaves?'saving':'saved',drive:links,local:!hosted,error:loadError,single:!!selected});
    if(exported.length){
      const times=exported.map(file=>file.savedAt).filter(Boolean).sort(),last=times.at(-1),date=last?new Date(last):null;
      const sent='На Google Диске сохранено файлов: '+exported.length+(date&&Number.isFinite(date.getTime())?' · последняя отправка '+date.toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}):'');
      if(!links.length){status.driveLabel=sent;status.driveState='saved';}
      else if(selected&&!status.issues.length)status.driveDetail=sent;
      if(selected)status.driveDetail=[status.driveDetail,'Изменения счета, акта, УПД и ПП отправляются кнопкой «Сохранить на Google Диск».'].filter(Boolean).join(' ');
    }else if(!links.length&&hosted&&(!driveStatusLoaded||driveStatusError)){status.driveLabel=driveStatusError?'Статус Google Диска пока недоступен':'Проверяем файлы на Google Диске…';status.driveState=driveStatusError?'unknown':'syncing';}
    return status;
  }
  async function prepareReview(issue){
    const revision=currentDocsRevision();
    function check(){
      const current=contractLink(issue.deal);
      if(!hosted||!current?.canReview||current.file!==issue.file||currentDocsRevision()!==revision||dirty||pendingSaves||saveFailed||writer.isPending()||writer.hasRetry())
        throw Error('Изменились данные договора. Дождитесь сохранения и откройте сверку заново.');
    }
    check();
    const projection=(await contractSnapshots(data,[issue]))[issue.deal];
    if(!projection?.paragraphs)throw Error(projection?.error||'Договор больше не доступен.');
    check();
    const request={deal:issue.deal,file:issue.file,project:issue.folderId,year:String(issue.year),revision,...projection};
    const preview=await driveApi('contract-review',request);
    return {preview,confirm:async keepDifferences=>{
      check();
      const result=await driveApi('contract-confirm',{...request,snapshot:preview.snapshot,keepDifferences});
      if(!result.contractLinks?.some(link=>link.deal===issue.deal&&link.file===issue.file&&link.state==='ready'))
        throw Error('Не удалось подтвердить результат. Обновите статус перед повторной сверкой.');
      rememberContractLinks(result.contractLinks);
    }};
  }
  function mountDocumentChrome(main){
    lastMain=main;toolsBar?.dispose();
    const host=document.createElement('div');host.className='document-tools-host';
    const head=main.querySelector('.page-head');if(head)head.after(host);else main.querySelector('.main-scroll')?.prepend(host);
    const selected=editing?.kind==='deal'?data.deals.find(d=>d.id===editing.id):null;
    toolsBar=DT.mountDocumentTools(host,{getData:()=>data,open:openDocumentResult,commit:change=>commitDocuments(change),toast:ctx.toast,
      onRestored:()=>render(main),getStatus:()=>documentStatus(selected),prepareReview,
      generateBundle:selected?()=>downloadBundle(selected):undefined,onRetry:()=>{retryAttempt=0;return flush();}});
    mountRecovery(main);
    if(hosted&&!driveStatusLoaded&&!driveStatusLoading){driveStatusLoading=true;driveApi('status').then(()=>{driveStatusLoaded=true;driveStatusError='';}).catch(error=>{driveStatusError=error.message;driveStatusLoaded=true;}).finally(()=>{driveStatusLoading=false;toolsBar?.refresh();});}
  }
  addEventListener('online',()=>{if(data&&(dirty||writer.hasRetry())&&!saveFailed){retryAttempt=0;flush().catch(()=>{});}});
  addEventListener('document-drive-status',()=>toolsBar?.refresh());
  addEventListener('document-drive-saved',()=>toolsBar?.refresh());
  function saveFolder(folder,binding){
    return commitDocuments(target=>{
      const previous=target.folders,saved=structuredClone(folder);
      target.folders=previous.some(f=>f.id===folder.id)?previous.map(f=>f.id===folder.id?saved:f):[...previous,saved];
      synchronizeProjectDocuments(target,previous);
    },binding);
  }
  async function removeDocument(main,kind,entry){
    const estimate=kind==='estimate';
    const folder=data.folders.find(f=>f.id===entry.folderId);
    const year=estimate?entry.year:projectDocumentYear(entry);
    const label=estimate?'смету':'договор '+(entry.number?'№ '+entry.number:(entry.subject||'без номера'));
    const context=[folder?.name,year].filter(Boolean).join(' · ');
    const detail=estimate?'Смету можно восстановить из корзины. Договоры и их позиции сохранятся.':'Договор и его ПП переместятся в корзину, откуда их можно восстановить.';
    if(!confirm(`Удалить ${label} с сайта${context?' («'+context+'»)':''}? ${detail} Файлы на Google Диске останутся в своих папках.`))return;
    const pane=main.querySelector('.main-scroll');
    pane.inert=true;
    try{
      await commitDocuments(target=>DT.moveToDocumentTrash(target,kind,entry.id,{actor:actor()}));
      folderId=entry.folderId||'unfiled';folderYear=String(year||'');editing=null;tab='deals';
      render(main);ctx.toast(estimate?'Смета перемещена в корзину.':'Договор перемещен в корзину.');
    }catch(err){ctx.toast(err.message);}finally{pane.inert=false;}
  }
  function openFolderCard(main,trigger){
    const existing=data.folders.find(f=>f.id===folderId),id=existing?.id||uid();
    const dialog=document.createElement('dialog');
    dialog.className='project-card-window';
    dialog.setAttribute('aria-labelledby','folder-card-title');
    main.append(dialog);
    let year=folderYear||today().slice(0,4),changed=false,busy=false;
    const canLeave=()=>!busy&&(!changed||confirm('Закрыть карточку без сохранения изменений?'));
    const close=()=>{if(canLeave())dialog.close();};
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    dialog.addEventListener('close',()=>{dialog.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});},{once:true});
    function draw(){
      const estimates=existing?budgetEntries(year).visible:[];
      const inherited={};
      for(const key of ['signerEnabled','signerPosition','signerName','secondSignerEnabled','secondSignerPosition','secondSignerName','fundingType','customerId','agreementNumber','agreementDate','officialName','externalCustomer']){
        const values=estimates.map(e=>key==='fundingType'?(e.format==='grant'?'grant':'subsidy'):estimateWithProjectCard(e,existing)[key]);
        if(values[0]!==undefined&&values.every(value=>value===values[0]))inherited[key]=values[0];
      }
      dialog.innerHTML=`<div class="card-window-head"><div><h2 id="folder-card-title">${existing?'Карточка проекта':'Новый проект'}</h2>${existing?`<p>${esc(existing.name)} · ${esc(year)}</p>`:''}</div><button class="window-close" type="button" aria-label="Закрыть карточку проекта" title="Закрыть карточку">×</button></div>
      <form class="project-card-form" data-folder-form>
        <div class="card-window-body">
          ${existing?`<div class="card-year-switch"><label class="field"><span>Год карточки</span><input data-card-year type="number" min="2000" max="9999" value="${esc(year)}"></label><button type="button" class="btn" data-card-year-open disabled>Открыть год</button></div><input type="hidden" name="year" value="${esc(year)}">`:''}
          <fieldset class="card-section"><legend>Основные сведения</legend><div class="docs-grid">
            <label class="field wide"><span>Название проекта</span><input name="name" required value="${esc(existing?.name||'')}"></label>
            <label class="field"><span>Организация</span><select name="organization">${['МАНТ','ЦКД'].map(o=>`<option ${(existing?.organization||folderOrg)===o?'selected':''}>${o}</option>`).join('')}</select></label>
            <label class="field"><span>Код проекта</span><input name="code" value="${esc(existing?.code||'')}" placeholder="Например, МТ"><small>Для номеров договоров и названий файлов. Можно оставить пустым.</small></label>
            ${existing?'':`<label class="field"><span>Год карточки</span><input name="year" type="number" min="2000" max="9999" required value="${esc(year)}"></label>`}
            ${hosted?driveFolderField(existing?.id,year):''}
          </div></fieldset>
          ${projectCardFields(existing,year,data.parties,inherited)}
          <p class="card-sync-note">При сохранении обновятся связанные поля документов за этот год. Автоматический предмет и связанные сроки возьмутся из карточки. Ручные правки и предметы ранее созданных договоров сохранятся.</p>
        </div>
        <div class="card-window-footer"><p class="docs-warn" data-card-error role="alert"></p>${existing?'<button type="button" class="btn" data-folder-delete>Удалить карточку проекта</button>':''}<button class="btn primary" type="submit">Сохранить карточку</button></div>
      </form>`;
      changed=false;
      const form=dialog.querySelector('form'),org=form.elements.organization,field=form.querySelector('[data-drive-field]');
      if(field)mountProjectDirectory(field,existing?.id,year);
      const initial=new FormData(form);
      const yearInput=form.querySelector('[data-card-year]'),openYear=form.querySelector('[data-card-year-open]');
      if(yearInput){
        yearInput.oninput=()=>{openYear.disabled=yearInput.value===year||!yearInput.value||!yearInput.validity.valid;};
        const switchYear=()=>{
          if(openYear.disabled||!yearInput.reportValidity())return;
          if(changed&&!confirm('Перейти к другому году без сохранения изменений?'))return;
          year=yearInput.value;draw();dialog.querySelector('[data-card-year]').focus();
        };
        openYear.onclick=switchYear;
        yearInput.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();switchYear();}};
      }
      form.oninput=form.onchange=event=>{if(event.target!==yearInput)changed=true;};
      dialog.querySelector('.window-close').onclick=close;
      const remove=form.querySelector('[data-folder-delete]');
      if(remove)remove.onclick=async()=>{
        if(busy)return;
        const error=form.querySelector('[data-card-error]');
        const block=DT.folderRemovalBlock(data,id);
        if(block){error.textContent=block;return;}
        const details=[existing.organization,existing.code].filter(Boolean).join(' · ');
        if(!confirm('Переместить карточку «'+existing.name+'» ('+details+') за все годы в корзину документов? '+(changed?'Несохраненные изменения будут потеряны. ':'')+'Карточку можно восстановить. Задачи и файлы на Google Диске останутся на месте.'))return;
        busy=true;form.inert=true;dialog.querySelector('.window-close').disabled=true;
        try{
          await commitDocuments(target=>DT.moveToDocumentTrash(target,'folder',id,{actor:actor()}));
          if(dialog.isConnected){
            dialog.close();folderId='';folderYear='';editing=null;tab='deals';
            await render(main);main.querySelector('[data-folder-new]')?.focus({preventScroll:true});
          }
          ctx.toast('Карточка проекта в корзине документов.');
        }catch(err){error.textContent=err.message;}
        finally{busy=false;form.inert=false;if(dialog.isConnected)dialog.querySelector('.window-close').disabled=false;}
      };
      if(field){
        const update=()=>{field.hidden=org.value!=='МАНТ';field.querySelector('input').disabled=field.hidden;};
        org.onchange=update;update();
        if(!existing)form.elements.year.oninput=()=>field.querySelector('[data-drive-year]').textContent=form.elements.year.value;
      }
      form.elements.secondSignerEnabled.onchange=()=>{form.querySelector('#card-second-signer').hidden=!form.elements.secondSignerEnabled.checked;};
      form.elements.signerEnabled.onchange=()=>{form.querySelector('#card-signer').hidden=!form.elements.signerEnabled.checked;};
      form.onsubmit=async event=>{
        event.preventDefault();if(busy)return;
        const error=form.querySelector('[data-card-error]');error.textContent='';
        try{
          if(yearInput&&yearInput.value!==year){yearInput.focus();throw new Error('Откройте выбранный год или верните год текущей карточки.');}
          const values=new FormData(form),{year:savedYear,card}=readProjectCard(values);
          // An unchanged fallback is not an annual override. Older estimates may each have their own values.
          if(existing)for(const key of Object.keys(card)){
            if(!Object.hasOwn(projectCard(existing,savedYear),key)&&values.get(key)===initial.get(key))delete card[key];
          }
          const folder={...existing,id,organization:org.value,name:String(values.get('name')).trim(),code:String(values.get('code')).trim(),profiles:{...existing?.profiles,[savedYear]:card}};
          if(!folder.name)throw new Error('Укажите название проекта.');
          folder.code=projectCode(folder);
          const binding=field&&!field.hidden?driveFolderChange(form.elements.driveFolder,id,savedYear):undefined;
          busy=true;form.inert=true;dialog.querySelector('.window-close').disabled=true;
          form.querySelector('[type=submit]').textContent='Сохраняем…';
          await saveFolder(folder,binding);
          if(form.isConnected){dialog.close();folderId=id;folderOrg=org.value;folderYear=savedYear;await render(main);main.querySelector('[data-folder-edit]')?.focus({preventScroll:true});ctx.toast('Карточка проекта сохранена');}
        }catch(err){error.textContent=err.message;}
        finally{busy=false;form.inert=false;if(dialog.isConnected){dialog.querySelector('.window-close').disabled=false;form.querySelector('[type=submit]').textContent='Сохранить карточку';}}
      };
    }
    draw();dialog.showModal();
    if(existing)dialog.querySelector('.window-close').focus();else dialog.querySelector('[name=name]').focus();
  }
  const boardDriveDrafts=new Map();
  async function saveBoardFolder(project,folder,year,binding){
    const saved=data.folders.find(f=>f.id===(folder?.id||project.id));
    const next=saved?structuredClone(saved):{id:project.id,name:project.name,organization:'МАНТ',code:projectCode(project)};
    if(next.organization!=='МАНТ')throw new Error('Рабочий Диск подключён для проектов МАНТ.');
    next.workspaceProjectId=project.id;
    next.profiles??={};next.profiles[year]??={};
    await saveFolder(next,{...binding,project:next.id,year});
    boardDriveDrafts.delete(project.id);
  }
  async function bindNewBoardProject(project,draft){
    boardDriveDrafts.set(project.id,draft);
    await ensure();
    const year=boardDriveYear(project),matches=boardDocumentFolders(project,data);
    if(matches.length>1)throw new Error('Выберите нужную карточку документов для папки Google Диска.');
    const folder=matches[0],current=projectDriveBinding(folder?.id,year);
    if(current&&current.folder!==draft.folder)throw new Error('В карточке документов уже привязана другая папка. Проверьте ссылку в карточке проекта.');
    await saveBoardFolder(project,folder,year,{...draft,previous:current?.folder||''});
  }
  function mountBoardDrive(target,project){
    if(!hosted||!project)return;
    const matches=boardDocumentFolders(project,data),eligible=matches.filter(f=>f.organization==='МАНТ');
    if(matches.length&&!eligible.length)return;
    const year=boardDriveYear(project),form=document.createElement('form');
    form.className='ins-section';target.after(form);
    if(eligible.length>1){
      form.innerHTML='<label class="field"><span>Карточка документов МАНТ</span><select required><option value="">Выберите карточку</option>'+eligible.map(f=>`<option value="${esc(f.id)}">${esc(f.name)} · договоров: ${data.deals.filter(d=>d.folderId===f.id).length}</option>`).join('')+'</select></label>';
    }
    const controls=document.createElement('div');form.append(controls);
    const choose=()=>{
      const folder=eligible.length>1?eligible.find(f=>f.id===form.querySelector('select').value):eligible[0];
      controls.innerHTML=driveFolderField(folder?.id,year)+'<button type="submit" class="btn mini">Сохранить папку</button><p role="status"></p>';
      const input=form.elements.driveFolder,draft=boardDriveDrafts.get(project.id);
      if(folder&&!draft)mountProjectDirectory(controls.querySelector('[data-drive-field]'),folder.id,year);
      if(draft)input.value='https://drive.google.com/drive/folders/'+draft.folder;
      if(eligible.length>1&&!folder){input.disabled=true;controls.querySelector('button').disabled=true;}
      form.onsubmit=async ev=>{
        ev.preventDefault();if(form.inert)return;
        const status=controls.querySelector('[role=status]');status.textContent='';
        try{
          let change=driveFolderChange(input,folder?.id||project.id,year);
          if(!change&&folder&&eligible.length>1&&input.defaultValue){
            const current=projectDriveBinding(folder.id,year)?.folder||'';
            change={folder:current,previous:current};
          }
          if(!change){status.textContent='Папка не изменилась';return;}
          form.inert=true;
          await saveBoardFolder(project,folder,year,change);
          const saved=folder||boardDocumentFolders(project,data)[0];
          const actual=projectDriveBinding(saved?.id,year)?.folder||'';
          input.defaultValue=input.value=actual?'https://drive.google.com/drive/folders/'+actual:'';
          controls.querySelector('[data-drive-root]').checked=false;
          status.textContent=change.folder?'Папка привязана':'Папка отвязана';
        }catch(err){status.textContent=err.message;}finally{form.inert=false;}
      };
    };
    form.querySelector('select')?.addEventListener('change',choose);choose();
  }
  async function updateTemplates(templates){
    const before=structuredClone(data.templates||{});
    const stored=await persistTemplateRecords(templates);
    await commitDocuments(next=>{
      if(!templateRecordsEqual(next.templates||{},before))throw Object.assign(new Error('Шаблоны изменились во время загрузки. Откройте их заново и проверьте актуальную версию.'),{status:409});
      next.templates=stored;
      if(hosted&&new TextEncoder().encode(JSON.stringify(next)).length>5*1024*1024-65536)throw Object.assign(new Error('Не удалось сохранить изменение: заполнен реестр документов. Файлы шаблонов уже хранятся отдельно и не входят в этот объем. Действующий шаблон остается прежним.'),{status:413});
    },undefined,{allowCapacityRecovery:true,alreadyApplied:current=>!templateRecordsEqual(current.templates||{},before)&&templateRecordsEqual(current.templates||{},stored)});
    return stored;
  }
  function route(){ctx.routeChanged?.();}
  function writeRoute(q){if(folderId)q.set('folder',folderId);if(folderYear)q.set('year',folderYear);if(folderOrg)q.set('docsOrg',folderOrg);if(tab!=='deals')q.set('docsTab',tab);if(editing){q.set(editing.kind,editing.id);if(editing.returnTo)q.set('returnTo',editing.returnTo);if(editing.step)q.set('step',editing.step);if(editing.paymentId)q.set('payment',editing.paymentId);if(editing.view)q.set('docMode',editing.view);}}
  function restoreRoute(q){folderId=q.get('folder')||'';folderYear=q.get('year')||'';folderOrg=q.get('docsOrg')||'';tab=['parties','templates','payments'].includes(q.get('docsTab'))?q.get('docsTab'):'deals';editing=q.get('estimate')?{kind:'estimate',id:q.get('estimate'),view:q.get('docMode')==='register'?'register':'estimate'}:q.get('party')?{kind:'party',id:q.get('party'),returnTo:q.get('returnTo')||''}:q.get('deal')?{kind:'deal',id:q.get('deal'),step:Math.min(3,Math.max(1,+q.get('step')||1)),paymentId:q.get('payment')||''}:null;}
  function newDeal(task){
    const assigned=data.folders.find(f=>f.id===folderId)?.workspaceProjectId;
    const projectId=task?.projectId||assigned||(!['all','inbox'].includes(currentProject())?currentProject():'');
    const linkedFolder=data.folders.find(f=>f.workspaceProjectId===projectId&&projectId);
    if(linkedFolder&&(task||!folderId)){
      folderId=linkedFolder.id;folderYear=boardDriveYear(workspace().projects.find(p=>p.id===projectId)||{});
    }
    const own=parties().filter(p=>p.own),previous=deals().find(d=>d.folderId===folderId&&d.projectId===projectId&&party(d.customerId)?.own);
    const d={id:uid(),folderId:folderId==='unfiled'?'':folderId,projectId,taskId:task?.id||'',type:'services',customerId:projectCard(data.folders.find(f=>f.id===folderId),folderYear||today().slice(0,4)).customerId||previous?.customerId||(own.length===1?own[0].id:''),executorId:'',number:'',date:folderYear&&/^\d{4}$/.test(folderYear)?folderYear+today().slice(4):today(),city:'Казань',subject:'',subjectMode:'auto',subjectVersion:1,period:'',deadline:'',payDays:15,items:[{id:uid(),name:'',description:'',unit:'услуга',qty:1,price:0}],paid:false,createdAt:new Date().toISOString()};
    d.projectDefaults={date:d.date};const folder=data.folders.find(f=>f.id===d.folderId);if(d.customerId===projectCard(folder,folderYear||dealYear(d)).customerId)d.projectDefaults.customerId=d.customerId;applyProjectDefaults(d,folder,data.deals,folderYear||dealYear(d),folder,data.subjectDictionary);data.deals.unshift(d);persist();editing={kind:'deal',id:d.id,step:1};
    if(!own.length){const p={id:uid(),own:true,kind:'org',signerPosition:'директор',basis:'устава'};data.parties.push(p);d.customerId=p.id;editing={kind:'party',id:p.id,returnTo:d.id};persist();}
    return d;
  }
  async function mountLinks(el,t){
    const target=document.createElement('section');target.className='ins-section task-documents';target.innerHTML='<h3>Документы</h3><p>Загружаем…</p>';el.querySelector('.inspector-inner')?.append(target);
    try{await ensure();if(!target.isConnected)return;const linked=deals().filter(d=>t.id?d.taskId===t.id:d.projectId===t.projectId);
      target.innerHTML=`<h3>Документы ${t.id?'задачи':'проекта'}</h3>${linked.map(d=>`<p><a href="#view=docs&deal=${encodeURIComponent(d.id)}${d.projectId?'&project='+encodeURIComponent(d.projectId):''}">${esc(d.subject||'Комплект документов')}${d.number?' · № '+esc(d.number):''}</a></p>`).join('')||'<p>Документов пока нет.</p>'}${t.id?'<button class="btn" data-create-doc>Создать документы</button>':''}`;
      if(!t.id)mountBoardDrive(target,workspace().projects.find(p=>p.id===t.projectId));
      target.querySelector('[data-create-doc]')?.addEventListener('click',async()=>{try{newDeal(t);await flush();location.hash='view=docs&deal='+encodeURIComponent(editing.kind==='party'?editing.returnTo:editing.id)+(t.projectId?'&project='+encodeURIComponent(t.projectId):'')+(editing.kind==='party'?'&party='+encodeURIComponent(editing.id)+'&returnTo='+encodeURIComponent(editing.returnTo):'');}catch(e){ctx.toast(e.message);}});
    }catch(e){if(target.isConnected)target.querySelector('p').textContent=e.message;}
  }
  async function render(main){
    disposePaymentRegister();
    main.innerHTML='<div class="main-scroll"><div class="loading-state">Открываю документы…</div></div>';
    const generation=++renderGeneration;
    const isCurrent=()=>generation===renderGeneration&&main.isConnected;
    try{await ensure();}
    catch(error){
      if(!isCurrent())return;
      main.innerHTML='<div class="main-scroll"><h1>Документы не загрузились</h1><p class="docs-warn" role="alert"></p></div>';
      main.querySelector('p').textContent=error.message;
      return;
    }
    if(!isCurrent())return;
    if(folderId&&data.documentTrash?.some(item=>item.kind==='folder'&&item.entityId===folderId)){
      folderId='';folderYear='';
    }
    if(editing?.kind==='estimate')return renderEstimate(main);
    if(editing?.kind==='deal')return renderDeal(main,editing.id);
    if(editing?.kind==='party')return renderParty(main,editing.id);
    route();
    const projectName=tab==='deals'&&(data.folders.find(f=>f.id===folderId)?.name||(folderId==='unfiled'?'Без папки':''));
    if(tab==='templates')return renderTemplateManager(main,{data,toast:ctx.toast,back:()=>{tab='deals';render(main);},save:updateTemplates});
    main.innerHTML=`<div class="main-scroll docs-page">${folderId&&tab==='deals'?'<nav class="return-bar" aria-label="Навигация по документам"><button type="button" class="btn return-link" data-folder="">К списку проектов</button></nav>':''}<div class="page-head"><div><div class="eyebrow">${projectName?'Документы проекта':'Договоры · счета · акты · УПД'}</div><h1>${esc(tab==='payments'?'Реестр платежных поручений':tab==='parties'?'Организации и контрагенты':projectName||'Документы')}</h1>${!['all','inbox'].includes(currentProject())?`<p>${esc(workspace().projects.find(p=>p.id===currentProject())?.name||'Проект')} · <button class="link" data-all-docs>Все документы</button></p>`:''}${tab==='deals'&&!projectName?'<p>Выберите проект, чтобы открыть его смету и договоры.</p>':''}</div><div class="docs-buttons"><button class="btn" data-open-drive>Google Диск</button><button class="btn" data-open-templates>Шаблоны</button><button class="btn primary" data-new-deal >Создать документы</button></div></div>${loadError?`<div class="docs-warn">${esc(loadError)}</div>`:''}<div class="docs-tabs" role="group" aria-label="Раздел документов"><button class="${tab==='deals'?'active':''}" aria-pressed="${tab==='deals'}" data-tab="deals">Проекты и документы</button><button class="${tab==='parties'?'active':''}" aria-pressed="${tab==='parties'}" data-tab="parties">Организации и контрагенты <span>${parties().length}</span></button><button class="${tab==='payments'?'active':''}" aria-pressed="${tab==='payments'}" data-tab="payments">Реестр ПП</button></div>${tab==='deals'?folderList()+estimatesList()+dealsList():tab==='payments'?'<section class="home-panel" data-full-payment-register></section>':partiesList()}</div>`;
    main.querySelectorAll('[data-folder]').forEach(b=>b.onclick=()=>{folderId=b.dataset.folder;folderYear='';render(main)});
    main.querySelectorAll('[data-year]').forEach(b=>b.onclick=()=>{folderYear=b.dataset.year;render(main)});
    main.querySelectorAll('[data-doc-org]').forEach(b=>b.onclick=()=>{folderOrg=b.dataset.docOrg;folderId='';folderYear='';render(main)});
    const cardButton=main.querySelector('[data-folder-new],[data-folder-edit]');
    if(cardButton)cardButton.onclick=()=>openFolderCard(main,cardButton);
    main.querySelector('[data-project-links]')?.addEventListener('click',ev=>{
      const id=folderId,ready=()=>id===folderId&&!editing&&!dirty&&!pendingSaves&&!saveFailed&&!projectSave&&!writer.isPending()&&!writer.hasRetry();
      openProjectLinks({folder:data.folders.find(f=>f.id===id),year:ev.currentTarget.dataset.projectLinks,
        projects:workspace().projects||[],data,ready,reload:async()=>{
          const latest=await refreshIdleDocs(ready);
          if(!latest)throw Error('Связи сохранены. Обновите страницу для проверки.');
          data=latest;data.subjectDictionary??=[];PR.migratePaymentOrders(data);confirmedData=structuredClone(data);
          await render(main);ctx.toast('Связи сохранены. Файлы на Диске не изменены.');
        }});
    });
    main.querySelector('[data-all-docs]')?.addEventListener('click',()=>ctx.showAll?.());
    mountDocumentChrome(main);
    if(tab==='payments')mountPaymentRegister(main);
    main.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render(main)});
    main.querySelector('[data-open-drive]')?.addEventListener('click',()=>openDriveManager({folders:data.folders,flush,toast:ctx.toast}));
    main.querySelector('[data-open-templates]')?.addEventListener('click',async()=>{try{await flush();}catch(e){if(e.status!==413){ctx.toast(e.message);return;}}tab='templates';render(main);});
    main.querySelector('[data-new-deal]')?.addEventListener('click',()=>{newDeal();render(main);});
    main.querySelector('[data-new-estimate]')?.addEventListener('click',()=>{newEstimate();render(main);});
    const yearChoice=main.querySelector('[data-budget-year-form]');
    if(yearChoice){
      const yearInput=yearChoice.elements.budgetYear,button=yearChoice.querySelector('button');
      yearInput.oninput=()=>{
        const year=yearInput.value,valid=/^\d{4}$/.test(year)&&yearInput.validity.valid;
        const count=valid?budgetEntries(year).visible.length:0;
        button.disabled=!valid;
        button.textContent=!valid?'Выберите год':count>1?`Показать сметы за ${year} год`:count?`Открыть смету за ${year} год`:`Создать смету за ${year} год`;
      };
      yearChoice.onsubmit=ev=>{
        ev.preventDefault();if(!yearChoice.reportValidity()||button.disabled)return;
        folderYear=yearInput.value;
        if(budgetEntries(folderYear).visible.length<2)newEstimate();
        render(main);
      };
    }
    main.querySelectorAll('[data-estimate]').forEach(b=>b.onclick=()=>{editing={kind:'estimate',id:b.dataset.estimate,view:b.dataset.estimateView||'estimate'};render(main)});
    main.querySelectorAll('[data-deal]').forEach(b=>b.onclick=()=>{editing={kind:'deal',id:b.dataset.deal,step:1};render(main)});
    main.querySelectorAll('[data-party]').forEach(b=>b.onclick=()=>{editing={kind:'party',id:b.dataset.party};render(main)});
    main.querySelectorAll('[data-new-party]').forEach(b=>b.onclick=()=>{const p={id:uid(),own:b.dataset.newParty==='own',kind:'org',signerPosition:'директор',basis:'устава'};data.parties.push(p);persist();editing={kind:'party',id:p.id};render(main)});
  }

  async function removePayment(main,id,afterSave){
    const entry=data.paymentOrders.find(x=>x.id===id);if(!entry||main.querySelector('.main-scroll')?.inert)return;
    const view=PR.paymentRecordView(data,entry),{executor}=PR.paymentRecordParties(data,entry);
    const label=entry.paymentNumber?' № '+entry.paymentNumber:' без номера';
    if(!confirm('Переместить ПП'+label+' от '+(entry.paymentDate?G.shortDate(entry.paymentDate):'неуказанной даты')+' («'+(view.projectInfo?.name||'Без проекта')+'», '+title(executor)+') в корзину? Его можно восстановить. Договор, другие ПП и банковский платеж сохранятся.'))return;
    const pane=main.querySelector('.main-scroll');if(pane)pane.inert=true;
    const paymentDialog=main.querySelector('[data-payment-register]');if(paymentDialog)paymentDialog.inert=true;
    try{
      await commitDocuments(target=>DT.moveToDocumentTrash(target,'payment',id,{actor:actor()}));
      saveState('Сохранено');afterSave();ctx.toast('ПП перемещено в корзину.');
    }catch(error){ctx.toast(error.message);}
    finally{if(pane)pane.inert=false;if(paymentDialog)paymentDialog.inert=false;}
  }
  function mountPaymentRegister(main){
    const root=main.querySelector('[data-full-payment-register]');if(!root)return;
    const records=()=>PR.paymentRegistryRows(data);
    const options=(values)=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru')).map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join('');
    const payer=x=>title(x.customer),project=x=>fileProject(x).name||'Без проекта',amount=x=>x.paymentAmount===''||x.paymentAmount==null?G.sumItems(x.items||[]):Number(String(x.paymentAmount).replace(',','.'))||0;
    root.innerHTML='<div class="home-panel-head"><h2>Все платежные поручения</h2><button class="btn" data-export-pp>Скачать реестр (CSV для Excel)</button></div><div class="docs-grid"><label class="field"><span>Организация</span><select data-pp-org><option value="">Все организации</option>'+options(records().map(payer))+'</select></label><label class="field"><span>Год</span><select data-pp-year><option value="">Все годы</option>'+options(records().map(x=>String(x.paymentDate||'').slice(0,4)))+'</select></label><label class="field"><span>Проект</span><select data-pp-project><option value="">Все проекты</option>'+options(records().map(project))+'</select></label><label class="field"><span>Поиск</span><input data-pp-search placeholder="Номер, контрагент, проект"></label></div><p data-pp-total></p><p data-doc-save role="status"></p><div class="pp-register-table-wrap"><table class="pp-register-table"><thead><tr><th>№ ПП</th><th>Дата</th><th>Проект</th><th>Плательщик</th><th>Получатель</th><th>Сумма, ₽</th><th>Договор</th><th aria-label="Удаление ПП"></th></tr></thead><tbody data-pp-rows></tbody></table></div><p class="docs-note">Каждая строка – отдельное ПП. У одного договора может быть несколько платежей. Реестр не подтверждает банковскую оплату.</p>';
    const get=k=>root.querySelector('[data-pp-'+k+']').value;
    const filtered=()=>records().filter(x=>(!get('org')||payer(x)===get('org'))&&(!get('year')||String(x.paymentDate||'').startsWith(get('year')))&&(!get('project')||project(x)===get('project'))&&[x.paymentNumber,payer(x),shortTitle(x.customer),title(x.executor),shortTitle(x.executor),project(x),x.number].join(' ').toLowerCase().includes(get('search').trim().toLowerCase())).sort((a,b)=>String(b.paymentDate||'').localeCompare(String(a.paymentDate||''))||Number(b.paymentNumber)-Number(a.paymentNumber));
    function draw(){
      const rows=filtered();root.querySelector('[data-pp-total]').textContent=rows.length+' ПП · '+G.money(rows.reduce((s,x)=>s+amount(x),0))+' ₽';
      root.querySelector('[data-pp-rows]').innerHTML=rows.map(x=>'<tr><td><input aria-label="Номер ПП" data-pp-number="'+esc(x.id)+'" value="'+esc(x.paymentNumber||'')+'" inputmode="numeric" maxlength="6" class="pp-number-input"></td><td><input aria-label="Дата ПП" type="date" data-pp-date="'+esc(x.id)+'" value="'+esc(x.paymentDate||'')+'"></td><td>'+esc(project(x))+'</td><td>'+partyLabel(x.customer)+'</td><td>'+partyLabel(x.executor)+'</td><td class="pp-amount">'+esc(G.money(amount(x)))+'</td><td><button class="link" data-pp-open="'+esc(x.id)+'">'+esc(x.number||'Открыть')+'</button><small class="document-ready" data-state="'+esc(DT.paymentReadiness(x.record,data).state)+'" title="'+esc(DT.paymentReadiness(x.record,data).issues.join('\n'))+'">'+esc(DT.paymentReadiness(x.record,data).label)+'</small></td><td>'+paymentDeleteButton(x,'pp')+'</td></tr>').join('')||'<tr><td colspan="8">Нет платежных поручений по выбранным условиям.</td></tr>';
      root.querySelectorAll('[data-pp-number],[data-pp-date]').forEach(el=>el.onchange=async()=>{
        const x=data.paymentOrders.find(x=>x.id===(el.dataset.ppNumber||el.dataset.ppDate));if(!x)return;
        const key=el.dataset.ppNumber?'paymentNumber':'paymentDate',value=el.value;
        if(key==='paymentNumber'&&value&&(!/^\d{1,6}$/.test(value)||Number(value)<1)){ctx.toast('Введите номер от 1 до 999999');el.value=x[key]||'';return;}
        x[key]=value;x.updatedAt=new Date().toISOString();persist();try{await flush();if(PP.paymentNumberTaken({...PR.paymentRecordView(data,x),id:x.id},records(),data.parties))ctx.toast('Номер повторяется. Изменение сохранено.');draw();}catch(e){ctx.toast(e.message);}
      });
      root.querySelectorAll('[data-pp-delete]').forEach(b=>b.onclick=()=>removePayment(main,b.dataset.ppDelete,draw));
      root.querySelectorAll('[data-pp-open]').forEach(b=>b.onclick=async()=>{try{await flush();const record=data.paymentOrders.find(p=>p.id===b.dataset.ppOpen);if(!record)return;editing={kind:'deal',id:record.dealId,step:3,paymentId:record.id};render(main);}catch(e){ctx.toast(e.message);}});
    }
    for(const k of ['org','year','project','search'])root.querySelector('[data-pp-'+k+']').oninput=draw;
    root.querySelector('[data-export-pp]').onclick=()=>{
      const cell=v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,value=>"'"+value).replace(/"/g,'""')+'"';
      const csv=[['Номер ПП','Дата','Проект','Плательщик','Получатель','Сумма','Договор'],...filtered().map(x=>[x.paymentNumber,x.paymentDate,project(x),payer(x),title(x.executor),G.money(amount(x)),x.number])].map(r=>r.map(cell).join(';')).join('\r\n');
      const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='Реестр ПП.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    };
    draw();
  }

  function folderList(){
    const folders=data.folders.filter(f=>!folderOrg||f.organization===folderOrg),selected=data.folders.find(f=>f.id===folderId);
    const years=[...new Set(visibleDeals().filter(d=>folderId==='unfiled'?!d.folderId:d.folderId===folderId).map(dealYear).concat(data.estimates.filter(e=>e.folderId===folderId).map(e=>String(e.year)),Object.keys(selected?.profiles||{})))].sort().reverse();
    const count=id=>visibleDeals().filter(d=>id==='unfiled'?!d.folderId:d.folderId===id).length;
    const dealCount=id=>{const n=count(id);return n+' '+G.plural(n,'договор','договора','договоров');};
    return `<section class="home-panel docs-folders"><div class="docs-tabs"><button data-doc-org="" class="${!folderOrg?'active':''}">Все</button>${['МАНТ','ЦКД'].map(o=>`<button data-doc-org="${o}" class="${folderOrg===o?'active':''}">${o}</button>`).join('')}</div>
    <div class="home-panel-head"><h2>${selected?'Годы проекта':folderId==='unfiled'?'Годы документов':'Папки проектов'}</h2><button class="btn" ${selected?'data-folder-edit':'data-folder-new'}>${selected?'Карточка проекта':'+ Проект'}</button>
    ${selected&&hosted&&(folderYear||years.length===1)?`<button type="button" class="btn" data-project-links="${esc(folderYear||years[0])}">Связи проекта</button>`:''}</div>
    ${folderId?`<div class="docs-tabs"><button data-year="" class="${!folderYear?'active':''}">Все годы</button>${years.map(y=>`<button data-year="${esc(y)}" class="${folderYear===y?'active':''}">${esc(y)}</button>`).join('')}</div>`:`<div class="docs-cards">${folders.map(f=>`<button class="docs-card" data-folder="${esc(f.id)}"><small>${esc(f.organization)}</small><b>${esc(f.name)}</b><small>${dealCount(f.id)}${f.code?' · '+esc(f.code):''}</small></button>`).join('')}<button class="docs-card" data-folder="unfiled"><b>Без папки</b><small>${dealCount('unfiled')}</small></button></div>`}
    </section>`;
  }
  const folderDeals=()=>visibleDeals().filter(d=>(!folderOrg||data.folders.find(f=>f.id===d.folderId)?.organization===folderOrg||folderId==='unfiled')&&(!folderId||(folderId==='unfiled'?!d.folderId:d.folderId===folderId))&&(!folderYear||dealYear(d)===folderYear));
  const sourceFolder=d=>data.folders.find(f=>f.id===d.folderId);
  const fileProject=d=>d.paymentId&&d.projectInfo?d.projectInfo:sourceFolder(d)?resolvedProject(sourceFolder(d),projectDocumentYear(d)):workspace().projects.find(p=>p.id===d.projectId)||{};
  function newEstimate(){
    const folder=data.folders.find(f=>f.id===folderId);if(!folder)return;
    const own=parties().filter(p=>p.own&&p.kind==='org');
    const year=folderYear||today().slice(0,4),card=projectCard(folder,year),format=card.fundingType==='grant'?'grant':'competition';
    const existing=budgetEntries(year).visible[0];if(existing){editing={kind:'estimate',id:existing.id,view:'estimate'};return;}
    const e={id:uid(),folderId,year,format,sectionSchemaVersion:format==='competition'?2:undefined,signerEnabled:false,heading:BUDGET_FORMATS[format].heading,officialName:card.officialName||'',externalCustomer:card.externalCustomer||'',subtitle:`на реализацию проекта «${folder.name}» в ${year} году`,registryTitle:`по проекту «${folder.name}» в ${year} году`,customerId:own.length===1?own[0].id:'',items:[],createdAt:new Date().toISOString()};
    e.projectDefaults={officialName:e.officialName,externalCustomer:e.externalCustomer,customerId:e.customerId};
    applyEstimateProjectDefaults(e,folder);data.estimates.push(e);persist();editing={kind:'estimate',id:e.id,view:'estimate'};
  }
  function budgetEntries(year=folderYear){
    const estimates=data.estimates.filter(e=>e.folderId===folderId&&(!year||String(e.year)===year));
    const hidden=estimates.filter(e=>!e.items?.length&&!data.deals.some(d=>d.estimateId===e.id||d.items?.some(i=>i.estimateId===e.id))&&estimates.some(other=>other!==e&&other.items?.length&&String(other.year)===String(e.year)&&other.format===e.format&&(!e.customerId||e.customerId===other.customerId)));
    return {visible:estimates.filter(e=>!hidden.includes(e)),hidden};
  }
  function estimatesList(){
    if(!data.folders.some(f=>f.id===folderId))return '';
    const {visible:estimates,hidden}=budgetEntries();
    const yearPicker=`<details class="budget-year-choice"><summary>Выбрать год сметы</summary><form data-budget-year-form class="card-year-switch"><label class="field"><span>Год сметы</span><input type="number" min="2000" max="9999" step="1" name="budgetYear" placeholder="ГГГГ" required></label><button type="submit" class="btn" disabled>Выберите год</button></form></details>`;
    const drafts=hidden.length?`<details class="budget-year-choice"><summary>Пустые черновики</summary>${hidden.map(e=>`<button class="btn" data-estimate="${esc(e.id)}">Черновик ${esc(e.year)}</button>`).join('')}</details>`:'';
    return `<section class="home-panel"><div class="home-panel-head"><h2>Смета проекта</h2>${estimates.length?'':`<button class="btn primary" data-new-estimate>Создать смету за ${esc(folderYear||today().slice(0,4))} год</button>`}</div>
      ${estimates.map(e=>`<div class="budget-list-row"><button class="btn" data-estimate="${esc(e.id)}">${esc(e.driveTitle||('Смета '+e.year))} · ${G.money(G.sumItems(e.items))} ₽</button><button class="btn" data-estimate="${esc(e.id)}" data-estimate-view="register">Реестр</button></div>`).join('')}
      ${yearPicker}${drafts}</section>`;
  }
  function renderEstimate(main){
    const e=data.estimates.find(e=>e.id===editing.id),folder=data.folders.find(f=>f.id===e?.folderId);
    if(!e||!folder){editing=null;return render(main);}
    route();
    const result=renderProjectBudget(main,{estimate:e,folder,data,view:editing.view||'estimate',persist,flush,toast:ctx.toast,
      reopen:id=>{const hash=new URLSearchParams(location.hash.slice(1));hash.set('view','docs');hash.set('estimate',id);hash.set('folder',e.folderId);hash.set('year',e.year);history.replaceState(null,'','#'+hash);location.reload();},
      refresh:async()=>{
        const ready=()=>editing?.id===e.id&&!dirty&&!pendingSaves&&!saveFailed&&main.querySelector('[data-linked-budget]')&& !main.contains(document.activeElement?.closest('input,textarea,select'));
        if(!ready())return;
        const latest=await refreshIdleDocs(ready);
        if(latest){data=latest;data.subjectDictionary??=[];PR.migratePaymentOrders(data);confirmedData=structuredClone(data);render(main);}
      },
      back:()=>{folderId=e.folderId;folderYear=String(e.year);editing=null;tab='deals';render(main);},
      remove:()=>removeDocument(main,'estimate',e),
      onView:view=>{editing.view=view;render(main);},
      openParties:()=>{folderId=e.folderId;folderYear=String(e.year);editing=null;tab='parties';render(main);},
      openDeal:id=>{editing={kind:'deal',id,step:1};render(main);},
      createDeal:async(ids,type)=>{
        if(!party(e.customerId)?.own)throw new Error('Выберите нашу организацию в оформлении сметы. Добавить ее можно в разделе «Организации и контрагенты».');
        const items=itemsForDeal(e,ids);folderId=e.folderId;folderYear=String(e.year);
        const d=newDeal();Object.assign(d,{folderId:e.folderId,customerId:e.customerId,estimateId:e.id,type,items,subject:''});
        applyProjectDefaults(d,folder,data.deals,e.year,folder,data.subjectDictionary);
        persist();await flush();render(main);
      }
    });
    mountDocumentChrome(main);return result;
  }
  function dealsList(){
    if(!parties().some(p=>p.own))return `<section class="home-panel docs-empty"><h2>С чего начать</h2><ol><li>Нажмите «Создать документы» и заполните свою организацию один раз.</li><li>Добавьте исполнителя: организацию, ИП или самозанятого.</li><li>Создайте сделку: тип, предмет, спецификация — и скачайте комплект документов.</li></ol></section>`;
    if(!folderDeals().length)return '<section class="home-panel docs-empty"><h2>Сделок пока нет</h2><p>Нажмите «Создать документы» — договор, счёт, акт и УПД соберутся из неё.</p></section>';
    const row=d=>{const e=party(d.executorId),c=party(d.customerId),ready=DT.documentReadiness(d,data),warn=ready.state!=='ready';return `<button class="docs-row" data-deal="${d.id}"><span class="docs-type t-${d.type}">${G.DEAL_TYPES[d.type].short}</span><span class="docs-main"><b>${esc(d.subject||'Без предмета')}</b><small>${esc(dealYear(d))} · ${esc(fileProject(d).name||'Без папки')} · ${d.number?'№ '+esc(d.number)+' · ':''}${esc(title(e))} → ${esc(title(c))}</small></span><span class="docs-sum">${G.money(G.sumItems(d.items))} ₽</span><span class="docs-state ${warn?'warn':'ok'}" title="${esc(ready.issues.join('\n'))}">${esc(ready.label)}</span></button>`};
    const list=folderDeals();
    if(!folderId||folderId==='unfiled')return '<section class="home-panel docs-list">'+list.map(row).join('')+'</section>';
    const tree=new Map();
    for(const deal of list){
      const year=projectDocumentYear(deal);
      if(!tree.has(year))tree.set(year,new Map());
      let branch=tree.get(year);
      const path=archivePath(deal,party(deal.executorId),archiveNameForDeal(deal,contractLink(deal.id)));
      if(path.length===2){
        if(!branch.has('СЗН'))branch.set('СЗН',new Map());
        branch=branch.get('СЗН');
      }
      const key='folder:'+path.at(-1);
      if(!branch.has(key))branch.set(key,[]);
      branch.get(key).push(deal);
    }
    const folders=branch=>[...branch].sort(([a],[b])=>a.localeCompare(b,'ru')).map(([key,value])=>{
      const nested=value instanceof Map;
      return `<details class="deal-archive-folder" ${branch.size===1?'open':''}><summary>${esc(nested?key:key.slice(7))}</summary>${nested?folders(value):value.map(row).join('')}</details>`;
    }).join('');
    return '<section class="home-panel docs-list"><h2>Документы по контрагентам</h2>'+[...tree.keys()].sort().reverse().map(year=>(folderYear?'':'<h3>'+esc(year)+'</h3>')+folders(tree.get(year))).join('')+'</section>';
  }
  function partiesList(){
    const card=p=>{const w=G.checkParty(p).length;return `<button class="docs-card" data-party="${p.id}"><span class="docs-kind k-${p.kind}">${G.PARTY_KINDS[p.kind]}</span><b>${esc(title(p)||'Новая карточка')}</b><small>${p.inn?'ИНН '+esc(p.inn):'ИНН не указан'}</small><em class="${w?'warn':'ok'}">${w?`${w} ${G.plural(w,'замечание','замечания','замечаний')}`:'реквизиты в порядке'}</em></button>`};
    return `<section class="home-panel"><div class="home-panel-head"><div><span class="eyebrow">От чьего имени заключаем</span><h2>Наши организации</h2></div><button class="btn" data-new-party="own">+ Добавить</button></div><div class="docs-cards">${parties().filter(p=>p.own).map(card).join('')||'<p class="home-empty">Добавьте свою организацию — она будет заказчиком в договорах.</p>'}</div></section><section class="home-panel"><div class="home-panel-head"><div><span class="eyebrow">Исполнители и поставщики</span><h2>Контрагенты</h2></div><button class="btn" data-new-party="other">+ Добавить</button></div><div class="docs-cards">${[...new Set(parties().filter(p=>!p.own).map(p=>p.kind))].sort((a,b)=>["org","ip","npd","person"].indexOf(a)-["org","ip","npd","person"].indexOf(b)).map(kind=>`</div><h3>${esc(G.PARTY_KINDS[kind]||kind)}</h3><div class="docs-cards">${G.sortPartiesByName(parties().filter(p=>!p.own&&p.kind===kind)).map(card).join("")}`).join("")||'<p class="home-empty">Пока никого. Добавьте организацию, ИП или самозанятого.</p>'}</div></section>`;
  }

  // ---------- party editor ----------
  function renderParty(main,id){
    disposePaymentRegister();
    const p=party(id);if(!p){editing=null;return render(main)}
    const f=(key,label,o={})=>`<label class="field ${o.wide?'wide':''}"><span>${label}</span>${o.area?`<textarea data-k="${key}" rows="2" placeholder="${esc(o.ph||'')}">${esc(p[key]||'')}</textarea>`:`<input data-k="${key}" value="${esc(p[key]||'')}" placeholder="${esc(o.ph||'')}" ${o.type?`type="${o.type}"`:''} ${o.mode?`inputmode="${o.mode}"`:''}>`}${o.hint?`<small>${o.hint}</small>`:''}</label>`;
    const person=p.kind!=='org';
    main.innerHTML=`<div class="main-scroll docs-page"><nav class="return-bar" aria-label="Навигация по документам"><button class="btn return-link" data-back>${editing?.returnTo?'К сделке':'К организациям и контрагентам'}</button></nav><div class="page-head"><div><div class="eyebrow">${p.own?'Наша организация':'Контрагент'}</div><small data-doc-save role="status">${dirty||pendingSaves?'Сохраняем…':'Сохранено'}</small><h1>${esc(title(p)||'Новая карточка')}</h1></div><button class="btn danger" data-del>Удалить</button></div>
    <section class="home-panel docs-form"><h2>Кто это</h2><div class="docs-seg">${Object.entries(G.PARTY_KINDS).map(([k,n])=>`<button class="${p.kind===k?'active':''}" data-kind="${k}"><b>${n}</b><small>${KIND_HINT[k]}</small></button>`).join('')}</div><label class="check-row"><input type="checkbox" data-own ${p.own?'checked':''}> Это наша организация — выступает заказчиком</label></section>
    <section class="home-panel docs-form"><h2>${person?'Человек':'Организация и подписант'}</h2><div class="docs-grid">${person?`${f('fio','ФИО полностью',{wide:true,ph:'Иванова Мария Петровна'})}<label class="field"><span>Пол (для согласования слов)</span><select data-k="gender"><option value="">определить по отчеству</option><option value="m" ${p.gender==='m'?'selected':''}>мужской</option><option value="f" ${p.gender==='f'?'selected':''}>женский</option></select></label>`:`${f('name','Полное название',{wide:true,ph:'Общество с ограниченной ответственностью «Ромашка»'})}${f('shortName','Краткое название для реквизитов',{wide:true,ph:G.partyShortTitle({...p,shortName:''}),hint:'В разделе 7 и реквизитах акта. Например, РМОО «Молодежная Ассамблея народов Татарстана». Полное название остается в начале договора.'})}${f('signer','Руководитель (ФИО полностью)',{ph:'Соколов Сергей Владимирович'})}${f('signerPosition','Должность в подписи',{ph:'директор / председатель Совета'})}${f('signerPositionGen','Должность в преамбуле',{ph:G.positionGenitive(p.signerPosition||''),hint:'родительный падеж: например, «председателя»; если пусто — определяется по должности'})}${f('basis','Действует на основании',{ph:'устава',hint:'родительный падеж: «устава», «доверенности № 5 от 01.02.2026»'})}${f('signerGen','В лице (родительный падеж)',{ph:G.fioGenitive(p.signer||''),hint:'заполнено автоматически — исправьте, если склонение неточное'})}<label class="field"><span>Пол руководителя</span><select data-k="signerGender"><option value="">определить по отчеству</option><option value="m" ${p.signerGender==='m'?'selected':''}>мужской</option><option value="f" ${p.signerGender==='f'?'selected':''}>женский</option></select></label>${f('accountant','Главный бухгалтер (для УПД)',{ph:'если не указан — руководитель'})}`}</div></section>
    <section class="home-panel docs-form"><h2>Реквизиты</h2><div class="docs-grid">${f('inn','ИНН',{mode:'numeric'})}${p.kind==='org'?f('kpp','КПП',{mode:'numeric'}):''}${p.kind==='org'||p.kind==='ip'?f('ogrn',p.kind==='ip'?'ОГРНИП':'ОГРН',{mode:'numeric'}):''}${p.kind==='npd'?f('npdDate','Плательщик НПД с',{type:'date'})+f('npdNumber','Номер постановки на учёт',{hint:'в «Мой налог» → Прочее → Справки'}):''}${p.kind==='person'?f('snils','СНИЛС',{ph:'000-000-000 00'}):''}${p.kind==='npd'||p.kind==='person'?f('passport','Паспорт',{wide:true,ph:'0000 000000, выдан 01.01.2020 МВД по Республике Татарстан'}):''}${f('address','Адрес',{wide:true,area:true})}${f('account','Расчётный счёт',{mode:'numeric'})}${f('bik','БИК',{mode:'numeric'})}${f('bank','Банк',{wide:true})}${f('corr','Корр. счёт',{mode:'numeric'})}${f('email','E-mail',{type:'email'})}${f('phone','Телефон',{type:'tel'})}</div>${p.kind==='org'||p.kind==='ip'?`<label class="check-row"><input type="checkbox" data-vat ${p.vat?'checked':''}> Плательщик НДС</label><label class="field docs-vat" ${p.vat?'':'hidden'}><span>Ставка НДС, %</span><select data-k="vatRate">${[22,20,10,7,5].map(r=>`<option ${+p.vatRate===r?'selected':''}>${r}</option>`).join('')}</select></label>`:''}</section>
    <section class="home-panel docs-preview"><h2>Так будет в договоре</h2><p data-preamble></p>${!person?'<p><b>В реквизитах:</b> <span data-short-title></span></p>':''}<ul data-checks></ul></section></div>`;
    const sync=()=>{const short=main.querySelector('[data-short-title]');if(short)short.textContent=G.partyShortTitle(p);main.querySelector('[data-preamble]').textContent=G.partyPreamble(p,p.own?'Заказчик':'Исполнитель');const w=G.checkParty(p);main.querySelector('[data-checks]').innerHTML=w.map(x=>`<li class="warn">${esc(x)}</li>`).join('')||'<li class="ok">Реквизиты прошли проверку: длина и контрольные суммы ИНН, ОГРН, счетов и БИК.</li>';main.querySelector('h1').textContent=title(p)||'Новая карточка'};
    main.querySelectorAll('[data-k]').forEach(el=>el.oninput=()=>{p[el.dataset.k]=el.value.trim();if(el.dataset.k==='signer'){const g=main.querySelector('[data-k="signerGen"]');if(g&&!g.dataset.touched){p.signerGen='';g.placeholder=G.fioGenitive(p.signer)}}if(el.dataset.k==='signerGen')el.dataset.touched='1';persist();sync()});
    main.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{p.kind=b.dataset.kind;persist();renderParty(main,id)});
    main.querySelector('[data-own]').onchange=e=>{p.own=e.target.checked;persist();sync()};
    main.querySelector('[data-vat]')?.addEventListener('change',e=>{p.vat=e.target.checked;p.vatRate??=20;main.querySelector('.docs-vat').hidden=!p.vat;persist();sync()});
    main.querySelector('[data-back]').onclick=()=>{const back=editing?.returnTo;editing=back?{kind:'deal',id:back,step:1}:null;tab=back?'deals':'parties';render(main)};
    main.querySelector('[data-del]').onclick=async()=>{if(deals().some(d=>d.customerId===id||d.executorId===id))return ctx.toast('Карточка используется в сделках – сначала измените стороны или переместите договоры в корзину.');if(!confirm('Переместить карточку в корзину? Ее можно будет восстановить.'))return;try{await commitDocuments(next=>DT.moveToDocumentTrash(next,'party',id,{actor:actor()}));editing=null;render(main);}catch(error){ctx.toast(error.message);}};
    mountDocumentChrome(main);route();sync();
  }

  // ---------- deal editor ----------
  function renderDeal(main,id){
    lastMain=main;disposePaymentRegister();
    const d=deals().find(x=>x.id===id);if(!d){editing=null;return render(main)}
    if(synchronizeProjectDocuments(data))persist();
    const own=parties().filter(p=>p.own),others=parties().filter(p=>!p.own);
    const opt=(list,sel)=>`<option value="">— выберите —</option>`+G.sortPartiesByName(list).map(p=>`<option value="${p.id}" ${p.id===sel?'selected':''}>${esc(title(p)||'Без названия')} · ${G.PARTY_KINDS[p.kind]}</option>`).join('');
    const t=G.DEAL_TYPES[d.type];
    const step=Math.min(3,Math.max(1,editing?.step||1)),availablePayments=PR.paymentsForDeal(data,id);
    const payment=availablePayments.find(p=>p.id===editing?.paymentId)||availablePayments.at(-1)||null;
    const paymentView=()=>payment?PR.paymentRecordView(data,payment):{...d,paymentNumber:'',paymentDate:'',paymentAmount:'',paymentPurpose:''};
    const pd=paymentView(),paymentExecutor=payment?PR.paymentRecordParties(data,payment).executor:party(d.executorId),paymentWasOpen=!!editing?.paymentOpen||!!editing?.paymentId;
    editing={kind:'deal',id,step,paymentId:payment?.id||'',paymentOpen:paymentWasOpen};route();
    main.innerHTML=`<div class="main-scroll docs-page"><nav class="return-bar" aria-label="Навигация по документам"><button class="btn return-link" data-back>${folderId==='unfiled'?'К документам без папки':folderId?'К документам проекта':'К списку проектов'}</button></nav>${d.taskId&&workspace().tasks.some(t=>t.id===d.taskId)?'<button class="btn ghost" data-source-task>Вернуться к задаче</button>':''}<div class="page-head"><div><div class="eyebrow">Комплект документов</div><small data-doc-save role="status">${dirty||pendingSaves?'Сохраняем…':'Сохранено'}</small><h1>${esc(d.subject||'Новая сделка')}</h1></div><div class="docs-buttons"><button class="btn" data-copy>Повторить сделку</button><button class="btn danger" data-del>Удалить договор с сайта</button></div></div>
    ${d.estimateId?`<section class="home-panel"><p>Позиции перенесены из сметы. Изменения в смете не меняют этот договор автоматически.</p><div class="docs-buttons"><button class="btn" data-source-estimate>Открыть смету</button><button class="btn" data-refresh-estimate>Обновить позиции из сметы</button></div></section>`:''}
    <nav class="docs-steps" aria-label="Подготовка документов">${['Стороны','Предмет и стоимость','Документы'].map((name,i)=>`<button class="btn ${step===i+1?'primary':''}" data-step="${i+1}" aria-current="${step===i+1?'step':'false'}">${i+1}. ${name}</button>`).join('')}</nav>
    <section class="home-panel docs-form" data-doc-step="1"><h2>Проект и задача</h2><div class="docs-grid"><label class="field wide"><span>Папка документов</span><select data-f="folderId"><option value="">Без папки</option>${data.folders.map(f=>`<option value="${esc(f.id)}" ${f.id===d.folderId?'selected':''}>${esc(f.organization+' / '+f.name)}</option>`).join('')}</select><small>Для нового договора год берется из выбранной папки. У существующего договора используется закрепленный год карточки.</small></label>${d.folderId?`<label class="field"><span>Год карточки проекта</span><input type="number" min="2000" max="9999" data-profile-year value="${esc(projectDocumentYear(d))}"><small><button type="button" class="link" data-apply-profile-year disabled>Применить год</button></small></label>`:''}<label class="field"><span>Проект задач (необязательно)</span><select data-f="projectId"><option value="">Без проекта</option>${workspace().projects.map(p=>`<option value="${esc(p.id)}" ${p.id===d.projectId?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label><label class="field"><span>Задача</span><select data-f="taskId"><option value="">Без задачи</option>${workspace().tasks.filter(t=>t.projectId===(d.projectId||'')).map(t=>`<option value="${esc(t.id)}" ${t.id===d.taskId?'selected':''}>${esc(t.title)}</option>`).join('')}</select></label></div></section>
    <section class="home-panel docs-form" data-doc-step="2"><h2>Что покупаем</h2><div class="docs-seg ${d.type==='works'?'three':'two'}">${Object.entries(G.DEAL_TYPES).filter(([k])=>k!=='works'||d.type==='works').map(([k,v])=>`<button class="${d.type===k?'active':''}" data-type="${k}"><b>${v.short}${v.draft?' <i>черновик</i>':''}</b><small>${TYPE_HINT[k]}</small></button>`).join('')}</div></section>
    <section class="home-panel docs-form" data-doc-step="1"><h2>Стороны</h2><div class="docs-grid"><label class="field"><span>${t.cust} (наша организация)</span><select data-f="customerId">${opt(own,d.customerId)}</select><small><button class="link" data-new-own>+ наша организация</button> · <button class="link" data-edit-own>Реквизиты</button></small></label><label class="field"><span>${t.exec}</span><select data-f="executorId">${opt(others,d.executorId)}</select><small><button class="link" data-new-exec>+ новый контрагент</button> · <button class="link" data-edit-exec>Реквизиты</button></small></label></div><p class="docs-note" data-exec-note></p><p class="docs-note" data-template-selection></p></section>
    <section class="home-panel docs-form" data-doc-step="2"><h2>Договор</h2><div class="docs-grid"><label class="field"><span>Номер</span><input data-f="number" value="${esc(d.number)}" placeholder="01-26/НА"><small><button type="button" class="link" data-next-contract-number>Предложить свободный номер</button></small></label><label class="field"><span>Дата</span><input type="date" data-f="date" value="${esc(d.date)}" ><small>Можно указать дату этого договора. <button type="button" class="link" data-reset-project-field="date">Из карточки проекта</button></small></label><label class="field"><span>Город</span><input data-f="city" value="${esc(d.city)}"></label><label class="field"><span>${t.term}</span><input type="date" data-f="deadline" value="${esc(d.deadline)}"><small><button type="button" class="link" data-reset-project-field="deadline">Из карточки проекта</button></small></label><label class="field wide"><span>Предмет: что и для чего</span><textarea data-f="subject" rows="2" placeholder="Укажите услугу или товар и цель договора">${esc(d.subject)}</textarea><small><span data-subject-mode></span> Период укажите отдельно.</small></label><label class="field wide"><span>${d.type==='services'?'Период оказания услуг':'Период исполнения (необязательно)'}</span><input data-f="period" value="${esc(d.period)}" placeholder="с 20 сентября по 31 октября 2026 г."><small><button type="button" class="link" data-reset-project-field="period">Из карточки проекта</button></small></label><p class="docs-note wide" data-template-terms></p></div></section>
    ${d.type==='services'&&party(d.executorId)?.kind==='person'?`<section class="home-panel docs-form" data-doc-step="2"><h2>Оплата по ГПХ</h2><div class="docs-grid"><label class="field"><span>Срок оплаты</span><select data-f="gphPayment"><option value="">Выберите условие</option><option value="monthly" ${d.gphPayment==='monthly'?'selected':''}>Ежемесячно: 15 календарных дней после окончания месяца</option><option value="act" ${d.gphPayment==='act'?'selected':''}>15 календарных дней после подписания акта</option></select><small>Выбранное условие попадет в пункт 3.2 и спецификацию.</small></label><label class="field"><span>Ставка НДФЛ в тексте, % (необязательно)</span><input inputmode="decimal" data-f="gphTaxRate" value="${esc(d.gphTaxRate??'')}" placeholder="Без указания процента"><small>Сумма из спецификации указывается с учетом НДФЛ. Если оставить поле пустым, процент не печатается.</small></label></div></section>`:''}
    <section class="home-panel docs-form" data-doc-step="2"><h2>Спецификация</h2><div data-section-editor>
      <label class="field"><span>Название раздела спецификации</span><textarea data-f="itemGroup" rows="2">${esc(d.itemGroup||'')}</textarea><small data-section-source></small></label>
      <label class="field" data-section-picker><span>Выбрать раздел сметы</span><select data-section-choice></select></label>
    </div><div class="docs-items" data-items></div><button class="btn" data-add-item>+ Позиция</button><p class="docs-total" data-total></p><div class="docs-subject-helper"><p><b>Автоматическая формулировка:</b> <span data-subject-preview></span></p><ul class="docs-subject-warnings" data-subject-warnings></ul><div class="docs-buttons"><button type="button" class="btn" data-use-subject>Подставить в предмет договора</button><button type="button" class="btn" data-freeze-subject>Сохранить текущий текст вручную</button></div><small>В автоматическом режиме предмет обновляется при изменении позиций и карточки проекта. Редактирование предмета включает ручной режим. Названия и описания в спецификации сохраняются.</small><details class="docs-subject-guide"><summary>Как заполнить предмет</summary><ol><li>В карточке проекта за нужный год заполните продолжение для ролей и цель услуг или закупки.</li><li>Добавьте позиции, единицы и количество. Проверьте автоматическую формулировку.</li><li>Редкую формулировку укажите под позицией. Кнопка «Запомнить» сохранит ее для такого же наименования и типа сделки. Сохраняйте только формулировку позиции, без проекта и периода.</li><li>Проверьте текст ниже. Ручной предмет и назначение платежа сохраняются до явного возврата к автоматическому заполнению.</li></ol></details><p><b data-subject-payment-title>Назначение платежа:</b></p><p class="docs-preview-text" data-subject-payment-preview></p><small data-subject-payment-note></small></div></section>
    <section class="home-panel docs-form" data-doc-step="2" data-document-preview-panel><h2>Как будет в документах</h2><p class="docs-note">Текст из выбранных шаблонов с текущими данными. Полное оформление проверьте в скачанном файле.</p><div data-document-preview aria-live="polite"></div></section>
    <details class="home-panel docs-form" data-doc-step="3"><summary>Даты и номера счёта, акта и УПД</summary><div class="docs-grid"><label class="field"><span>Номер счёта</span><input data-f="invoiceNumber" value="${esc(d.invoiceNumber||'')}" placeholder="как в договоре"></label><label class="field"><span>Дата счёта</span><input type="date" data-f="invoiceDate" value="${esc(d.invoiceDate||'')}"><small>если пусто — дата договора</small></label><label class="field"><span>Номер УПД</span><input data-f="updNumber" value="${esc(d.updNumber||'')}" placeholder="как в договоре"></label><label class="field"><span>Дата акта и УПД</span><input type="date" data-f="actDate" value="${esc(d.actDate||'')}"><small>если пусто — ${t.term.toLowerCase()}</small></label><label class="check-row"><input type="checkbox" data-paid ${d.paid?'checked':''}> Оплачено — в акте будет «оплатил в полном объёме»</label></div></details>
    <details class="home-panel docs-form" data-doc-step="3" data-payment-panel ${paymentWasOpen?'open':''}><summary>Платежные поручения по договору · ${availablePayments.length}</summary><div class="payment-workspace" data-payment-workspace><div class="payment-editor" data-payment-editor><div class="payment-editor-tools"><button type="button" class="btn primary" data-create-payment>Создать ПП</button><button type="button" class="btn" data-toggle-payment-register aria-controls="deal-payment-register" aria-expanded="false">Реестр ПП</button></div><label class="field payment-select" ${availablePayments.length?'':'hidden'}><span>Поручение по этому договору</span><select data-payment-select>${availablePayments.map(p=>`<option value="${esc(p.id)}" ${p.id===payment?.id?'selected':''}>${esc((p.paymentNumber?'№ '+p.paymentNumber:'Без номера')+' · '+(p.paymentDate?G.shortDate(p.paymentDate):'Без даты')+' · '+G.money(PP.paymentAmount(PR.paymentRecordView(data,p)))+' ₽')}</option>`).join('')}</select></label><p class="docs-note" data-payment-empty ${payment?'hidden':''}>ПП еще не создано. Нажмите «Создать ПП» для аванса, окончательной или другой отдельной оплаты.</p><fieldset class="payment-record-fields" data-payment-fields ${payment?'':'disabled hidden'}><p class="docs-note" data-payment-kind></p><p data-payment-recommendation class="docs-note"></p><div class="docs-grid"><label class="field"><span>Номер ПП</span><input data-f="paymentNumber" inputmode="numeric" maxlength="6" value="${esc(pd.paymentNumber||'')}" placeholder="Например: 28"><small>Отдельный номер вашей организации за год. <button type="button" class="link" data-next-payment-number>Предложить свободный номер</button></small></label><label class="field"><span>Дата ПП</span><input type="date" data-f="paymentDate" value="${esc(pd.paymentDate||'')}"><small><button type="button" class="link" data-payment-today>Сегодня</button></small></label><label class="field"><span>Сумма платежа, ₽</span><input data-f="paymentAmount" inputmode="decimal" value="${esc(pd.paymentAmount??'')}" placeholder="${esc(G.sumItems(d.items))}"><small>Сумма закреплена за этим ПП. Для аванса или частичной оплаты укажите нужную сумму.</small></label><label class="field"><span>Основание платежа</span><select data-f="paymentBasis">${[['contract','Договор'],['invoice','Счет'],['act','Акт и договор']].filter(([key])=>key!=='invoice'||paymentExecutor?.kind!=='npd').map(([key,name])=>`<option value="${key}" ${PP.paymentBasis(pd,paymentExecutor)===key?'selected':''}>${name}</option>`).join('')}</select></label><label class="field wide"><span>Текст назначения без суммы и НДС</span><textarea data-f="paymentPurpose" rows="3" maxlength="210" placeholder="Сформируется из сделки">${esc(pd.paymentPurpose||'')}</textarea><small>Если пусто — из договора, счета или акта и проекта. Сумма и НДС добавятся автоматически.</small></label></div><details><summary>Дополнительные реквизиты</summary><div class="docs-grid"><label class="field"><span>Код вида дохода (Наз. пл.)</span><select data-f="paymentIncomeCode">${['','1','2','3','4','5'].map(code=>`<option value="${code}" ${String(pd.paymentIncomeCode||'')===code?'selected':''}>${code||'Не указан, как в образце'}</option>`).join('')}</select><small>Заполните по данным бухгалтерии для конкретного платежа.</small></label><label class="field"><span>УИН (Код)</span><input data-f="paymentUin" inputmode="numeric" maxlength="25" value="${esc(pd.paymentUin||'')}"></label></div></details><h3>В поручении будет</h3><p data-payment-preview style="white-space:pre-wrap;overflow-wrap:anywhere"></p><ul data-payment-issues></ul><p class="docs-note">Формируется файл Excel для банка. Скачивание не проводит оплату и не меняет отметку «Оплачено».</p><button type="button" class="btn" data-refresh-payment>Обновить реквизиты из договора</button><small class="docs-note">Номер, дата, сумма и ручное назначение сохранятся. Остальные данные берутся из сохраненного снимка договора.</small></fieldset></div><dialog class="payment-register-panel" id="deal-payment-register" data-payment-register aria-labelledby="payment-register-title"><div class="payment-register-head"><div><h3 id="payment-register-title">Реестр ПП <span data-reg-count></span></h3><p>Номер и дата сохраняются автоматически.</p><p data-doc-save role="status">Сохранено</p></div><button type="button" class="pp-panel-close" data-payment-register-close aria-label="Закрыть реестр ПП" title="Закрыть реестр ПП">×</button></div><label class="field payment-register-search"><span>Поиск в реестре</span><input data-reg-search type="search" placeholder="Номер, проект, контрагент"></label><div class="payment-register-rows" data-reg-rows></div><p class="payment-register-note">Полные названия сторон доступны при наведении на короткое название.</p></dialog></div></details>
    <section class="home-panel docs-check" data-doc-step="3"><h2>Проверка</h2><ul data-checks></ul></section>
    <section class="home-panel docs-out" data-doc-step="3"><h2>Файлы документов</h2><p class="docs-note">Договоры, счета, УПД и платежные поручения — по вашим образцам. Акт СЗН — по вашему отдельному образцу.</p><p class="docs-note" data-download-template></p><div class="docs-export-list" data-out></div></section><footer class="docs-footer ${step===3?'docs-footer-download':''}"><span data-step-hint></span><div><button class="btn" data-prev-step>Назад</button><button class="btn primary" data-next-step>Далее</button></div></footer></div>`;
    main.querySelectorAll('[data-doc-step]').forEach(el=>el.hidden=+el.dataset.docStep!==step);
    const paymentPanel=main.querySelector('[data-payment-panel]'),paymentLayout=main.querySelector('[data-payment-workspace]');
    const registerPanel=main.querySelector('[data-payment-register]'),registerRows=main.querySelector('[data-reg-rows]'),registerToggle=main.querySelector('[data-toggle-payment-register]'),documentPane=main.querySelector('.main-scroll');
    const fitRegisterHeight=()=>{
      if(!registerPanel.open||!registerPanel.classList.contains('is-docked'))return;
      const bottom=Math.min(innerHeight,documentPane.getBoundingClientRect().bottom),top=registerPanel.getBoundingClientRect().top;
      registerPanel.style.maxHeight=Math.max(240,Math.min(720,bottom-top-16))+'px';
    };
    const syncRegisterLayout=()=>{
      if(!paymentPanel.isConnected)return;
      const docked=paymentLayout.clientWidth>=780;
      const visible=paymentRegisterOpen&&paymentPanel.open&&!paymentPanel.hidden;
      paymentLayout.classList.toggle('has-register',visible&&docked);
      registerToggle.setAttribute('aria-expanded',String(visible));
      const modal=visible&&!docked;
      if(registerPanel.open&&(!visible||registerPanel.matches(':modal')!==modal))registerPanel.close();
      registerPanel.classList.toggle('is-docked',docked);
      if(!docked)registerPanel.style.removeProperty('max-height');
      registerPanel.setAttribute('aria-modal',String(modal));
      if(visible&&!registerPanel.open){if(modal)registerPanel.showModal();else registerPanel.show();}
      fitRegisterHeight();
    };
    const setRegisterOpen=open=>{
      paymentRegisterOpen=open;syncRegisterLayout();
      if(open&&registerPanel.classList.contains('is-docked')){paymentLayout.scrollIntoView({block:'start',behavior:'instant'});fitRegisterHeight();}
      if(!open)registerToggle.focus({preventScroll:true});
    };
    registerToggle.onclick=()=>setRegisterOpen(!paymentRegisterOpen);
    main.querySelector('[data-payment-register-close]').onclick=()=>setRegisterOpen(false);
    registerPanel.oncancel=event=>{event.preventDefault();setRegisterOpen(false);};
    paymentPanel.addEventListener('toggle',syncRegisterLayout);
    const registerResize=new ResizeObserver(syncRegisterLayout);registerResize.observe(paymentLayout);
    documentPane.addEventListener('scroll',fitRegisterHeight,{passive:true});
    disposePaymentRegister=()=>{registerResize.disconnect();documentPane.removeEventListener('scroll',fitRegisterHeight);if(registerPanel.open)registerPanel.close();disposePaymentRegister=()=>{};};
    const renderPaymentRegister=(force=false)=>{
      const allRecords=PR.paymentRegistryRows(data),search=main.querySelector('[data-reg-search]').value.trim().toLowerCase();
      registerToggle.textContent='Реестр ПП ('+allRecords.length+')';
      main.querySelector('[data-reg-count]').textContent='('+allRecords.length+')';
      if(!force&&registerRows.contains(document.activeElement)&&document.activeElement.matches('input'))return;
      const scrollTop=registerRows.scrollTop;
      const records=allRecords.filter(x=>[x.paymentNumber,x.paymentDate,fileProject(x).name,projectCode(fileProject(x)),title(x.customer),shortTitle(x.customer),title(x.executor),shortTitle(x.executor)].join(' ').toLowerCase().includes(search)).sort((a,b)=>(b.id===payment?.id)-(a.id===payment?.id)||String(b.paymentDate||'').localeCompare(String(a.paymentDate||''))||Number(b.paymentNumber)-Number(a.paymentNumber));
      registerRows.innerHTML=records.map(x=>`<article class="payment-register-row${x.id===payment?.id?' is-current':''}" data-reg-row="${esc(x.id)}" ${x.id===payment?.id?'aria-current="true"':''}><div class="payment-register-row-head"><label class="field"><span>№ ПП</span><input aria-label="Номер ПП" data-reg-number="${esc(x.id)}" value="${esc(x.paymentNumber||'')}" inputmode="numeric" maxlength="6"></label><label class="field"><span>Дата</span><input aria-label="Дата ПП" type="date" data-reg-date="${esc(x.id)}" value="${esc(x.paymentDate||'')}"></label>${paymentDeleteButton(x,'reg')}</div><p class="payment-register-project">${esc(fileProject(x).name||'Без проекта')}</p><dl class="payment-register-parties"><dt>Плательщик</dt><dd>${partyLabel(x.customer)}</dd><dt>Получатель</dt><dd>${partyLabel(x.executor)}</dd></dl><div class="payment-register-row-foot"><span>${x.id===payment?.id?'Текущее ПП':''}</span><b>${esc(G.money(x.paymentAmount===''||x.paymentAmount==null?G.sumItems(x.items||[]):x.paymentAmount))} ₽</b></div></article>`).join('')||'<p class="payment-register-empty">'+(search?'Нет платежных поручений по этому запросу.':'Нет платежных поручений.')+'</p>';
      registerRows.scrollTop=scrollTop;
      registerRows.querySelectorAll('[data-reg-delete]').forEach(button=>button.onclick=()=>removePayment(main,button.dataset.regDelete,()=>{
        if(button.dataset.regDelete===payment?.id){editing.paymentId='';editing.paymentOpen=true;renderDeal(main,id);return;}
        renderPaymentRegister(true);changed(false);queueMicrotask(()=>registerPanel.querySelector('[data-payment-register-close]').focus({preventScroll:true}));
      }));
      registerRows.querySelectorAll('input').forEach(el=>el.onchange=()=>{
        const x=data.paymentOrders.find(x=>x.id===(el.dataset.regNumber||el.dataset.regDate));if(!x)return;
        if(el.dataset.regNumber&&el.value!==''&&(!/^\d{1,6}$/.test(el.value)||Number(el.value)<1)){ctx.toast('Введите номер от 1 до 999999');el.value=x.paymentNumber||'';return;}
        const key=el.dataset.regNumber?'paymentNumber':'paymentDate';x[key]=el.value;x.updatedAt=new Date().toISOString();
        if(x.id===payment?.id)main.querySelector('[data-f='+key+']').value=el.value;
        persist();changed(false);
      });
    };
    main.querySelector('[data-reg-search]').oninput=()=>renderPaymentRegister(true);
    const itemsEl=main.querySelector('[data-items]');
    const subjectReport=()=>composeSubject(d,fileProject(d),data.subjectDictionary);
    const remembered=it=>data.subjectDictionary.find(entry=>entry.key===dictionaryKey(it.name,d.type));
    const sectionEditor=main.querySelector('[data-section-editor]');
    const sectionInput=sectionEditor.querySelector('[data-f=itemGroup]');
    const sectionChoice=sectionEditor.querySelector('[data-section-choice]');
    sectionChoice.onchange=()=>{
      if(!sectionChoice.value)return;
      sectionInput.value=sectionChoice.value;
      sectionInput.dispatchEvent(new Event('input',{bubbles:true}));
      sectionChoice.value='';
    };
    let previousOptions='';
    const showSection=()=>{
      const template=G.templateName('contract',d,party(d.executorId));
      sectionEditor.hidden=!['services','services-gph','services-business','supply-ip'].includes(template);
      if(sectionEditor.hidden)return;
      const {manual,fromBudget,fallback}=G.specificationHeading(withEstimateSections(d,data.estimates));
      sectionInput.placeholder=fromBudget||fallback;
      const message=manual?'Указано вручную. Очистите поле для возврата к автоматическому названию.'
        :fromBudget?'Заголовок взят из выбранных позиций сметы.'
        :`Раздел сметы не определён. В документе будет «${fallback}». Укажите точное название раздела, если оно требуется.`;
      sectionEditor.querySelector('[data-section-source]').textContent=message;
      const sections=data.estimates.filter(e=>d.folderId&&e.folderId===d.folderId&&
        String(e.year)===String(projectDocumentYear(d))&&(!e.customerId||e.customerId===d.customerId)&&
        (!d.estimateId||d.estimateId===e.id))
        .flatMap(e=>budgetGroups(e).filter(group=>group.items.length).map(group=>group.name));
      const options=[...new Set(sections.filter(Boolean))];
      const signature=JSON.stringify(options);
      if(signature===previousOptions)return;
      previousOptions=signature;
      sectionEditor.querySelector('[data-section-picker]').hidden=!options.length;
      sectionChoice.replaceChildren(new Option('Выберите заголовок',''),...options.map(title=>new Option(title,title)));
    };
    const drawItems=()=>{
      const report=subjectReport();
      itemsEl.innerHTML=`<div class="docs-item head"><span>Наименование</span><span>Описание</span><span>Ед.</span><span>Кол-во</span><span>Цена, ₽</span><span>Сумма</span><span></span></div>`+d.items.map((it,i)=>`<div class="docs-item" data-i="${i}"><input data-it="name" value="${esc(it.name)}" placeholder="Аренда звукового комплекса" aria-label="Наименование"><input data-it="description" value="${esc(it.description||'')}" placeholder="подробности для спецификации" aria-label="Описание"><input data-it="unit" list="docs-units" value="${esc(it.unit)}" aria-label="Единица"><input data-it="qty" type="number" min="0" step="any" value="${esc(it.qty)}" aria-label="Количество"><input data-it="price" type="number" min="0" step="any" value="${esc(it.price)}" aria-label="Цена"><b data-sum>${G.money((+it.qty||0)*(+it.price||0))}</b><button class="icon-btn danger" data-rm aria-label="Удалить позицию">×</button><div class="docs-item-form"><label for="contract-form-${i}">В тексте договора</label><input id="contract-form-${i}" data-it="contractName" value="${esc(it.contractName||'')}" placeholder="${esc(report.rows[i]?.contractText||'Укажите формулировку для договора')}" aria-label="Формулировка в договоре"><small data-contract-source></small><div class="docs-item-actions"><button type="button" class="link" data-remember-subject>Запомнить формулировку</button><button type="button" class="link" data-forget-subject>Забыть сохраненную</button></div></div></div>`).join('')+`<datalist id="docs-units">${UNITS.map(u=>`<option value="${u}">`).join('')}</datalist>`;
      itemsEl.querySelectorAll('[data-it]').forEach(el=>el.oninput=()=>{
        const it=d.items[+el.closest('[data-i]').dataset.i],key=el.dataset.it;
        it[key]=el.type==='number'?+el.value:el.value;
        if(key==='contractName')(it.estimateOverrides??={}).contractName=true;
        el.closest('[data-i]').querySelector('[data-sum]').textContent=G.money((+it.qty||0)*(+it.price||0));changed();
      });
      itemsEl.querySelectorAll('[data-rm]').forEach(button=>button.onclick=()=>{d.items.splice(+button.closest('[data-i]').dataset.i,1);drawItems();changed();});
      itemsEl.querySelectorAll('[data-remember-subject]').forEach(button=>button.onclick=()=>{
        try{
          const it=d.items[+button.closest('[data-i]').dataset.i];
          data.subjectDictionary=rememberSubjectForm(data.subjectDictionary,it,d.type);
          changed();ctx.toast('Формулировка сохранена для такого же наименования и типа сделки.');
        }catch(error){ctx.toast(error.message);}
      });
      itemsEl.querySelectorAll('[data-forget-subject]').forEach(button=>button.onclick=()=>{
        const it=d.items[+button.closest('[data-i]').dataset.i],key=dictionaryKey(it.name,d.type);
        data.subjectDictionary=data.subjectDictionary.filter(entry=>entry.key!==key);
        changed();ctx.toast('Подсказка удалена из словаря. Ручная формулировка позиции сохранится, автоматическая пересчитается.');
      });
    };
    let previewTimer,previewRequest=0;
    const previewTarget=main.querySelector('[data-document-preview]');
    const scheduleDocumentPreview=()=>{
      clearTimeout(previewTimer);const request=++previewRequest;
      if(step!==2)return;
      if(!previewTarget.childElementCount)previewTarget.textContent='Готовим текст документов…';
      previewTimer=setTimeout(async()=>{
        if(!previewTarget.isConnected||request!==previewRequest)return;
        const snapshot=structuredClone({...withEstimateSections(d,data.estimates),projectInfo:fileProject(d)});
        try{
          const result=await buildDocumentPreview(snapshot,structuredClone(party(d.customerId)),structuredClone(party(d.executorId)),data.templates);
          if(!previewTarget.isConnected||request!==previewRequest)return;
          previewTarget.innerHTML=result.messages.map(message=>`<p class="docs-warn">${esc(message)}</p>`).join('')+result.documents.map(doc=>`<section class="docs-text-preview" data-preview-kind="${doc.kind}"><h3>${doc.title}${doc.custom?' · ваш шаблон':''}</h3>${doc.excerpts.length?doc.excerpts.map(text=>`<p class="docs-preview-text" data-preview-excerpt>${esc(text)}</p>`).join(''):'<p class="docs-note">Откройте полный текст для проверки формулировок этого шаблона.</p>'}<details><summary>Полный текст ${doc.kind==='contract'?'договора':doc.kind==='act'?'акта':'счета'}</summary><div class="docs-preview-full">${doc.paragraphs.map(text=>`<p class="docs-preview-text">${esc(text)}</p>`).join('')}</div></details></section>`).join('');
        }catch(error){if(previewTarget.isConnected&&request===previewRequest)previewTarget.textContent=error.message;}
      },250);
    };
    main.querySelector('[data-document-preview-panel]').hidden=step!==2;
    const changed=(save=true)=>{
      applyProjectDefaults(d,sourceFolder(d),data.deals,projectDocumentYear(d),sourceFolder(d),data.subjectDictionary);
      showSection();
      for(const key of ['subject','date','deadline','period','customerId']){const el=main.querySelector('[data-f='+key+']');if(el&&el!==document.activeElement)el.value=d[key]||'';}
      main.querySelector('h1').textContent=d.subject||'Новая сделка';
      if(save){d.updatedAt=new Date().toISOString();persist();}
      const c=party(d.customerId),e=party(d.executorId),total=G.sumItems(d.items),report=subjectReport();
      const ready=d.items.length&&d.items.every(it=>String(it.name||'').trim());
      main.querySelector('[data-subject-preview]').textContent=report.text||'Добавьте наименования позиций.';
      main.querySelector('[data-subject-warnings]').innerHTML=report.warnings.map(text=>`<li>${esc(text)}</li>`).join('');
      main.querySelector('[data-use-subject]').disabled=!ready;
      main.querySelector('[data-use-subject]').textContent=d.subjectMode==='auto'?'Пересобрать автоматически':'Подставить в предмет договора';
      main.querySelector('[data-freeze-subject]').hidden=d.subjectMode!=='auto';
      main.querySelector('[data-subject-mode]').textContent=d.subjectMode==='auto'?'Автоматически — из позиций'+(d.folderId?' и карточки проекта за '+projectDocumentYear(d)+' год.':'.'):d.subjectMode==='manual'?'Ручной текст. Автоматические изменения отключены.':'Сохраненный текст существующего договора. Кнопка под спецификацией включает автозаполнение.';
      const purposeDeal=payment?paymentView():d,purposeExecutor=payment?PR.paymentRecordParties(data,payment).executor:e,purposeProject=payment?purposeDeal.projectInfo:fileProject(d);
      main.querySelector('[data-subject-payment-title]').textContent=payment?'Назначение выбранного ПП'+(payment.paymentNumber?' № '+payment.paymentNumber:'')+':':'Предварительное назначение нового ПП:';
      main.querySelector('[data-subject-payment-preview]').textContent=PP.paymentVariant(purposeExecutor)?PP.paymentPurpose(purposeDeal,purposeExecutor,purposeProject):'Платежное поручение доступно для организаций, ИП и самозанятых.';
      const purposeLength=PP.paymentPurpose(purposeDeal,purposeExecutor,purposeProject).length;
      main.querySelector('[data-subject-payment-note]').textContent=(purposeDeal.paymentPurpose?'Используется ручное назначение платежа. ':payment?'Используются сохраненные реквизиты этого ПП. ':'Назначение сформировано из текущего предмета. ')+(PP.paymentVariant(purposeExecutor)?purposeLength+' из 210 символов'+(purposeLength>210?'. Сократите назначение в разделе платежного поручения.':'.'):'');
      itemsEl.querySelectorAll('[data-i]').forEach(row=>{
        const index=+row.dataset.i,it=d.items[index],info=report.rows[index];
        row.querySelector('[data-it=contractName]').placeholder=info?.contractText||'Укажите формулировку для договора';
        row.querySelector('[data-contract-source]').textContent=String(it.contractName||'').trim()?'Ваша формулировка для этой позиции.':remembered(it)?'Используется сохраненная формулировка.':info?.warning||'Автоматическая форма. Название в спецификации останется исходным.';
        row.querySelector('[data-remember-subject]').disabled=!String(it.name||'').trim()||!String(it.contractName||'').trim();
        row.querySelector('[data-forget-subject]').hidden=!remembered(it);
      });
      for(const button of main.querySelectorAll('[data-reset-project-field]')){
        const card=fileProject(d),key=button.dataset.resetProjectField;
        button.hidden=key==='date'?!card.startDate:key==='deadline'?!card.endDate:!(card.startDate&&card.endDate);
      }
      scheduleDocumentPreview();
      main.querySelector('[data-total]').textContent=`Итого: ${G.money(total)} ₽${e?' · '+G.vatLine(total,e):''}`;
      main.querySelector('[data-exec-note]').textContent=e?`${G.PARTY_KINDS[e.kind]}: ${KIND_HINT[e.kind]}.`:'';
      const selected=G.contractTemplateInfo(d,e);if(selected&&data.templates?.[G.templateName('contract',d,e)]){selected.title+=' · загруженный шаблон';selected.payment='Условия оплаты указаны в загруженном шаблоне. Проверьте их в скачанном договоре.';}
      const templateText=selected?'Шаблон: '+selected.title+'.':e?'Для ИП и организаций доступны услуги и поставка. Для самозанятого и физлица по ГПХ — услуги. Тип сделки выбирается на шаге 2.':'Шаблон подбирается по статусу контрагента и типу сделки.';
      main.querySelector('[data-template-selection]').textContent=templateText;
      main.querySelector('[data-download-template]').textContent=selected?templateText:'';
      main.querySelector('[data-template-terms]').textContent=selected?selected.payment+' Условия закреплены в выбранном шаблоне.':templateText;
      const w=[...G.checkDeal(d,c,e),...(d.subjectMode==='auto'?report.warnings:[])],availability=G.contractAvailability(d,c,e),issue=availability?.message||'';
      const checks=issue?['Договор пока недоступен. Причина и следующий шаг — в блоке «Файлы документов».',...w]:w;
      main.querySelector('[data-step-hint]').textContent=step===3?(issue?'Договор пока недоступен':w.filter(x=>!/черновик|НДФЛ/.test(x)).length?'Проверьте замечания перед сохранением':'Документы готовы'):`Шаг ${step} из 3 · изменения сохраняются автоматически`;
      main.querySelector('[data-checks]').innerHTML=checks.map(x=>`<li class="${/черновик|НДФЛ/.test(x)?'info':'warn'}">${esc(x)}</li>`).join('')||'<li class="ok">Все проверено: реквизиты, суммы и даты сходятся.</li>';
      const pv=paymentView(),paymentParties=payment?PR.paymentRecordParties(data,payment):{customer:c,executor:e},pc=paymentParties.customer,pe=paymentParties.executor,ppProject=payment?pv.projectInfo:fileProject(d);
      const ppIssues=payment?PP.paymentIssues(pv,pc,pe,ppProject,PR.paymentRegistryRows(data),data.parties):['Создайте отдельное платежное поручение.'],ppPanel=main.querySelector('[data-payment-panel]');ppPanel.hidden=step!==3||(!payment&&!PP.paymentVariant(e));
      main.querySelector('[data-create-payment]').disabled=!PP.paymentVariant(e);
      main.querySelector('[data-payment-kind]').textContent=PP.paymentVariant(pe)==='npd'?'Самозанятый · по образцу ПП № 24. Реквизиты сохранены в этом ПП.':'Организация / ИП · по образцу ПП № 27. Реквизиты сохранены в этом ПП.';
      const safePaymentRecommendation=x=>{try{return PP.nextPaymentNumber(x,PR.paymentRegistryRows(data),data.parties);}catch{return '—';}};
      const rec=main.querySelector('[data-payment-recommendation]');
      rec.textContent=payment&&pv.customerId?'Рекомендуемый номер: '+safePaymentRecommendation({...pv,id:payment.id})+(PP.paymentNumberTaken({...pv,id:payment.id},PR.paymentRegistryRows(data),data.parties)?' · Номер уже используется. Можно оставить его.':''):'Создайте ПП для рекомендации номера.';
      renderPaymentRegister();syncRegisterLayout();
      main.querySelector('[data-payment-preview]').textContent=payment?PP.paymentPurpose(pv,pe,ppProject):'';
      main.querySelector('[data-payment-issues]').innerHTML=ppIssues.map(x=>'<li class="warn">'+esc(x)+'</li>').join('')||'<li class="ok">Платежное поручение готово к скачиванию.</li>';
      main.querySelector('[data-f=paymentPurpose]').placeholder=PP.paymentDescription(pv,pe,ppProject);
      main.querySelector('[data-f=paymentAmount]').placeholder=String(total);
      const set=[...G.documentSet(e)];if(payment&&!set.some(doc=>doc.id==='payment'))set.push({id:'payment',title:'Платежное поручение'});
      const folder=sourceFolder(d);
      const canUseDrive=hosted && folder?.organization==='МАНТ',canPaymentDrive=hosted&&ppProject?.organization==='МАНТ';
      const output=main.querySelector('[data-out]');
      const linked=contractLink(d.id);
      const linkedControls=linked?`<div class="drive-contract-controls"><a target="_blank" rel="noopener" href="https://docs.google.com/document/d/${esc(linked.file)}/edit">Открыть связанный договор ↗</a><p role="status" data-contract-status="${esc(d.id)}">${esc(DT.contractSyncMessage(linked))}</p><button type="button" class="btn" data-refresh-contract>Обновить оформление на Google Диске</button><button type="button" class="link" data-unlink-contract>Отвязать договор</button></div>`:'';
      if (set.length && (c||payment&&pc)) {
        const documents=set.filter(doc=>doc.id==='payment'?(payment?pc&&pe:c&&e):c&&e&&(doc.id!=='contract'||!issue));
        output.innerHTML=(issue?`<div class="docs-contract-issue" role="status"><b>Договор пока недоступен</b><p>${esc(issue)}</p><button class="btn" data-fix-contract>${esc(availability.action)}</button></div>`:'')+
          documents.map(doc=>`<section class="doc-export-row" aria-label="${esc(doc.title)}">
            <div><strong>${esc(doc.title)}</strong><small>${esc(documentFilename(doc.id,doc.id==='payment'?pv:d,doc.id==='payment'?pe:e,doc.id==='payment'?ppProject:fileProject(d),data.parties))}</small></div>
            <div class="docs-buttons"><button type="button" class="btn" data-make="${doc.id}" data-destination="computer">Скачать на компьютер</button>
            ${(doc.id==='payment'?canPaymentDrive:canUseDrive)&&(doc.id!=='contract'||!linked)?`<button type="button" class="btn" data-make-drive="${doc.id}" data-destination="drive">Сохранить на Google Диск</button>`:''}</div>
            ${canUseDrive&&doc.id==='contract'?(linked?linkedControls:`<details class="drive-contract-controls"><summary>Привязать существующий Google Документ</summary><label class="field"><span>Ссылка на рабочий договор</span><input type="url" data-contract-url placeholder="https://docs.google.com/document/d/…"></label><button type="button" class="btn" data-link-contract>Привязать договор</button></details>`):''}
          </section>`).join('');
        if (hosted && !canUseDrive && !canPaymentDrive) {
          const note=document.createElement('p');
          note.className='docs-note';
          note.textContent=folder?'Сохранение на Google Диск доступно для проектов МАНТ.':'Чтобы сохранить файл на Google Диск, выберите папку проекта МАНТ на первом шаге.';
          output.append(note);
        }
      } else {
        output.innerHTML='<p class="home-empty">Выберите заказчика и исполнителя.</p>';
      }
      if(linked&&!output.querySelector('[data-unlink-contract]'))output.insertAdjacentHTML('afterbegin',linkedControls);
      if(canUseDrive&&e&&set.length){
        const archive=document.createElement('details');archive.className='drive-contract-controls';
        archive.innerHTML=`<summary>Папка комплекта на Диске</summary><p>${esc([projectDocumentYear(d),...archivePath(d,e,archiveNameForDeal(d,contractLink(d.id)))].join(' → '))}</p><label class="field"><span>Название папки контрагента</span><input maxlength="160" placeholder="${esc(archivePath({...d,archiveFolderName:''},e).at(-1))}" value="${esc(d.archiveFolderName||'')}"><small>Если у папки на Диске другое название, укажите его точно, например «Байлык (поставка)».</small></label>`;
        output.prepend(archive);
        mountDealDirectory(archive,d,e);
        archive.querySelector('input').onchange=ev=>{d.archiveFolderName=ev.target.value.trim();persist();archive.querySelector('p').textContent=[projectDocumentYear(d),...archivePath(d,e,archiveNameForDeal(d,contractLink(d.id)))].join(' → ');};
      }
      const refreshButton=output.querySelector('[data-refresh-contract]');
      if(refreshButton)refreshButton.onclick=async()=>{
        if(!confirm('Заменить содержимое и оформление связанного договора актуальным шаблоном? Ссылка останется прежней. Подписанные документы обновлять нельзя.'))return;
        refreshButton.disabled=true;
        try{
          await flush();
          if(!c||!e||issue)throw Error('Проверьте готовность договора.');
          const entry=data.templates?.[G.templateName('contract',d,e)];
          const blob=await G.contractDocx({...withEstimateSections(d,data.estimates),projectInfo:fileProject(d)},c,e,entry?await templateBytes(entry):undefined);
          const projection=await contractParagraphs(blob);
          const result=await saveToDrive(blob,documentFilename('contract',d,e,fileProject(d),data.parties),d.folderId,projectDocumentYear(d),{deal:d.id,kind:'contract',revision:currentDocsRevision(),refreshFormatting:true,file:linked.file,...projection});
          if(!result.id||!result.contractLinks)throw Error('Сервер не подтвердил обновление.');
          rememberContractLinks(result.contractLinks);ctx.toast('Оформление договора обновлено. Ссылка сохранена.');changed(false);
        }catch(err){ctx.toast(err.message);}finally{refreshButton.disabled=false;}
      };
      for(const action of ['link','unlink']){
        const button=output.querySelector('[data-'+action+'-contract]');
        if(button)button.onclick=async()=>{
          const url=output.querySelector('[data-contract-url]')?.value.trim();
          if(action==='link'&&!url)return ctx.toast('Вставьте ссылку на Google Документ.');
          if(!confirm(action==='link'?'Связать этот оригинал с договором? Будущие исправления на сайте попадут в него автоматически.':'Остановить синхронизацию? Документ останется на Диске.'))return;
          button.disabled=true;
          try{
            await flush();
            const projection=action==='link'?(await contractSnapshots(data,[{deal:d.id}]))[d.id]:null;
            if(projection?.error)throw Error(projection.error);
            const result=await driveApi('contract-'+action,{deal:d.id,project:d.folderId,year:projectDocumentYear(d),url,...projection,revision:currentDocsRevision(),file:linked?.file});
            rememberContractLinks(result.contractLinks);changed(false);
          }catch(err){ctx.toast(err.message);}finally{button.disabled=false;}
        };
      }
      main.querySelector('[data-fix-contract]')?.addEventListener('click',()=>{
        if(availability.party){editing={kind:'party',id:d[availability.party],returnTo:id};renderParty(main,editing.id);return;}
        editing.step=availability.step;renderDeal(main,id);
        const target=main.querySelector(availability.field==='type'?'[data-type]':`[data-f="${availability.field}"]`);target?.scrollIntoView({block:'center'});target?.focus();
      });
      output.querySelectorAll('[data-destination]').forEach(button=>{
        button.onclick=async()=>{
          button.disabled=true;
          const kind=button.dataset.make||button.dataset.makeDrive;
          try {
            let deal,customer,executor;
            if(kind==='payment'){
              if(!payment){
                ppPanel.open=true;ppPanel.scrollIntoView({block:'start'});
                main.querySelector('[data-create-payment]')?.focus();
                ctx.toast('Сначала создайте платежное поручение.');
                return;
              }
              let record=data.paymentOrders.find(p=>p.id===payment.id);
              if(button.dataset.destination==='drive'&&PR.paymentRequisitesChanged(data,record)){
                // Evaluate the current cards without changing this payment's signed snapshot.
                const candidate=structuredClone(data);
                PR.refreshPaymentRecord(candidate,candidate.paymentOrders.find(p=>p.id===record.id));
                const fresh=candidate.paymentOrders.find(p=>p.id===record.id);
                const freshView=PR.paymentRecordView(candidate,fresh),freshParties=PR.paymentRecordParties(candidate,fresh);
                const freshIssues=PP.paymentIssues(freshView,freshParties.customer,freshParties.executor,freshView.projectInfo,PR.paymentRegistryRows(candidate),candidate.parties);
                if(!freshIssues.length&&confirm('В карточках сторон есть обновленные реквизиты. Применить их к этому ПП и сохранить файл? Номер, дата, сумма и ручное назначение сохранятся.')){
                  await commitDocuments(next=>PR.refreshPaymentRecord(next,next.paymentOrders.find(p=>p.id===record.id)));
                  record=data.paymentOrders.find(p=>p.id===payment.id);
                }
              }
              deal=PR.paymentRecordView(data,record);
              ({customer,executor}=PR.paymentRecordParties(data,record));
              const issues=PP.paymentIssues(deal,customer,executor,deal.projectInfo,PR.paymentRegistryRows(data),data.parties);
              if(issues.length){
                ppPanel.open=true;
                ppPanel.scrollIntoView({block:'start'});
                main.querySelector(PR.paymentRequisitesChanged(data,record)?'[data-refresh-payment]':'[data-f=paymentNumber]')?.focus();
                ctx.toast('ПП не сохранено: '+issues.slice(0,3).join(' ')+(PR.paymentRequisitesChanged(data,record)?' Нажмите «Обновить реквизиты из договора».':''));
                return;
              }
            }else{
              deal=d;customer=c;executor=e;
            }
            await flush();
            await make(kind,structuredClone(deal),structuredClone(customer),structuredClone(executor),w,button.dataset.destination);
            if(button.dataset.destination==='drive'&&kind==='contract')changed(false);
            if(kind==='payment')renderDeal(main,id);
          } catch (err) {
            ctx.toast(err.message);
          } finally {
            button.disabled=false;
          }
        };
      });
    };
    main.querySelector('[data-next-contract-number]').onclick=()=>{if(!d.folderId)return ctx.toast('Сначала выберите папку проекта.');d.number=nextContractNumber(d,data.deals,fileProject(d));(d.projectDefaults??={}).number=d.number;main.querySelector('[data-f=number]').value=d.number;changed();};
    main.querySelector('[data-create-payment]').onclick=async event=>{
      const button=event.currentTarget;button.disabled=true;
      try{const paymentId=uid();await commitDocuments(next=>PR.createPaymentRecord(next,next.deals.find(x=>x.id===id),{id:paymentId,date:today()}));editing.paymentId=paymentId;editing.paymentOpen=true;renderDeal(main,id);main.querySelector('[data-f=paymentNumber]')?.focus();}
      catch(error){ctx.toast(error.message);}finally{button.disabled=false;}
    };
    main.querySelector('[data-payment-select]').onchange=async event=>{try{await flush();editing.paymentId=event.target.value;editing.paymentOpen=true;renderDeal(main,id);}catch(error){ctx.toast(error.message);}};
    main.querySelector('[data-refresh-payment]').onclick=async()=>{
      if(!payment||!confirm('Обновить реквизиты сторон, предмет и основание по текущему договору? Номер, дата, сумма и ручное назначение этого ПП сохранятся.'))return;
      try{await commitDocuments(next=>PR.refreshPaymentRecord(next,next.paymentOrders.find(p=>p.id===payment.id)));editing.paymentOpen=true;renderDeal(main,id);ctx.toast('Реквизиты этого ПП обновлены.');}catch(error){ctx.toast(error.message);}
    };
    main.querySelector('[data-next-payment-number]').onclick=()=>{
      if(!payment)return;const view=paymentView();if(!view.customerId)return ctx.toast('Сначала выберите нашу организацию.');
      try{payment.paymentDate ||= today();payment.paymentNumber=PP.nextPaymentNumber({...view,id:payment.id,paymentDate:payment.paymentDate},PR.paymentRegistryRows(data),data.parties);payment.updatedAt=new Date().toISOString();main.querySelector('[data-f=paymentNumber]').value=payment.paymentNumber;main.querySelector('[data-f=paymentDate]').value=payment.paymentDate;persist();changed(false);}catch(error){ctx.toast(error.message);}
    };
    main.querySelector('[data-payment-today]').onclick=()=>{if(!payment)return;payment.paymentDate=today();payment.updatedAt=new Date().toISOString();main.querySelector('[data-f=paymentDate]').value=payment.paymentDate;persist();changed(false);};
    main.querySelectorAll('[data-f]').forEach(el=>el.oninput=()=>{
      const key=el.dataset.f;
      if(PR.PAYMENT_FIELDS.includes(key)){if(!payment)return;payment[key]=el.type==='number'?+el.value:el.value;payment.updatedAt=new Date().toISOString();persist();changed(false);return;}
      d[key]=el.type==='number'?+el.value:el.value;if(key==='executorId')resetArchiveDestination(d);
      if(['subject','date','deadline','period','customerId'].includes(key))(d.projectOverrides??={})[key]=true;
      if(key==='subject')d.subjectMode='manual';
      if(key==='projectId'){d.taskId='';persist();renderDeal(main,id);return;}
      if(key==='folderId'){
        const assigned=sourceFolder(d)?.workspaceProjectId;
        if(assigned&&!d.taskId&&!d.projectId)d.projectId=assigned;
        applyProjectDefaults(d,sourceFolder(d),data.deals,dealYear(d),sourceFolder(d),data.subjectDictionary);
        persist();renderDeal(main,id);return;
      }
      changed();
    });
    main.querySelectorAll('select[data-f]').forEach(el=>el.onchange=el.oninput);
    const profileYear=main.querySelector('[data-profile-year]'),applyYear=main.querySelector('[data-apply-profile-year]');
    if(profileYear){
      profileYear.oninput=()=>{applyYear.disabled=!profileYear.validity.valid||!/^\d{4}$/.test(profileYear.value)||profileYear.value===String(projectDocumentYear(d));};
      applyYear.onclick=()=>{
        if(!profileYear.reportValidity()||applyYear.disabled)return;
        applyProjectDefaults(d,sourceFolder(d),data.deals,profileYear.value,sourceFolder(d),data.subjectDictionary);
        persist();renderDeal(main,id);ctx.toast('Применена карточка выбранного года. Проверьте номер договора и сроки.');
      };
    }
    main.querySelectorAll('[data-type]').forEach(button=>button.onclick=()=>{d.type=button.dataset.type;for(const it of d.items)if(!it.name&&!it.price)it.unit=d.type==='services'?'услуга':'штука';persist();renderDeal(main,id);});
    main.querySelector('[data-use-subject]').onclick=()=>{
      enableAutomaticSubject(d,sourceFolder(d),projectDocumentYear(d),data.subjectDictionary);
      changed();const field=main.querySelector('[data-f=subject]');field.value=d.subject;field.scrollIntoView({block:'center'});field.focus();
    };
    main.querySelector('[data-freeze-subject]').onclick=()=>{d.subjectMode='manual';(d.projectOverrides??={}).subject=true;changed();ctx.toast('Текущий предмет сохранен в ручном режиме.');};
    main.querySelectorAll('[data-reset-project-field]').forEach(button=>button.onclick=()=>{
      if(resetProjectField(d,button.dataset.resetProjectField,sourceFolder(d),projectDocumentYear(d)))changed();
    });
    main.querySelector('[data-paid]').onchange=e=>{d.paid=e.target.checked;changed()};
    main.querySelector('[data-add-item]').onclick=()=>{d.items.push({id:uid(),name:'',description:'',unit:d.type==='services'?'услуга':'штука',qty:1,price:0});drawItems();changed();itemsEl.querySelector('.docs-item:last-of-type input')?.focus()};
    main.querySelector('[data-new-exec]').onclick=e=>{e.preventDefault();const p={id:uid(),own:false,kind:'org',signerPosition:'директор',basis:'устава'};data.parties.push(p);d.executorId=p.id;resetArchiveDestination(d);persist();editing={kind:'party',id:p.id,returnTo:id};renderParty(main,p.id)};
    main.querySelector('[data-back]').onclick=()=>{editing=null;tab='deals';render(main)};
    main.querySelector('[data-del]').onclick=()=>removeDocument(main,'deal',d);
    const goStep=n=>{editing.paymentOpen=main.querySelector('[data-payment-panel]')?.open;editing.step=n;renderDeal(main,id);main.querySelector('.main-scroll').scrollTop=0;};
    main.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>goStep(+b.dataset.step));
    main.querySelector('[data-prev-step]').hidden=step===1;main.querySelector('[data-prev-step]').onclick=()=>goStep(step-1);
    main.querySelector('[data-next-step]').hidden=step===3;main.querySelector('[data-next-step]').textContent=step===2?'К документам':'Далее';main.querySelector('[data-next-step]').onclick=()=>goStep(step+1);
    main.querySelector('[data-source-task]')?.addEventListener('click',async()=>{try{await flush();ctx.openTask(d.taskId);}catch(e){ctx.toast(e.message);}});
    main.querySelector('[data-copy]').onclick=()=>{const copy=structuredClone(d);Object.assign(copy,{id:uid(),number:'',date:today(),deadline:'',period:'',invoiceNumber:'',invoiceDate:'',updNumber:'',updDate:'',actDate:'',paid:false,taskId:'',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});resetArchiveDestination(copy);delete copy.projectBinding;delete copy.projectInfo;copy.projectDefaults={date:copy.date};if(copy.customerId===projectCard(sourceFolder(copy),projectDocumentYear(copy)).customerId)copy.projectDefaults.customerId=copy.customerId;copy.projectOverrides={};if(copy.subjectMode==='auto')copy.projectDefaults.subject=copy.subject;else{copy.subjectMode='manual';copy.projectOverrides.subject=true;}applyProjectDefaults(copy,sourceFolder(copy),data.deals,projectDocumentYear(copy),sourceFolder(copy),data.subjectDictionary);delete copy.estimateId;for(const key of Object.keys(copy))if(key.startsWith('payment'))delete copy[key];copy.items=copy.items.map(i=>{const item={...i,id:uid()};delete item.estimateId;delete item.estimateItemId;delete item.estimateDefaults;delete item.estimateOverrides;return item;});data.deals.unshift(copy);editing={kind:'deal',id:copy.id,step:2};persist();render(main);ctx.toast('Копия создана. Проверьте номер, сроки и стоимость.');};
    main.querySelector('[data-new-own]').onclick=()=>{const p={id:uid(),own:true,kind:'org',signerPosition:'директор',basis:'устава'};data.parties.push(p);d.customerId=p.id;persist();editing={kind:'party',id:p.id,returnTo:id};renderParty(main,p.id);};
    for(const [key,field] of [['own','customerId'],['exec','executorId']])main.querySelector(`[data-edit-${key}]`).onclick=()=>{if(!party(d[field]))return ctx.toast('Сначала выберите сторону');editing={kind:'party',id:d[field],returnTo:id};renderParty(main,d[field]);};
    main.querySelector('[data-source-estimate]')?.addEventListener('click',()=>{editing={kind:'estimate',id:d.estimateId,view:'estimate'};render(main);});
    main.querySelector('[data-refresh-estimate]')?.addEventListener('click',()=>{try{const e=data.estimates.find(e=>e.id===d.estimateId);if(!e)throw new Error('Смета не найдена.');const ids=new Set(d.items.filter(i=>i.estimateId===e.id).map(i=>i.estimateItemId));const issues=budgetIssues({...e,items:e.items.filter(i=>ids.has(i.id))});if(issues.length)throw new Error(issues.join(' '));if(!confirm('Обновить разделы, наименования, описания, единицы, количества и цены из сметы? Ручной заголовок раздела сохранится.'))return;d.items=refreshEstimateItems(d,e);persist();renderDeal(main,id);}catch(err){ctx.toast(err.message);}});
    mountDocumentChrome(main);drawItems();changed(false);
  }

  async function downloadBundle(deal){
    await flush();
    const snapshot=structuredClone(data),saved=snapshot.deals.find(d=>d.id===deal.id);
    if(!saved)throw Error('Договор не найден.');
    const c=snapshot.parties.find(p=>p.id===saved.customerId),e=snapshot.parties.find(p=>p.id===saved.executorId),project=fileProject(saved);
    const docs=G.documentSet(e).filter(doc=>doc.id!=='payment').map(doc=>({id:doc.id,kind:doc.id,title:doc.title,deal:structuredClone(saved),customer:c,executor:e,
      name:documentFilename(doc.id,saved,e,project,snapshot.parties),issues:G.checkDeal(saved,c,e),blocked:doc.id==='contract'&&!!G.contractAvailability(saved,c,e)}));
    for(const payment of PR.paymentsForDeal(snapshot,saved.id)){
      const view=PR.paymentRecordView(snapshot,payment),parties=PR.paymentRecordParties(snapshot,payment),issues=PP.paymentIssues(view,parties.customer,parties.executor,view.projectInfo);
      docs.push({id:'payment:'+payment.id,kind:'payment',title:'ПП'+(payment.paymentNumber?' № '+payment.paymentNumber:' без номера'),deal:view,...parties,
        name:documentFilename('payment',view,parties.executor,view.projectInfo,snapshot.parties),issues,blocked:issues.length>0});
    }
    if(!docs.length)throw Error('Выберите стороны договора, чтобы подготовить комплект.');
    const selected=await DT.chooseDocumentBundle(docs);if(!selected)return;
    await flush();
    if(!same(snapshot,data))throw Error('Документы изменились во время выбора. Откройте скачивание комплекта еще раз.');
    const files=[];
    for(const doc of docs.filter(doc=>selected.includes(doc.id))){
      if(doc.kind==='payment')await checkPaymentNumber(doc.deal.paymentId);
      files.push({name:doc.name,blob:await generateFile(doc.kind,doc.deal,doc.customer,doc.executor)});
    }
    const blob=await DT.buildDocumentBundle(files),name='Комплект '+(saved.number?'№ '+saved.number+' ':'')+shortCounterpartyName(e)+' ('+projectCode(project)+').zip';
    ctx.toast(await deliverDocument('computer',blob,name));
  }
  async function generateFile(kind,d,c,e){
    let blob;
    d.projectInfo=fileProject(d);
    const entry=['upd','payment'].includes(kind)?null:data.templates?.[G.templateName(kind,d,e)],buffer=entry?await templateBytes(entry):undefined;
    if(kind==='payment'){const issues=PP.paymentIssues(d,c,e,fileProject(d),data.deals,data.parties);if(issues.length)throw Error(issues.join('\n'));blob=await PP.paymentOrderXls(d,c,e,fileProject(d));}
    if(kind==='contract')blob=await G.contractDocx(withEstimateSections(d,data.estimates),c,e,buffer);
    if(kind==='invoice')blob=await G.invoiceDocx(d,c,e,buffer);
    if(kind==='act')blob=await G.actDocx(d,c,e,buffer);
    if(kind==='upd'){const url=new URL('./templates/upd.xlsx',import.meta.url);url.search=new URL(import.meta.url).search;const r=await fetch(url);if(!r.ok)throw new Error('Не найден шаблон УПД');blob=G.updXlsx(await r.arrayBuffer(),d,c,e)}
    if(!blob)throw new Error('Неизвестный вид документа.');return blob;
  }
  async function make(kind,d,c,e,warnings,destination){
    const serious=kind==='payment'?[]:warnings.filter(w=>!/черновик|НДФЛ/.test(w));
    if(serious.length&&!confirm(`Есть замечания (${serious.length}):\n\n• ${serious.slice(0,6).join('\n• ')}\n\nВсё равно ${destination==='drive'?'сохранить на Google Диск':'скачать на компьютер'}?`))return;
    if(kind==='payment')await checkPaymentNumber(d.paymentId||d.id);
    const blob=await generateFile(kind,d,c,e);
    const file=documentFilename(kind,d,e,fileProject(d),data.parties);
    const year=projectDocumentYear(d);
    const archive={deal:d.id,kind,documentId:kind==='payment'?d.paymentId:d.id,revision:currentDocsRevision(),path:archivePath(d,e,archiveNameForDeal(d,contractLink(d.id)))};
    if(destination==='drive'&&kind==='contract'){
      Object.assign(archive,await contractParagraphs(blob));
      const result=await saveToDrive(blob,file,d.folderId,year,archive);
      if(result.skipped)throw Error('Привяжите папку за '+year+' год в карточке проекта.');
      if(!result.id||!result.contractLinks)throw Error('Сервер не подтвердил привязку договора.');
      rememberContractLinks(result.contractLinks);ctx.toast('Договор сохранён. Дальнейшие исправления появятся в этом же файле.');
    }else ctx.toast(await deliverDocument(destination,blob,file,d.folderId,year,archive));
  }
  return {render,mountLinks,bindNewBoardProject,writeRoute,restoreRoute,flush,isPending:()=>dirty||pendingSaves>0,cancelRender(){renderGeneration++;disposePaymentRegister();},reset(){disposePaymentRegister();paymentRegisterOpen=false;editing=null;tab='deals';folderId='';folderYear='';folderOrg='';}};
}
