import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_FOLDERS,documentFilename,dealYear,safeFilename,shortCounterpartyName,counterpartyName,projectDocumentFilename,filenameCounterpartyName} from '../docs/document-library.js';
import {archivePath,archiveNameForDeal,resetArchiveDestination} from '../docs/deal-archive.js';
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
    [{kind:'org',name:'Региональная молодежная общественная организация «Центр культур и диалога» Республики Татарстан'},'ЦКД'],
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
test('only colliding counterparties get initials and disambiguation is stable',()=>{
  const ivan={id:'ivan',kind:'ip',fio:'Иванов Иван Иванович',inn:'111111111111'},petr={id:'petr',kind:'ip',fio:'Иванов Петр Петрович',inn:'222222222222'},andrei={id:'andrei',kind:'ip',fio:'Петров Андрей Андреевич'};
  const rows=[ivan,petr,andrei],before=structuredClone(rows);
  assert.equal(filenameCounterpartyName(ivan,[ivan,andrei]),'ИП Иванов');
  assert.equal(filenameCounterpartyName(ivan,rows),'ИП Иванов И. И.');
  assert.equal(filenameCounterpartyName(petr,rows),'ИП Иванов П. П.');
  assert.equal(filenameCounterpartyName(andrei,rows),'ИП Петров');
  const d={date:'2026-09-20',number:'1/МТ'};
  assert.notEqual(documentFilename('contract',d,ivan,{code:'МТ'},rows),documentFilename('contract',d,petr,{code:'МТ'},rows));
  assert.equal(filenameCounterpartyName(ivan,[...rows].reverse()),filenameCounterpartyName(ivan,rows));
  assert.equal(filenameCounterpartyName(ivan,[ivan,{...ivan,id:'same-taxpayer'}]),'ИП Иванов','two cards of the same legal counterparty do not cause false collisions');
  assert.deepEqual(rows,before,'legal names and saved requisites are not mutated');
});
test('identical initials and identical full names remain distinguishable',()=>{
  const a={id:'a',kind:'npd',fio:'Иванов Иван Иванович',inn:'111111111111'},b={id:'b',kind:'npd',fio:'Иванов Илья Игоревич',inn:'222222222222'};
  assert.equal(filenameCounterpartyName(a,[a,b]),a.fio);
  const c={...a,id:'c',inn:'333333333333'};
  assert.equal(filenameCounterpartyName(a,[a,c]),a.fio+' (ИНН 111111111111)');
  const x={...a,inn:''},y={...c,inn:''};
  assert.notEqual(filenameCounterpartyName(x,[x,y]),filenameCounterpartyName(y,[x,y]));
  assert.equal(filenameCounterpartyName(x,[x,y]),filenameCounterpartyName(x,[y,x]));
  assert.doesNotMatch(filenameCounterpartyName(x,[x,y]),/[_/\\"]/);
});
test('copy and executor change clear manual destinations and reject stale linked archive names',()=>{
  const original={id:'deal',executorId:'old',archiveFolderName:'Старый исполнитель',archivePartyId:'old',number:'1/МТ'};
  const copy=resetArchiveDestination({...original,id:'copy'});
  assert.equal(copy.archiveFolderName,undefined);assert.equal(copy.archivePartyId,undefined);
  assert.equal(original.archiveFolderName,'Старый исполнитель');
  const next=resetArchiveDestination({...original,executorId:'new'}),party={id:'new',kind:'ip',fio:'Петров Петр Петрович'};
  const stale={party:'old',archiveName:'Старая папка'};
  assert.equal(archiveNameForDeal(next,stale),'');
  assert.deepEqual(archivePath(next,party,archiveNameForDeal(next,stale)),['ИП Петров П. П.']);
  assert.equal(archiveNameForDeal(next,{party:'new',archiveName:'Петров (поставка)'}),'Петров (поставка)');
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
