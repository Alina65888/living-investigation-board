import {projectCode,dealYear} from './document-library.js?v=69';
import {serviceSubjectFromItems,longDate} from './docgen.js?v=69';
export const PROJECT_CUSTOMERS=['Министерство по делам молодежи Республики Татарстан','Министерство культуры Республики Татарстан','Министерство образования и науки Республики Татарстан'];
export const FUNDING_TYPES={subsidy:'Субсидия',grant:'Грант'};
export const fundingType=e=>e.fundingType||(e.format==='grant'?'grant':'subsidy');
export const projectCard=(folder,year)=>folder?.profiles?.[String(year)]||{};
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
export function projectServiceSubject(deal,folder){
 const base=serviceSubjectFromItems(deal.items||[]),name=contractProjectName(projectCard(folder,dealYear(deal)));
 return base&&name&&!base.toLocaleLowerCase('ru').includes(name.toLocaleLowerCase('ru'))?base+' '+name:base;
}
export function applyProjectDefaults(deal,folder,deals,year=dealYear(deal)){
 const card=projectCard(folder,year),previous=deal.projectDefaults||{},next={};
 // Existing manually filled fields and completed deals remain intact.
 const set=(key,value)=>{if(!deal[key]||deal[key]===previous[key]){deal[key]=value;next[key]=value;}};
 set('date',card.startDate||deal.date);
 set('deadline',card.endDate||'');
 set('period',card.startDate&&card.endDate?`с ${longDate(card.startDate)} по ${longDate(card.endDate)}`:'');
 set('number',nextContractNumber(deal,deals,folder));
 deal.projectDefaults=next;
 return deal;
}
export function estimateWithProjectCard(estimate,folder){
 const card=projectCard(folder,estimate.year);
 return {...estimate,
  signerEnabled:card.signerEnabled??estimate.signerEnabled??true,
  signerPosition:card.signerPosition||estimate.signerPosition,
  signerName:card.signerName||estimate.signerName};
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function projectCardFields(folder,year){
 const card=projectCard(folder,year);
 const field=(key,label,type='text',extra='')=>`<label class="field"><span>${label}</span><input name="${key}" type="${type}" value="${esc(card[key]??'')}" ${extra}></label>`;
 return `<label class="field"><span>Год карточки</span><input name="year" type="number" min="2000" max="9999" required value="${esc(year)}" readonly><small>Сумма, сроки и заказчик сохраняются отдельно для каждого года.</small></label>
 <label class="field"><span>Вид финансирования</span><select name="fundingType">${Object.entries(FUNDING_TYPES).map(([k,v])=>`<option value="${k}" ${(card.fundingType||'subsidy')===k?'selected':''}>${v}</option>`).join('')}</select></label>
 ${field('amount','Сумма проекта, ₽','number','min="0" step="0.01"')}${field('startDate','Начало реализации','date')}${field('endDate','Окончание реализации','date')}
 <label class="field wide"><span>Наименование по государственной программе / соглашению</span><textarea name="officialName" rows="2" placeholder="Оказание услуг по организации и проведению…">${esc(card.officialName||'')}</textarea></label>
 <label class="field wide"><span>Название проекта для текста договора</span><textarea name="contractName" rows="2" placeholder="межвузовского фестиваля «День иностранного студента»">${esc(card.contractName||'')}</textarea><small>В родительном падеже, без «оказание услуг»: получится «услуги руководителя проекта межвузовского фестиваля…».</small></label>
 <label class="field wide"><span>Внешний заказчик / грантодатель</span><input name="externalCustomer" list="project-customers" value="${esc(card.externalCustomer||'')}" placeholder="Выберите министерство или введите свой вариант"><datalist id="project-customers">${PROJECT_CUSTOMERS.map(n=>`<option value="${esc(n)}">`).join('')}</datalist><small>Можно ввести любое название. Организация, заключающая договор, выбирается отдельно в сделке.</small></label>
 <label class="check-row wide"><input type="checkbox" name="signerEnabled" ${card.signerEnabled?'checked':''}> Печатать должность и подпись в смете</label>
 ${field('signerPosition','Должность подписанта сметы')}${field('signerName','Инициалы и фамилия подписанта сметы')}
 <small class="wide">Настройки подписи относятся только к смете. Сроки подставляются в новые договоры; сохраненные договоры не меняются.</small>`;
}
export function readProjectCard(form){
 const get=k=>clean(form.get(k)),year=get('year');
 if(!/^\d{4}$/.test(year))throw Error('Укажите год из четырех цифр.');
 const startDate=get('startDate'),endDate=get('endDate'),amount=get('amount');
 if(startDate&&endDate&&endDate<startDate)throw Error('Окончание реализации не может быть раньше начала.');
 if(amount!==''&&(!Number.isFinite(Number(amount))||Number(amount)<0))throw Error('Укажите сумму проекта от нуля.');
 return {year,card:{officialName:get('officialName'),contractName:contractProjectName({contractName:get('contractName')}),externalCustomer:get('externalCustomer'),fundingType:get('fundingType')==='subsidy'?'subsidy':'grant',amount:amount===''?'':Number(amount),startDate,endDate,signerEnabled:form.has('signerEnabled'),signerPosition:get('signerPosition'),signerName:get('signerName')}};
}
