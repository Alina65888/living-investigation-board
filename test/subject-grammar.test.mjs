import test from 'node:test';
import assert from 'node:assert/strict';
import {composeSubject,dictionaryKey,rememberSubjectForm,paymentSubject,serviceForm,serviceSubjectFromItems} from '../docs/subject-grammar.js';
import {goodsSubjectForm,supplyPaymentSubject} from '../docs/payment-subject.js';
const mt={name:'Многоликий Татарстан',contractName:'организации передвижной фотовыставки «Многоликий Татарстан» в 2026 году',purchaseContext:'для организации передвижной фотовыставки «Многоликий Татарстан» в 2026 году'};
const compose=(name,{type='services',project={},...item}={})=>composeSubject({type,items:[{id:'one',name,...item}]},project);

test('reference role, completed service and manufacture have distinct contract and payment syntax',()=>{
 for(const row of [
  {name:'Руководитель проекта',type:'services',expected:'руководителя проекта '+mt.contractName,payment:'услуги руководителя проекта '+mt.contractName},
  {name:'Логистические услуги',type:'services',expected:'логистические услуги '+mt.purchaseContext,payment:'логистические услуги '+mt.purchaseContext},
  {name:'Изготовление мобильного выставочного стенда',type:'supply',qty:4,unit:'штука',expected:'изготовление мобильного выставочного стенда '+mt.purchaseContext,payment:'изготовление мобильного выставочного стенда '+mt.purchaseContext},
 ]){
  const {name,type,expected,payment,...item}=row,deal={type,items:[{name,...item}]};
  const result=composeSubject(deal,mt);
  assert.equal(result.text,expected);assert.equal(paymentSubject(result.text,type,deal.items),payment);
  assert.equal(deal.type,type);assert.equal(deal.items[0].name,name);
 }
});
test('explicit short role omits an accounting note only by user choice; raw position remains exact',()=>{
 const item={id:'coordinator',name:'Координатор проекта (в т. ч. налог на проф. доход 6%)',contractName:'координатора',description:'Исходное описание. 10 часов.',qty:1,unit:'услуга',price:1000};
 const deal={type:'services',items:[item]},before=structuredClone(deal);
 const result=composeSubject(deal,{name:'Тотальный диктант',contractName:'международного Тотального диктанта по русскому языку в 2025 году'});
 assert.equal(result.text,'координатора международного Тотального диктанта по русскому языку в 2025 году');assert.deepEqual(deal,before);
 assert.equal(result.rows[0].source,'manual');
 const automatic=composeSubject({type:'services',items:[{...item,contractName:''}]});
 assert.match(automatic.text,/\(в т\. ч\. налог на проф\. доход 6%\)/);
});
test('unknown and blank rows are visible and never silently omitted from the source',()=>{
 const items=[{id:'role',name:'Фотограф'},{id:'unknown',name:'VIP kit «Alpha, Beta»',description:'Коммерческий артикул'},{id:'empty',name:'',price:500}];
 const before=structuredClone(items),result=composeSubject({type:'services',items},{name:'Мир'});
 assert.match(result.text,/фотографа/);assert.match(result.text,/VIP kit «Alpha, Beta»/);
 assert.equal(result.rows.length,3);assert.equal(result.rows[1].source,'original');assert.equal(result.complete,false);
 assert.equal(result.warnings.length,2);assert.deepEqual(items,before);
 assert.equal(serviceSubjectFromItems(items),'фотографа, VIP kit «Alpha, Beta»');
});
test('dictionary uses exact normalized source and deal type, remains immutable and requires explicit wording',()=>{
 const item={name:'  VIP   kit ',contractName:'подарочный набор'},original=[];
 const saved=rememberSubjectForm(original,item,'supply');
 assert.equal(original.length,0);assert.equal(saved[0].key,dictionaryKey('vip kit','supply'));
 assert.equal(composeSubject({type:'supply',items:[{name:'vip kit',qty:8,unit:'шт.'}]},{purchaseContext:'для фестиваля'},saved).text,'подарочный набор для фестиваля');
 assert.equal(composeSubject({type:'supply',items:[{name:'VIP kit',contractName:'Согласованная форма',qty:8}]},{},saved).text,'Согласованная форма');
 assert.equal(composeSubject({type:'services',items:[{name:'vip kit'}]},{},saved).rows[0].source,'original');
 assert.equal(composeSubject({type:'supply',items:[{name:'vip kit extra'}]},{},saved).rows[0].source,'original');
 const changed=rememberSubjectForm(saved,{name:'VIP kit',contractName:'готовый комплект'},'supply');
 assert.equal(changed.length,1);assert.equal(changed[0].contractName,'готовый комплект');assert.equal(saved[0].contractName,'подарочный набор');
 for(const blank of [{},{name:'Фотограф'},{contractName:'фотографа'}])assert.throws(()=>rememberSubjectForm(saved,blank,'services'),/Заполните/);
});
test('accepted item wording is never re-inflected when quantity, unit or source name changes',()=>{
 for(const type of ['services','supply','works']){
  const result=compose('Футболка',{type,contractName:'Один согласованный Комплект «МАНТ»',qty:30,unit:'шт.'});
  assert.equal(result.text,'Один согласованный Комплект «МАНТ»');assert.equal(result.rows[0].source,'manual');
 }
});
test('multiple role names share the project context once, including trailing проекта and full manual phrases',()=>{
 const project={name:'Жемчужина мира',contractName:'проекта студенческого фестиваля «Жемчужина мира» в 2026 году'};
 const deal={type:'services',items:[{name:'Руководитель проекта.'},{name:'Фотограф проекта'}]};
 assert.equal(composeSubject(deal,project).text,'руководителя, фотографа проекта студенческого фестиваля «Жемчужина мира» в 2026 году');
 assert.equal(composeSubject(deal,{name:project.name}).text,'руководителя, фотографа проекта «Жемчужина мира»');
 const full='руководителя проекта '+mt.contractName;
 assert.equal(compose('Руководитель проекта',{project:mt,contractName:full}).text,full);
 assert.equal(compose('Фотограф и видеограф',{project:{name:'Мир'}}).text,'фотографа и видеографа в рамках проекта «Мир»');
});
test('purpose comes from the annual purpose field, while absent names use an explicit neutral fallback',()=>{
 assert.equal(compose('Логистические услуги',{project:mt}).text,'логистические услуги '+mt.purchaseContext);
 assert.equal(compose('Аренда оборудования',{project:mt}).text,'аренда оборудования '+mt.purchaseContext);
 assert.equal(compose('Логистические услуги',{project:{name:'Казань'}}).text,'логистические услуги для проекта «Казань»');
 assert.equal(compose('Фотограф',{project:{name:'Казань'}}).text,'фотографа в рамках проекта «Казань»');
 assert.equal(compose('Фотограф').text,'фотографа');
 assert.equal(compose('Мировой сувенир',{type:'supply',project:{name:'Мир'}}).text,'мировой сувенир для проекта «Мир»');
});
test('piece counts change only recognized countable goods and agreeing adjectives',()=>{
 const cases=[
  ['Белая футболка',1,'шт.','белая футболка','белой футболки'],
  ['Белая футболка',5,'шт.','белые футболки','белых футболок'],
  ['Футболка белая',5,'штук','футболки белые','футболок белых'],
  ['Синяя футболка',3,'шт.','синие футболки','синих футболок'],
  ['Мобильный выставочный стенд',4,'штука','мобильные выставочные стенды','мобильных выставочных стендов'],
  ['Русский сувенир',2,'шт.','русские сувениры','русских сувениров'],
  ['Большая кружка',2,'шт.','большие кружки','больших кружек'],
  ['Хорошая книга',2,'шт.','хорошие книги','хороших книг'],
  ['Подарочный набор',2,'набор','подарочные наборы','подарочных наборов'],
  ['Комплект книг',2,'компл.','комплекты книг','комплектов книг'],
 ];
 for(const [name,qty,unit,contract,payment] of cases){
  const item={name,qty,unit};assert.equal(goodsSubjectForm(item).text,contract,name);
  assert.equal(supplyPaymentSubject(contract,[item]),payment,name);
 }
});
test('mass goods, package units and time quantities do not imply a number of people or discrete goods',()=>{
 for(const [name,qty,unit,expected] of [
  ['Питьевая вода',50,'л','питьевая вода'],['Полиграфическая продукция',30,'шт.','полиграфическая продукция'],
  ['Звуковое оборудование',5,'шт.','звуковое оборудование'],['Футболка',2,'упак.','футболка'],
  ['Футболка',5,'дней','футболка'],['Футболка',2,'компл.','футболка'],['Книга',-5,'шт.','книга'],
 ])assert.equal(compose(name,{type:'supply',qty,unit}).text,expected,name);
 assert.equal(compose('Руководитель проекта',{qty:8,unit:'месяц'}).text,'руководителя проекта');
 assert.equal(compose('Фотограф',{qty:8,unit:'час'}).text,'фотографа');
 assert.equal(compose('Фотограф',{qty:2,unit:'чел.'}).text,'фотографов');
 assert.equal(compose('Главный режиссер',{qty:2,unit:'чел.'}).text,'главных режиссеров');
 assert.equal(compose('Главный режиссер',{qty:2,unit:'услуга'}).text,'главного режиссера');
});
test('brands, qualifiers, nested quotations, parentheses and dependent adjectives remain untouched',()=>{
 const cases=[
  ['Футболка белая Adidas (размер L, модель X-200)',5,'футболки белые Adidas (размер L, модель X-200)','футболок белых Adidas (размер L, модель X-200)'],
  ['Набор сувенирной продукции',2,'наборы сувенирной продукции','наборов сувенирной продукции'],
  ['Набор цветной бумаги',2,'наборы цветной бумаги','наборов цветной бумаги'],
  ['Футболка «Мир, проект и баннер»',2,'футболки «Мир, проект и баннер»','футболок «Мир, проект и баннер»'],
  ['Подарочный фонд (Книги и ручки)',1,'подарочный фонд (Книги и ручки)','подарочного фонда (Книги и ручки)'],
 ];
 for(const [name,qty,contract,payment] of cases){const item={name,qty,unit:'шт.'};assert.equal(goodsSubjectForm(item).text,contract);assert.equal(supplyPaymentSubject(contract,[item]),payment);}
 assert.equal(compose('Набор «Наш «Мир» и Книга»',{type:'supply',qty:3,unit:'шт.'}).text,'наборы «Наш «Мир» и Книга»');
});
test('payment transforms actions without altering official clauses governed by для or по',()=>{
 for(const [value,expected] of [
  ['аренда оборудования','аренду оборудования'],['разработки макетов','разработку макетов'],
  ['аренда и доставка оборудования','аренду и доставку оборудования'],
  ['аренда оборудования и привлечение ведущего','аренду оборудования и привлечение ведущего'],
  ['изготовление раздаточной и полиграфической продукции, разработка дизайн-макетов','изготовление раздаточной и полиграфической продукции, разработку дизайн-макетов'],
  ['организация мероприятий для проведения конференций и привлечения молодежи','организацию мероприятий для проведения конференций и привлечения молодежи'],
  ['логистические услуги','логистические услуги'],['транспортная услуга','транспортную услугу'],
  ['услуги по логистике, аренде оборудования и привлечению ведущего','услуги по логистике, аренде оборудования и привлечению ведущего'],
 ])assert.equal(paymentSubject(value,'services'),expected,value);
 const full='руководителя проведения просветительских мероприятий и привлечения молодежных сообществ к изучению и развитию истории, культуры и нематериального наследия Республики Татарстан';
 assert.equal(paymentSubject(full,'services'),'услуги '+full);
});
test('mixed groups keep every original scope and deal type while flagging incompatible or unsupported types',()=>{
 const deal={type:'services',items:[{name:'Руководитель проекта'},{name:'Логистические услуги'},{name:'Аренда оборудования'}]};
 const result=composeSubject(deal,mt);
 assert.equal(result.text,'руководителя проекта '+mt.contractName+'; логистические услуги; аренда оборудования '+mt.purchaseContext);
 assert.equal(paymentSubject(result.text,'services',deal.items,{generatedGroups:true}),'услуги руководителя проекта '+mt.contractName+'; логистические услуги; аренду оборудования '+mt.purchaseContext);
 const source={type:'supply',items:[{name:'Изготовление стенда',qty:4,unit:'шт.'}]},before=structuredClone(source),supply=composeSubject(source);
 assert.match(supply.warnings[0],/тип договора сохранен/);assert.deepEqual(source,before);assert.equal(supply.text,'изготовление стенда');
 const works=compose('Монтаж оборудования',{type:'works'});assert.match(works.warnings.join(' '),/не загружен утвержденный шаблон/);
 const wrong=compose('Футболка',{type:'services'});assert.equal(wrong.complete,false);assert.match(wrong.warnings[0],/наименование товара/);
});
test('legacy service suggestions remain available without silently losing unknown aggregate rows',()=>{
 assert.equal(serviceForm('Руководитель проекта'),'руководителя проекта');assert.equal(serviceForm('Разработка макетов'),'разработки макетов');
 assert.equal(serviceForm('Ведущая мероприятия'),'ведущей мероприятия');assert.equal(serviceForm('Неизвестное название'),'');
 assert.equal(serviceSubjectFromItems([{name:'Фотограф'},{name:'Неизвестное название'}]),'фотографа, Неизвестное название');
});

test('review: role postpositive adjectives agree while dependent genitives and quoted titles stay intact',()=>{
 for(const [name,expected] of [
  ['Фотограф профессиональный','фотографа профессионального'],
  ['Ведущая опытная','ведущей опытной'],
  ['Фотограф молодой профессиональный','фотографа молодого профессионального'],
  ['Руководитель проектной группы','руководителя проектной группы'],
  ['Фотограф творческой мастерской','фотографа творческой мастерской'],
  ['Руководитель молодежной организации','руководителя молодежной организации'],
  ['Фотограф «Профессиональный и Молодой»','фотографа «Профессиональный и Молодой»'],
 ]){
  const result=compose(name,{project:{contractName:'фестиваля'}});
  assert.equal(result.text,expected+' фестиваля',name);assert.equal(result.complete,true);
 }
 assert.equal(compose('Ведущая опытная',{qty:2,unit:'чел.'}).text,'ведущих опытных');
 assert.equal(goodsSubjectForm({name:'Набор творческой мастерской',qty:1}).text,'набор творческой мастерской');
 assert.equal(supplyPaymentSubject('Набор творческой мастерской'),'набора творческой мастерской');
});
test('review: a mixed single source row is preserved with a visible request for an explicit formulation',()=>{
 for(const name of ['Фотограф и логистические услуги','Фотограф и аренда оборудования','Фотограф и подарочный набор','Фотограф профессиональный и опытный']){
  const result=compose(name,{project:{contractName:'фестиваля'}});
  assert.equal(result.text,name);assert.equal(result.rows[0].source,'original');assert.equal(result.rows[0].kind,'mixed');assert.equal(result.complete,false);
  assert.match(result.warnings[0],/Разделите.*позиции/);
 }
 assert.equal(compose('Фотограф и видеограф').text,'фотографа и видеографа');
 assert.equal(compose('Специалист по печати и изготовлению баннеров').text,'специалиста по печати и изготовлению баннеров');
 assert.equal(compose('Фотограф и логистические услуги',{contractName:'услуги фотографа и логистические услуги'}).rows[0].source,'manual');
});
test('review: compound goods retain their quantity provenance in the payment without changing brand names',()=>{
 const item={name:'Футболка Adidas и кепка Nike',qty:5,unit:'шт.'},deal={type:'supply',items:[item]};
 const result=composeSubject(deal,{purchaseContext:'для фестиваля'});
 assert.equal(result.text,'футболки Adidas и кепки Nike для фестиваля');
 assert.equal(paymentSubject(result.text,'supply',deal.items),'поставку футболок Adidas и кепок Nike для фестиваля');
 assert.equal(item.name,'Футболка Adidas и кепка Nike');
});
test('review: unresolved coordinated adjectives are kept as a whole instead of partly declined',()=>{
 const name='Футболка черная и белая',item={name,qty:5,unit:'шт.'};
 const result=composeSubject({type:'supply',items:[item]},{purchaseContext:'для фестиваля'});
 assert.equal(result.text,name+' для фестиваля');assert.equal(result.complete,false);assert.equal(result.rows[0].source,'original');assert.ok(result.warnings.length);
 assert.equal(goodsSubjectForm(item).text,name);
 assert.equal(supplyPaymentSubject(result.text,[item]),result.text);assert.equal(supplyPaymentSubject(name),name);
 assert.equal(paymentSubject(result.text,'supply',[item]),'поставку '+result.text);
});
