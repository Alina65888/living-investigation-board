import {BUDGET_FORMATS,BUDGET_SECTION_SCHEMA_VERSION,budgetFormat,estimateHeading,matchBudgetSection,needsBudgetSectionUpgrade} from './project-budget.js?v=107';
import {projectCode,dealYear} from './document-library.js?v=107';
import {longDate,partyShortTitle,formatServicePeriod} from './docgen.js?v=107';
import {composeSubject} from './subject-grammar.js?v=107';
export const PROJECT_CUSTOMERS=['Министерство по делам молодежи Республики Татарстан','Министерство культуры Республики Татарстан','Министерство образования и науки Республики Татарстан'];
export const FUNDING_TYPES={subsidy:'Субсидия',grant:'Грант'};
export const fundingType=e=>e.fundingType||(e.format==='grant'?'grant':'subsidy');
export const projectCard=(folder,year)=>folder?.profiles?.[String(year)]||{};
export const resolvedProject=(folder,year)=>folder?{id:folder.id,name:folder.name,organization:folder.organization,code:projectCode(folder),year:String(year),...projectCard(folder,year)}:{};
const clean=s=>String(s||'').trim();
export const contractProjectName=card=>clean(card.contractName).replace(/^оказание\s+услуг(?:\s+по)?\s*/i,'');
export function nextContractNumber(deal,deals,folder){
 const year=dealYear(deal);if(!folder||!/^\d{4}$/.test(year))return '';
 const code=projectCode(folder);let max=0;
 for(const other of deals){
  if(other.id===deal.id||other.folderId!==folder.id||dealYear(other)!==year)continue;
  const match=clean(other.number).match(/^(\d+)(?:[-/]|$)/);
  if(match)max=Math.max(max,Number(match[1]));
 }
 return String(max+1).padStart(2,'0')+'-'+year.slice(-2)+'/'+code;
}
export function contractNumberTaken(deal,deals){
 const key=s=>clean(s).replace(/^№\s*/,'').replace(/\s+/g,'').replace(/^0+(?=\d)/,'').toUpperCase();
 if(!deal.folderId||!clean(deal.number)||/^(?:б[\/\s-]?н|без номера)$/i.test(clean(deal.number)))return false;
 return deals.some(d=>d.id!==deal.id&&d.folderId===deal.folderId&&dealYear(d)===dealYear(deal)&&key(d.number)===key(deal.number));
}
export const projectDocumentYear=deal=>deal.projectBinding?.folderId&&deal.projectBinding.folderId===deal.folderId?deal.projectBinding.year:dealYear(deal);
// These functions only propose text. Reading an older deal does not adopt a new
// grammatical rule, even when its old value resembles a generated description.
export function proposedSubject(deal,folder,year=projectDocumentYear(deal),dictionary=[]){
 return composeSubject(deal,resolvedProject(folder,year),dictionary).text;
}
export function projectServiceSubject(deal,folder,year=projectDocumentYear(deal),dictionary=[]){
 return proposedSubject({...deal,type:'services'},folder,year,dictionary);
}
export function enableAutomaticSubject(deal,folder,year=projectDocumentYear(deal),dictionary=[]){
 const result=composeSubject(deal,resolvedProject(folder,year),dictionary);
 deal.subjectMode='auto';deal.subjectVersion=1;deal.subject=result.text;
 (deal.projectDefaults??={}).subject=result.text;
 delete (deal.projectOverrides??={}).subject;
 return result;
}
function synchronizeSubject(deal,folder,year,dictionary){
 // The mode is an explicit opt-in on a new deal or via the rebuild button.
 // A legacy subject, including an empty field, is never silently migrated.
 if(deal.subjectMode!=='auto'||deal.subjectVersion!==1)return;
 const previous=deal.projectDefaults||{};
 if(deal.projectOverrides?.subject||(Object.hasOwn(previous,'subject')&&deal.subject!==previous.subject)){
  deal.subjectMode='manual';(deal.projectOverrides??={}).subject=true;return;
 }
 const value=proposedSubject(deal,folder,year,dictionary);
 deal.subject=value;(deal.projectDefaults??={}).subject=value;
}
function setLinked(record,key,value,{force=false,oldValue,preserveExisting=true}={}){
 if(value===undefined)return;
 const previous=record.projectDefaults||{},overrides=record.projectOverrides||{};
 const tracked=Object.hasOwn(previous,key);
 if(!force&&(overrides[key]||(tracked&&record[key]!==previous[key]&&record[key]!==oldValue))){
  (record.projectOverrides??={})[key]=true;return;
 }
 // An untracked existing date/text may belong to a signed or manually edited
 // document. Only empty fields or known defaults can acquire a project value.
 if(!force&&preserveExisting&&!tracked&&clean(record[key])&&record[key]!==oldValue)return;
 record[key]=value;(record.projectDefaults??={})[key]=value;
 if(force)delete (record.projectOverrides??={})[key];
}
export function resetProjectField(deal,key,folder,year=projectDocumentYear(deal)){
 const card=resolvedProject(folder,year);
 const values={date:card.startDate,deadline:card.endDate,customerId:card.customerId,
  period:card.startDate&&card.endDate?formatServicePeriod(`с ${longDate(card.startDate)} по ${longDate(card.endDate)}`):undefined};
 if(!Object.hasOwn(values,key)||values[key]===undefined)return false;
 setLinked(deal,key,values[key],{force:true});return true;
}
export function applyProjectDefaults(deal,folder,deals,year=projectDocumentYear(deal),oldFolder=folder,dictionary=[]){
 synchronizeSubject(deal,folder,year,dictionary);
 if(!folder)return deal;
 const card=resolvedProject(folder,year),old=deal.projectInfo||resolvedProject(oldFolder,year);
 // Date is a linked default, with the same manual override rule as the period.
 if(card.startDate||(Object.hasOwn(card,'startDate')&&old.startDate))setLinked(deal,'date',card.startDate||'');
 if(card.endDate||(Object.hasOwn(card,'endDate')&&old.endDate))setLinked(deal,'deadline',card.endDate||'');
 if(card.startDate&&card.endDate)setLinked(deal,'period',formatServicePeriod(`с ${longDate(card.startDate)} по ${longDate(card.endDate)}`));else if(old.startDate&&old.endDate)setLinked(deal,'period','');
 if(card.customerId)setLinked(deal,'customerId',card.customerId);
 if(!deal.number){deal.number=nextContractNumber(deal,deals,folder);(deal.projectDefaults??={}).number=deal.number;}
 deal.projectBinding={folderId:folder.id,year:String(year)};deal.projectInfo=card;
 return deal;
}
export function applyEstimateProjectDefaults(estimate,folder,oldFolder=folder,upgradeSubsidy=false){
 estimate.heading=estimateHeading(estimate);
 const card=resolvedProject(folder,estimate.year),old=estimate.projectInfo||resolvedProject(oldFolder,estimate.year);
 const format=card.fundingType==='grant'?'grant':card.fundingType==='subsidy'?'competition':null;
 // Older subsidy templates have their own sections. Saving the annual card is not a format upgrade.
 const sameSubsidy=format==='competition'&&estimate.format!=='grant';
 const explicitUpgrade=upgradeSubsidy&&format==='competition'&&needsBudgetSectionUpgrade(estimate);
 if(!estimate.driveFile&&!estimate.driveSections?.length&&format&&(estimate.format!==format||explicitUpgrade)&&
    (upgradeSubsidy||(!sameSubsidy&&(!estimate.projectInfo||old.fundingType!==card.fundingType)))){
  const previous=budgetFormat(estimate),next=BUDGET_FORMATS[format];
  for(const item of estimate.items||[]){const title=previous.sections[Number(item.section)]||item.previousSection||'';item.section=matchBudgetSection(title,next.sections);if(item.section<0)item.previousSection=title;else delete item.previousSection;}
  if(!estimate.heading||estimate.heading===previous?.heading)estimate.heading=next.heading;
  estimate.format=format;
  if(format==='competition')estimate.sectionSchemaVersion=BUDGET_SECTION_SCHEMA_VERSION;else delete estimate.sectionSchemaVersion;
 }
 for(const key of ['officialName','externalCustomer','customerId','agreementNumber','agreementDate'])if(Object.hasOwn(card,key)&&(key!=='customerId'||card[key]))setLinked(estimate,key,card[key]);
 for(const [key,prefix] of [['subtitle','на реализацию проекта'],['registryTitle','по проекту']]){
  const value=`${prefix} «${card.name}» в ${estimate.year} году`,oldValue=`${prefix} «${old.name}» в ${estimate.year} году`;
  if(!estimate[key]||estimate[key]===oldValue||Object.hasOwn(estimate.projectDefaults||{},key))setLinked(estimate,key,value,{oldValue});
 }
 estimate.projectInfo=card;
 return estimate;
}
export function synchronizeProjectDocuments(data,previousFolders=data.folders){
 const before=JSON.stringify([data.deals,data.estimates]);
 for(const deal of data.deals||[]){
  const folder=data.folders?.find(f=>f.id===deal.folderId);
  applyProjectDefaults(deal,folder,data.deals,projectDocumentYear(deal),previousFolders?.find(f=>f.id===folder?.id)||folder,data.subjectDictionary||[]);
 }
 for(const e of data.estimates||[]){const f=data.folders?.find(f=>f.id===e.folderId);if(f)applyEstimateProjectDefaults(e,f,previousFolders?.find(x=>x.id===f.id)||f);}
 return before!==JSON.stringify([data.deals,data.estimates]);
}
export function estimateWithProjectCard(estimate,folder){
 const card=projectCard(folder,estimate.year);
 return {...estimate,
  signerEnabled:card.signerEnabled??estimate.signerEnabled??true,
  signerPosition:card.signerPosition??estimate.signerPosition,
  signerName:card.signerName??estimate.signerName,
  secondSignerEnabled:card.secondSignerEnabled??estimate.secondSignerEnabled??false,
  secondSignerPosition:card.secondSignerPosition??estimate.secondSignerPosition,
  secondSignerName:card.secondSignerName??estimate.secondSignerName};
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function projectCardFields(folder,year,parties=[],inherited={}){
 const card={...inherited,...projectCard(folder,year)};
 const field=(key,label,type='text',extra='')=>`<label class="field"><span>${label}</span><input name="${key}" type="${type}" value="${esc(card[key]??'')}" ${extra}></label>`;
 const group=(title,fields)=>`<fieldset class="card-section"><legend>${title}</legend><div class="docs-grid">${fields}</div></fieldset>`;
 return group('Сроки и финансирование',`
   ${field('startDate','Начало проекта','date')}${field('endDate','Окончание проекта','date')}
   <label class="field"><span>Вид финансирования</span><select name="fundingType">${Object.entries(FUNDING_TYPES).map(([k,v])=>`<option value="${k}" ${(card.fundingType||'subsidy')===k?'selected':''}>${v}</option>`).join('')}</select></label>
   ${field('amount','Сумма проекта, ₽','number','min="0" step="0.01"')}`) +
 group('Организации и соглашение',`
   <label class="field"><span>Наша организация для документов</span><select name="customerId"><option value="">Выберите организацию</option>${parties.filter(p=>p.own&&p.kind==='org').map(p=>`<option value="${esc(p.id)}" ${card.customerId===p.id?'selected':''}>${esc(partyShortTitle(p))}</option>`).join('')}</select></label>
   <label class="field"><span>Внешний заказчик / грантодатель</span><input name="externalCustomer" list="project-customers" value="${esc(card.externalCustomer||'')}" placeholder="Выберите или введите название"><datalist id="project-customers">${PROJECT_CUSTOMERS.map(n=>`<option value="${esc(n)}">`).join('')}</datalist></label>
   ${field('agreementNumber','Номер соглашения')}${field('agreementDate','Дата соглашения','date')}`) +
 group('Формулировки для документов',`
   <label class="field wide"><span>Наименование по программе или соглашению</span><textarea name="officialName" rows="2" placeholder="Оказание услуг по организации и проведению…">${esc(card.officialName||'')}</textarea></label>
   <label class="field wide"><span>Продолжение для ролей в договоре</span><textarea name="contractName" rows="2">${esc(card.contractName||'')}</textarea><small>После роли: «руководителя проекта организации передвижной фотовыставки…». Укажите «организации передвижной фотовыставки…» или другое продолжение в родительном падеже. Не добавляйте «оказание услуг».</small></label><label class="field wide"><span>Цель услуг, поставок и работ</span><textarea name="purchaseContext" rows="2" placeholder="для организации мероприятия…">${esc(card.purchaseContext||'')}</textarea><small>Например, «для организации передвижной фотовыставки…». Используется после названия услуги, действия или товара. Если пусто, подставляется краткое название проекта. Формулировки и сроки действуют для выбранного года; ручной предмет сохраняется.</small></label>`) +
 group('Подпись в смете',`
   <label class="card-check"><input type="checkbox" name="signerEnabled" aria-controls="card-signer" ${card.signerEnabled?'checked':''}>Печатать должность и подпись</label>
   <div id="card-signer" class="docs-grid card-signer" ${card.signerEnabled?'':'hidden'}>${field('signerPosition','Должность подписанта')}${field('signerName','Инициалы и фамилия')}
   <label class="card-check wide"><input type="checkbox" name="secondSignerEnabled" aria-controls="card-second-signer" ${card.secondSignerEnabled?'checked':''}>Добавить вторую подпись справа</label>
   <div id="card-second-signer" class="docs-grid card-signer" ${card.secondSignerEnabled?'':'hidden'}>${field('secondSignerPosition','Должность второго подписанта')}${field('secondSignerName','Инициалы и фамилия второго подписанта')}</div></div>`);
}
export function readProjectCard(form){
 const get=k=>clean(form.get(k)),year=get('year');
 if(!/^\d{4}$/.test(year))throw Error('Укажите год из четырех цифр.');
 const startDate=get('startDate'),endDate=get('endDate'),amount=get('amount');
 if(startDate&&endDate&&endDate<startDate)throw Error('Окончание реализации не может быть раньше начала.');
 if(amount!==''&&(!Number.isFinite(Number(amount))||Number(amount)<0))throw Error('Укажите сумму проекта от нуля.');
 return {year,card:{customerId:get('customerId'),agreementNumber:get('agreementNumber'),agreementDate:get('agreementDate'),officialName:get('officialName'),purchaseContext:get('purchaseContext'),contractName:contractProjectName({contractName:get('contractName')}),externalCustomer:get('externalCustomer'),fundingType:get('fundingType')==='subsidy'?'subsidy':'grant',amount:amount===''?'':Number(amount),startDate,endDate,signerEnabled:form.has('signerEnabled'),signerPosition:get('signerPosition'),signerName:get('signerName'),secondSignerEnabled:form.has('secondSignerEnabled'),secondSignerPosition:get('secondSignerPosition'),secondSignerName:get('secondSignerName')}};
}
