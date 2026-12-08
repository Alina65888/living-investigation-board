import {BUDGET_FORMATS,estimateHeading} from './project-budget.js?v=99';
import {projectCode,dealYear} from './document-library.js?v=99';
import {serviceSubjectFromItems,longDate,partyShortTitle,formatServicePeriod} from './docgen.js?v=99';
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
function serviceSubject(deal,folder,year,deduplicate=true){
 const base=serviceSubjectFromItems(deal.items||[]),name=contractProjectName(projectCard(folder,year));
 if(!base)return '';
 const title=clean(folder?.name),projectName=name||title;
 if(!projectName||base.toLocaleLowerCase('ru').includes(projectName.toLocaleLowerCase('ru')))return base;
 // A role and the annual card can both end/start with «проекта».
 // Join the common project phrase once without changing specification names.
 if(deduplicate&&(!name||/^проекта(?:\s|$)/iu.test(name))){
  const forms=(deal.items||[]).map(item=>serviceSubjectFromItems([item])).filter(Boolean);
  const roles=forms.map(form=>form.replace(/\s+проекта[.\s]*$/iu,''));
  if(roles.some((role,i)=>role!==forms[i]))return roles.join(', ')+' '+(name||'проекта «'+title+'»');
 }
 return name?base+' '+name:base+' в рамках проекта «'+title+'»';
}
export function projectServiceSubject(deal,folder,year=projectDocumentYear(deal)){
 return serviceSubject(deal,folder,year);
}
export function proposedSubject(deal,folder,year=projectDocumentYear(deal),deduplicate=true){
 if(deal.type==='services')return serviceSubject(deal,folder,year,deduplicate);
 const base=(deal.items||[]).map(i=>clean(i.contractName)||clean(i.name)).filter(Boolean).join(', ');
 const context=clean(projectCard(folder,year).purchaseContext);
 return base&&folder?.name&&!base.toLocaleLowerCase('ru').includes(folder.name.toLocaleLowerCase('ru'))?base+' '+(context||'для проекта «'+folder.name+'»'):base;
}
function setLinked(record,key,value,{force=false,oldValue}={}){
 const previous=record.projectDefaults||={},overrides=record.projectOverrides||={};
 if(!force&&(overrides[key]||(Object.hasOwn(previous,key)&&record[key]!==previous[key]&&record[key]!==oldValue))){overrides[key]=true;return;}
 if(value===undefined)return;
 record[key]=value;(record.projectDefaults??={})[key]=value;
 if(force)delete overrides[key];
}
export function applyProjectDefaults(deal,folder,deals,year=projectDocumentYear(deal),oldFolder=folder){
 if(!folder)return deal;
 const card=resolvedProject(folder,year),old=deal.projectInfo||resolvedProject(oldFolder,year);
 // The contract date is explicitly bound to the start of this project.
 if(card.startDate||(Object.hasOwn(card,'startDate')&&old.startDate))setLinked(deal,'date',card.startDate||'',{force:true});
 if(card.endDate||(Object.hasOwn(card,'endDate')&&old.endDate))setLinked(deal,'deadline',card.endDate||'');
 if(card.startDate&&card.endDate)setLinked(deal,'period',formatServicePeriod(`с ${longDate(card.startDate)} по ${longDate(card.endDate)}`));else if(old.startDate&&old.endDate)setLinked(deal,'period','');
 if(card.customerId)setLinked(deal,'customerId',card.customerId);
 if(!deal.number){deal.number=nextContractNumber(deal,deals,folder);(deal.projectDefaults??={}).number=deal.number;}
 const subject=proposedSubject(deal,folder,year),oldFolderView={...oldFolder,name:old.name||oldFolder?.name,profiles:{[year]:old}};
 const oldSubject=proposedSubject(deal,oldFolderView,year),bare=(deal.items||[]).map(i=>clean(i.name)).filter(Boolean).join(', ');
 const legacySubject=proposedSubject(deal,oldFolderView,year,false);
 if(!deal.projectOverrides?.subject&&subject&&(!deal.subject||deal.subject===deal.projectDefaults?.subject||deal.subject===oldSubject||deal.subject===legacySubject||deal.subject===bare)){
  setLinked(deal,'subject',subject,{oldValue:deal.subject===legacySubject?legacySubject:oldSubject});
 }
 // Update only an exact project phrase inside a customized description; keep its own wording.
 else if(deal.subject){
  for(const key of ['contractName','name'])if(old[key]&&card[key]&&old[key]!==card[key])deal.subject=deal.subject.split(old[key]).join(card[key]);
 }
 deal.projectBinding={folderId:folder.id,year:String(year)};deal.projectInfo=card;
 return deal;
}
export function applyEstimateProjectDefaults(estimate,folder,oldFolder=folder,upgradeSubsidy=false){
 estimate.heading=estimateHeading(estimate);
 const card=resolvedProject(folder,estimate.year),old=estimate.projectInfo||resolvedProject(oldFolder,estimate.year);
 const format=card.fundingType==='grant'?'grant':card.fundingType==='subsidy'?'competition':null;
 // Older subsidy templates have their own sections. Saving the annual card is not a format upgrade.
 const sameSubsidy=format==='competition'&&['forum','subsidy'].includes(estimate.format);
 if(!estimate.driveSections?.length&&format&&estimate.format!==format&&
    (upgradeSubsidy||(!sameSubsidy&&(!estimate.projectInfo||old.fundingType!==card.fundingType)))){
  const previous=BUDGET_FORMATS[estimate.format],next=BUDGET_FORMATS[format];
  for(const item of estimate.items||[]){const title=previous?.sections[Number(item.section)]||item.previousSection||'';item.section=next.sections.indexOf(title);if(item.section<0)item.previousSection=title;else delete item.previousSection;}
  if(!estimate.heading||estimate.heading===previous?.heading)estimate.heading=next.heading;
  estimate.format=format;
 }
 for(const key of ['officialName','externalCustomer','customerId','agreementNumber','agreementDate'])if(Object.hasOwn(card,key)&&(key!=='customerId'||card[key]))setLinked(estimate,key,card[key]);
 for(const [key,prefix] of [['subtitle','на реализацию проекта'],['registryTitle','по проекту']]){
  const value=`${prefix} «${card.name}» в ${estimate.year} году`,oldValue=`${prefix} «${old.name}» в ${estimate.year} году`;
  if(!estimate[key]||estimate[key]===oldValue||Object.hasOwn(estimate.projectDefaults||{},key))setLinked(estimate,key,value,{oldValue});
  if(estimate[key]!==value&&old.name&&card.name&&old.name!==card.name)estimate[key]=estimate[key].split(old.name).join(card.name);
 }
 estimate.projectInfo=card;
 return estimate;
}
export function synchronizeProjectDocuments(data,previousFolders=data.folders){
 const before=JSON.stringify([data.deals,data.estimates]);
 for(const deal of data.deals||[]){
  const folder=data.folders?.find(f=>f.id===deal.folderId);if(!folder)continue;
  applyProjectDefaults(deal,folder,data.deals,projectDocumentYear(deal),previousFolders?.find(f=>f.id===folder.id)||folder);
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
   <label class="field wide"><span>Название проекта для текста договора</span><textarea name="contractName" rows="2">${esc(card.contractName||'')}</textarea><small>В родительном падеже, например «межвузовского фестиваля „День иностранного студента“».</small></label><label class="field wide"><span>Цель закупки для поставок и работ</span><textarea name="purchaseContext" rows="2" placeholder="для организации мероприятия…">${esc(card.purchaseContext||'')}</textarea><small>Необязательно. Если пусто, используется краткое название проекта.</small></label>`) +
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
