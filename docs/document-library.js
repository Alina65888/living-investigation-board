// Project folders from the supplied archive screenshots. Codes stay editable.
export const DEFAULT_FOLDERS = [
  ['mant-vov','МАНТ','Великая Отечественная война','ВОВ'],
  ['mant-pearl','МАНТ','Жемчужина мира','ЖМ'],
  ['mant-friendship','МАНТ','Дружба народов — богатство Татарстана','ДН'],
  ['mant-student','МАНТ','День иностранного студента','ДИС'],
  ['mant-mt','МАНТ','Многоликий Татарстан','МТ'],
  ['mant-voices','МАНТ','Голоса Поволжья','ГП'],
  ['mant-meetings','МАНТ','Встречи с иностранными студентами','ВИС'],
  ['mant-russia','МАНТ','День России','ДР'],
  ['mant-heroes','МАНТ','Наши Герои','НГ'],
  ['mant-national','МАНТ','Национальное актуальным','НА'],
  ['ckd-dictation','ЦКД','Тотальный диктант','ТД'],
  ['ckd-olympiad','ЦКД','Олимпиада','ОЛ'],
  ['ckd-glagol','ЦКД','Глагол','ГЛ'],
  ['ckd-kmch','ЦКД','КМЧ','КМЧ'],
  ['ckd-sport','ЦКД','Спартакиада','СП'],
  ['ckd-park','ЦКД','Шатровый парк','ШП'],
  ['ckd-knt','ЦКД','КНТ','КНТ'],
  ['ckd-ies','ЦКД','ИЭС','ИЭС'],
  ['ckd-dpi','ЦКД','ДПИ','ДПИ'],
].map(([id,organization,name,code])=>({id,organization,name,code}));
export function projectCode(project={}) {
  if(String(project.code||'').trim())return String(project.code).trim();
  const normalize=s=>String(s||'').toLowerCase().replace(/[^а-яa-z0-9]/g,'');
  const known=DEFAULT_FOLDERS.find(f=>f.id===project.id||normalize(f.name)===normalize(project.name));
  if(known)return known.code;
  const words=String(project.name||'').match(/[А-Яа-яЁёA-Za-z0-9]+/g)||[];
  return words.length===1?words[0].slice(0,3).toUpperCase():words.filter(w=>!['и','в','на','по','для'].includes(w.toLowerCase())).map(w=>w[0]).join('').slice(0,10).toUpperCase();
}
export function fillProjectCodes(folders){for(const f of folders)if(!String(f.code||'').trim())f.code=projectCode(f);return folders;}
const cleanName=s=>String(s??'').normalize('NFC').replace(/\s+/g,' ').replace(/[\x00-\x1f\x7f]/g,'').trim().replace(/[. ]+$/,'');
// Drive titles can contain a literal slash. Browsers turn it into "_" on local
// download, so replace it with a visually similar slash only at that boundary.
export const safeFilename=s=>cleanName(s).replace(/[\\/]/g,'∕').replace(/[:*?"<>|]/g,'_');
export function projectDocumentFilename(kind,project,year,estimate={}){
  const suffix=[projectCode(project)||'ПРОЕКТ',/^\d{4}$/.test(String(year))?String(year).slice(-2):cleanName(year)].filter(Boolean).join(' ');
  if(kind==='estimate'&&estimate.driveFile&&cleanName(estimate.driveTitle)){
    return cleanName(estimate.driveTitle).replace(/\.(?:docx?|pdf)$/i,'')+'.docx';
  }
  const sourceTitle=cleanName(estimate.sourceTitle).replace(/\.(?:docx?|pdf)$/i,'');
  if(kind==='estimate'&&/^Смета(?:\s|$)/i.test(sourceTitle)&&sourceTitle.endsWith('('+suffix+')'))return sourceTitle+'.docx';
  return cleanName(`${kind==='estimate'?'Смета':'Реестр'} (${suffix})`)+'.docx';
}
export const dealYear=d=>/^\d{4}/.exec(d.date||'')?.[0]||'Без даты';
export function counterpartyName(p={}) {
  if(p.kind==='org')return p.shortName||p.name||'Контрагент не указан';
  const [last='',...names]=String(p.fio||'').trim().split(/\s+/);
  const name=[last,...names.map(n=>n[0]+'.')].filter(Boolean).join(' ');
  return (p.kind==='ip'?'ИП ':'')+(name||'Контрагент не указан');
}
// Archive filenames and the compact PP register use the same short labels.
// Legal names and the existing archive-folder bindings are kept separately.
export function shortCounterpartyName(p={}) {
  if(p.kind==='org'){
    const name=cleanName(p.shortName)||cleanName(p.name);
    const known=cleanName(p.name)+' '+name;
    if(/молод[её]жная ассамблея народов татарстана/i.test(known))return 'МАНТ';
    if(/центр культур(?:ы)? и диалога/i.test(known))return 'ЦКД';
    const short=name.replace(/^(?:Общество с ограниченной ответственностью|Публичное акционерное общество|Непубличное акционерное общество|Акционерное общество|Автономная некоммерческая организация|ООО|ПАО|НАО|ЗАО|ОАО|АО|АНО|РМОО|МОО|РОО)(?:\s+|(?=[«"„“]))/i,'').replace(/^[«"„“](.*)[»"“”]$/u,'$1').trim();
    return short||name||'Контрагент не указан';
  }
  const last=cleanName(p.fio).split(/\s+/)[0];
  return last?(p.kind==='ip'?'ИП ':'')+last:'Контрагент не указан';
}
// A surname is sufficient in the usual archive. Add identifying information only
// when another counterparty would receive the same short label.
export function filenameCounterpartyName(p={},parties=[]) {
  const normal=s=>cleanName(s).toLocaleLowerCase('ru').replace(/ё/g,'е');
  const same=(a,b)=>a===b||Boolean(a.id&&b.id&&a.id===b.id)||Boolean(a.inn&&b.inn&&String(a.inn)===String(b.inn));
  const base=shortCounterpartyName(p);
  const others=parties.filter(x=>!same(x,p)&&normal(shortCounterpartyName(x))===normal(base));
  if(!others.length)return base;
  const initials=x=>x.kind==='org'?cleanName(x.name)||shortCounterpartyName(x):counterpartyName({...x,fio:cleanName(x.fio)});
  const full=x=>x.kind==='org'?cleanName(x.name)||shortCounterpartyName(x):(x.kind==='ip'?'ИП ':'')+cleanName(x.fio);
  const first=initials(p);
  if(others.every(x=>normal(initials(x))!==normal(first)))return first;
  const complete=full(p);
  if(others.every(x=>normal(full(x))!==normal(complete)))return complete;
  const inn=cleanName(p.inn);
  if(inn&&others.every(x=>cleanName(x.inn)!==inn))return complete+' (ИНН '+inn+')';
  // An incomplete duplicate card must still be downloadable. Its saved ID makes
  // the fallback stable when another card is added or the list is reordered.
  const key=String(p.id||[p.kind,p.fio,p.name,p.inn,p.account].join('|'));
  let hash=2166136261;
  for(const char of key)hash=Math.imul(hash^char.codePointAt(0),16777619)>>>0;
  return complete+' ('+hash.toString(36).toUpperCase()+')';
}
const numberLabel=n=>!cleanName(n)||/^(б[\/∕\s-]?н|без номера)$/i.test(cleanName(n))?'БН':'№ '+cleanName(n).replace(/^№\s*/,'').replace(/∕/g,'/');
export function documentFilename(kind,d,p,project={},parties=[]) {
  const type={contract:'Договор',invoice:'Счет',act:'Акт',upd:'УПД',payment:'ПП'}[kind];
  if(!type)throw new Error('Неизвестный документ');
  const date=kind==='payment'?d.paymentDate:kind==='invoice'?(d.invoiceDate||d.date):kind==='upd'?(d.updDate||d.actDate||d.deadline||d.date):kind==='act'?(d.actDate||d.deadline||d.date):d.date;
  const number=kind==='payment'?d.paymentNumber:kind==='act'?'':kind==='invoice'?(d.invoiceNumber||d.number):kind==='upd'?(d.updNumber||d.number):d.number;
  const code=String(d.projectCode||projectCode(project)||'').trim();
  const label=[date?date.replace(/-/g,'.'):'Без даты',type,numberLabel(number),filenameCounterpartyName(p,parties),code?'('+code+')':''].filter(Boolean).join(' ');
  return cleanName(label)+(kind==='payment'?'.xls':kind==='upd'?'.xlsx':'.docx');
}

export const projectReferenceText=project=>String(project?.name||'').trim()?` в рамках проекта «${String(project.name).trim()}»`:'';
