import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as G from '../docs/docgen.js';
import * as PP from '../docs/payment-orders.js';
import {proposedSubject} from '../docs/project-cards.js';
import {subjectCases,annualReferenceCase,fixture} from './subject-reference-fixtures.mjs';

const bytes=path=>{const b=readFileSync(new URL(path,import.meta.url));return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);};
const template=(kind,deal,executor)=>bytes('../docs/templates/'+G.templateName(kind,deal,executor)+'.docx');
const decode=b=>new TextDecoder().decode(b);
const plain=s=>s.replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
const paragraphs=xml=>[...xml.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)].map(m=>plain(m[0]));
const rows=xml=>[...xml.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g)].map(m=>[...m[0].matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g)].map(c=>plain(c[0])));
const normalized=s=>s.replace(/\s+/g,' ').trim();
async function word(kind,deal,customer,executor,buffer=template(kind,deal,executor)){
 return G.unzipStored(await (await G[kind+'Docx'](deal,customer,executor,buffer)).arrayBuffer());
}
function prepare(testCase){const f=fixture(testCase);f.deal.subject=proposedSubject(f.deal,f.folder,testCase.year);return f;}

for(const testCase of subjectCases){
 test('actual DOCX subject and specification: '+testCase.id,async()=>{
  const {deal,folder,customer,executor}=prepare(testCase),original=structuredClone(deal.items);
  assert.equal(G.templateName('contract',deal,executor),testCase.template);
  assert.equal(deal.subject,testCase.expectedSubject);
  const source=G.unzipStored(template('contract',deal,executor));
  const output=await word('contract',deal,customer,executor);
  const xml=decode(output['word/document.xml']),p=paragraphs(xml),clause=p.find(value=>value.startsWith('1.1. '));
  assert.ok(clause,'actual filled template contains clause 1.1');
  assert.equal(clause.split(testCase.expectedSubject).length-1,1,'subject occurs exactly once in the actual clause');
  assert.equal((clause.match(/с 20 сентября по 15 декабря/g)||[]).length,1,'period occurs once in the actual clause');
  assert.doesNotMatch(clause,/проекта проекта|услуги логистические услуги|в период в период|undefined/);
  if(deal.type==='supply'){assert.match(clause,/Поставщик обязуется поставить/);assert.match(clause,/оплатить Товар\.$/);assert.doesNotMatch(clause,/данную услугу/);}
  else assert.match(clause,/Исполнитель обязуется/);
  assert.ok(p.some(value=>value.includes('ТЕСТ-01/'+testCase.year)));
  for(const item of original){
   const row=rows(xml).find(cells=>cells.some(cell=>cell.includes(item.name))&&cells.some(cell=>cell.includes(item.description)));
   assert.ok(row,'source name and description remain in a specification row');
   assert.ok(row.includes(String(item.qty).replace('.',',')),'source quantity is preserved');
   assert.ok(row.includes(item.unit),'source unit is preserved');
   assert.ok(row.some(cell=>normalized(cell)===normalized(G.money(item.price))),'source unit price is preserved');
  }
  assert.deepEqual(deal.items,original,'document generation does not mutate estimate/specification rows');
  for(const path of ['word/styles.xml','word/fontTable.xml','word/theme/theme1.xml'])assert.deepEqual(output[path],source[path],path+' is preserved');
  assert.doesNotMatch(xml,/\{\{(?:businessSubject|serviceSubject|gphSubject|subjectClause|itemName)\}\}|<!--items:/);
  assert.equal(folder.profiles[testCase.year].contractName,testCase.roleContext,'generation does not rewrite the annual project card');
 });
}

test('annual role wording matches the 2025 reference and preserves source annotations',async()=>{
 const {deal,folder,customer,executor}=fixture(annualReferenceCase);
 folder.profiles[2026]={contractName:'проведения другой акции в 2026 году',purchaseContext:'для другой акции'};
 deal.subject=proposedSubject(deal,folder);
 assert.equal(deal.subject,annualReferenceCase.expectedSubject);
 const xml=decode((await word('contract',deal,customer,executor))['word/document.xml']);
 assert.ok(plain(xml).includes('Координатор проекта (в т. ч. налог на проф. доход 6%)'));
 assert.ok(plain(xml).includes(annualReferenceCase.expectedSubject));
 assert.doesNotMatch(xml,/другой акции|2026 году/);
});

test('all generated acts use contract references; payment status remains explicit',async()=>{
 for(const testCase of subjectCases){
  const {deal,customer,executor}=prepare(testCase);
  for(const paid of [false,true]){
   const xml=decode((await word('act',{...deal,paid},customer,executor))['word/document.xml']);
   const content=plain(xml);
   assert.match(content,/ТЕСТ-01\/2026/);assert.match(content,/20 сентября 2026 года/);
   assert.ok(content.includes(testCase.projectName),'actual act refers to the same project');
   assert.ok(!content.includes(testCase.expectedSubject),'act retains its approved reference-based wording');
   if(paid)assert.match(content,/Оплачена (?:Заказчиком|Покупателем) в полном объеме/);
   else assert.doesNotMatch(content,/Оплачена (?:Заказчиком|Покупателем) в полном объеме|Обязательства Заказчика .* выполнены/);
   assert.equal(deal.paid,false,'rendering a paid preview does not mark the saved deal paid');
  }
 }
});

test('invoices and UPD keep original rows, quantities and contract references',async()=>{
 for(const testCase of subjectCases.filter(c=>['ip','org'].includes(c.executorKind))){
  const {deal,customer,executor}=prepare(testCase),original=structuredClone(deal.items);
  const invoice=decode((await word('invoice',deal,customer,executor))['word/document.xml']);
  const sheet=decode(G.unzipStored(await G.updXlsx(bytes('../docs/templates/upd.xlsx'),deal,customer,executor).arrayBuffer())['xl/worksheets/sheet1.xml']);
  for(const content of [plain(invoice),plain(sheet)]){
   assert.ok(content.includes('ТЕСТ-01/2026'));
   for(const item of original)assert.ok(content.includes(item.name));
  }
  // The approved invoice has a name column only. The UPD, like the contract
  // specification, includes the separate source description as well.
  for(const item of original)assert.ok(plain(sheet).includes(item.description));
  for(const item of original){
   const row=rows(invoice).find(cells=>cells.some(cell=>cell.includes(item.name)));
   assert.ok(row.includes(String(item.qty)),'invoice quantity');assert.ok(row.includes(item.unit),'invoice unit');
  }
  assert.deepEqual(deal.items,original);
 }
});

test('a custom template fills its subject placeholder and retains its own clauses',async()=>{
 const {deal,customer,executor}=prepare(subjectCases.find(c=>c.id==='ip-logistics-mt'));
 const files=G.unzipStored(template('contract',deal,executor));
 const marker='Согласованное условие заказчика: ';const raw=decode(files['word/document.xml']);
 assert.ok(raw.includes('{{businessSubject}}'));
 files['word/document.xml']=new TextEncoder().encode(raw.replace('{{businessSubject}}',marker+'{{businessSubject}}'));
 const output=await word('contract',deal,customer,executor,await G.zip(files).arrayBuffer());
 const clause=paragraphs(decode(output['word/document.xml'])).find(p=>p.startsWith('1.1. '));
 assert.ok(clause.includes(marker+deal.subject));
 assert.equal(clause.split(deal.subject).length-1,1);
 assert.doesNotMatch(clause,/\{\{/);
});

test('payment wording distinguishes ready services, roles, actions and counted goods',()=>{
 const checks={
  'npd-role-mt':/за услуги руководителя проекта/,
  'ip-logistics-mt':/за логистические услуги/,
  'org-action-mt':/за организацию выставки/,
  'ip-goods-plural':/за поставку футболок белых/,
  'org-action-supply-mt':/за изготовление мобильного выставочного стенда/,
 };
 for(const testCase of subjectCases.filter(c=>checks[c.id])){
  const {deal,customer,executor}=prepare(testCase),text=PP.paymentDescription(deal,executor,deal.projectInfo);
  assert.match(text,checks[testCase.id],testCase.id);
  assert.doesNotMatch(text,/услуги логистические услуги|поставку изготовление|проекта проекта/);
  assert.equal(text.split(testCase.projectName).length-1,1,'project is mentioned once');
  const manual={...deal,paymentPurpose:'Оплата по согласованному назначению'};
  assert.ok(PP.paymentPurpose(manual,executor,deal.projectInfo).startsWith(executor.kind==='npd'?'Оплата самозанятому по согласованному назначению':'Оплата по согласованному назначению'));
  assert.equal(customer.name,'Региональная общественная организация «Учебный пример»');
 }
});

test('a long approved subject is preserved and an overlength payment purpose is reported, not truncated',async()=>{
 const {deal,customer,executor}=prepare(subjectCases.find(c=>c.id==='gph-long-role-ies'));
 const xml=decode((await word('contract',deal,customer,executor))['word/document.xml']);
 assert.ok(plain(xml).includes(deal.subject));
 const commercial={...executor,kind:'ip'};
 const purpose=PP.paymentPurpose(deal,commercial,deal.projectInfo);
 assert.ok(purpose.length>210);
 assert.ok(purpose.includes(deal.subject));
 assert.ok(PP.paymentIssues(deal,customer,commercial,deal.projectInfo).some(message=>/210/.test(message)));
});

test('works keep their selected type and cannot use an unapproved substitute contract template',async()=>{
 const {deal,folder,customer,executor}=fixture(subjectCases.find(c=>c.id==='org-action-mt'));
 deal.type='works';deal.subject=proposedSubject(deal,folder);
 assert.equal(G.templateName('contract',deal,executor),null);
 await assert.rejects(()=>G.contractDocx(deal,customer,executor),/тип|образец/);
 assert.equal(deal.type,'works');
});
