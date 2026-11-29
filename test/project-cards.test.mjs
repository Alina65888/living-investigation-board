import test from 'node:test';
import assert from 'node:assert/strict';
import {nextContractNumber,contractNumberTaken,applyProjectDefaults,projectServiceSubject,readProjectCard,estimateWithProjectCard} from '../docs/project-cards.js';
const folder={id:'national',code:'НА',profiles:{2026:{startDate:'2026-09-01',endDate:'2026-10-31',contractName:'межвузовского фестиваля «День иностранного студента»',signerEnabled:false,signerPosition:'Председатель',signerName:'И. И. Иванов'}}};
test('contract numbering is separate per project/year, zero padded, skips existing and copied numbers',()=>{
 const d={id:'new',folderId:'national',date:'2026-09-01'},deals=[{...d,id:'old',number:'01-26/НА'},{...d,id:'last',number:'09-26/НА'},{...d,id:'other',folderId:'voices',number:'99-26/ГП'},{...d,id:'year',date:'2025-01-01',number:'99-25/НА'}];
 assert.equal(nextContractNumber(d,deals,folder),'10-26/НА');
 assert.equal(nextContractNumber({...d,date:'2027-01-01'},deals,folder),'01-27/НА');
 assert.equal(contractNumberTaken({...d,number:'1-26/на'},deals),true);
 assert.equal(contractNumberTaken({...d,number:'БН'},deals),false);
});
test('project defaults fill new deals and follow untouched fields, preserving manual dates and numbers',()=>{
 const d={id:'new',folderId:'national',date:'2026-11-29',projectDefaults:{date:'2026-11-29'}};
 applyProjectDefaults(d,folder,[],2026);assert.equal(d.date,'2026-09-01');assert.equal(d.deadline,'2026-10-31');assert.match(d.period,/с 01 сентября 2026 г. по 31 октября 2026 г./);assert.equal(d.number,'01-26/НА');
 d.number='особый-номер';d.deadline='2026-10-15';applyProjectDefaults(d,folder,[],2026);assert.equal(d.number,'особый-номер');assert.equal(d.deadline,'2026-10-15');
 const old={id:'old',folderId:'national',date:'2026-01-01',number:'старый',deadline:'2026-04-01'};applyProjectDefaults(old,folder,[],2026);assert.equal(old.date,'2026-01-01');assert.equal(old.number,'старый');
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
