// Budget values are planning data; copying into a deal never changes the source.
import * as G from './docgen.js?v=118';
import {dealYear} from './document-library.js?v=118';
// The currently approved subsidy form. Grant sections are unchanged.
export const SUBSIDY_13_SECTIONS=[
 'Оплата труда штатных сотрудников',
 'Оплата труда привлеченных специалистов и обслуживающего персонала',
 'Аренда помещений, приобретение и аренда оборудования',
 'Программное обеспечение, IT-инфраструктура и трансляции',
 'Оформление площадок и монтаж конструкций',
 'Приобретение инвентаря и экипировки',
 'Изготовление и приобретение полиграфической продукции и канцелярских товаров',
 'Изготовление и приобретение наградной атрибутики, сувениров и призов',
 'Информационное сопровождение, фото- и видеосъемка',
 'Проживание, питание и организация поездок',
 'Транспортное обслуживание мероприятий',
 'Медицинское сопровождение и обеспечение безопасности',
 'Организация церемоний, культурных программ и экскурсий'
];
// Older seven-section estimates keep their original meaning until a user upgrades.
export const LEGACY_COMPETITION_SECTIONS=[
 'Оплата труда','Страховые взносы','Командировочные расходы',
 'Закупка непроизведенных активов, нематериальных активов, материальных запасов и основных средств',
 'Уплата налогов, сборов и иных платежей в бюджеты бюджетной системы Российской Федерации',
 'Закупка работ и услуг','Иные расходы'
];
export const BUDGET_FORMATS={
 grant:{title:'Грант',heading:'Бюджет',numbers:['1.1','1.2','1.3','2','3','4','5','6','7','8','9'],sections:['Оплата труда штатных работников, включая НДФЛ','Выплаты физическим лицам за оказание ими услуг (выполнение работ) по гражданско-правовым договорам','Страховые взносы','Командировочные расходы, а также аналогичные расходы по гражданско-правовым договорам','Офисные расходы (аренда нежилого помещения, коммунальные услуги, услуги связи, услуги банков, электронный документооборот, почтовые услуги, компьютерное оборудование и программное обеспечение (включая справочные информационные системы, бухгалтерское программное обеспечение), канцтовары и расходные материалы)','Приобретение, аренда специализированного оборудования, инвентаря и сопутствующие расходы','Разработка и поддержка сайтов, информационных систем и иные аналогичные расходы','Оплата юридических, информационных, консультационных услуг и иные аналогичные расходы','Расходы на проведение мероприятий','Издательские, полиграфические и сопутствующие расходы','Прочие прямые расходы']},
 forum:{title:'Форум — 6 разделов',heading:'Смета расходов',sections:['Изготовление раздаточной и полиграфической продукции','Фото- и видеосъемка мероприятия','Оплата труда привлеченных специалистов','Услуги по обеспечению проведения мероприятия','Призы','Трансфер']},
 competition:{title:'Субсидия – 13 разделов',heading:'Смета расходов',sections:SUBSIDY_13_SECTIONS},
 subsidy:{title:'Субсидия',heading:'Смета расходов',sections:['Оплата труда привлеченных специалистов','Аренда и приобретение оборудования и расходных материалов','Услуги по содействию в организации мероприятия','Издательские, полиграфические и сопутствующие расходы']}
};
export function budgetFormat(e){
 const format=BUDGET_FORMATS[e.format]||BUDGET_FORMATS.competition;
 if(e.driveSections?.length)return {...format,sections:e.driveSections};
 if(e.format==='competition'&&e.items?.length&&e.sectionSchemaVersion!==2)
  return {...format,sections:LEGACY_COMPETITION_SECTIONS};
 return format;
}
// Do not silently relabel old costs. Unmatched old categories are kept in
// previousSection and must be assigned explicitly before exporting.
export function remapBudgetFormat(e,nextFormat){
 if(e.driveSections?.length)throw Error('Разделы связанной сметы определяются оригиналом на Google Диске.');
 const previous=budgetFormat(e).sections,next=BUDGET_FORMATS[nextFormat]?.sections;
 if(!next)throw Error('Неизвестный вид сметы.');
 for(const item of e.items||[]){
  const oldName=previous[Number(item.section)]||item.previousSection||'';
  const idx=next.indexOf(oldName);
  item.section=idx;
  if(idx===-1)item.previousSection=oldName;
  else delete item.previousSection;
 }
 e.format=nextFormat;
 if(nextFormat==='competition')e.sectionSchemaVersion=2;
 else delete e.sectionSchemaVersion;
}
export function subsidyUpgradeAvailable(e){
 return !e.driveSections?.length&&(e.format==='forum'||e.format==='subsidy'||
  e.format==='competition'&&e.items?.length&&e.sectionSchemaVersion!==2);
}
// Expense titles are labels; a single sentence-ending period belongs to the source text.
export function estimateItemName(value){
 const title=String(value??'').trim();
 return title.replace(/(?<!\.)\.$/u,'').trimEnd()||title;
}

export const lineAmount=i=>G.sumItems([i]);
export const cofinancingTotal=items=>Math.round(items.reduce((sum,i)=>sum+Number(i.cofinancing||0),0)*100)/100;
export const requestedAmount=i=>Math.round((lineAmount(i)-Number(i.cofinancing||0))*100)/100;
export function budgetGroups(e){return budgetFormat(e).sections.map((name,index)=>{const items=(e.items||[]).filter(i=>+i.section===index);return {name,index,items,total:G.sumItems(items),cofinancing:cofinancingTotal(items)};});}
// Display numbers do not replace stable section indexes in items and Drive bindings.
export function visibleBudgetGroups(e) {
 const groups=budgetGroups(e).filter(group=>group.items.length);
 let section=0,labour=0;
 return groups.map(group=>{
  let number;
  if(e.format==='grant'&&group.index<3){if(!labour)section++;number=section+'.'+(++labour);}
  else number=String(++section);
  return {...group,number};
 });
}
export const estimateHeading=e=>!e.heading||e.heading==='Смета по конкурсной процедуре'?'Смета расходов':e.heading;
export function budgetIssues(e){
 const errors=[];
 if(!/^\d{4}$/.test(String(e.year)))errors.push('Укажите год проекта.');
 if(!e.items?.length)errors.push('Добавьте хотя бы одну позицию сметы.');
 for(const [n,i] of (e.items||[]).entries()){
  if(e.format==='grant'&&(!Number.isFinite(Number(i.cofinancing||0))||Number(i.cofinancing||0)<0||Number(i.cofinancing||0)>lineAmount(i)))errors.push(`Позиция ${n+1}: софинансирование должно быть от нуля до суммы строки.`);
  if(i.sourceConflict&&!i.sourceConflict.resolved)errors.push(`Позиция ${n+1}: уточните расхождение цены и суммы в исходной смете.`);
  if(!String(i.name||'').trim())errors.push(`Позиция ${n+1}: укажите наименование.`);
  if(!String(i.unit||'').trim())errors.push(`Позиция ${n+1}: укажите единицу измерения.`);
  if(!Number.isInteger(+i.section)||+i.section<0||+i.section>=budgetFormat(e).sections.length)errors.push(`Позиция ${n+1}: выберите раздел сметы.`);
  if(i.qty===null||i.qty===''||i.price===null||i.price===''||!Number.isFinite(+i.qty)||+i.qty<=0||!Number.isFinite(+i.price)||+i.price<0)errors.push(`Позиция ${n+1}: проверьте количество и цену.`);
 }
 return errors;
}
export function projectDeals(e,deals){return deals.filter(d=>d.folderId===e.folderId&&dealYear(d)===String(e.year)&&(!e.customerId||d.customerId===e.customerId));}
export function budgetItemLinks(e,deals){
 const links=new Map();
 for(const d of projectDeals(e,deals))for(const item of d.items||[])if(item.estimateId===e.id&&item.estimateItemId){if(!links.has(item.estimateItemId))links.set(item.estimateItemId,[]);if(!links.get(item.estimateItemId).some(x=>x.id===d.id))links.get(item.estimateItemId).push(d);}
 return links;
}
export function budgetItemContractTotal(e,itemId,deals){
 const items=projectDeals(e,deals).flatMap(d=>(d.items||[]).filter(item=>item.estimateId===e.id&&item.estimateItemId===itemId));
 return G.sumItems(items);
}
function sectionTitle(estimate, item) {
 const index=Number(item?.section);
 if(item?.section==null||String(item.section).trim()===''||!Number.isInteger(index)||index<0)return '';
 return String(budgetFormat(estimate).sections[index]??'').trim();
}

// A linked specification keeps the section that was selected, just like its
// price and description. Recover missing snapshots in older deals by ID only.
export function withEstimateSections(deal, estimates=[]) {
 if(!deal.items?.some(row=>row.estimateId&&row.estimateItemId&&row.estimateDefaults?.sectionTitle==null))return deal;
 const items=deal.items.map(row=>{
  if(!row.estimateId||!row.estimateItemId||row.estimateDefaults?.sectionTitle!=null)return row;
  const estimate=estimates.find(e=>e.id===row.estimateId);
  if(!estimate||estimate.folderId!==deal.folderId||
     (estimate.customerId&&estimate.customerId!==deal.customerId))return row;
  const title=sectionTitle(estimate,estimate.items?.find(i=>i.id===row.estimateItemId));
  return title?{...row,estimateDefaults:{...row.estimateDefaults,sectionTitle:title}}:row;
 });
 return {...deal,items};
}

export function itemsForDeal(e,ids){
 const selected=(e.items||[]).filter(i=>ids.includes(i.id));
 if(!selected.length)throw new Error('Выберите позиции сметы.');
 const issues=budgetIssues({...e,items:selected});if(issues.length)throw new Error(issues.join('\n'));
 return selected.map(i=>({id:crypto.randomUUID(),estimateId:e.id,estimateItemId:i.id,name:estimateItemName(i.name),description:i.description||'',unit:i.unit,qty:+i.qty,price:+i.price,contractName:estimateItemName(i.contractName),paymentName:estimateItemName(i.paymentName),estimateDefaults:{sectionTitle:sectionTitle(e,i),contractName:estimateItemName(i.contractName),paymentName:estimateItemName(i.paymentName)}}));
}
export function refreshEstimateItems(deal,estimate){
 let changed=0;
 const items=(deal.items||[]).map(old=>{
  if(old.estimateId!==estimate.id)return old;
  const source=estimate.items.find(i=>i.id===old.estimateItemId);if(!source)return old;
  const {name,description='',unit,qty,price}=source;changed++;
  const item={...old,name:estimateItemName(name),description,unit,qty:+qty,price:+price,
   estimateDefaults:{...old.estimateDefaults,sectionTitle:sectionTitle(estimate,source)},estimateOverrides:{...old.estimateOverrides}};
  // Source identity is the stable estimate/item pair, not the current title.
  // Refresh changes the explicitly requested specification values, while wording
  // edited in the deal remains its own even if the source is renamed or removed.
  for(const key of ['contractName','paymentName']){
   const next=estimateItemName(source[key]),previous=old.estimateDefaults||{};
   const manual=old.estimateOverrides?.[key]||(Object.hasOwn(previous,key)
    ?String(old[key]??'')!==String(previous[key]??''):Boolean(String(old[key]??'').trim()));
   if(manual)item.estimateOverrides[key]=true;
   else item[key]=next;
   item.estimateDefaults[key]=next;
  }
  return item;
 });
 if(!changed)throw new Error('Связанные позиции больше не найдены в смете.');
 return items;
}
export function registryParty(p){if(!p)return 'Контрагент не выбран';if(p.kind==='npd')return 'Самозанятый '+p.fio;if(p.kind==='ip')return 'ИП '+p.fio;return G.partyShortTitle(p).replace(/^Общество с ограниченной ответственностью\s+/i,'ООО ');}
const numbered=n=>/^(б[\/\s-]?н|без номера)$/i.test(String(n||'').trim())?'БН':'№ '+String(n||'').replace(/^№\s*/,'');
export function registryRows(e,deals,parties){
 const selected=e.registerTypes||['invoice','contract'];
 return projectDeals(e,deals).sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||String(a.number||'').localeCompare(String(b.number||''),'ru',{numeric:true})).map((d,index)=>{
  const p=parties.find(p=>p.id===d.executorId),documents=[],issues=[];
  if(!p)issues.push('Выберите контрагента');
  if(!String(d.number||'').trim())issues.push('Укажите номер договора или БН');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date||''))issues.push('Укажите дату договора');
  if(!(d.items||[]).length||d.items.some(i=>!i.name||i.qty===null||i.qty===''||i.price===null||i.price===''||!Number.isFinite(+i.qty)||+i.qty<=0||!Number.isFinite(+i.price)||+i.price<0))issues.push('Проверьте позиции и суммы');
  const available=new Set(p?G.documentSet(p).map(x=>x.id):[]);
  for(const kind of selected){
   if(!available.has(kind))continue;
   const number=kind==='invoice'?(d.invoiceNumber||d.number):kind==='upd'?(d.updNumber||d.number):kind==='act'?(d.actNumber||'БН'):d.number;
   const date=kind==='invoice'?(d.invoiceDate||d.date):kind==='upd'?(d.updDate||d.actDate||d.deadline||d.date):kind==='act'?(d.actDate||d.deadline||d.date):d.date;
   documents.push(`${{invoice:'Счет',contract:'Договор',act:'Акт',upd:'УПД'}[kind]} ${number?numbered(number):'№ не указан'} от ${date?G.shortDate(date):'дата не указана'}`);
  }
  if(!documents.length)issues.push('Выберите документы, доступные этому контрагенту');
  return {id:d.id,number:String(index+1),name:(d.items||[]).map(i=>i.name).filter(Boolean).join('\n'),counterparty:registryParty(p),documents:documents.join('\n'),total:G.sumItems(d.items||[]),issues};
 });
}
