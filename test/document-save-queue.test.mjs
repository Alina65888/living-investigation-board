import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocumentSaveQueue,transientSaveError,applyConfirmedDocumentChange} from '../docs/document-save-queue.js';
import {moveToDocumentTrash} from '../docs/document-tools.js';
test('a transient failure retries its exact mutation before a newer edit',async()=>{
  const calls=[],committed=[];let fail=true;
  const queue=createDocumentSaveQueue({write:async(data,binding,options)=>{calls.push({data:structuredClone(data),...options});if(fail){fail=false;throw Object.assign(Error('offline'),{status:503});}},onCommit:data=>committed.push(data.value)});
  await assert.rejects(queue.save({value:'first'}),/offline/);
  assert.equal(queue.hasRetry(),true);
  await queue.save({value:'second'});
  assert.deepEqual(calls.map(x=>x.data.value),['first','first','second']);
  assert.equal(calls[0].mutationId,calls[1].mutationId);assert.notEqual(calls[1].mutationId,calls[2].mutationId);
  assert.deepEqual(committed,['first','second']);assert.equal(queue.hasRetry(),false);
});
test('conflicts are surfaced and never automatically overwritten',async()=>{
  let calls=0;const queue=createDocumentSaveQueue({write:async()=>{calls++;throw Object.assign(Error('conflict'),{status:409});}});
  await assert.rejects(queue.save({value:1}),/conflict/);await queue.retry();assert.equal(calls,1);assert.equal(queue.hasRetry(),false);
  assert.equal(transientSaveError({status:422}),false);assert.equal(transientSaveError({status:429}),true);
});
test('snapshots are captured serially and failed transaction applies only after confirmation',async()=>{
  let fail=true,value=1;const applied=[];
  const queue=createDocumentSaveQueue({write:async()=>{if(fail){fail=false;throw Error('network');}}});
  await assert.rejects(queue.save(()=>({value}),undefined,data=>applied.push(data.value)));
  value=2;await queue.save(()=>({value}),undefined,data=>applied.push(data.value));
  assert.deepEqual(applied,[1,2]);
});
test('confirmed transactions preserve concurrent typing and reuse the exact created record',()=>{
  const before={deals:[{id:'d',subject:'Before',number:'1'}],paymentOrders:[],documentTrash:[]};
  const live=structuredClone(before),reference=live.deals[0],after=structuredClone(before);
  after.deals[0].number='2';after.paymentOrders.push({id:'stable',dealId:'d',createdAt:'fixed'});
  after.documentTrash.push({id:'trash-fixed',deletedAt:'fixed'});live.deals[0].subject='Typed while saving';
  applyConfirmedDocumentChange(live,before,after);
  assert.equal(live.deals[0],reference);assert.equal(reference.subject,'Typed while saving');assert.equal(reference.number,'2');
  assert.deepEqual(live.paymentOrders,after.paymentOrders);assert.deepEqual(live.documentTrash,after.documentTrash);
});
test('a UI error after acknowledgement never resends an already committed write',async()=>{
  let writes=0;const queue=createDocumentSaveQueue({write:async()=>{writes++;},onCommit:()=>{throw Error('render error');}});
  await assert.rejects(queue.save({value:1}),error=>error.status===409&&error.committed);
  assert.equal(queue.hasRetry(),false);await queue.retry();assert.equal(writes,1);
});
test('edit versus acknowledged deletion is detected before any deal or PP changes',()=>{
  const before={marker:'before',deals:[{id:'d',subject:'Before',items:[]}],paymentOrders:[{id:'pp1',dealId:'d',paymentNumber:'1'},{id:'pp2',dealId:'d',paymentNumber:'2'}],documentTrash:[]};
  const after=structuredClone(before);after.marker='confirmed';moveToDocumentTrash(after,'deal','d',{id:'trash-1'});
  const live=structuredClone(before);live.deals[0].subject='Typed after failed deletion';const untouched=structuredClone(live),reference=live.deals[0];
  assert.throws(()=>applyConfirmedDocumentChange(live,before,after),error=>error.status===409&&error.committed&&error.path.join('/')==='deals/d');
  assert.deepEqual(live,untouched,'preflight must not even apply an unrelated field before the conflict');
  assert.equal(live.deals[0],reference);assert.equal(live.paymentOrders.length,2);assert.equal(live.documentTrash.length,0);
});
test('typing in a related PP blocks the complete acknowledged bundle deletion',()=>{
  const before={deals:[{id:'d',subject:'Before',items:[]}],paymentOrders:[{id:'pp',dealId:'d',paymentNumber:'1'}],documentTrash:[]};
  const after=structuredClone(before);moveToDocumentTrash(after,'deal','d',{id:'trash-1'});
  const live=structuredClone(before);live.paymentOrders[0].paymentNumber='10';const untouched=structuredClone(live);
  assert.throws(()=>applyConfirmedDocumentChange(live,before,after),error=>error.status===409&&error.path.join('/')==='paymentOrders/pp');
  assert.deepEqual(live,untouched,'parent deal must not be deleted before finding a changed PP');
});
test('new-record ID collisions and edited removed fields leave live state untouched',()=>{
  const before={deals:[{id:'d',subject:'Before',obsolete:{value:1}}],paymentOrders:[]};
  const after=structuredClone(before);after.deals[0].subject='Confirmed';after.paymentOrders.push({id:'p',dealId:'d',paymentNumber:'1'});
  const live=structuredClone(before);live.paymentOrders.push({id:'p',dealId:'d',paymentNumber:'2'});const untouched=structuredClone(live);
  assert.throws(()=>applyConfirmedDocumentChange(live,before,after),error=>error.status===409&&error.path.join('/')==='paymentOrders/p');assert.deepEqual(live,untouched);
  const removed=structuredClone(before);delete removed.deals[0].obsolete;const edited=structuredClone(before);edited.deals[0].obsolete.value=2;
  assert.throws(()=>applyConfirmedDocumentChange(edited,before,removed),error=>error.status===409);assert.equal(edited.deals[0].obsolete.value,2);
});
test('a confirmed retry conflicting with later typing cannot trigger resurrection autosave',async()=>{
  const before={deals:[{id:'d',subject:'Before',items:[]}],paymentOrders:[{id:'p',dealId:'d'}],documentTrash:[]};
  const after=structuredClone(before);moveToDocumentTrash(after,'deal','d',{id:'trash'});
  const live=structuredClone(before);let writes=0,acks=0;const failures=[];
  const queue=createDocumentSaveQueue({write:async()=>{if(++writes===1)throw Object.assign(Error('offline'),{status:503});},onCommit:()=>acks++,onError:error=>failures.push(error)});
  await assert.rejects(queue.save(after,undefined,snapshot=>applyConfirmedDocumentChange(live,before,snapshot)),/offline/);
  live.deals[0].subject='Typed after failed deletion';const untouched=structuredClone(live);
  await assert.rejects(queue.save(()=>live),error=>error.status===409&&error.committed);
  assert.equal(writes,2,'only exact failed request was retried; newer live state was not sent');assert.equal(acks,0);assert.equal(queue.hasRetry(),false);
  assert.deepEqual(live,untouched);assert.equal(failures.at(-1).committed,true);
  await assert.rejects(queue.save(live),error=>error.status===409&&error.committed);await queue.retry();assert.equal(writes,2,'terminal review state prevents later queued autosaves');
});
