import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDocumentSearch,documentReadiness,paymentReadiness,documentSyncStatus,documentChanges,appendDocumentHistory,moveToDocumentTrash,documentRestorePreview,restoreDocumentTrash,buildDocumentBundle} from '../docs/document-tools.js';
import {unzipStored} from '../docs/docgen.js';
import {customer,npd,deal as paymentDeal,project} from './payment-fixtures.mjs';

const at='2026-12-09T08:30:00.000Z';
function fixture(){
  const sourceDeal={...structuredClone(paymentDeal),folderId:'f1',subject:'питание',period:'с 10 сентября по 19 октября 2026 года'};
  const data={version:1,folders:[{id:'f1',name:'Многоликий Татарстан',code:'МТ',organization:'МАНТ'}],parties:[structuredClone(customer),structuredClone(npd)],deals:[sourceDeal],estimates:[{id:'e1',folderId:'f1',year:'2026',customerId:'c',heading:'Смета',items:[{id:'row',name:'питание',qty:1,price:100}]}],paymentOrders:[{id:'pp1',dealId:'d',paymentNumber:'28',paymentDate:'2026-10-29',paymentAmount:100,paymentBasis:'contract',source:{deal:structuredClone(sourceDeal),customer:structuredClone(customer),executor:structuredClone(npd),projectInfo:{...project,name:'Многоликий Татарстан',code:'МТ'}}}]};
  return data;
}

test('unified document search combines project, year, party and numbers across live collections',()=>{
  const data=fixture();
  assert.deepEqual(buildDocumentSearch(data,'МТ 2026 Иванова',{kind:'payment'}).results.map(row=>row.id),['pp1']);
  assert.equal(buildDocumentSearch(data,'1∕К',{kind:'deal'}).results[0].id,'d');
  assert.equal(buildDocumentSearch(data,'7707083893',{kind:'party'}).results[0].id,'c');
  assert.equal(buildDocumentSearch(data,'питание',{kind:'estimate'}).results[0].id,'e1');
  assert.equal(buildDocumentSearch(data,'нет такого документа').total,0);
  const before=structuredClone(data);buildDocumentSearch(data,'');assert.deepEqual(data,before,'search and readiness cannot migrate or change records');
  data.parties[1].fio='Другая Мария Петровна';data.deals[0].subject='новый предмет';
  assert.equal(buildDocumentSearch(data,'Иванова',{kind:'payment'}).total,1,'independent PP uses frozen source party');
  assert.equal(buildDocumentSearch(data,'Иванова',{kind:'deal'}).total,0,'contract uses current party');
});

test('trash and restore a deal atomically with every independent payment snapshot',()=>{
  const data=fixture(),original=structuredClone(data.deals[0]),payment=structuredClone(data.paymentOrders[0]);
  data.paymentOrders.push({...structuredClone(payment),id:'pp2',paymentNumber:'29'});
  const entry=moveToDocumentTrash(data,'deal','d',{actor:{name:'Тестовый руководитель'},at});
  assert.equal(data.deals.length,0);assert.equal(data.paymentOrders.length,0);assert.equal(entry.related.paymentOrders.length,2);
  assert.equal(entry.deletedBy,'Тестовый руководитель');assert.equal(entry.deletedAt,at);
  original.subject='changed external copy';assert.equal(entry.record.subject,'питание');
  assert.equal(documentRestorePreview(data,entry.id).ok,true);
  const result=restoreDocumentTrash(data,entry.id);
  assert.equal(result.kind,'deal');assert.equal(result.id,'d');assert.equal(data.deals[0].subject,'питание');
  assert.deepEqual(data.paymentOrders[0],payment);assert.equal(data.paymentOrders.length,2);assert.equal(data.documentTrash.length,0);
});

test('restore rejects parent, entity and related payment collisions before any mutation',()=>{
  const data=fixture(),trashed=moveToDocumentTrash(data,'payment','pp1');
  data.deals=[];let before=structuredClone(data);
  assert.equal(documentRestorePreview(data,trashed.id).ok,false);assert.throws(()=>restoreDocumentTrash(data,trashed.id),/Сначала восстановите договор/);assert.deepEqual(data,before);
  const withDeal=fixture(),bundle=moveToDocumentTrash(withDeal,'deal','d');
  withDeal.paymentOrders.push({id:'pp1',dealId:'some-other-deal'});before=structuredClone(withDeal);
  assert.throws(()=>restoreDocumentTrash(withDeal,bundle.id),/уже существует/);assert.deepEqual(withDeal,before);
  const direct=fixture(),record=moveToDocumentTrash(direct,'estimate','e1');direct.estimates.push({id:'e1',heading:'New replacement'});before=structuredClone(direct);
  assert.throws(()=>restoreDocumentTrash(direct,record.id),/не перезапишет/);assert.deepEqual(direct,before);
  const broken=fixture(),saved=moveToDocumentTrash(broken,'deal','d');saved.related.paymentOrders=[null];before=structuredClone(broken);
  assert.throws(()=>restoreDocumentTrash(broken,saved.id),/повреждено/);assert.deepEqual(broken,before);
});

test('estimate restoration preserves positions and new associations edited after deletion',()=>{
  const data=fixture();data.deals[0].estimateId='e1';data.deals[0].items=[{id:'item1',name:'питание',qty:1,price:100,estimateId:'e1',estimateItemId:'row'},{id:'item2',name:'поставка',qty:2,price:300,estimateId:'e1',estimateItemId:'row2'}];
  const entry=moveToDocumentTrash(data,'estimate','e1');
  assert.equal(data.deals[0].estimateId,undefined);assert.equal(data.deals[0].items[0].estimateId,undefined);assert.equal(data.deals[0].items[0].price,100);
  data.deals[0].estimateId='new-estimate';data.deals[0].items[1].estimateId='new-estimate';data.deals[0].items[1].estimateItemId='new-row';data.deals[0].items[0].price=150;
  assert.equal(documentRestorePreview(data,entry.id).warnings.length,2);
  restoreDocumentTrash(data,entry.id);
  assert.equal(data.deals[0].estimateId,'new-estimate');assert.equal(data.deals[0].items[1].estimateId,'new-estimate');
  assert.equal(data.deals[0].items[0].estimateId,'e1');assert.equal(data.deals[0].items[0].estimateItemId,'row');assert.equal(data.deals[0].items[0].price,150,'restoring an association must not restore stale item content');
});

test('history captures persisted business changes with identity, masks private fields, and ignores technical timestamps',()=>{
  const before=fixture(),after=structuredClone(before);after.deals[0].number='2/К';after.deals[0].updatedAt=at;after.parties[1].account='40817810999999999999';after.parties[1].passport='1234 567890';
  const changes=documentChanges(before,after,{actor:{name:'Анна Тест'},at});
  assert.equal(changes.length,2);assert.equal(changes[0].fields.length,1);assert.equal(changes[0].fields[0].before,'1/К');assert.equal(changes[0].fields[0].after,'2/К');
  assert.equal(changes[0].actor,'Анна Тест');assert.equal(changes[0].at,at);
  assert.doesNotMatch(JSON.stringify(changes),/40817810999999999999|1234 567890/);assert.match(JSON.stringify(changes),/9999/);
  appendDocumentHistory(after,changes);appendDocumentHistory(after,changes);assert.equal(after.documentHistory.length,2,'retrying the same prepared save must not duplicate events');
  assert.deepEqual(documentChanges(after,{...after,updatedAt:at}),[]);
  appendDocumentHistory(after,[{id:'last',at,kind:'deal',entityId:'d',fields:[]}],{maxEntries:2});assert.equal(after.documentHistory.length,2);assert.equal(after.documentHistory.at(-1).id,'last');
});

test('history describes related PP deletions and restorations as part of the recoverable deal',()=>{
  const data=fixture(),before=structuredClone(data),entry=moveToDocumentTrash(data,'deal','d');
  const events=documentChanges(before,data,{at});assert.equal(events.find(event=>event.kind==='deal').action,'trashed');assert.equal(events.find(event=>event.kind==='payment').action,'trashed');
  const removed=structuredClone(data);restoreDocumentTrash(data,entry.id);
  const restored=documentChanges(removed,data,{at});assert.equal(restored.find(event=>event.kind==='deal').action,'restored');assert.equal(restored.find(event=>event.kind==='payment').action,'restored');
});

test('ZIP preserves file contents, safe Russian names and distinct same-name entries',async()=>{
  const entries=[{name:'2026.09.20 Договор № 1/МТ Иванова (МТ).docx',blob:new Blob(['contract'])},{name:'Акт БН Иванова.docx',blob:new Blob(['act-one'])},{name:'Акт БН Иванова.docx',blob:new Blob(['act-two'])}];
  const blob=await buildDocumentBundle(entries),files=unzipStored(await blob.arrayBuffer());
  assert.equal(blob.type,'application/zip');assert.deepEqual(Object.keys(files),['2026.09.20 Договор № 1∕МТ Иванова (МТ).docx','Акт БН Иванова.docx','Акт БН Иванова (2).docx']);
  assert.equal(new TextDecoder().decode(files['Акт БН Иванова (2).docx']),'act-two');assert.equal(new TextDecoder().decode(files[Object.keys(files)[0]]),'contract');
  await assert.rejects(buildDocumentBundle([{name:'Договор.docx',blob:new Blob([])}]),/пуст/);
  await assert.rejects(buildDocumentBundle([{name:'Первый.docx',blob:new Blob(['valid'])},{name:'Второй.docx'}]),/Комплект не скачан/);
  await assert.rejects(buildDocumentBundle([]),/нет документов/);
});

test('readiness and sync states distinguish incomplete data, pending Drive sync, and site errors',()=>{
  const data=fixture();assert.equal(documentReadiness({...data.deals[0],subject:''},data).state,'incomplete');
  assert.equal(paymentReadiness(data.paymentOrders[0],data).state,'ready');
  assert.equal(paymentReadiness({...data.paymentOrders[0],paymentNumber:''},data).state,'incomplete');
  const saved=documentSyncStatus({site:'saved',drive:{state:'pending'}});assert.equal(saved.siteLabel,'Сохранено на сайте');assert.equal(saved.state,'syncing');assert.match(saved.driveLabel,/Синхронизация/);
  const failed=documentSyncStatus({site:'error',drive:{state:'ready'},error:'Не удалось сохранить'});assert.equal(failed.state,'error');assert.equal(failed.siteLabel,'Не сохранено на сайте');assert.equal(failed.detail,'Не удалось сохранить');
  const conflict=documentSyncStatus({site:'saved',drive:{state:'blocked',message:'Файл изменен на Диске'}});assert.equal(conflict.state,'review');assert.equal(conflict.siteState,'saved');assert.equal(conflict.driveState,'review');assert.match(conflict.driveLabel,/нужно сверить 1 договор/);
  assert.equal(documentSyncStatus({local:true}).siteLabel,'Сохранено в этом браузере');
});

test('trash only an empty project by id across all years and restore profiles, links and history',()=>{
  const data=fixture(),old=structuredClone(data),folder={...data.folders[0],id:'empty',workspaceProjectId:'board',profiles:{2025:{officialName:'Проект'},2026:{code:'К'}}};
  data.folders.push(folder);
  const snapshot=structuredClone(data);
  assert.throws(()=>moveToDocumentTrash(data,'folder','f1'),/сметы.*договоры.*ПП/);
  assert.deepEqual(data,snapshot);
  const trash=moveToDocumentTrash(data,'folder','empty',{actor:'Admin'});
  assert.deepEqual(data.folders,old.folders);
  assert.deepEqual(data.paymentOrders,old.paymentOrders);
  assert.equal(documentChanges(snapshot,data)[0].action,'trashed');
  const beforeRestore=structuredClone(data);
  restoreDocumentTrash(data,trash.id);
  assert.deepEqual(data.folders.find(f=>f.id==='empty'),folder);
  assert.equal(documentChanges(beforeRestore,data)[0].action,'restored');
  for(const kind of ['deals','estimates','paymentOrders']){
    const only=fixture();
    for(const field of ['deals','estimates','paymentOrders'])if(field!==kind)only[field]=[];
    assert.throws(()=>moveToDocumentTrash(only,'folder','f1'),/пустую папку/);
  }
  const deal=moveToDocumentTrash(data,'deal','d');
  const estimate=moveToDocumentTrash(data,'estimate','e1');
  const removed=moveToDocumentTrash(data,'folder','f1');
  for(const entry of [deal,estimate])assert.throws(()=>restoreDocumentTrash(data,entry.id),/восстановите папку/);
  restoreDocumentTrash(data,removed.id);
  restoreDocumentTrash(data,deal.id);restoreDocumentTrash(data,estimate.id);
  assert.deepEqual(data.paymentOrders,old.paymentOrders);
});
