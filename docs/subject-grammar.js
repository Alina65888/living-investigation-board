// Deterministic suggestions for contract subjects. Item names/descriptions are
// source data; only the returned text changes. A legal deal type is never inferred.
import {goodsSubjectForm,inflectAdjective,mapSubjectPhrases,supplyPaymentSubject} from './payment-subject.js?v=105';
const clean=value=>String(value??'').trim();
const lower=value=>clean(value).toLocaleLowerCase('ru');
const normalized=value=>lower(value).normalize('NFC').replace(/\s+/gu,' ');
const ROLES=[
 ['тренер','тренера','тренеров'],['руководитель','руководителя','руководителей'],
 ['координатор','координатора','координаторов'],['куратор','куратора','кураторов'],
 ['администратор','администратора','администраторов'],['организатор','организатора','организаторов'],
 ['ведущий','ведущего','ведущих'],['ведущая','ведущей','ведущих'],
 ['фотограф','фотографа','фотографов'],['видеограф','видеографа','видеографов'],
 ['оператор','оператора','операторов'],['дизайнер','дизайнера','дизайнеров'],
 ['редактор','редактора','редакторов'],['корректор','корректора','корректоров'],
 ['переводчик','переводчика','переводчиков'],['модератор','модератора','модераторов'],
 ['режиссер','режиссера','режиссеров'],['режиссёр','режиссера','режиссеров'],
 ['звукорежиссер','звукорежиссера','звукорежиссеров'],['звукорежиссёр','звукорежиссера','звукорежиссеров'],
 ['бухгалтер','бухгалтера','бухгалтеров'],['эксперт','эксперта','экспертов'],
 ['специалист','специалиста','специалистов'],['консультант','консультанта','консультантов'],
 ['волонтер','волонтера','волонтеров'],['волонтёр','волонтера','волонтеров'],
 ['аниматор','аниматора','аниматоров'],['иллюстратор','иллюстратора','иллюстраторов'],
 ['верстальщик','верстальщика','верстальщиков'],['методист','методиста','методистов'],
 ['тьютор','тьютора','тьюторов'],['педагог','педагога','педагогов'],
 ['лектор','лектора','лекторов'],['преподаватель','преподавателя','преподавателей'],
 ['музыкант','музыканта','музыкантов'],['артист','артиста','артистов'],
 ['артистка','артистки','артисток'],['певец','певца','певцов'],['певица','певицы','певиц'],
];
// Nominative (contract list), genitive (legacy suggestions), accusative (after «за»).
const ACTIONS=[
 ['аренда','аренды','аренду'],['организация','организации','организацию'],
 ['проведение','проведения','проведение'],['изготовление','изготовления','изготовление'],
 ['разработка','разработки','разработку'],['оформление','оформления','оформление'],
 ['сопровождение','сопровождения','сопровождение'],['доставка','доставки','доставку'],
 ['монтаж','монтажа','монтаж'],['демонтаж','демонтажа','демонтаж'],
 ['печать','печати','печать'],['предоставление','предоставления','предоставление'],
 ['привлечение','привлечения','привлечение'],['подготовка','подготовки','подготовку'],
 ['перевозка','перевозки','перевозку'],['перевод','перевода','перевод'],
 ['консультирование','консультирования','консультирование'],['обучение','обучения','обучение'],
 ['питание','питания','питание'],['кейтеринг','кейтеринга','кейтеринг'],
 ['фотосъемка','фотосъемки','фотосъемку'],['фотосъёмка','фотосъемки','фотосъемку'],
 ['видеосъемка','видеосъемки','видеосъемку'],['видеосъёмка','видеосъемки','видеосъемку'],
 ['ремонт','ремонта','ремонт'],['настройка','настройки','настройку'],
 ['уборка','уборки','уборку'],['охрана','охраны','охрану'],
 ['запись','записи','запись'],['трансляция','трансляции','трансляцию'],
];
const adjective=word=>/(?:ый|ой|ий|ая|яя|ое|ее|ые|ие|ого|его|ей|ых|их)$/.test(word);
const pluralPeople=item=>Number(String(item?.qty??'').replace(',','.'))>1&&/^(?:чел\.?|человек(?:а)?|людей|сотрудник(?:а|ов)?)$/iu.test(clean(item?.unit));
function leadingRole(value,item={}){
 const words=[...value.matchAll(/[а-яё]+(?:-[а-яё]+)*/giu)];
 if(!words.length||value.slice(0,words[0].index).trim())return null;
 let head=0;
 while(head<words.length&&!ROLES.some(row=>row.includes(lower(words[head][0])))&&adjective(lower(words[head][0])))head++;
 const word=words[head];if(!word)return null;
 for(let i=1;i<=head;i++)if(value.slice(words[i-1].index+words[i-1][0].length,words[i].index).trim())return null;
 const form=ROLES.find(row=>row.includes(lower(word[0])));if(!form)return null;
 const isNominative=lower(word[0])===form[0];
 if(!isNominative)return {text:value,kind:'role'};
 const plural=pluralPeople(item),edits=[{start:word.index,end:word.index+word[0].length,text:form[plural?2:1]}];
 for(const prefix of words.slice(0,head))edits.push({start:prefix.index,end:prefix.index+prefix[0].length,text:inflectAdjective(prefix[0],{plural})});
 const feminine=/[ая]$/.test(form[0]),postpositive=feminine?/(?:ая|яя)$/:/(?:ый|ий|ой)$/;
 for(let i=head+1;i<words.length;i++){
  const current=words[i],previous=words[i-1],next=words[i+1];
  if(value.slice(previous.index+previous[0].length,current.index).trim()||!postpositive.test(lower(current[0])))break;
  // «Руководитель проектной группы» has a dependent genitive, whereas
  // «Фотограф профессиональный» has an adjective agreeing with the role.
  if(!feminine&&/ой$/iu.test(current[0])&&next&&!/^(?:с|со|для|по|без|на|в|во|под)$/iu.test(next[0])&&!/(?:ый|ий)$/iu.test(next[0]))break;
  edits.push({start:current.index,end:current.index+current[0].length,text:inflectAdjective(current[0],{plural})});
 }
 for(const edit of edits.sort((a,b)=>b.start-a.start))value=value.slice(0,edit.start)+edit.text+value.slice(edit.end);
 return {text:value,kind:'role'};
}
function leadingAction(value,grammaticalCase='nominative'){
 const match=value.match(/^([а-яё]+)([\s\S]*)$/iu);
 const form=match&&ACTIONS.find(row=>row.includes(lower(match[1])));if(!form)return null;
 const index=grammaticalCase==='genitive'?1:grammaticalCase==='accusative'?2:0;
 // Only the immediate coordinated head is safe to inflect. Arbitrary nouns
 // later in the complement (e.g. «для проведения ... и привлечения ...») stay.
 const rest=match[2].replace(/^(\s+и\s+)([а-яё]+)(?=\s|$)/iu,(original,join,word)=>{
  const second=ACTIONS.find(row=>row.includes(lower(word)));return second?join+second[index]:original;
 });
 return {text:form[index]+rest,kind:'action'};
}
function leadingService(value){
 // Adjectives before «услуги» agree with that noun; names inside quotations
 // and unknown free text are not classified by a broad substring search.
 const match=value.match(/^((?:(?:[а-яё-]+)\s+){0,5})(услуги|услуга)(?=\s|$)/iu);
 if(!match)return null;
 const words=clean(match[1]).split(/\s+/).filter(Boolean);
 if(words.some(word=>!/(?:ые|ие|ая|яя)$/iu.test(word)))return null;
 return {text:value[0].toLocaleLowerCase('ru')+value.slice(1),kind:'service'};
}
function classify(value,item={}){
 const role=leadingRole(value,item);
 if(role){
  let first=true,mixed=false;
  const text=mapSubjectPhrases(value,phrase=>{
   const anotherRole=leadingRole(phrase,item);
   if(!first&&!anotherRole){
    const firstWord=lower(phrase).match(/^[а-яё-]+/u)?.[0];
    const nominalAction=ACTIONS.some(row=>row[0]===firstWord);
    const goods=goodsSubjectForm({...item,name:phrase});
    const danglingAdjective=/^[а-яё-]+$/iu.test(clean(phrase))&&adjective(lower(phrase));
    if(leadingService(phrase)||nominalAction||(goods.recognized&&!goods.needsReview)||danglingAdjective)mixed=true;
   }
   first=false;return anotherRole?.text||phrase;
  });
  // A single specification row can contain several incompatible syntaxes. Keep
  // its source intact and request an explicit form instead of attaching a role
  // genitive to the entire mixed phrase.
  return mixed?{text:value,kind:'mixed',needsReview:true}:{...role,text};
 }
 const action=leadingAction(value);if(action)return action;
 const service=leadingService(value);if(service)return service;
 const goods=goodsSubjectForm({...item,name:value});
 if(goods.recognized)return {...goods,kind:'goods'};
 return {text:value,kind:'unknown'};
}
export function dictionaryKey(name,type='services'){
 return normalized(type)+':'+normalized(name);
}
export function rememberSubjectForm(dictionary=[],item={},type='services'){
 const name=clean(item.name),contractName=clean(item.contractName);
 if(!name||!contractName)throw Error('Заполните название позиции и ее формулировку для договора.');
 const key=dictionaryKey(name,type),entry={key,name,type,contractName};
 if(clean(item.paymentName))entry.paymentName=clean(item.paymentName);
 return [...(Array.isArray(dictionary)?dictionary:[]).filter(row=>dictionaryKey(row.name,row.type) !== key),entry];
}
function dictionaryForm(dictionary,item,type){
 const key=dictionaryKey(item.name,type);
 return (Array.isArray(dictionary)?dictionary:[]).findLast(row=>dictionaryKey(row.name,row.type)===key&&clean(row.contractName));
}
function phraseContains(value,phrase){
 value=normalized(value);phrase=normalized(phrase);if(!phrase)return false;
 let index=value.indexOf(phrase);
 while(index>=0){
  const before=value[index-1],after=value[index+phrase.length];
  if((!before||!/[\p{L}\p{N}]/u.test(before))&&(!after||!/[\p{L}\p{N}]/u.test(after)))return true;
  index=value.indexOf(phrase,index+1);
 }
 return false;
}
const roleContext=project=>clean(project.contractName).replace(/^оказание\s+услуг(?:\s+по)?\s*/iu,'');
function alreadyHasContext(value,project,context){return phraseContains(value,context)||phraseContains(value,project.name);}
function withContext(rows,project,group){
 const title=clean(project.name),roleName=roleContext(project);
 const purpose=clean(project.purchaseContext||project.serviceContext);
 const context=group==='role'?roleName:purpose;
 const join=group==='role'?', ':'; ';
 const values=rows.map(row=>row.contractText);
 if(!context&&!title)return values.join(join);
 const complete=rows.map(row=>alreadyHasContext(row.contractText,project,context));
 if(complete.every(Boolean))return values.join(join);
 // Fully specified user phrases keep their own context. Other rows receive it
 // individually; the complete phrase is not re-inflected or edited in place.
 if(complete.some(Boolean))return rows.map((row,index)=>complete[index]?row.contractText:withContext([row],project,group)).join(join);
 if(group==='role'){
  let bases=values;
  if(!roleName||/^проекта(?:\s|$)/iu.test(roleName)){
   const stripped=values.map(value=>value.replace(/\s+проекта[.\s]*$/iu,''));
   if(stripped.some((value,index)=>value!==values[index]))return stripped.join(join)+' '+(roleName||'проекта «'+title+'»');
  }
  return bases.join(join)+' '+(roleName||'в рамках проекта «'+title+'»');
 }
 return values.join(join)+' '+(purpose||'для проекта «'+title+'»');
}
export function composeSubject(deal={},project={},dictionary=[]){
 const type=deal.type||'services';
 const rows=(deal.items||[]).map((item,index)=>{
  const name=clean(item.name),manual=clean(item.contractName),saved=dictionaryForm(dictionary,item,type);
  let source=manual?'manual':saved?'dictionary':'automatic';
  const input=manual||clean(saved?.contractName)||name;
  let result=classify(input,item);
  // Retain accepted corrections exactly, even when they are not in the built-in
  // vocabulary. The dictionary is an explicit user decision, not auto-learning.
  const explicit=source==='manual'||source==='dictionary';
  let contractText=explicit?input:result.text,warning='';
  if(!name&&!input){source='original';warning='Позиция '+(index+1)+': заполните название.';}
  else if(result.kind==='mixed'){if(!explicit)source='original';warning='«'+name+'»: в одной позиции смешаны разные формулировки. Разделите ее на позиции или укажите согласованный текст для договора.';}
  else if(result.kind==='unknown'&&!explicit){source='original';warning='«'+name+'»: формулировка сохранена как введена. Уточните текст для договора.';}
  else if(type==='supply'&&['role','service','action'].includes(result.kind))warning='«'+name+'»: предмет поставки описывает '+(result.kind==='role'?'роль':result.kind==='service'?'услугу':'действие')+'. Проверьте формулировку; тип договора сохранен.';
  else if(type==='services'&&result.kind==='goods'&&!explicit)warning='«'+name+'»: в услугах указано наименование товара. Уточните предмет; тип договора сохранен.';
  else if(result.kind==='goods'&&result.needsReview&&!explicit)warning='«'+name+'»: сохранена исходная падежная форма. Проверьте ее в тексте договора.';
  return {id:item.id??String(index),name,contractText,kind:result.kind,source,...(warning?{warning}:{})};
 });
 const groups=[];
 for(const row of rows.filter(row=>row.contractText)){
  const kind=row.kind==='role'?'role':'purpose',last=groups.at(-1);
  if(last?.kind===kind)last.rows.push(row);else groups.push({kind,rows:[row]});
 }
 const warnings=rows.flatMap(row=>row.warning?[row.warning]:[]);
 if(type==='works')warnings.push('Для подряда не загружен утвержденный шаблон. Автоматически менять тип договора нельзя.');
 const text=groups.map(group=>withContext(group.rows,project,group.kind)).join('; ');
 const complete=rows.length>0&&rows.every(row=>row.contractText&&(row.source!=='original')&&!(type==='services'&&row.kind==='goods'&&row.source==='automatic'));
 return {text,rows,warnings,complete};
}
// Compatibility API for previously saved suggestions. New automatic subjects
// use composeSubject, which keeps unknown rows and selects a context by kind.
export function serviceForm(name){
 const value=clean(name),role=leadingRole(value);
 if(classify(value).kind==='mixed')return '';
 if(role)return mapSubjectPhrases(role.text,phrase=>leadingRole(phrase)?.text||phrase);
 return leadingAction(value,'genitive')?.text||leadingService(value)?.text||'';
}
export const serviceSubjectFromItems=items=>(items||[]).map(item=>clean(item.contractName)||serviceForm(item.name)||clean(item.name)).filter(Boolean).join(', ');
function paymentPart(subject,type,items,options){
 let value=clean(subject);if(!value)return type==='supply'?'поставку':type==='works'?'работы':'услуги';
 const supplyPrefix=/^(?:за\s+)?(?:поставка|поставку)(?:\s+|$)/iu;
 if(type==='supply'&&supplyPrefix.test(value))return 'поставку '+supplyPaymentSubject(value.replace(supplyPrefix,''),items,true,options);
 const servicePrefix=/^(?:за\s+)?(?:оказание\s+услуг|оказания\s+услуг|услуги|услуг)(?:\s+|$)/iu;
 if(type==='services'&&servicePrefix.test(value))return 'услуги '+value.replace(servicePrefix,'');
 const worksPrefix=/^(?:за\s+)?(?:выполнение\s+работ|работы)(?:\s+|$)/iu;
 if(type==='works'&&worksPrefix.test(value))return 'работы '+value.replace(worksPrefix,'');
 const action=leadingAction(value,'accusative');
 if(action){
  let context=false;
  return mapSubjectPhrases(value,part=>{
   const result=context?null:leadingAction(part,'accusative');
   if(/(?:^|\s)(?:для|в рамках|в целях|с целью|по)\s/iu.test(part))context=true;
   return result?.text||part;
  });
 }
 const role=leadingRole(value);if(role)return 'услуги '+value;
 const service=leadingService(value);
 if(service){
  if(/^услуга(?:\s|$)/iu.test(value))return value.replace(/^услуга/iu,'услугу');
  // Singular ready services: «транспортная услуга» → «транспортную услугу».
  return service.text.replace(/^((?:[а-яё-]+\s+)*)(услуга)(?=\s|$)/iu,(_,adjectives)=>adjectives.replace(/(?:ая|яя)(?=\s)/giu,ending=>lower(ending)==='ая'?'ую':'юю')+'услугу');
 }
 if(type==='supply')return 'поставку '+supplyPaymentSubject(value,items,false,options);
 return (type==='works'?'работы':'услуги')+' '+value;
}
export function paymentSubject(subject,type='services',items=[],options={}){
 // A semicolon is a generated group boundary only for an explicitly automatic
 // subject. In legacy/manual text it can introduce a qualification or a clause.
 let first=true;
 const qualification=value=>/^(?:согласно|без|с|со|для|в|во|при|по|включая|исключая|кроме)(?:\s|$)/iu.test(clean(value))||/(?:^|\s)(?:включен[аоы]?|включён[аоы]?|входит|входят|оплачивается|оплачиваются)(?:\s|$)/iu.test(value);
 return mapSubjectPhrases(clean(subject),part=>{
  const process=first||(options.generatedGroups&&!qualification(part));first=false;
  return process?paymentPart(part,type,items,options):part;
 },{conjunctions:false,commas:false}).trim();
}
