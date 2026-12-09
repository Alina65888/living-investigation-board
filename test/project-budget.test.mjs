import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {BUDGET_FORMATS,LEGACY_BUDGET_FORMATS,SUBSIDY_SECTIONS,BUDGET_SECTION_SCHEMA_VERSION,budgetFormat,budgetGroups,visibleBudgetGroups,budgetIssues,itemsForDeal,refreshEstimateItems,registryRows,budgetItemLinks,matchBudgetSection,needsBudgetSectionUpgrade,prepareBudgetSectionUpgrade} from '../docs/project-budget.js';
import {projectCode,fillProjectCodes,projectDocumentFilename} from '../docs/document-library.js';
import {estimateDocx,registryDocx} from '../docs/project-docx.js';
import {unzipStored} from '../docs/docgen.js';
const estimate=()=>({id:'e',folderId:'mant-pearl',year:'2026',format:'competition',customerId:'c',heading:'Смета',items:[{id:'i',section:0,name:'Руководитель <проекта>',description:'Описание & детали',unit:'месяц',qty:3,price:10.115}]});
const parties=[{id:'p',kind:'npd',fio:'Иванова Анна Ивановна'},{id:'o',kind:'org',name:'ООО «Тест»'}];
const deal=()=>({id:'d',folderId:'mant-pearl',customerId:'c',executorId:'p',number:'1/ЖМ',date:'2026-03-01',items:itemsForDeal(estimate(),['i'])});
const buffer=async name=>{const b=await readFile(new URL('../docs/templates/'+name+'.docx',import.meta.url));return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);};
const xml=async blob=>new TextDecoder().decode(unzipStored(await blob.arrayBuffer())['word/document.xml']);
test('budget groups calculate rounded lines and reject missing values or sections',()=>{
 const e=estimate();assert.equal(budgetGroups(e).length,7);assert.equal(budgetGroups(e)[0].total,30.35);assert.deepEqual(budgetIssues(e),[]);
 for(const patch of [{section:-1},{qty:0},{price:null},{name:''},{unit:''}])assert.ok(budgetIssues({...e,items:[{...e.items[0],...patch}]}).length);
});
test('new subsidy sections match the approved thirteen titles while unversioned indexes keep their old meaning',()=>{
 assert.deepEqual(SUBSIDY_SECTIONS,[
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
 ]);
 const old=estimate(),before=structuredClone(old),fresh={...old,sectionSchemaVersion:BUDGET_SECTION_SCHEMA_VERSION};
 assert.equal(BUDGET_FORMATS.competition.title,'Субсидия');assert.equal(budgetFormat(fresh).sections.length,13);
 assert.equal(budgetFormat(old).sections[5],'Закупка работ и услуг');assert.equal(budgetFormat(old).sections.length,7);assert.deepEqual(old,before);
 assert.equal(budgetFormat({...old,format:'subsidy'}).sections.length,4);assert.equal(budgetFormat({...old,format:'forum'}).sections.length,6);
 assert.equal(budgetFormat({...fresh,format:'grant'}),BUDGET_FORMATS.grant);
});
test('upgrade preview preserves every expense value and link while broad old categories require a deliberate selection',()=>{
 const e={...estimate(),driveSections:['Оплата труда привлеченных специалистов','Закупка работ и услуг','Информационное сопровождение, фото- и видеосъемка'],
  customField:'согласовано',sourceSeed:'source-1',items:[
   {...estimate().items[0],section:0,contractName:'руководителя проекта',paymentName:'сопровождение проекта',cofinancing:3,sourceConflict:{price:10.115,total:30,resolved:false}},
   {...estimate().items[0],id:'broad',section:1,name:'Билеты на экскурсию',description:'Полный исходный текст',price:123},
   {...estimate().items[0],id:'media',section:2,price:7}
  ]};
 const before=structuredClone(e),linked={id:'deal',items:[{estimateId:e.id,estimateItemId:'broad',qty:1,price:123}]},beforeLinked=structuredClone(linked);
 const next=prepareBudgetSectionUpgrade(e);
 assert.deepEqual(e,before);assert.deepEqual(linked,beforeLinked);assert.notEqual(next,e);assert.equal(next.format,'competition');assert.equal(next.sectionSchemaVersion,2);assert.equal(next.driveSections,undefined);
 assert.deepEqual(next.items.map(i=>i.section),[1,-1,8]);assert.equal(next.items[1].previousSection,'Закупка работ и услуг');
 for(let index=0;index<e.items.length;index++){
  const {section:oldSection,previousSection:oldPrevious,...original}=e.items[index];
  const {section:newSection,previousSection:newPrevious,...actual}=next.items[index];
  assert.deepEqual(actual,original);assert.notEqual(next.items[index],e.items[index]);
 }
 assert.equal(next.customField,e.customField);assert.equal(next.sourceSeed,e.sourceSeed);
 assert.equal(next.items.reduce((sum,i)=>sum+i.qty*i.price,0),e.items.reduce((sum,i)=>sum+i.qty*i.price,0));
 assert.ok(budgetIssues(next).some(message=>/выберите раздел/.test(message)));
 assert.deepEqual(prepareBudgetSectionUpgrade(next),next,'reopening or repeated preparation must not interpret new indexes as legacy ones');
});
test('only exact section titles and narrow known aliases are accepted without guessing from expense names',()=>{
 assert.equal(matchBudgetSection('  13. Организация церемоний, культурных программ и экскурсий  ',SUBSIDY_SECTIONS),12);
 assert.equal(matchBudgetSection('Фото- и видеосъёмка мероприятия',SUBSIDY_SECTIONS),8);
 assert.equal(matchBudgetSection('Трансфер',SUBSIDY_SECTIONS),10);
 assert.equal(matchBudgetSection('Оплата труда штатных работников, включая НДФЛ',SUBSIDY_SECTIONS),0);
 for(const title of ['Оплата труда','Страховые взносы','Закупка работ и услуг','Иные расходы','Аренда и приобретение оборудования и расходных материалов'])assert.equal(matchBudgetSection(title,SUBSIDY_SECTIONS),-1,title);
 const next=prepareBudgetSectionUpgrade({...estimate(),items:[{...estimate().items[0],section:5,name:'Фото- и видеосъемка'}]});
 assert.equal(next.items[0].section,-1);assert.equal(next.items[0].previousSection,LEGACY_BUDGET_FORMATS.competition.sections[5]);
});
test('a linked original and the grant form cannot be upgraded through the subsidy preview',()=>{
 const linked={...estimate(),driveFile:'google-doc',driveSections:['Первый раздел','Второй раздел'],items:[{...estimate().items[0],section:1}]},before=structuredClone(linked);
 assert.deepEqual(budgetFormat(linked).sections,linked.driveSections);assert.equal(needsBudgetSectionUpgrade(linked),true);
 assert.throws(()=>prepareBudgetSectionUpgrade(linked),/связанной сметы/);assert.deepEqual(linked,before);
 const grant={...estimate(),format:'grant',sectionSchemaVersion:2};assert.equal(needsBudgetSectionUpgrade(grant),false);assert.throws(()=>prepareBudgetSectionUpgrade(grant),/Форма гранта/);
 const fresh={...estimate(),sectionSchemaVersion:2};assert.equal(needsBudgetSectionUpgrade(fresh),false);assert.equal(needsBudgetSectionUpgrade(estimate()),true);assert.equal(needsBudgetSectionUpgrade(undefined),false);
});
test('new subsidy numbering remains consecutive when only the last or distant sections have expenses',()=>{
 const e={...estimate(),sectionSchemaVersion:2,items:[{...estimate().items[0],section:12},{...estimate().items[0],id:'other',section:4}]};
 assert.deepEqual(visibleBudgetGroups(e).map(g=>[g.index,g.number,g.name]),[[4,'1',SUBSIDY_SECTIONS[4]],[12,'2',SUBSIDY_SECTIONS[12]]]);
 assert.deepEqual(budgetIssues(e),[]);
});
test('selected budget positions are copied and refresh is explicit, retaining manual deal positions',()=>{
 const e=estimate(),d=deal();e.items[0].price=100;assert.equal(d.items[0].price,10.115);
 d.items.push({id:'manual',name:'Дополнение',qty:1,price:1});d.items=refreshEstimateItems(d,e);
 assert.equal(d.items[0].price,100);assert.equal(d.items[1].id,'manual');assert.equal(budgetItemLinks(e,[d]).get('i').length,1);
 assert.throws(()=>itemsForDeal(e,[]));
});
test('registry is scoped to folder, year and customer, keeps separate numbers and counts each deal once',()=>{
 const e=estimate(),d=deal(),business={...d,id:'b',executorId:'o',invoiceNumber:'02/26',invoiceDate:'2026-02-28'};
 const rows=registryRows(e,[d,business,{...d,id:'wrong-folder',folderId:'other'},{...d,id:'old',date:'2025-03-01'},{...d,id:'other-customer',customerId:'other'}],parties);
 assert.equal(rows.length,2);assert.equal(rows[0].documents,'Договор № 1/ЖМ от 01.03.2026');assert.match(rows[0].counterparty,/Самозанятый Иванова Анна/);
 assert.equal(rows[1].documents,'Счет № 02/26 от 28.02.2026\nДоговор № 1/ЖМ от 01.03.2026');assert.equal(rows.reduce((n,r)=>n+r.total,0),60.7);
 assert.ok(registryRows(e,[{...d,number:''}],parties)[0].issues.length);
});
test('project codes migrate only blanks and all filenames use short codes',()=>{
 const folders=[{id:'mant-pearl',name:'Жемчужина мира',code:''},{id:'mant-mt',code:'МОЙ'}];fillProjectCodes(folders);
 assert.equal(folders[0].code,'ЖМ');assert.equal(folders[1].code,'МОЙ');assert.equal(projectCode({name:'Новый проект'}),'НП');assert.equal(projectDocumentFilename('estimate',folders[0],2026),'Смета (ЖМ 26).docx');
});
test('Word exports repeat sections and rows with escaped text, exact margins and no unresolved fields',async()=>{
 const e=estimate();const x=await xml(await estimateDocx(e,{},await buffer('estimate-competition')));
 assert.equal((x.match(/ИТОГО:/g)||[]).length,1);assert.match(x,/Руководитель &lt;проекта&gt;/);assert.match(x,/Описание &amp; детали/);assert.doesNotMatch(x,/\{\{/);assert.match(x,/w:left="708\.661/);
 const r=await xml(await registryDocx(e,[deal()],parties,{},await buffer('project-register')));assert.match(r,/№ 1\/ЖМ от 01.03.2026/);assert.doesNotMatch(r,/\{\{/);
 const template=await buffer('project-register');await assert.rejects(()=>registryDocx(e,[{...deal(),number:''}],parties,{},template));
});
test('approved grant form computes cofinancing and requested funding, signature checkbox applies only to estimate',async()=>{
 const e={...estimate(),format:'grant',signerEnabled:false,signerPosition:'Председатель сметы',signerName:'И. И. Иванов',items:[{...estimate().items[0],price:10000,qty:2,cofinancing:5000}]};
 assert.deepEqual(budgetIssues(e),[]);assert.ok(budgetIssues({...e,items:[{...e.items[0],cofinancing:20001}]}).length);
 const x=await xml(await estimateDocx(e,{},await buffer('estimate-grant')));assert.match(x,/landscape/);assert.match(x,/Софинансирование/);assert.match(x,/15 000,00/);assert.doesNotMatch(x,/Председатель сметы|И\. И\. Иванов|\{\{/);
 const withSign=await xml(await estimateDocx({...e,signerEnabled:true},{},await buffer('estimate-grant')));assert.match(withSign,/Председатель сметы/);
 const sub=await xml(await estimateDocx({...e,format:'competition'},{},await buffer('estimate-competition')));assert.doesNotMatch(sub,/Председатель сметы/);
 const r=await xml(await registryDocx(e,[deal()],parties,{},await buffer('project-register')));assert.match(r,/Председатель сметы/);
});

test('transfer and refresh use the estimate title without its final full stop',()=>{
 const e=estimate(),i=e.items[0];
 Object.assign(i,{name:'Подарочный фонд (Книги). ',contractName:'набор 2.1.',description:'Описание. Версия 2.1.'});
 const [copied]=itemsForDeal(e,[i.id]);
 assert.equal(copied.name,'Подарочный фонд (Книги)');
 assert.equal(copied.contractName,'набор 2.1');
 assert.equal(copied.description,i.description);
 i.name='Книги. Том 2.';
 assert.equal(refreshEstimateItems({items:[copied]},e)[0].name,'Книги. Том 2');
 i.name='Книги...';
 assert.equal(itemsForDeal(e,[i.id])[0].name,i.name);
});

test('empty sections disappear, numbering is consecutive and two signatures share a table',async()=>{
 const e={...estimate(),heading:'Смета по конкурсной процедуре',signerEnabled:true,signerPosition:'Первый подписант',signerName:'П. П. Первый',secondSignerEnabled:true,secondSignerPosition:'Второй подписант',secondSignerName:'В. В. Второй',items:[{...estimate().items[0],section:3},{...estimate().items[0],id:'second',section:5}]};
 const x=await xml(await estimateDocx(e,{},await buffer('estimate-competition')));
 assert.match(x,/Смета расходов/);assert.doesNotMatch(x,/Смета по конкурсной процедуре|Оплата труда|Страховые взносы/);
 assert.match(x,/>1\.1</);assert.match(x,/>2\.1</);assert.doesNotMatch(x,/>1\.\.</);
 const signatures=x.match(/<w:tbl\b[\s\S]*?<\/w:tbl>/g).find(t=>t.includes('Второй подписант'));
 assert.match(signatures,/Первый подписант/);assert.equal((signatures.match(/<w:tc>/g)||[]).length,2);
 const single=await xml(await estimateDocx({...e,secondSignerEnabled:false},{},await buffer('estimate-competition')));assert.doesNotMatch(single,/Второй подписант/);
 const hidden=await xml(await estimateDocx({...e,signerEnabled:false},{},await buffer('estimate-competition')));assert.doesNotMatch(hidden,/Первый подписант|Второй подписант/);
});

test('estimate refresh preserves manually corrected wording by stable source ids after renaming and reordering',()=>{
 const e=estimate();e.items[0].contractName='руководителя проекта';
 e.items.push({...e.items[0],id:'i2',name:'Фотограф',contractName:'фотографа'});
 const items=itemsForDeal(e,['i','i2']);items[0].contractName='координатора программы';items[0].paymentName='сопровождение программы';
 e.items.reverse();e.items.find(i=>i.id==='i').name='Руководитель программы';e.items.find(i=>i.id==='i').contractName='руководителя программы';e.items.find(i=>i.id==='i').price=30;
 const sourceBefore=structuredClone(e),updated=refreshEstimateItems({items},e);
 assert.equal(updated[0].estimateItemId,'i');assert.equal(updated[0].name,'Руководитель программы');assert.equal(updated[0].price,30);
 assert.equal(updated[0].contractName,'координатора программы');assert.equal(updated[0].paymentName,'сопровождение программы');assert.equal(updated[0].estimateOverrides.contractName,true);
 assert.equal(updated[1].estimateItemId,'i2');assert.equal(updated[1].contractName,'фотографа');assert.deepEqual(e,sourceBefore);
 assert.equal(refreshEstimateItems({items:updated},e)[0].contractName,'координатора программы','later refreshes still protect the correction');
});

test('estimate refresh updates untouched source wording and preserves explicitly cleared wording',()=>{
 const e=estimate();e.items[0].contractName='руководителя проекта';const original=itemsForDeal(e,['i']);
 e.items[0].contractName='руководителя программы';const automatic=refreshEstimateItems({items:original},e);
 assert.equal(automatic[0].contractName,'руководителя программы');assert.equal(automatic[0].estimateDefaults.contractName,'руководителя программы');
 automatic[0].contractName='';const manual=refreshEstimateItems({items:automatic},e);assert.equal(manual[0].contractName,'');assert.equal(manual[0].estimateOverrides.contractName,true);
 const initiallyBlank=itemsForDeal({...e,items:[{...e.items[0],contractName:''}]},['i']);initiallyBlank[0].estimateOverrides={contractName:true};
 assert.equal(refreshEstimateItems({items:initiallyBlank},e)[0].contractName,'','an explicit blank is not the absence of an override');
});

test('legacy copied wording without provenance is preserved, missing source rows are never deleted',()=>{
 const e=estimate();e.items[0].contractName='руководителя программы';
 const old={id:'legacy',estimateId:e.id,estimateItemId:'i',name:'Старое имя',contractName:'согласованная формулировка',qty:1,price:7};
 const removed={...old,id:'missing',estimateItemId:'removed',contractName:'для удаленной строки'};
 const updated=refreshEstimateItems({items:[old,removed]},e);
 assert.equal(updated[0].contractName,old.contractName);assert.equal(updated[0].name,e.items[0].name);assert.deepEqual(updated[1],removed);
 assert.throws(()=>refreshEstimateItems({items:[removed]},e),/больше не найдены/);
});
