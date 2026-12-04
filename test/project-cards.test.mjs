import test from 'node:test';
import assert from 'node:assert/strict';
import {nextContractNumber,contractNumberTaken,applyProjectDefaults,projectServiceSubject,readProjectCard,estimateWithProjectCard,synchronizeProjectDocuments} from '../docs/project-cards.js';
const folder={id:'national',code:'НА',profiles:{2026:{startDate:'2026-09-01',endDate:'2026-10-31',contractName:'межвузовского фестиваля «День иностранного студента»',signerEnabled:false,signerPosition:'Председатель',signerName:'И. И. Иванов'}}};
test('contract numbering is separate per project/year, zero padded, skips existing and copied numbers',()=>{
 const d={id:'new',folderId:'national',date:'2026-09-01'},deals=[{...d,id:'old',number:'01-26/НА'},{...d,id:'last',number:'09-26/НА'},{...d,id:'other',folderId:'voices',number:'99-26/ГП'},{...d,id:'year',date:'2025-01-01',number:'99-25/НА'}];
 assert.equal(nextContractNumber(d,deals,folder),'10-26/НА');
 assert.equal(nextContractNumber({...d,date:'2027-01-01'},deals,folder),'01-27/НА');
 assert.equal(contractNumberTaken({...d,number:'1-26/на'},deals),true);
 assert.equal(contractNumberTaken({...d,number:'БН'},deals),false);
});
test('project date follows the card while manual service deadlines and existing numbers are preserved',()=>{
 const d={id:'new',folderId:'national',date:'2026-11-29',projectDefaults:{date:'2026-11-29'}};
 applyProjectDefaults(d,folder,[],2026);assert.equal(d.date,'2026-09-01');assert.equal(d.deadline,'2026-10-31');assert.match(d.period,/с 01 сентября 2026 г. по 31 октября 2026 г./);assert.equal(d.number,'01-26/НА');
 d.number='особый-номер';d.deadline='2026-10-15';applyProjectDefaults(d,folder,[],2026);assert.equal(d.number,'особый-номер');assert.equal(d.deadline,'2026-10-15');
 const old={id:'old',folderId:'national',date:'2026-01-01',number:'старый',deadline:'2026-04-01'};applyProjectDefaults(old,folder,[],2026);assert.equal(old.date,'2026-09-01');assert.equal(old.number,'старый');
});
test('subject combines role and inflected project name once; estimate toggle does not mutate register values',()=>{
 const d={date:'2026-09-01',items:[{name:'Руководитель проекта'}]};assert.equal(projectServiceSubject(d,folder),'руководителя проекта межвузовского фестиваля «День иностранного студента»');
 d.items[0].contractName=projectServiceSubject(d,folder);assert.equal(projectServiceSubject(d,folder),d.items[0].contractName);
 const e={year:2026,signerPosition:'Директор реестра'};assert.equal(estimateWithProjectCard(e,folder).signerEnabled,false);assert.equal(e.signerPosition,'Директор реестра');
});
test('project cards accept custom grantmakers and reject reversed dates without inventing values',()=>{
 const f=new FormData();for(const [k,v] of Object.entries({year:'2026',externalCustomer:'Собственный фонд',contractName:'Оказание услуг межвузовского фестиваля',startDate:'2026-09-01',endDate:'2026-10-31',amount:'200000',fundingType:'grant'}))f.set(k,v);
 const {card}=readProjectCard(f);assert.equal(card.externalCustomer,'Собственный фонд');assert.equal(card.contractName,'межвузовского фестиваля');assert.equal(card.signerEnabled,false);assert.equal(card.amount,200000);f.set('endDate','2026-08-31');assert.throws(()=>readProjectCard(f));
});
test('linked contract number remains stable when later contracts already exist',()=>{
 const d={id:'a',folderId:folder.id,type:'services',date:'2026-09-01',number:'01-26/НА',projectDefaults:{number:'01-26/НА'},projectBinding:{folderId:folder.id,year:'2026'}};
 applyProjectDefaults(d,folder,[d,{...d,id:'b',number:'02-26/НА'}],2026);assert.equal(d.number,'01-26/НА');
});
test('editing one annual card synchronizes old and new documents, retains explicit overrides and other years',()=>{
 const f=structuredClone(folder);f.name='Старое название';Object.assign(f.profiles[2026],{customerId:'own',officialName:'Оказание услуг — старое',externalCustomer:'Первый фонд',agreementNumber:'С-1',agreementDate:'2026-08-01'});
 const d={id:'legacy',folderId:f.id,type:'services',number:'01-26/НА',date:'2026-03-01',subject:'руководителя проекта '+f.profiles[2026].contractName,items:[{name:'Руководитель проекта',qty:1,price:5000}],paymentDate:'2026-11-01',invoiceDate:'2026-11-02'};
 const manual={...structuredClone(d),id:'manual',number:'02-26/НА',subject:'Специальная услуга для команды',period:'Только 10 сентября',projectOverrides:{subject:true,period:true}};
 const past={...structuredClone(d),id:'past',date:'2025-09-01',number:'01-25/НА'};
 const e={id:'e',folderId:f.id,year:'2026',subtitle:'на реализацию проекта «Старое название» в 2026 году',registryTitle:'по проекту «Старое название» в 2026 году',items:[]};
 const data={folders:[f],deals:[d,manual,past],estimates:[e]};synchronizeProjectDocuments(data);
 assert.equal(d.date,'2026-09-01');assert.equal(e.customerId,'own');const previous=structuredClone(data.folders);
 f.name='Новое название';Object.assign(f.profiles[2026],{startDate:'2026-09-05',endDate:'2026-11-30',customerId:'own2',contractName:'обновленного фестиваля',externalCustomer:'Другой фонд',agreementNumber:'С-2',officialName:'Оказание услуг — новое'});
 assert.equal(synchronizeProjectDocuments(data,previous),true);
 for(const x of [d,manual]){assert.equal(x.date,'2026-09-05');assert.equal(x.deadline,'2026-11-30');assert.equal(x.customerId,'own2');assert.equal(x.paymentDate,'2026-11-01');assert.equal(x.invoiceDate,'2026-11-02');assert.equal(x.items[0].price,5000);}
 assert.equal(d.subject,'руководителя проекта обновленного фестиваля');assert.equal(d.number,'01-26/НА');assert.equal(manual.subject,'Специальная услуга для команды');assert.equal(manual.period,'Только 10 сентября');assert.equal(past.date,'2025-09-01');
 assert.equal(e.externalCustomer,'Другой фонд');assert.equal(e.agreementNumber,'С-2');assert.match(e.registryTitle,/Новое название/);assert.equal(e.officialName,'Оказание услуг — новое');assert.equal(synchronizeProjectDocuments(data),false,'repeat reads do not dirty the documents');
 const old=structuredClone(data.folders);f.profiles[2026].externalCustomer='';f.profiles[2026].agreementNumber='';synchronizeProjectDocuments(data,old);assert.equal(e.externalCustomer,'');assert.equal(e.agreementNumber,'');
});
test('changing funding type updates existing estimate layouts without dropping expense rows',()=>{
 const f={id:'f',name:'Проект',profiles:{2026:{fundingType:'grant'}}};
 const e={id:'e',folderId:'f',year:'2026',format:'grant',heading:'Бюджет',projectInfo:{name:'Проект',fundingType:'grant'},items:[{id:'insurance',section:2,name:'Взносы',qty:1,price:100},{id:'other',section:0,name:'Координатор',qty:2,price:150}]};
 f.profiles[2026].fundingType='subsidy';synchronizeProjectDocuments({folders:[f],deals:[],estimates:[e]});
 assert.equal(e.format,'competition');assert.equal(e.items.length,2);assert.equal(e.items[0].section,1);assert.equal(e.items[1].section,-1);assert.match(e.items[1].previousSection,/Оплата труда штатных/);assert.equal(e.items[1].price,150);
});
test('renaming a project updates its exact phrase in custom text without replacing surrounding edits',()=>{
 const f={id:'f',name:'Фестиваль',profiles:{2026:{contractName:'фестиваля'}}};
 const d={id:'d',folderId:'f',date:'2026-09-01',type:'services',subject:'руководителя проекта фестиваля',items:[{name:'Руководитель проекта'}],projectOverrides:{subject:true}};
 const custom={id:'custom',folderId:'f',year:2026,subtitle:'Особая смета: Фестиваль, этап 2',registryTitle:'Отчет по Фестиваль'};
 const auto={id:'auto',folderId:'f',year:2026};const data={folders:[f],deals:[d],estimates:[custom,auto]};synchronizeProjectDocuments(data);
 f.name='Фестиваль народов';f.profiles[2026].contractName='фестиваля народов';synchronizeProjectDocuments(data);
 assert.equal(d.subject,'руководителя проекта фестиваля народов');assert.equal(custom.subtitle,'Особая смета: Фестиваль народов, этап 2');assert.equal(custom.registryTitle,'Отчет по Фестиваль народов');assert.equal(auto.subtitle,'на реализацию проекта «Фестиваль народов» в 2026 году');assert.equal(synchronizeProjectDocuments(data),false);
});

test('trainer estimate position populates an existing empty contract and keeps manual edits',()=>{
 const f={id:'pearl',name:'Жемчужина мира',code:'ЖМ',profiles:{2026:{}}};
 const d={id:'trainer',folderId:'pearl',type:'services',date:'2026-03-01',number:'03-26/ЖМ',subject:'',items:[{name:'Тренер по дефиле и сценическому движению'}]};
 applyProjectDefaults(d,f,[d]);
 assert.equal(d.subject,'тренера по дефиле и сценическому движению в рамках проекта «Жемчужина мира»');
 assert.equal(d.number,'03-26/ЖМ');
 d.items[0].name='Фотограф';applyProjectDefaults(d,f,[d]);
 assert.equal(d.subject,'фотографа в рамках проекта «Жемчужина мира»');
 d.subject='Согласованный вручную предмет';d.projectOverrides={subject:true};applyProjectDefaults(d,f,[d]);
 assert.equal(d.subject,'Согласованный вручную предмет');
 d.items[0].contractName='фотографа в рамках проекта «Жемчужина мира»';
 assert.equal(projectServiceSubject(d,f),d.items[0].contractName);
});

test('service subjects share the project word at the join and retain official titles',()=>{
 const f={id:'pearl',name:'Жемчужина мира',profiles:{2026:{contractName:'проекта студенческого фестиваля «Жемчужина мира» в 2026 году'}}};
 const d={date:'2026-03-01',items:[{name:'Руководитель проекта.'}]};
 assert.equal(projectServiceSubject(d,f),'руководителя проекта студенческого фестиваля «Жемчужина мира» в 2026 году');
 d.items.push({name:'Фотограф проекта'});
 assert.equal(projectServiceSubject(d,f),'руководителя, фотографа проекта студенческого фестиваля «Жемчужина мира» в 2026 году');
 delete f.profiles[2026].contractName;
 assert.equal(projectServiceSubject(d,f),'руководителя, фотографа проекта «Жемчужина мира»');
 f.name='Проект «Мир»';d.items=[{name:'Руководитель проекта'}];
 assert.equal(projectServiceSubject(d,f),'руководителя проекта «Проект «Мир»»','do not rewrite the actual project title');
 d.items[0].contractName='руководителя проекта «Проект «Мир»»';
 assert.equal(projectServiceSubject(d,f),d.items[0].contractName,'already complete wording is not appended twice');
 assert.equal(projectServiceSubject(d,null),d.items[0].contractName,'unassigned contracts retain their wording');
});

test('existing generated duplicates are corrected while manual subjects and specifications stay intact',()=>{
 const f={id:'pearl',name:'Жемчужина мира',profiles:{2026:{contractName:'проекта студенческого фестиваля «Жемчужина мира»'}}};
 const old='руководителя проекта проекта студенческого фестиваля «Жемчужина мира»';
 const d={id:'d',type:'services',folderId:f.id,date:'2026-03-01',number:'01-26/ЖМ',subject:old,items:[{name:'Руководитель проекта',qty:1,price:20000}]};
 const tracked={...structuredClone(d),id:'tracked',projectDefaults:{subject:old}};
 const manual={...structuredClone(d),id:'manual',projectOverrides:{subject:true}};
 const custom={...structuredClone(d),id:'custom',subject:'Согласованное сопровождение проекта'};
 const items=structuredClone(d.items),data={folders:[f],deals:[d,tracked,manual,custom],estimates:[]};
 assert.equal(synchronizeProjectDocuments(data),true);
 for(const deal of [d,tracked]){assert.equal(deal.subject,'руководителя проекта студенческого фестиваля «Жемчужина мира»');assert.deepEqual(deal.items,items);assert.equal(deal.number,'01-26/ЖМ');}
 assert.equal(manual.subject,old);assert.equal(custom.subject,'Согласованное сопровождение проекта');
 assert.equal(synchronizeProjectDocuments(data),false,'subsequent reads do not trigger another save');
});
