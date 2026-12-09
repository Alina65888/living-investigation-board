import test from 'node:test';
import assert from 'node:assert/strict';
import {dictionaryKey} from '../docs/subject-grammar.js';
import {BUDGET_FORMATS,SUBSIDY_SECTIONS,budgetFormat} from '../docs/project-budget.js';
import {
 nextContractNumber,contractNumberTaken,applyProjectDefaults,projectServiceSubject,
 proposedSubject,enableAutomaticSubject,resetProjectField,projectDocumentYear,
 readProjectCard,projectCardFields,estimateWithProjectCard,synchronizeProjectDocuments,applyEstimateProjectDefaults
} from '../docs/project-cards.js';
const folder={id:'national',name:'День иностранного студента',code:'НА',profiles:{2026:{startDate:'2026-09-01',endDate:'2026-10-31',contractName:'межвузовского фестиваля «День иностранного студента»',signerEnabled:false,signerPosition:'Председатель',signerName:'И. И. Иванов'}}};
const autoDeal=patch=>({id:'new',folderId:folder.id,type:'services',date:'2026-11-29',subject:'',subjectMode:'auto',subjectVersion:1,projectDefaults:{date:'2026-11-29',subject:''},items:[{id:'role',name:'Руководитель проекта',qty:1,price:5000}],...patch});

test('contract numbering is separate per project/year, zero padded, skips existing and copied numbers',()=>{
 const d={id:'new',folderId:'national',date:'2026-09-01'},deals=[{...d,id:'old',number:'01-26/НА'},{...d,id:'last',number:'09-26/НА'},{...d,id:'other',folderId:'voices',number:'99-26/ГП'},{...d,id:'year',date:'2025-01-01',number:'99-25/НА'}];
 assert.equal(nextContractNumber(d,deals,folder),'10-26/НА');
 assert.equal(nextContractNumber({...d,date:'2027-01-01'},deals,folder),'01-27/НА');
 assert.equal(contractNumberTaken({...d,number:'1-26/на'},deals),true);
 assert.equal(contractNumberTaken({...d,number:'БН'},deals),false);
});

test('tracked dates follow the card, manual dates/deadlines and existing numbers remain authoritative',()=>{
 const f=structuredClone(folder),d=autoDeal();
 applyProjectDefaults(d,f,[],2026);
 assert.equal(d.date,'2026-09-01');assert.equal(d.deadline,'2026-10-31');assert.equal(d.period,'с 1 сентября по 31 октября 2026\u00a0года');assert.equal(d.number,'01-26/НА');
 d.number='особый-номер';d.deadline='2026-10-15';d.date='2026-09-07';applyProjectDefaults(d,f,[],2026);
 assert.equal(d.number,'особый-номер');assert.equal(d.deadline,'2026-10-15');assert.equal(d.date,'2026-09-07');assert.equal(d.projectOverrides.date,true);
 f.profiles[2026].startDate='2026-09-05';f.profiles[2026].endDate='2026-11-30';applyProjectDefaults(d,f,[],2026);
 assert.equal(d.date,'2026-09-07');assert.equal(d.deadline,'2026-10-15');assert.equal(d.period,'с 5 сентября по 30 ноября 2026\u00a0года');
 assert.equal(resetProjectField(d,'date',f),true);assert.equal(d.date,'2026-09-05');assert.equal(d.projectOverrides.date,undefined);
 assert.equal(resetProjectField(d,'paymentDate',f),false);assert.equal(d.paymentDate,undefined);
});

test('untracked legacy values are not rewritten when opening or renaming a project',()=>{
 const f=structuredClone(folder),subject='руководителя проекта '+f.profiles[2026].contractName;
 const d={id:'old',folderId:f.id,type:'services',date:'2026-01-01',number:'старый',deadline:'2026-04-01',period:'По отдельной заявке',customerId:'own-old',subject,items:[{name:'Руководитель проекта',qty:1,price:100}]};
 const tracked={...structuredClone(d),id:'old-tracked',projectDefaults:{subject}};
 const data={folders:[f],deals:[d,tracked],estimates:[]};synchronizeProjectDocuments(data);
 f.name='Новое название';Object.assign(f.profiles[2026],{startDate:'2026-09-05',endDate:'2026-11-30',contractName:'нового фестиваля',customerId:'own-new'});synchronizeProjectDocuments(data);
 for(const row of [d,tracked]){
  assert.equal(row.subject,subject);assert.equal(row.date,'2026-01-01');assert.equal(row.deadline,'2026-04-01');assert.equal(row.period,'По отдельной заявке');assert.equal(row.customerId,'own-old');assert.equal(row.number,'старый');
 }
 assert.equal(synchronizeProjectDocuments(data),false,'repeated reads must not keep writing metadata');
});

test('subject proposals combine role and annual context without changing input rows',()=>{
 const d={date:'2026-09-01',items:[{name:'Руководитель проекта'}]},before=structuredClone(d);
 assert.equal(projectServiceSubject(d,folder),'руководителя проекта межвузовского фестиваля «День иностранного студента»');assert.deepEqual(d,before);
 d.items[0].contractName=projectServiceSubject(d,folder);assert.equal(projectServiceSubject(d,folder),d.items[0].contractName);
 const e={year:2026,signerPosition:'Директор реестра'};assert.equal(estimateWithProjectCard(e,folder).signerEnabled,false);assert.equal(e.signerPosition,'Директор реестра');
});

test('only an explicit automatic mode rebuilds older subjects, including old duplicate project words',()=>{
 const f={id:'pearl',name:'Жемчужина мира',profiles:{2026:{contractName:'проекта студенческого фестиваля «Жемчужина мира»'}}};
 const old='руководителя проекта проекта студенческого фестиваля «Жемчужина мира»';
 const d={id:'d',type:'services',folderId:f.id,date:'2026-03-01',number:'01-26/ЖМ',subject:old,items:[{name:'Руководитель проекта',qty:1,price:20000}],projectDefaults:{subject:old}};
 const items=structuredClone(d.items);applyProjectDefaults(d,f,[d]);assert.equal(d.subject,old);
 const proposal=enableAutomaticSubject(d,f);assert.equal(proposal.text,'руководителя проекта студенческого фестиваля «Жемчужина мира»');
 assert.equal(d.subject,proposal.text);assert.equal(d.subjectMode,'auto');assert.equal(d.subjectVersion,1);assert.deepEqual(d.items,items);assert.equal(d.number,'01-26/ЖМ');
});

test('manual text, including an explicitly emptied subject, never has project phrases replaced',()=>{
 const f={id:'f',name:'Фестиваль',profiles:{2026:{contractName:'фестиваля'}}};
 const d={id:'d',folderId:'f',date:'2026-09-01',type:'services',subject:'руководителя проекта фестиваля',subjectMode:'manual',items:[{name:'Руководитель проекта'}],projectOverrides:{subject:true}};
 applyProjectDefaults(d,f,[d]);f.name='Фестиваль народов';f.profiles[2026].contractName='фестиваля народов';applyProjectDefaults(d,f,[d]);
 assert.equal(d.subject,'руководителя проекта фестиваля');d.subject='';applyProjectDefaults(d,f,[d]);assert.equal(d.subject,'');
});

test('new automatic subjects refresh with rows and switch to manual when the saved text is edited',()=>{
 const d=autoDeal();applyProjectDefaults(d,folder,[d]);
 assert.equal(d.subject,'руководителя проекта межвузовского фестиваля «День иностранного студента»');
 d.items[0].name='Фотограф';applyProjectDefaults(d,folder,[d]);assert.match(d.subject,/^фотографа /);
 d.subject='Согласованное сопровождение проекта';applyProjectDefaults(d,folder,[d]);assert.equal(d.subjectMode,'manual');assert.equal(d.projectOverrides.subject,true);
 d.items[0].name='Координатор';applyProjectDefaults(d,folder,[d]);assert.equal(d.subject,'Согласованное сопровождение проекта');
 enableAutomaticSubject(d,folder);assert.match(d.subject,/^координатора /);assert.equal(d.projectOverrides.subject,undefined);
 d.items=[];applyProjectDefaults(d,folder,[d]);assert.equal(d.subject,'','deleting every source row must not leave the old generated promise');
});

test('a legacy empty field also waits for explicit adoption and unfiled automatic subjects work',()=>{
 const legacy={type:'services',date:'2026-01-01',subject:'',items:[{name:'Фотограф'}]};applyProjectDefaults(legacy,folder,[legacy]);assert.equal(legacy.subject,'');
 enableAutomaticSubject(legacy,null);assert.equal(legacy.subject,'фотографа');legacy.items[0].name='Координатор';
 assert.equal(synchronizeProjectDocuments({folders:[],deals:[legacy],estimates:[]}),true);assert.equal(legacy.subject,'координатора');
});

test('manual date changes keep the bound annual profile until an explicit year change',()=>{
 const f=structuredClone(folder);f.profiles[2027]={startDate:'2027-02-01',endDate:'2027-03-01',contractName:'следующего фестиваля'};
 const d=autoDeal();applyProjectDefaults(d,f,[d],2026);d.date='2027-01-05';d.projectOverrides={date:true};applyProjectDefaults(d,f,[d]);
 assert.equal(projectDocumentYear(d),'2026');assert.equal(d.date,'2027-01-05');assert.match(d.subject,/межвузовского фестиваля/);
 applyProjectDefaults(d,f,[d],2027);assert.equal(projectDocumentYear(d),'2027');assert.match(d.subject,/следующего фестиваля/);assert.equal(d.date,'2027-01-05');
 resetProjectField(d,'date',f);assert.equal(d.date,'2027-02-01');
});

test('project cards keep separate role and purpose contexts, accept custom grantmakers and reject reversed dates',()=>{
 const f=new FormData();for(const [k,v] of Object.entries({year:'2026',externalCustomer:'Собственный фонд',contractName:'Оказание услуг межвузовского фестиваля',purchaseContext:'для проведения межвузовского фестиваля',startDate:'2026-09-01',endDate:'2026-10-31',amount:'200000',fundingType:'grant'}))f.set(k,v);
 const {card}=readProjectCard(f);assert.equal(card.externalCustomer,'Собственный фонд');assert.equal(card.contractName,'межвузовского фестиваля');assert.equal(card.purchaseContext,'для проведения межвузовского фестиваля');assert.equal(card.signerEnabled,false);assert.equal(card.amount,200000);
 const html=projectCardFields({profiles:{2026:card}},2026);assert.match(html,/Продолжение для ролей/);assert.match(html,/Цель услуг, поставок и работ/);
 f.set('endDate','2026-08-31');assert.throws(()=>readProjectCard(f));
});

test('synchronization uses the dictionary for automatic deals without changing source titles or old deals',()=>{
 const f={id:'f',name:'Фестиваль',profiles:{2026:{purchaseContext:'для фестиваля'}}};
 const d=autoDeal({folderId:'f',type:'supply',items:[{id:'i',name:'VIP kit',qty:1,price:10}]});
 const legacy={...structuredClone(d),id:'old',subject:'VIP kit, согласовано',subjectMode:'manual'};
 const data={folders:[f],deals:[d,legacy],estimates:[],subjectDictionary:[{key:dictionaryKey('VIP kit','supply'),name:'VIP kit',type:'supply',contractName:'подарочный набор'}]};
 synchronizeProjectDocuments(data);assert.equal(d.subject,'подарочный набор для фестиваля');assert.equal(d.items[0].name,'VIP kit');assert.equal(legacy.subject,'VIP kit, согласовано');
});

test('linked contract numbers stay stable, and annual updates only synchronize opted-in subject text',()=>{
 const f=structuredClone(folder);Object.assign(f.profiles[2026],{customerId:'own',officialName:'Старое наименование',externalCustomer:'Первый фонд',agreementNumber:'С-1'});
 const d=autoDeal({number:'01-26/НА',paymentDate:'2026-11-01',invoiceDate:'2026-11-02'}),e={id:'e',folderId:f.id,year:'2026',items:[]};
 const data={folders:[f],deals:[d],estimates:[e]};synchronizeProjectDocuments(data);const previous=structuredClone(data.folders);
 f.name='Новое название';Object.assign(f.profiles[2026],{startDate:'2026-09-05',endDate:'2026-11-30',customerId:'own2',contractName:'обновленного фестиваля',externalCustomer:'Другой фонд',agreementNumber:'С-2',officialName:'Новое наименование'});
 data.deals.push({...d,id:'b',number:'02-26/НА'});assert.equal(synchronizeProjectDocuments(data,previous),true);
 assert.equal(d.date,'2026-09-05');assert.equal(d.deadline,'2026-11-30');assert.equal(d.customerId,'own2');assert.equal(d.paymentDate,'2026-11-01');assert.equal(d.invoiceDate,'2026-11-02');assert.equal(d.items[0].price,5000);
 assert.equal(d.subject,'руководителя проекта обновленного фестиваля');assert.equal(d.number,'01-26/НА');assert.equal(e.agreementNumber,'С-2');assert.equal(e.officialName,'Новое наименование');assert.match(e.registryTitle,/Новое название/);
 assert.equal(synchronizeProjectDocuments(data),false);f.profiles[2026].externalCustomer='';synchronizeProjectDocuments(data);assert.equal(e.externalCustomer,'');
});

test('custom estimate text is protected while generated titles follow the project name',()=>{
 const f={id:'f',name:'Фестиваль',profiles:{2026:{contractName:'фестиваля'}}};
 const custom={id:'custom',folderId:'f',year:2026,subtitle:'Особая смета: Фестиваль, этап 2',registryTitle:'Отчет по Фестиваль',officialName:'Ручное наименование'};
 const auto={id:'auto',folderId:'f',year:2026};const data={folders:[f],deals:[],estimates:[custom,auto]};synchronizeProjectDocuments(data);
 f.name='Фестиваль народов';f.profiles[2026].officialName='По программе';synchronizeProjectDocuments(data);
 assert.equal(custom.subtitle,'Особая смета: Фестиваль, этап 2');assert.equal(custom.registryTitle,'Отчет по Фестиваль');assert.equal(custom.officialName,'Ручное наименование');assert.equal(auto.subtitle,'на реализацию проекта «Фестиваль народов» в 2026 году');assert.equal(synchronizeProjectDocuments(data),false);
});

test('changing funding type updates existing estimate layouts without dropping expense rows',()=>{
 const f={id:'f',name:'Проект',profiles:{2026:{fundingType:'grant'}}};
 const e={id:'e',folderId:'f',year:'2026',format:'grant',heading:'Бюджет',projectInfo:{name:'Проект',fundingType:'grant'},items:[{id:'insurance',section:2,name:'Взносы',qty:1,price:100},{id:'other',section:0,name:'Координатор',qty:2,price:150}]};
 f.profiles[2026].fundingType='subsidy';synchronizeProjectDocuments({folders:[f],deals:[],estimates:[e]});
 assert.equal(e.format,'competition');assert.equal(e.sectionSchemaVersion,2);assert.equal(e.items.length,2);assert.equal(e.items[0].section,-1);assert.equal(e.items[0].previousSection,'Страховые взносы');assert.equal(e.items[1].section,0);assert.equal(e.items[1].previousSection,undefined);assert.equal(e.items[1].price,150);
});

test('saving the annual subsidy card keeps every legacy section index until an explicit reviewed upgrade',()=>{
 const f={id:'f',name:'Проект',profiles:{2026:{fundingType:'subsidy',agreementNumber:'Новое соглашение'}}};
 const estimates=['competition','forum','subsidy'].map((format,index)=>({id:format,folderId:'f',year:'2026',format,items:[{id:'row-'+index,section:2,name:'Согласованная позиция',qty:2,price:123.45}]}));
 const old=estimates.map(e=>({format:e.format,sections:structuredClone(budgetFormat(e).sections),items:structuredClone(e.items)}));
 const data={folders:[f],deals:[],estimates};synchronizeProjectDocuments(data);
 estimates.forEach((e,index)=>{assert.equal(e.format,old[index].format);assert.equal(e.sectionSchemaVersion,undefined);assert.deepEqual(e.items,old[index].items);assert.deepEqual(budgetFormat(e).sections,old[index].sections);});
 assert.equal(synchronizeProjectDocuments(data),false);
 const e={id:'explicit',folderId:'f',year:'2026',format:'competition',items:[{id:'broad',section:5,name:'Фото- и видеосъемка',qty:2,price:123.45}]};
 applyEstimateProjectDefaults(e,f,f,true);assert.equal(e.sectionSchemaVersion,2);assert.equal(e.items[0].section,-1);assert.equal(e.items[0].previousSection,'Закупка работ и услуг');assert.equal(e.items[0].price,123.45);
});

test('changing to a grant reads the actual old or new subsidy labels and keeps the original grant form',()=>{
 const f={id:'f',name:'Проект',profiles:{2026:{fundingType:'grant'}}};
 const row={id:'row',section:5,name:'Оборудование',description:'Исходный текст',unit:'комплект',qty:2,price:123.45,cofinancing:10};
 const old={id:'old',folderId:'f',year:'2026',format:'competition',projectInfo:{fundingType:'subsidy'},items:[structuredClone(row)]};
 const modern={...structuredClone(old),id:'new',sectionSchemaVersion:2};
 const originalGrant={id:'grant',folderId:'f',year:'2026',format:'grant',items:[{...row,section:2}]},originalRows=structuredClone(originalGrant.items);
 synchronizeProjectDocuments({folders:[f],deals:[],estimates:[old,modern,originalGrant]});
 assert.equal(old.items[0].previousSection,'Закупка работ и услуг');assert.equal(modern.items[0].previousSection,SUBSIDY_SECTIONS[5]);
 for(const e of [old,modern]){assert.equal(e.format,'grant');assert.equal(e.sectionSchemaVersion,undefined);assert.equal(e.items[0].section,-1);assert.equal(e.items[0].price,row.price);assert.equal(e.items[0].cofinancing,10);assert.equal(budgetFormat(e),BUDGET_FORMATS.grant);}
 assert.deepEqual(originalGrant.items,originalRows);assert.equal(budgetFormat(originalGrant).sections.length,11);assert.deepEqual(budgetFormat(originalGrant).numbers,['1.1','1.2','1.3','2','3','4','5','6','7','8','9']);
});

test('changing annual funding cannot replace sections controlled by a Google document',()=>{
 const f={id:'f',name:'Проект',profiles:{2026:{fundingType:'grant'}}};
 for(const link of [{driveFile:'linked-doc',driveSections:['По оригиналу']},{driveFile:'linked-doc'},{driveSections:['Сохраненный самостоятельный раздел']}]){
  const e={id:'e',folderId:'f',year:'2026',format:'competition',projectInfo:{fundingType:'subsidy'},items:[{id:'i',section:0,name:'Позиция',qty:2,price:10}],...link},rows=structuredClone(e.items),sections=structuredClone(budgetFormat(e).sections);
  applyEstimateProjectDefaults(e,f);assert.equal(e.format,'competition');assert.equal(e.sectionSchemaVersion,undefined);assert.deepEqual(e.items,rows);assert.deepEqual(budgetFormat(e).sections,sections);
 }
});
