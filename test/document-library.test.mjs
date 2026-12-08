import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_FOLDERS,documentFilename,dealYear,safeFilename,shortCounterpartyName,counterpartyName,projectDocumentFilename} from '../docs/document-library.js';
test('Drive names follow original archive dates, short counterparties and literal slashes',()=>{
  const d={date:'2026-09-20',number:'1/МТ',invoiceDate:'2026-09-21',invoiceNumber:'7/МТ',actDate:'2026-10-31',updNumber:'8'};
  const p={kind:'npd',fio:'Иванова Анна Ивановна'},project={code:'МТ'};
  assert.equal(documentFilename('contract',d,p,project),'2026.09.20 Договор № 1/МТ Иванова (МТ).docx');
  assert.equal(documentFilename('act',d,p,project),'2026.10.31 Акт БН Иванова (МТ).docx');
  assert.equal(documentFilename('invoice',d,{...p,kind:'ip'},project),'2026.09.21 Счет № 7/МТ ИП Иванова (МТ).docx');
  assert.equal(documentFilename('upd',d,{kind:'org',name:'Полное название',shortName:'Компания'},project),'2026.10.31 УПД № 8 Компания (МТ).xlsx');
  assert.match(documentFilename('upd',{...d,updDate:'2026-11-01'},p,project),/^2026\.11\.01 УПД/);
  assert.equal(d.number,'1/МТ','file sanitization must not change legal number');
  assert.equal(safeFilename(documentFilename('contract',d,p,project)),'2026.09.20 Договор № 1∕МТ Иванова (МТ).docx');
  assert.equal(documentFilename('payment',{...d,paymentDate:'2026-10-29',paymentNumber:'28'},p,project),'2026.10.29 ПП № 28 Иванова (МТ).xls');
});
test('archive names handle missing numbers, dates, unsafe symbols and unknown project codes',()=>{
  const p={kind:'org',shortName:'Тест: «А/Б»'};
  const name=documentFilename('contract',{date:'2025-01-02',number:'Б/Н'},p,{name:'Проект'});
  assert.equal(name,'2025.01.02 Договор БН Тест: «А/Б» (ПРО).docx');
  assert.equal(safeFilename(name),'2025.01.02 Договор БН Тест_ «А∕Б» (ПРО).docx');
  assert.match(documentFilename('contract',{},p),/^Без даты Договор БН /);
  assert.equal(dealYear({date:'2026-09-20'}),'2026');
  assert.equal(dealYear({}),'Без даты');
  assert.equal(DEFAULT_FOLDERS.length,19);
  assert.equal(new Set(DEFAULT_FOLDERS.map(f=>f.id)).size,19);
});
test('compact labels preserve legal data and existing archive folder names',()=>{
  for(const [party,label] of [
    [{kind:'org',shortName:'ООО «Байлык»'},'Байлык'],
    [{kind:'org',shortName:'ООО\n«Байлык»'},'Байлык'],
    [{kind:'org',name:'Общество с ограниченной ответственностью «Байлык»'},'Байлык'],
    [{kind:'org',name:'Региональная молодежная общественная организация «Молодежная Ассамблея народов Татарстана»'},'МАНТ'],
    [{kind:'org',name:'Региональная молодежная общественная организация «Центр культуры и диалога» Республики Татарстан'},'ЦКД'],
    [{kind:'ip',fio:'Шейлан Мехметхан'},'ИП Шейлан'],
    [{kind:'npd',fio:'Галимова Альфия Ильдусовна'},'Галимова'],
    [{kind:'org',shortName:'АОметрия'},'АОметрия'],
    [{kind:'org',shortName:'  Моя компания  '},'Моя компания'],
    [{},'Контрагент не указан']
  ]){
    const before=structuredClone(party);
    assert.equal(shortCounterpartyName(party),label);
    assert.deepEqual(party,before);
  }
  assert.equal(counterpartyName({kind:'ip',fio:'Шейлан Мехметхан'}),'ИП Шейлан М.','existing archive folder fallback is unchanged');
});
test('project exports match Drive year suffixes and preserve a linked estimate title',()=>{
  const project={code:'ЖМ'};
  assert.equal(projectDocumentFilename('estimate',project,2026),'Смета (ЖМ 26).docx');
  assert.equal(projectDocumentFilename('register',project,2026),'Реестр (ЖМ 26).docx');
  const linked={driveFile:'linked-estimate',driveTitle:'Смета Субсидия (ЖМ 26)'};
  assert.equal(projectDocumentFilename('estimate',project,2026,linked),'Смета Субсидия (ЖМ 26).docx');
  assert.equal(projectDocumentFilename('register',project,2026,linked),'Реестр (ЖМ 26).docx');
  assert.equal(projectDocumentFilename('estimate',project,2026,{...linked,driveTitle:'Смета (ЖМ 26).docx'}),'Смета (ЖМ 26).docx');
  assert.equal(projectDocumentFilename('estimate',project,2027,{driveTitle:'Старое название'}),'Смета (ЖМ 27).docx','unlinked stale metadata is ignored');
  assert.equal(projectDocumentFilename('estimate',project,2026,{sourceTitle:'Смета Субсидия (ЖМ 26).pdf'}),'Смета Субсидия (ЖМ 26).docx');
  assert.equal(projectDocumentFilename('estimate',project,2027,{sourceTitle:'Смета Субсидия (ЖМ 26).pdf'}),'Смета (ЖМ 27).docx','source title from another year is not reused');
  assert.equal(projectDocumentFilename('estimate',{code:'МТ'},2026,{sourceTitle:'Смета Субсидия (ЖМ 26).pdf'}),'Смета (МТ 26).docx','source title from another project is not reused');
});
