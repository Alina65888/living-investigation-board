import test from 'node:test';
import assert from 'node:assert/strict';
import {applyConfirmedDocumentChange,createDocumentSaveQueue} from '../docs/document-save-queue.js';
import {prepareBudgetSectionUpgrade} from '../docs/project-budget.js';

function migration(){
 const before={marker:'before',estimates:[{id:'estimate',format:'competition',year:'2026',folderId:'project',items:[
  {id:'photo',section:5,name:'Фото- и видеосъемка',description:'Исходное описание',unit:'услуга',qty:2,price:1500},
  {id:'person',section:0,name:'Координатор',unit:'час',qty:10,price:200}
 ]}],deals:[{id:'deal',items:[{id:'copy',estimateId:'estimate',estimateItemId:'photo',qty:1,price:1500}]}]};
 const after=structuredClone(before);after.marker='confirmed';after.estimates[0]=prepareBudgetSectionUpgrade(before.estimates[0]);
 after.estimates[0].items[0].section=8;after.estimates[0].items[1].section=1;after.estimates[0].updatedAt='confirmed-time';
 return {before,after};
}
const conflict=error=>error.status===409&&error.committed===true;

test('confirmed subsidy migration updates the schema and categories together while retaining stable rows and financial values',()=>{
 const {before,after}=migration(),live=structuredClone(before),estimate=live.estimates[0],item=estimate.items[0];
 applyConfirmedDocumentChange(live,before,after);
 assert.deepEqual(live,after);assert.equal(live.estimates[0],estimate);assert.equal(estimate.items[0],item);
 assert.equal(item.id,'photo');assert.equal(item.qty,2);assert.equal(item.price,1500);assert.equal(item.section,8);assert.equal(estimate.sectionSchemaVersion,2);
 assert.deepEqual(live.deals,before.deals);
});

test('a concurrent category choice in the old subsidy layout blocks the whole acknowledgement before any mutation',()=>{
 const {before,after}=migration(),live=structuredClone(before);live.estimates[0].items[0].section=3;
 const untouched=structuredClone(live),reference=live.estimates[0];
 assert.throws(()=>applyConfirmedDocumentChange(live,before,after),error=>conflict(error)&&error.path.join('/')==='estimates/estimate/items/photo/section');
 assert.deepEqual(live,untouched);assert.equal(live.marker,'before');assert.equal(live.estimates[0],reference);assert.equal(live.estimates[0].sectionSchemaVersion,undefined);
});

test('adding a row in the old subsidy layout cannot leave its old index inside the newly acknowledged layout',()=>{
 const {before,after}=migration(),live=structuredClone(before);
 live.estimates[0].items.push({id:'local-new',section:5,name:'Новая услуга',unit:'услуга',qty:1,price:750});
 const untouched=structuredClone(live);
 assert.throws(()=>applyConfirmedDocumentChange(live,before,after),error=>conflict(error)&&error.path.join('/')==='estimates/estimate/items/local-new');
 assert.deepEqual(live,untouched);assert.equal(live.marker,'before');assert.equal(live.estimates[0].items[2].section,5);
});

test('ordinary typing during a section migration keeps its values while the unchanged old category is remapped',()=>{
 const {before,after}=migration(),live=structuredClone(before),typed={name:'Новое наименование',description:'Новый текст',qty:3,price:1700};
 Object.assign(live.estimates[0].items[0],typed);live.estimates[0].items.reverse();
 applyConfirmedDocumentChange(live,before,after);
 const item=live.estimates[0].items.find(i=>i.id==='photo');
 for(const [key,value] of Object.entries(typed))assert.equal(item[key],value);
 assert.equal(item.section,8);assert.equal(live.estimates[0].sectionSchemaVersion,2);assert.equal(live.marker,'confirmed');
 assert.deepEqual(live.estimates[0].items.map(i=>i.id),['person','photo']);assert.deepEqual(live.deals,before.deals);
});

test('replaying an already applied layout preserves new-schema edits even when their numeric category equals the old index',()=>{
 const {before,after}=migration(),live=structuredClone(before);
 applyConfirmedDocumentChange(live,before,after);
 const item=live.estimates[0].items[0];
 item.section=before.estimates[0].items[0].section; // New category 5 is equipment, old category 5 meant services.
 item.qty=7;item.price=25;item.name='Выбранная заново категория';item.description='Новая правка';
 live.estimates[0].updatedAt='newer-local-time';
 live.estimates[0].items.push({id:'new-schema-row',section:12,name:'Экскурсия',unit:'услуга',qty:1,price:150});
 const preserved=structuredClone(live.estimates[0]);live.marker='before';
 applyConfirmedDocumentChange(live,before,after);
 assert.deepEqual(live.estimates[0],preserved);assert.equal(live.estimates[0].items[0],item);assert.equal(live.marker,'confirmed','unrelated root fields still use the ordinary merge');
});

test('a third local layout conflicts, including drive section changes and transitions away from schema version two',()=>{
 const {before,after}=migration();
 for(const patch of [{format:'forum'},{driveSections:['Другой раздел']},{sectionSchemaVersion:3}]){
  const live=structuredClone(before);Object.assign(live.estimates[0],patch);const untouched=structuredClone(live);
  assert.throws(()=>applyConfirmedDocumentChange(live,before,after),error=>conflict(error)&&error.path.join('/')==='estimates/estimate');assert.deepEqual(live,untouched);
 }
 const previous=structuredClone(after),grant=structuredClone(after);grant.estimates[0].format='grant';delete grant.estimates[0].sectionSchemaVersion;
 const live=structuredClone(previous);live.estimates[0].items[0].section=0;const untouched=structuredClone(live);
 assert.throws(()=>applyConfirmedDocumentChange(live,previous,grant),conflict);assert.deepEqual(live,untouched);
});

test('a local row deletion retains the existing no-resurrection behavior during a safe layout acknowledgement',()=>{
 const {before,after}=migration(),live=structuredClone(before);live.estimates[0].items.pop();
 applyConfirmedDocumentChange(live,before,after);
 assert.equal(live.estimates[0].items.length,1);assert.equal(live.estimates[0].items[0].id,'photo');assert.equal(live.estimates[0].items[0].section,8);assert.equal(live.estimates[0].sectionSchemaVersion,2);
});

test('a confirmed retry with old-layout edits cannot autosave a mixed category schema',async()=>{
 const {before,after}=migration(),live=structuredClone(before),calls=[];let acknowledgements=0;
 const queue=createDocumentSaveQueue({write:async(data,binding,options)=>{
  calls.push({data:structuredClone(data),mutationId:options.mutationId});
  if(calls.length===1)throw Object.assign(Error('offline'),{status:503});
 },onCommit:()=>acknowledgements++});
 await assert.rejects(queue.save(after,undefined,snapshot=>applyConfirmedDocumentChange(live,before,snapshot)),/offline/);
 live.estimates[0].items[0].section=3;const untouched=structuredClone(live);
 await assert.rejects(queue.save(()=>live),conflict);
 assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);assert.equal(acknowledgements,0);assert.equal(queue.hasRetry(),false);assert.deepEqual(live,untouched);
 await assert.rejects(queue.save(live),conflict);await queue.retry();assert.equal(calls.length,2);
});

test('same-layout and legacy-only saves keep the existing ordinary field merge semantics',()=>{
 const {before}=migration(),after=structuredClone(before),live=structuredClone(before);
 after.estimates[0].items[0].price=1800;live.estimates[0].items[0].section=3;
 applyConfirmedDocumentChange(live,before,after);assert.equal(live.estimates[0].items[0].section,3);assert.equal(live.estimates[0].items[0].price,1800);
 const v2={...structuredClone(before),estimates:[{...structuredClone(before.estimates[0]),sectionSchemaVersion:2}]},next=structuredClone(v2),current=structuredClone(v2);
 next.estimates[0].items[0].price=2500;current.estimates[0].items[0].section=12;
 applyConfirmedDocumentChange(current,v2,next);assert.equal(current.estimates[0].items[0].section,12);assert.equal(current.estimates[0].items[0].price,2500);
});
