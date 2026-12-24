import {mountBudgetDrive} from './budget-drive.js?v=113';
import {projectCard,estimateWithProjectCard,synchronizeProjectDocuments,applyEstimateProjectDefaults} from './project-cards.js?v=113';
import {hosted,currentDocsRevision} from './workspace-store.js?v=113';
import {deliverDocument} from './google-drive.js?v=113';
import * as G from './docgen.js?v=113';
import {BUDGET_FORMATS,budgetFormat,budgetGroups,visibleBudgetGroups,budgetItemLinks,budgetItemContractTotal,lineAmount,projectDeals,registryRows,cofinancingTotal,requestedAmount,remapBudgetFormat,subsidyUpgradeAvailable} from './project-budget.js?v=113';
import {estimateDocx,registryDocx} from './project-docx.js?v=113';
import {projectCode,projectDocumentFilename} from './document-library.js?v=113';
import {importBudgetDocx} from './project-budget-import.js?v=113';
import {resolveSourcePrice} from './pearl-budget.js?v=113';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const units=['услуга','штука','комплект','набор','час','день','месяц','поездка','экземпляр','рубль'];
const field=(e,key,label,type='text')=>`<label class="field"><span>${label}</span><input data-budget-field="${key}" type="${type}" value="${esc(e[key]||'')}"></label>`;
export function renderProjectBudget(main,{estimate:e,folder,data,view='estimate',persist,flush,back,remove,onView,createDeal,openDeal,openParties,toast,reopen,refresh}){
 const currentEmptySubsidy=e.format==='competition'&&!e.items?.length&&!e.driveSections?.length&&e.sectionSchemaVersion!==2;
 if(currentEmptySubsidy)e.sectionSchemaVersion=2;
 if(synchronizeProjectDocuments(data)||currentEmptySubsidy)persist();
 let selected=new Set(),busy=false;
 let mobileLayout='cards';
 const canUseDrive=hosted && folder.organization==='МАНТ';
 const card=()=>projectCard(folder,e.year);
 const customer=()=>data.parties.find(p=>p.id===e.customerId);
 const save=()=>{e.updatedAt=new Date().toISOString();persist();};
 const links=()=>budgetItemLinks(e,data.deals);
 main.innerHTML=`<div class="main-scroll docs-page budget-page"><nav class="return-bar" aria-label="Навигация по документам"><button class="btn return-link" data-budget-back>К проекту «${esc(folder.name)}»</button></nav><div class="page-head"><div><small>${esc(folder.organization)} · ${esc(projectCode(folder))} · <span data-doc-save>Сохранено</span></small><h1>${view==='register'?'Реестр документов':'Смета проекта'}</h1><p>${esc(folder.name)} · ${esc(e.year)}</p></div><div class="docs-buttons"><button type="button" class="btn primary" data-budget-download data-destination="computer">Скачать на компьютер</button>
 ${canUseDrive?'<button type="button" class="btn" data-budget-drive data-destination="drive">Сохранить на Google Диск</button>':''}${view==='estimate'?'<button type="button" class="btn danger" data-budget-delete>Удалить смету с сайта</button>':''}</div></div><p class="docs-warn" data-budget-error hidden role="alert"></p><div class="docs-tabs"><button data-budget-view="estimate" class="${view==='estimate'?'active':''}">1. Смета</button><button data-budget-view="deals">2. Договоры</button><button data-budget-view="register" class="${view==='register'?'active':''}">3. Реестр</button></div>
 ${canUseDrive&&view==='estimate'?'<section class="home-panel" data-linked-budget></section>':''}
 <details class="home-panel" ${!e.items.length?'open':''}><summary>Оформление и реквизиты</summary><div class="docs-grid">
 ${field(e,'year','Год проекта','number')}<label class="field"><span>Наша организация</span><select data-budget-field="customerId"><option value="">Выберите организацию</option>${data.parties.filter(p=>p.own&&p.kind==='org').map(p=>`<option value="${esc(p.id)}" ${p.id===e.customerId?'selected':''}>${esc(G.partyShortTitle(p))}</option>`).join('')}</select><small>Реестр включает договоры этой организации в папке проекта за выбранный год. <button class="link" data-budget-parties>Добавить или изменить организацию</button></small></label>
 <label class="field"><span>Вид сметы</span><select data-budget-format>${[['competition','Субсидия'],['grant','Грант']].map(([k,title])=>`<option value="${k}" ${(e.format==='grant'?'grant':'competition')===k?'selected':''}>${title}</option>`).join('')}</select></label>${field(e,'heading','Заголовок сметы')}
 <label class="field wide"><span>Название проекта под заголовком сметы</span><textarea data-budget-field="subtitle" rows="2">${esc(e.subtitle||'')}</textarea></label><label class="field wide"><span>Название проекта в реестре</span><textarea data-budget-field="registryTitle" rows="2">${esc(e.registryTitle||'')}</textarea></label>
 ${field(e,'agreementNumber','Номер соглашения (для приложения)')}${field(e,'agreementDate','Дата соглашения','date')}<label class="check-row wide"><input type="checkbox" data-budget-sign-enabled ${estimateWithProjectCard(e,folder).signerEnabled?'checked':''}> Печатать должность и подпись в смете</label><label class="field"><span>Должность подписанта сметы</span><input data-budget-signer="signerPosition" value="${esc(card().signerPosition??e.signerPosition??'')}"></label><label class="field"><span>Инициалы и фамилия подписанта сметы</span><input data-budget-signer="signerName" value="${esc(card().signerName??e.signerName??'')}"></label><label class="check-row wide" data-second-sign-toggle><input type="checkbox" data-budget-second-sign-enabled ${estimateWithProjectCard(e,folder).secondSignerEnabled?'checked':''}> Добавить вторую подпись справа</label><label class="field"><span>Должность второго подписанта</span><input data-budget-signer="secondSignerPosition" value="${esc(card().secondSignerPosition??e.secondSignerPosition??'')}"></label><label class="field"><span>Инициалы и фамилия второго подписанта</span><input data-budget-signer="secondSignerName" value="${esc(card().secondSignerName??e.secondSignerName??'')}"></label><small class="wide">Организация и соглашение сохраняются в карточке проекта за ${esc(e.year)} год для связанных документов. Настройки подписи относятся только к смете.</small>
 ${subsidyUpgradeAvailable(e)?'<p class="docs-note wide">Эта смета создана по прежней форме. Позиции и суммы сохранятся, а старые категории без прямого соответствия нужно будет распределить по новым разделам. <button type="button" class="link" data-budget-upgrade>Перейти на 13 разделов субсидии</button></p>':''}
 </div></details><div data-budget-summary class="home-panel"></div><div data-budget-content></div></div>`;
 mountBudgetDrive(main.querySelector('[data-linked-budget]'),{estimate:e,flush,reopen,refresh});
 if(e.driveFile){
  for(const control of main.querySelectorAll('[data-budget-format],[data-budget-field=year],[data-budget-upgrade]'))control.disabled=true;
 }
 main.querySelector('[data-budget-back]').onclick=back;
 main.querySelector('[data-budget-parties]').onclick=openParties;
 main.querySelector('[data-budget-delete]')?.addEventListener('click',remove);
 main.querySelectorAll('[data-budget-view]').forEach(b=>b.onclick=()=>b.dataset.budgetView==='deals'?back():onView(b.dataset.budgetView));
 const errorPanel=main.querySelector('[data-budget-error]');
 const error=(message,anchor)=>{
  if(anchor?.isConnected)anchor.after(errorPanel);
  errorPanel.textContent=message;
  errorPanel.hidden=!message;
 };
 const summary=()=>{
  const total=G.sumItems(e.items),deals=projectDeals(e,data.deals),contractTotal=G.sumItems(deals.flatMap(d=>d.items||[])),difference=Math.round((total-contractTotal)*100)/100;
  main.querySelector('[data-budget-summary]').innerHTML=`<div class="budget-totals"><span>Смета <b>${G.money(total)} ₽</b></span><span>По договорам <b>${G.money(contractTotal)} ₽</b></span><span>${difference<0?'Превышение':'Остаток'} <b>${G.money(Math.abs(difference))} ₽</b></span></div>${e.format==='grant'?`<p>Софинансирование: <b>${G.money(cofinancingTotal(e.items))} ₽</b> · Запрашиваемая сумма: <b>${G.money(total-cofinancingTotal(e.items))} ₽</b></p>`:''}${card().amount!==undefined&&card().amount!==''?`<p>Сумма по карточке проекта: <b>${G.money(card().amount)} ₽</b> · Разница со сметой: ${G.money(Number(card().amount)-total)} ₽</p>`:''}<small>Договоры учитываются по папке, году и выбранной организации. Сумма договора считается один раз.</small>`;
 };
 const render=()=>{summary();view==='register'?renderRegister():renderEstimate();};
 main.querySelectorAll('[data-budget-field]').forEach(el=>{
  el.oninput=()=>{const key=el.dataset.budgetField;e[key]=el.value;if(['customerId','agreementNumber','agreementDate'].includes(key)){folder.profiles??={};folder.profiles[String(e.year)]??={};folder.profiles[String(e.year)][key]=el.value;delete (e.projectOverrides??={})[key];(e.projectDefaults??={})[key]=el.value;synchronizeProjectDocuments(data);}else if(['subtitle','registryTitle'].includes(key))(e.projectOverrides??={})[key]=true;save();summary();if(view==='register')renderRegister();};
  if(el.tagName==='SELECT'||el.dataset.budgetField==='year')el.onchange=()=>{el.oninput();selected.clear();if(el.dataset.budgetField==='year')return renderProjectBudget(main,{estimate:e,folder,data,view,persist,flush,back,remove,onView,createDeal,openDeal,openParties,toast,reopen,refresh});render();};
 });
 const saveSigner=(key,value)=>{folder.profiles??={};folder.profiles[String(e.year)]??={};folder.profiles[String(e.year)][key]=value;synchronizeProjectDocuments(data);save();};
 const signatureToggle=main.querySelector('[data-budget-sign-enabled]');
 const secondSignatureToggle=main.querySelector('[data-budget-second-sign-enabled]');
 const showSignerFields=()=>{
  main.querySelector('[data-second-sign-toggle]').hidden=!signatureToggle.checked;
  main.querySelectorAll('[data-budget-signer]').forEach(input=>{
   input.closest('label').hidden=!signatureToggle.checked||(input.dataset.budgetSigner.startsWith('second')&&!secondSignatureToggle.checked);
  });
 };
 secondSignatureToggle.onchange=()=>{showSignerFields();saveSigner('secondSignerEnabled',secondSignatureToggle.checked);};
 signatureToggle.onchange=()=>{showSignerFields();saveSigner('signerEnabled',signatureToggle.checked);};
 showSignerFields();
 main.querySelectorAll('[data-budget-signer]').forEach(el=>el.oninput=()=>saveSigner(el.dataset.budgetSigner,el.value));
 const changeFormat=(value,upgradeSubsidy=false)=>{
  const nextFormat=value==='grant'?'grant':'competition';
  if(e.driveSections?.length){error('У связанной сметы разделы задаются оригиналом Google Документа.');return;}
  if(upgradeSubsidy&&!subsidyUpgradeAvailable(e))return;
  const willChange=e.format!==nextFormat||upgradeSubsidy;
  if(willChange&&e.items.length&&!confirm('Применить новые разделы? Суммы и позиции сохранятся. Для старых категорий без точного совпадения потребуется вручную выбрать раздел. Продолжить?')){
   main.querySelector('[data-budget-format]').value=e.format==='grant'?'grant':'competition';return;
  }
  folder.profiles??={};folder.profiles[String(e.year)]??={};folder.profiles[String(e.year)].fundingType=nextFormat==='grant'?'grant':'subsidy';
  if(willChange)remapBudgetFormat(e,nextFormat);
  if(nextFormat==='competition'&&!e.items.length)e.sectionSchemaVersion=2;
  synchronizeProjectDocuments(data);e.format=nextFormat;e.heading=budgetFormat(e).heading;
  main.querySelector('[data-budget-field=heading]').value=e.heading;
  main.querySelector('[data-budget-upgrade]')?.closest('p').remove();save();render();
  if(e.items.some(item=>Number(item.section)<0))error('Часть позиций осталась без раздела. Выберите для них подходящий раздел из новой структуры.');
 };
 main.querySelector('[data-budget-format]').onchange=ev=>changeFormat(ev.target.value);
 main.querySelector('[data-budget-upgrade]')?.addEventListener('click',()=>changeFormat('competition',true));
 function renderEstimate(){
  const linked=links(),{sections,numbers}=budgetFormat(e),grant=e.format==='grant';
  const content=main.querySelector('[data-budget-content]');
  if(content.contains(errorPanel)){main.querySelector('.page-head').after(errorPanel);error('');}
  const contractLink=d=>{
   const executor=data.parties.find(p=>p.id===d.executorId);
   return `<button class="link" data-budget-deal="${esc(d.id)}">${esc(d.number?'№ '+d.number:'без номера')}</button> – ${esc(executor?G.partyTitle(executor):'Исполнитель не выбран')}`;
  };
  const updateAllocation=(item,node)=>{
   const contracts=linked.get(item.id)||[];
   node.hidden=!contracts.length;
   if(node.hidden)return;
   const amount=budgetItemContractTotal(e,item.id,contracts),remaining=Math.round((lineAmount(item)-amount)*100)/100;
   node.textContent=`По этой позиции в договорах: ${G.money(amount)} ₽. ${remaining<0?'Превышение':'Остаток'}: ${G.money(Math.abs(remaining))} ₽.${remaining<0?' Проверьте суммы в договорах.':''}`;
   node.classList.toggle('docs-warn',remaining<0);
  };
  const sectionLabel=index=>sections[index];
  const sectionPicker=(item,index)=>{
   const current=sections[item.section]===undefined?'Выберите раздел'+(item.previousSection?' (раньше: '+item.previousSection+')':''):sectionLabel(Number(item.section));
   return `<label class="budget-section-picker">
    <span class="budget-section-caption" aria-hidden="true">Раздел</span>
    <span class="budget-section-value" aria-hidden="true">${esc(current)}</span>
    <select data-budget-it="section" aria-label="Раздел позиции ${index+1}">
     <option value="-1">Выберите раздел</option>${sections.map((_,k)=>`<option value="${k}" ${+item.section===k?'selected':''}>${esc(sectionLabel(k))}</option>`).join('')}
    </select>
   </label>`;
  };
  const row=(i,n,number)=>`<tr data-budget-item="${esc(i.id)}"><td><label class="check-row"><input type="checkbox" data-budget-select aria-label="Выбрать позицию ${n+1}" ${selected.has(i.id)?'checked':''}><span><span class="budget-select-caption">Позиция </span>${number}<span class="budget-select-caption"> · ${linked.has(i.id)?'Включить еще в договор':'Включить в договор'}</span></span></label></td><td class="budget-name-cell" data-caption="Наименование и описание"><div class="budget-item-heading"><textarea data-budget-it="name" rows="2" aria-label="Наименование позиции ${n+1}" placeholder="Руководитель проекта">${esc(i.name)}</textarea>
    <button type="button" class="budget-item-remove" data-budget-remove aria-label="Удалить позицию ${n+1}" title="Удалить позицию"><span aria-hidden="true">×</span></button>
   </div><textarea data-budget-it="description" rows="2" aria-label="Описание позиции ${n+1}" placeholder="Описание работ или характеристики">${esc(i.description||'')}</textarea>${sectionPicker(i,n)}
   ${i.previousSection?`<small>Прежний раздел: ${esc(i.previousSection)}</small>`:''}${i.sourceConflict&&!i.sourceConflict.resolved?`<div class="docs-warn"><b>Уточните цену</b><p>В исходной смете цена ${G.money(i.sourceConflict.price)} ₽, сумма строки ${G.money(i.sourceConflict.total)} ₽. Введите верную цену или выберите вариант.</p><div class="docs-buttons">${i.qty>0?`<button class="btn" data-source-price="${Math.round(i.sourceConflict.total/i.qty*100)/100}">Цена ${G.money(i.sourceConflict.total/i.qty)} ₽ по сумме</button>`:''}<button class="btn" data-source-price="${i.sourceConflict.price}">Цена ${G.money(i.sourceConflict.price)} ₽ из документа</button><button class="btn" data-source-current>Подтвердить введенную цену</button></div></div>`:''}${linked.has(i.id)?`<p>${linked.get(i.id).length>1?'В договорах':'В договоре'}: ${linked.get(i.id).map(contractLink).join('; ')}</p>`:''}<p data-budget-allocation aria-live="polite" hidden></p></td><td data-caption="Ед. изм."><input data-budget-it="unit" aria-label="Единица позиции ${n+1}" list="budget-units" value="${esc(i.unit)}"></td><td data-caption="Количество"><input data-budget-it="qty" aria-label="Количество позиции ${n+1}" type="number" min="0.001" step="any" value="${esc(i.qty)}"></td><td data-caption="Цена, ₽"><input data-budget-it="price" aria-label="Цена позиции ${n+1}" type="number" min="0" step="0.01" value="${esc(i.price)}"></td><td class="budget-amount" data-caption="Сумма"><b data-budget-amount>${G.money(lineAmount(i))} ₽</b></td>${grant?`<td data-caption="Софинансирование, ₽"><input data-budget-it="cofinancing" aria-label="Софинансирование позиции ${n+1}" type="number" min="0" step="0.01" value="${esc(i.cofinancing||0)}"></td><td data-budget-requested data-caption="Запрашиваемая сумма">${G.money(requestedAmount(i))} ₽</td>`:''}</tr>`;
  const groups=visibleBudgetGroups(e),unassigned=e.items.filter(i=>!Number.isInteger(+i.section)||+i.section<0||+i.section>=sections.length);
  if(unassigned.length)groups.push({index:-1,name:'Выберите раздел для этих позиций',items:unassigned,total:G.sumItems(unassigned)});
  content.innerHTML=`<section class="home-panel budget-table-panel" data-mobile-layout="${mobileLayout}"><div class="home-panel-head"><h2>Позиции сметы</h2><div class="docs-buttons"><button class="btn" data-budget-import>Загрузить из Word</button><button class="btn" data-budget-add>+ Позиция</button></div></div><input type="file" data-budget-file accept=".docx" hidden><div data-budget-import-preview hidden></div><p>Отметьте позиции для нового договора. Одну позицию можно включить в несколько договоров с разными исполнителями.</p>
  <div class="budget-layout-switch docs-tabs" role="group" aria-label="Вид позиций сметы">${[['cards','Карточки'],['table','Таблица']].map(([id,label])=>`<button type="button" class="${id===mobileLayout?'active':''}" aria-pressed="${id===mobileLayout}" data-budget-layout="${id}">${label}</button>`).join('')}</div>
  ${!e.items.length?'<p class="budget-empty">В смете пока нет позиций. Добавьте первую или загрузите смету из Word.</p>':''}${e.items.some(i=>i.sourceConflict&&!i.sourceConflict.resolved)?'<p class="docs-warn" role="alert">В исходной смете есть расхождение цены и суммы. Уточните его перед скачиванием. <button class="btn" data-source-jump>Уточнить цену</button></p>':''}<div class="budget-table-scroll estimate-positions" role="region" aria-label="Редактируемая смета" tabindex="0"><table class="budget-table ${grant?'budget-table-grant':''}"><caption class="sr-only">Позиции и итоги сметы</caption><colgroup><col class="budget-col-number"><col class="budget-col-name"><col class="budget-col-unit"><col class="budget-col-qty"><col class="budget-col-price"><col class="budget-col-total">${grant?'<col class="budget-col-total"><col class="budget-col-total">':''}</colgroup><thead><tr><th scope="col">№</th><th scope="col">Наименование и описание</th><th scope="col">Ед. изм.</th><th scope="col">Кол-во</th><th scope="col">Цена, ₽</th><th scope="col">Сумма, ₽</th>${grant?'<th scope="col">Софинансирование, ₽</th><th scope="col">Запрашиваемая сумма, ₽</th>':''}</tr></thead>${groups.map(g=>`<tbody class="${g.items.length?'':'budget-empty-section'}"><tr class="budget-section-row"><th scope="rowgroup" colspan="5">${g.index>=0?g.number+'. ':''}${esc(g.name)}</th><td><b data-budget-section-total="${g.index}">${G.money(g.total)} ₽</b></td>${grant?`<td data-caption="Софинансирование" data-budget-section-cofinancing="${g.index}">${G.money(g.cofinancing||0)} ₽</td><td data-caption="Запрашиваемая сумма" data-budget-section-requested="${g.index}">${G.money(g.total-(g.cofinancing||0))} ₽</td>`:''}</tr>${g.items.map((i,k)=>row(i,e.items.indexOf(i),g.number?g.number+'.'+(k+1):'—')).join('')}</tbody>`).join('')}<tfoot><tr><th colspan="5" scope="row">Итого</th><td><b data-budget-grand-total>${G.money(G.sumItems(e.items))} ₽</b></td>${grant?`<td data-caption="Софинансирование" data-budget-grand-cofinancing>${G.money(cofinancingTotal(e.items))} ₽</td><td data-caption="Запрашиваемая сумма" data-budget-grand-requested>${G.money(G.sumItems(e.items)-cofinancingTotal(e.items))} ₽</td>`:''}</tr></tfoot></table></div><datalist id="budget-units">${units.map(u=>`<option value="${u}">`).join('')}</datalist></section>
 <section class="home-panel budget-create"><h2>Создать договор из сметы</h2><p data-budget-selected></p><label class="field"><span>Тип сделки</span><select data-budget-deal-type><option value="services">Услуги</option><option value="supply">Поставка</option></select></label><button class="btn primary" data-budget-create>Создать договор</button><small>На следующем шаге выберите исполнителя, номер и сроки. В спецификации укажите количество и цену для этого исполнителя: первоначально они копируются из сметы.</small></section>`;
  const panel=content.querySelector('.budget-table-panel');
  const layoutButtons=panel.querySelectorAll('[data-budget-layout]');
  for(const button of layoutButtons)button.onclick=()=>{
   mobileLayout=button.dataset.budgetLayout;
   panel.dataset.mobileLayout=mobileLayout;
   for(const option of layoutButtons){
    const active=option===button;
    option.setAttribute('aria-pressed',String(active));
    option.classList.toggle('active',active);
   }
  };
  const totals=()=>{for(const el of content.querySelectorAll('[data-budget-section-total]')){const section=+el.dataset.budgetSectionTotal;el.textContent=G.money(G.sumItems(e.items.filter(i=>section<0?(+i.section<0||+i.section>=sections.length):+i.section===section)))+' ₽';}if(grant){for(const el of content.querySelectorAll('[data-budget-section-cofinancing]')){const n=+el.dataset.budgetSectionCofinancing,items=e.items.filter(i=>n<0?(+i.section<0||+i.section>=sections.length):+i.section===n),co=cofinancingTotal(items);el.textContent=G.money(co)+' ₽';content.querySelector('[data-budget-section-requested="'+n+'"]').textContent=G.money(G.sumItems(items)-co)+' ₽';}content.querySelector('[data-budget-grand-cofinancing]').textContent=G.money(cofinancingTotal(e.items))+' ₽';content.querySelector('[data-budget-grand-requested]').textContent=G.money(G.sumItems(e.items)-cofinancingTotal(e.items))+' ₽';}content.querySelector('[data-budget-grand-total]').textContent=G.money(G.sumItems(e.items))+' ₽';};
  content.querySelector('[data-budget-import]').onclick=()=>content.querySelector('[data-budget-file]').click();
  content.querySelector('[data-budget-file]').onchange=async ev=>{
   const file=ev.target.files[0];if(!file||busy)return;
   busy=true;const button=content.querySelector('[data-budget-import]');button.disabled=true;button.textContent='Читаю Word…';error('');
   try{const result=await importBudgetDocx(file,e.format);showImport(result,file.name);}catch(err){error(err.message,button.closest('.home-panel-head'));}finally{busy=false;button.disabled=false;button.textContent='Загрузить из Word';ev.target.value='';}
  };
  function showImport(result,filename){
   const preview=content.querySelector('[data-budget-import-preview]');
   // Keep an existing estimate's format. New estimates adopt the detected one.
   const targetFormat=e.items.length?e.format:result.format,targetSections=BUDGET_FORMATS[targetFormat].sections;
   if(targetFormat!==result.format)for(const i of result.items)i.section=-1;
   preview.hidden=false;
   preview.innerHTML=`<section class="budget-import-panel" aria-label="Проверка загрузки Word"><h3>Проверка перед добавлением</h3><p>${esc(filename)} · Позиций: ${result.items.length} · Сумма по ценам: ${G.money(G.sumItems(result.items))} ₽</p><p>Разделы: ${BUDGET_FORMATS[targetFormat].title}. Проверьте строки и выберите разделы, которые не удалось распознать.</p>${result.warnings.map(w=>`<p class="docs-warn">${esc(w)}</p>`).join('')}<div class="budget-table-scroll" tabindex="0" role="region" aria-label="Предварительный просмотр Word"><table class="budget-table budget-import-table"><thead><tr><th>Наименование и описание</th><th>Раздел</th><th>Ед. изм.</th><th>Кол-во</th><th>Цена, ₽</th><th>Сумма, ₽</th></tr></thead><tbody>${result.items.map((i,n)=>`<tr><td><b>${esc(i.name)}</b><p class="budget-pre">${esc(i.description)}</p>${i.sourceConflict?'<small class="docs-warn">Цена не сходится с суммой в Word</small>':''}</td><td><small>${esc(i.sourceSection||'Раздел не найден')}</small><select data-import-section="${n}" aria-label="Раздел загружаемой позиции ${n+1}"><option value="-1">Выберите раздел</option>${targetSections.map((s,k)=>`<option value="${k}" ${i.section===k?'selected':''}>${budgetFormat(e).numbers?.[k]||k+1}. ${esc(s)}</option>`).join('')}</select></td><td>${esc(i.unit||'Не указана')}</td><td>${i.qty===null?'Не распознано':esc(i.qty)}</td><td>${i.price===null?'Не распознано':G.money(i.price)}</td><td>${i.qty===null||i.price===null?'—':G.money(lineAmount(i))}</td></tr>`).join('')}</tbody></table></div><p data-import-help role="status"></p><div class="docs-buttons"><button class="btn primary" data-import-apply>Добавить ${result.items.length} позиций в смету</button><button class="btn ghost" data-import-cancel>Отмена</button></div><small>${e.items.length?'Новые строки добавятся к текущим. Если файл уже загружали, повторная загрузка создаст дубли.':'До подтверждения данные сметы не меняются.'}</small></section>`;
   const ready=()=>{const missing=result.items.filter(i=>i.section<0).length;preview.querySelector('[data-import-apply]').disabled=!!missing;preview.querySelector('[data-import-help]').textContent=missing?`Осталось выбрать разделы: ${missing}.`:'Можно добавить строки. Ячейки можно будет отредактировать в смете.';};
   preview.querySelectorAll('[data-import-section]').forEach(el=>el.onchange=()=>{result.items[+el.dataset.importSection].section=+el.value;ready();});
   preview.querySelector('[data-import-cancel]').onclick=()=>{preview.hidden=true;preview.innerHTML='';};
   preview.querySelector('[data-import-apply]').onclick=async()=>{
    if(result.items.some(i=>i.section<0))return;
    if(!e.items.length){e.format=targetFormat;e.heading=budgetFormat(e).heading;main.querySelector('[data-budget-format]').value=e.format==='grant'?'grant':'competition';main.querySelector('[data-budget-field=heading]').value=e.heading;}
    e.items.push(...result.items.map(({sourceSection,...item})=>({...item,id:crypto.randomUUID()})));save();render();
    try{await flush();toast('Позиции из Word сохранены в смете');}catch(err){error(err.message,content.querySelector('.home-panel-head'));}
   };
   ready();preview.scrollIntoView({block:'start',behavior:'smooth'});
  }
  const selection=()=>{main.querySelector('[data-budget-selected]').textContent=`Выбрано позиций: ${selected.size}`;main.querySelector('[data-budget-create]').disabled=!selected.size;};
  content.querySelector('[data-budget-add]').onclick=()=>{e.items.push({id:crypto.randomUUID(),section:0,name:'',description:'',unit:'услуга',qty:1,price:0});save();renderEstimate();[...content.querySelectorAll('[data-budget-item]')].find(row=>row.dataset.budgetItem===e.items.at(-1).id).querySelector('[data-budget-it=name]').focus();};
  content.querySelectorAll('[data-budget-item]').forEach(row=>{
   const item=e.items.find(i=>i.id===row.dataset.budgetItem);
   const allocation=row.querySelector('[data-budget-allocation]');
   updateAllocation(item,allocation);
   row.querySelector('[data-budget-it=section]').onchange=ev=>{
    item.section=Number(ev.target.value);
    save();renderEstimate();
    const moved=content.querySelector(`[data-budget-item="${CSS.escape(item.id)}"] [data-budget-it=section]`);
    moved.focus({preventScroll:true});
    moved.closest('label').scrollIntoView({block:'nearest',inline:'nearest'});
   };
   row.querySelectorAll('input[data-budget-it],textarea[data-budget-it]').forEach(el=>{el.oninput=()=>{const k=el.dataset.budgetIt;item[k]=['qty','price','cofinancing'].includes(k)?(el.value===''?null:Number(el.value)):el.value;save();row.querySelector('[data-budget-amount]').textContent=G.money(lineAmount(item))+' ₽';if(grant)row.querySelector('[data-budget-requested]').textContent=G.money(requestedAmount(item))+' ₽';updateAllocation(item,allocation);summary();totals();};});
   row.querySelectorAll('[data-source-price]').forEach(b=>b.onclick=()=>{resolveSourcePrice(item,Number(b.dataset.sourcePrice));save();render();});
   row.querySelector('[data-source-current]')?.addEventListener('click',()=>{try{if(item.price===null||item.price==='')throw new Error('Введите цену.');resolveSourcePrice(item,Number(item.price));save();render();}catch(err){error(err.message,row.querySelector('[data-source-current]')?.closest('.docs-warn'));}});
   row.querySelector('[data-budget-select]').onchange=ev=>{ev.target.checked?selected.add(item.id):selected.delete(item.id);selection();};
   row.querySelector('[data-budget-remove]').onclick=()=>{if((item.name||linked.has(item.id))&&!confirm(`Удалить позицию${item.name?' «'+item.name+'»':''} из сметы? Существующие договоры сохранятся.`))return;e.items=e.items.filter(i=>i.id!==item.id);selected.delete(item.id);save();render();};
  });
  content.querySelectorAll('[data-budget-deal]').forEach(b=>b.onclick=()=>openDeal(b.dataset.budgetDeal));
  content.querySelector('[data-budget-create]').onclick=async()=>{if(busy)return;busy=true;try{error('');await flush();await createDeal([...selected],content.querySelector('[data-budget-deal-type]').value);}catch(err){error(err.message,content.querySelector('[data-budget-create]'));}finally{busy=false;}};
  content.querySelector('[data-source-jump]')?.addEventListener('click',()=>content.querySelector('[data-source-price]')?.scrollIntoView({block:'center',behavior:'smooth'}));
  totals();selection();
 }
 function renderRegister(){
  const rows=registryRows(e,data.deals,data.parties),content=main.querySelector('[data-budget-content]');
  content.innerHTML=`<section class="home-panel"><h2>Документы в реестре</h2><div class="docs-buttons">${[['invoice','Счета'],['contract','Договоры'],['act','Акты'],['upd','УПД']].map(([k,label])=>`<label class="check-row"><input type="checkbox" data-reg-type="${k}" ${(e.registerTypes||['invoice','contract']).includes(k)?'checked':''}>${label}</label>`).join('')}</div><p>Номера и даты берутся из текущих карточек сделок. Если отдельный номер счета не указан, используется номер договора. Для СЗН счет и УПД не добавляются.</p></section><section class="home-panel"><h2>Реестр за ${esc(e.year)} год</h2>${rows.map(r=>`<article class="budget-reg-row"><div><b>${r.number}. ${esc(r.name)}</b><p>${esc(r.counterparty)}</p><p class="budget-pre">${esc(r.documents)}</p>${r.issues.length?`<p class="docs-warn">${esc(r.issues.join('. '))}</p>`:''}</div><div><b>${G.money(r.total)} ₽</b><button class="btn" data-budget-deal="${esc(r.id)}">Открыть договор</button></div></article>`).join('')||'<p>В этой папке за выбранный год пока нет договоров.</p>'}</section>`;
  content.querySelectorAll('[data-reg-type]').forEach(el=>el.onchange=()=>{e.registerTypes=[...content.querySelectorAll('[data-reg-type]:checked')].map(x=>x.dataset.regType);save();renderRegister();});
  content.querySelectorAll('[data-budget-deal]').forEach(b=>b.onclick=()=>openDeal(b.dataset.budgetDeal));
 }
 const exportButtons=main.querySelectorAll('[data-destination]');
 exportButtons.forEach(button=>{
  button.onclick=async()=>{
   if (busy) return;
   busy=true;
   exportButtons.forEach(b=>b.disabled=true);
   error('');
   try {
    await flush();
    if (!e.customerId) throw new Error('Выберите нашу организацию в разделе «Оформление и реквизиты».');
    const year=e.year;
    if (!/^\d{4}$/.test(String(year))) throw new Error('Укажите год проекта.');
    const isRegister=view==='register';
    const name=projectDocumentFilename(isRegister?'register':'estimate',folder,year,e);
    const blob=isRegister
      ? await registryDocx(e,data.deals,data.parties,customer())
      : await estimateDocx({...estimateWithProjectCard(e,folder),officialName:e.officialName,externalCustomer:e.externalCustomer},customer());
    toast(await deliverDocument(button.dataset.destination,blob,name,folder.id,year,{kind:isRegister?'register':'estimate',documentId:e.id,revision:currentDocsRevision()}));
   } catch (err) {
    if (button.isConnected) {
     error(err.message,button.closest('.page-head'));
    } else {
     toast(err.message);
    }
   } finally {
    busy=false;
    exportButtons.forEach(b=>b.disabled=false);
   }
  };
 });
 render();
}
