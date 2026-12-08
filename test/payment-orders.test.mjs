import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import * as P from '../docs/payment-orders.js';
import {paymentWorkbook,compoundWorkbook} from '../docs/payment-xls.js';
import {documentFilename} from '../docs/document-library.js';
import {customer,npd,company,deal,project} from './payment-fixtures.mjs';
const template=variant=>JSON.parse(readFileSync(new URL('../docs/templates/payment-'+variant+'.json',import.meta.url)));
function records(b){const v=new DataView(b.buffer,b.byteOffset,b.byteLength),out=[];for(let i=0;i<b.length;){const t=v.getUint16(i,true),n=v.getUint16(i+2,true);out.push([t,b.slice(i+4,i+4+n),i]);i+=4+n;}return out;}
test('payment variants, exact amount in words, date and correct payee identity',()=>{
 assert.equal(P.paymentVariant(npd),'npd');assert.equal(P.paymentVariant(company),'business');assert.equal(P.paymentVariant({...npd,kind:'person'}),null);
 assert.equal(P.paymentWords(14533.12),'Четырнадцать тысяч пятьсот тридцать три рубля 12 копеек');assert.equal(P.paymentWords(234000),'Двести тридцать четыре тысячи рублей 00 копеек');assert.equal(P.paymentWords(1.01),'Один рубль 01 копейка');assert.equal(P.paymentMoney(14533.12),'14533-12');
 assert.deepEqual(P.paymentIssues(deal,customer,npd,project),[]);
 const values=P.paymentValues(deal,customer,npd,project);assert.equal(values.F20,'КПП 0');assert.equal(values.A22,npd.fio);assert.equal(values.I4,'29.10.2026');assert.match(values.A29,/договору № 1\/К от 10.09.2026/);assert.match(values.A29,/Без налога \(НДС\)/);assert.doesNotMatch(values.A29,/НПД|6%/);
});
test('company and IP, invoice or act, partial payment and explicit VAT',()=>{
 const x={...deal,paymentAmount:'6100'};const v=P.paymentValues(x,customer,company,project);assert.equal(v.F20,'КПП 165301001');assert.match(v.A29,/сч. 09-26\/К1/);assert.match(v.A29,/НДС 22% — 1100-00/);assert.equal(v.M7,'6100-00');
 assert.equal(P.paymentValues(x,customer,{...npd,kind:'ip'},project).F20,'КПП ');assert.match(P.paymentValues({...deal,paymentBasis:'act'},customer,npd,project).A29,/и акту от 19.10.2026/);
 assert.equal(P.paymentValues({...deal,paymentIncomeCode:'1',paymentUin:'0'},customer,npd,project).M24,'1');
});
test('missing, zero, negative, invalid date, malformed bank fields block export; duplicate numbers are advisory',()=>{
 for(const patch of [{paymentNumber:''},{paymentNumber:'0'},{paymentNumber:'1234567'},{paymentDate:'2026-02-30'},{paymentAmount:'0'},{paymentAmount:'-1'},{paymentAmount:'1.001'},{paymentAmount:'x'},{paymentPurpose:'А'.repeat(211)},{paymentBasis:'invoice'}])assert.throws(()=>P.paymentValues({...deal,...patch},customer,npd,project));
 for(const patch of [{account:''},{corr:''},{bik:'000'},{inn:'52546386689x'},{bank:''}])assert.throws(()=>P.paymentValues(deal,customer,{...npd,...patch},project));
 assert.ok(!P.paymentIssues(deal,customer,npd,project,[{...deal,id:'other'}]).some(s=>s.includes('уже указан')));
 assert.equal(P.paymentIssues(deal,customer,npd,project,[deal]).length,0);
 assert.throws(()=>P.paymentValues(deal,customer,{...company,vatRate:undefined},project));
});
test('filenames use payment date and number, counterparty and short project code',()=>{
 assert.equal(documentFilename('payment',deal,npd,project),'2026.10.29 Платежное поручение № 28 Иванова А. П. (КНТ).xls');
});
test('BIFF formatting and print records are byte-preserved; SST has no hidden template/example data',async()=>{
 for(const e of [npd,company,{...npd,kind:'ip'}]){
  const t=template(P.paymentVariant(e)),w=paymentWorkbook(t,P.paymentValues(deal,customer,e,project)),rs=records(w);
  for(const tag of [0x31,0xe0,0x7d,0x208,0xe5,0x26,0x27,0x28,0x29,0xa1])assert.deepEqual(rs.filter(r=>r[0]===tag).map(r=>Buffer.from(r[1]).toString('base64')),t.records.filter(r=>r[0]===tag).map(r=>r[1]),'preserve '+tag.toString(16));
  const bounds=rs.find(r=>r[0]===0x85);assert.equal(new DataView(bounds[1].buffer).getUint32(0,true),rs.find(r=>r[0]===0x809&&new DataView(r[1].buffer).getUint16(2,true)===0x10)[2]);
  assert.ok(!Buffer.from(w).toString('utf16le').includes('{{'));const file=compoundWorkbook(w);assert.equal(Buffer.from(file.slice(0,8)).toString('hex'),'d0cf11e0a1b11ae1');
  if(process.env.PP_OUTPUT){mkdirSync(process.env.PP_OUTPUT,{recursive:true});writeFileSync(process.env.PP_OUTPUT+'/'+e.kind+'.xls',file);}
 }
});

test('payment uniqueness follows payer INN across duplicate cards and suggests an unused number',()=>{
 const alias={...customer,id:'alias',inn:'7707 083893'},parties=[customer,alias];
 const other={...deal,id:'other',customerId:'alias',paymentNumber:'000028'};
 assert.ok(P.paymentNumberTaken(deal,[other],parties));
 assert.ok(!P.paymentIssues(deal,customer,npd,project,[other],parties).some(x=>x.includes('уже указан')));
 assert.equal(P.nextPaymentNumber(deal,[other],parties),'29');
 assert.equal(P.paymentNumberTaken(deal,[{...other,paymentDate:'2027-01-01'}],parties),false);
 assert.equal(P.paymentNumberTaken(deal,[other],[customer,{...alias,inn:company.inn}]),false);
});
test('self-employed payment purpose identifies the payee and actual service or supply',()=>{
 assert.match(P.paymentDescription({...deal,subject:'услуги руководителя проекта'},npd,{}),/^Оплата самозанятому .* за услуги руководителя проекта$/);
 assert.match(P.paymentDescription({...deal,type:'supply',subject:'поставка сувениров'},npd,{}),/^Оплата самозанятому .* за поставку сувениров$/);
 assert.doesNotMatch(P.paymentDescription(deal,company,{}),/самозанятому/);
 assert.match(P.paymentPurpose({...deal,paymentPurpose:'Оплата за услуги по договору'},npd,{}),/^Оплата самозанятому за услуги/);
 assert.equal((P.paymentPurpose({...deal,paymentPurpose:'Оплата самозанятому за услуги'},npd,{}).match(/самозанятому/g)||[]).length,1);
});

test('payment preview remains safe before either party is selected',()=>{assert.doesNotThrow(()=>P.paymentPurpose({items:[]},undefined));assert.doesNotThrow(()=>P.paymentIssues({items:[]},undefined,undefined));});
test('supply and service wording follows the deal type for companies, IP and self-employed payees',async()=>{
 for(const e of [company,{...npd,kind:'ip'},npd]){
  for(const subject of ['футболок с нанесением','поставка футболок с нанесением','поставку футболок с нанесением','за поставку футболок с нанесением']){
   const d={...deal,type:'supply',subject};const purpose=P.paymentDescription(d,e,{});
   assert.match(purpose,/ за поставку футболок с нанесением$/);assert.equal((purpose.match(/поставку/g)||[]).length,1);
   assert.equal(P.paymentValues(d,customer,e,{}).A29.split('\n')[0],purpose);
   const file=Buffer.from(await (await P.paymentOrderXls(d,customer,e,{},template(P.paymentVariant(e)))).arrayBuffer());
   assert.ok(file.includes(Buffer.from(purpose,'utf16le')),'download contains the same wording as the preview');
  }
  assert.match(P.paymentDescription({...deal,subject:'руководителя проекта'},e,{}),/ за услуги руководителя проекта$/);
  assert.match(P.paymentDescription({...deal,subject:'оказание услуг руководителя проекта'},e,{}),/ за услуги руководителя проекта$/);
 }
 const manual='Аванс 30% за товар по спецификации № 2';
 assert.equal(P.paymentPurpose({...deal,type:'supply',paymentPurpose:manual},company,{}).split('\n')[0],manual);
});

test('generated payment retains the parenthetical description of goods',async()=>{
 const subject='Подарочный фонд (книги и ручки)';
 const d={...deal,type:'supply',subject,items:[{...deal.items[0],name:subject}]};
 const file=await P.paymentOrderXls(d,customer,company,{},template('business'));
 assert.ok(Buffer.from(await file.arrayBuffer()).includes(Buffer.from('за поставку подарочного фонда (книги и ручки)','utf16le')));
});

test('recognized service/actions and quantity-aware goods match their actual XLS payment text',async()=>{
 for(const row of [
  {type:'services',subject:'логистические услуги',expected:'за логистические услуги'},
  {type:'services',subject:'аренда оборудования',expected:'за аренду оборудования'},
  {type:'supply',subject:'изготовление мобильного стенда',expected:'за изготовление мобильного стенда'},
  {type:'supply',subject:'футболки белые',items:[{name:'Футболка белая',qty:5,unit:'шт.',price:1000}],expected:'за поставку футболок белых'},
 ])for(const e of [company,npd]){
  const {expected,...patch}=row,d={...deal,...patch},before=structuredClone(d),purpose=P.paymentDescription(d,e,{});
  assert.ok(purpose.endsWith(expected),purpose);assert.equal(P.paymentValues(d,customer,e,{}).A29.split('\n')[0],purpose);
  const bytes=Buffer.from(await (await P.paymentOrderXls(d,customer,e,{},template(P.paymentVariant(e)))).arrayBuffer());
  assert.ok(bytes.includes(Buffer.from(purpose,'utf16le')));assert.deepEqual(d,before);
 }
});
test('payment starts from the saved subject and preserves explicit manual number and payment wording',()=>{
 const d={...deal,type:'supply',subjectMode:'manual',subject:'белая футболка',items:[{name:'Белая футболка',qty:10,unit:'шт.',price:1000}]};
 assert.match(P.paymentDescription(d,company,{}),/за поставку белой футболки$/);
 assert.match(P.paymentDescription({...d,subject:'подарочный набор'},company,{}),/за поставку подарочного набора$/);
 assert.match(P.paymentDescription({...d,subject:'футболки',items:[{...d.items[0],name:'Футболка'}]},company,{}),/за поставку футболки$/);
 assert.match(P.paymentDescription({...d,subjectMode:'auto',items:[{...d.items[0],contractName:'белая футболка'}]},company,{}),/за поставку белой футболки$/);
 const manual='Частичная оплата по согласованному приложению';
 assert.equal(P.paymentPurpose({...d,paymentPurpose:manual},company,{}).split('\n')[0],manual);
});
test('a long official scope stays complete and asks for an explicit shorter payment purpose',()=>{
 const subject='руководителя проведения просветительских мероприятий и привлечения молодежных сообществ к изучению и развитию истории, культуры и нематериального наследия Республики Татарстан, их популяризации посредством проведения историко-этнологических и краеведческих конференций студентов, молодых ученых и школьников-краеведов в 2026 году';
 const d={...deal,subject};
 assert.ok(P.paymentDescription(d,npd,{}).endsWith('за услуги '+subject));
 assert.ok(P.paymentIssues(d,customer,npd,{}).some(message=>message.includes('210 символов')));
 assert.throws(()=>P.paymentValues(d,customer,npd,{}),/210/);
 const short={...d,paymentPurpose:'Оплата самозанятому по договору № 1/К за услуги руководителя конференций'};
 assert.equal(P.paymentIssues(short,customer,npd,{}).length,0);assert.equal(P.paymentValues(short,customer,npd,{}).A29.split('\n')[0],short.paymentPurpose);
 assert.equal(d.subject,subject);
});

test('review: manual and legacy semicolons retain qualifications; explicit auto groups are formatted separately',()=>{
 for(const subjectMode of [undefined,'manual','auto'])for(const [type,subject,expected] of [
  ['supply','поставка футболок; согласно спецификации № 1','за поставку футболок; согласно спецификации № 1'],
  ['services','оказание услуг фотографа; без обработки изображений','за услуги фотографа; без обработки изображений'],
  ['services','аренда оборудования; доставка включена','за аренду оборудования; доставка включена'],
 ]){
  const d={...deal,type,subject,subjectMode};assert.ok(P.paymentDescription(d,company,{}).endsWith(expected));assert.equal(d.subject,subject);
 }
 const d={...deal,subject:'аренда оборудования; доставка оборудования'};
 assert.match(P.paymentDescription(d,company,{}),/за аренду оборудования; доставка оборудования$/);
 assert.match(P.paymentDescription({...d,subjectMode:'manual'},company,{}),/за аренду оборудования; доставка оборудования$/);
 assert.match(P.paymentDescription({...d,subjectMode:'auto'},company,{}),/за аренду оборудования; доставку оборудования$/);
});
