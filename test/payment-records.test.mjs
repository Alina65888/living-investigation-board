import test from 'node:test';
import assert from 'node:assert/strict';
import {migratePaymentOrders,createPaymentRecord,paymentsForDeal,paymentRecordView,paymentRecordParties,refreshPaymentRecord,paymentRegistryRows,paymentRequisitesChanged} from '../docs/payment-records.js';

const fixture=()=>({parties:[{id:'c',kind:'org',name:'Плательщик',account:'123'},{id:'e',kind:'ip',fio:'Иванов Иван Иванович',account:'456'}],
  folders:[{id:'f',name:'Проект',code:'П',profiles:{2026:{}}}],
  deals:[{id:'d',folderId:'f',number:'1/П',date:'2026-01-02',customerId:'c',executorId:'e',subject:'Услуги',type:'services',items:[{name:'Услуги',qty:2,price:1000}]}]});

test('opening or normalizing an unstarted contract creates no payment',()=>{
  const data=fixture();assert.equal(migratePaymentOrders(data),true);
  assert.deepEqual(data.paymentOrders,[]);assert.equal(migratePaymentOrders(data),false);
  assert.equal(Object.keys(data.deals[0]).some(k=>k.startsWith('payment')),false);
});
test('legacy migration preserves real and incomplete entries and is idempotent',()=>{
  const data=fixture();Object.assign(data.deals[0],{paymentNumber:'5',paymentDate:'2026-02-01',paymentAmount:'1250,50',paymentPurpose:'Согласованное назначение'});
  data.deals.push({...structuredClone(data.deals[0]),id:'date-only',paymentNumber:'',paymentAmount:''});
  data.deals.push({...structuredClone(data.deals[0]),id:'deleted',paymentRemoved:true});
  migratePaymentOrders(data);assert.equal(data.paymentOrders.length,2);
  const record=data.paymentOrders[0];assert.equal(record.id,'d');assert.equal(record.paymentAmount,'1250,50');
  assert.equal(record.paymentPurpose,'Согласованное назначение');assert.equal(data.paymentOrders[1].paymentAmount,2000);
  assert.equal(data.deals[0].paymentNumber,undefined);const before=JSON.stringify(data);migratePaymentOrders(data);assert.equal(JSON.stringify(data),before);
});
test('several payments keep amounts, sources and identifiers independent',()=>{
  const data=fixture();migratePaymentOrders(data);
  const advance=createPaymentRecord(data,data.deals[0],{id:'advance',date:'2026-01-03'});
  Object.assign(advance,{paymentNumber:'10',paymentAmount:800});
  const balance=createPaymentRecord(data,data.deals[0],{id:'balance',date:'2026-01-10'});
  Object.assign(balance,{paymentNumber:'10',paymentAmount:1200});
  assert.equal(paymentsForDeal(data,'d').length,2,'duplicate chosen numbers remain allowed');
  data.deals[0].items[0].price=2000;data.deals[0].subject='Новый предмет';data.parties[1].account='999';
  assert.equal(paymentRecordView(data,advance).paymentAmount,800);assert.equal(paymentRecordView(data,balance).paymentAmount,1200);
  assert.equal(paymentRecordView(data,advance).items[0].price,1000);assert.equal(paymentRecordView(data,advance).subject,'Услуги');
  assert.equal(paymentRecordParties(data,advance).executor.account,'456');
  assert.deepEqual(paymentRegistryRows(data).map(p=>[p.id,p.dealId]),[['advance','d'],['balance','d']]);
  refreshPaymentRecord(data,balance);assert.equal(paymentRecordParties(data,balance).executor.account,'999');
  assert.equal(paymentRecordView(data,balance).subject,'Новый предмет');assert.equal(balance.paymentAmount,1200);assert.equal(balance.paymentNumber,'10');
  assert.equal(paymentRecordView(data,advance).subject,'Услуги');
});
test('new fields in a contract cannot leak into an older payment snapshot',()=>{
  const data=fixture();migratePaymentOrders(data);
  const record=createPaymentRecord(data,data.deals[0],{id:'p',date:'2026-01-03'});
  data.deals[0].invoiceDate='2027-01-01';data.deals[0].invoiceNumber='future';
  assert.equal(paymentRecordView(data,record).invoiceDate,undefined);
  assert.equal(paymentRecordView(data,record).invoiceNumber,undefined);
  record.source.customer=null;assert.equal(paymentRecordParties(data,record).customer,null);
});

test('payment upload can detect freshly completed party details without mutating saved snapshots',()=>{
 const data=fixture();migratePaymentOrders(data);
 const a=createPaymentRecord(data,data.deals[0],{id:'one'});
 const b=createPaymentRecord(data,data.deals[0],{id:'two'});
 assert.equal(paymentRequisitesChanged(data,a),false);
 data.parties[0].bik='044525225';data.parties[0].bank='Банк';
 data.parties[1].account='40702810900000000001';
 assert.equal(paymentRequisitesChanged(data,a),true);
 assert.equal(paymentRecordParties(data,a).executor.account,'456');
 a.paymentNumber='12';a.paymentPurpose='Ручная оплата';
 refreshPaymentRecord(data,a);
 assert.equal(paymentRequisitesChanged(data,a),false);
 assert.equal(paymentRecordParties(data,a).executor.account,'40702810900000000001');
 assert.equal(a.paymentNumber,'12');assert.equal(a.paymentPurpose,'Ручная оплата');
 assert.equal(paymentRecordParties(data,b).executor.account,'456','other payment stays frozen');
});

test('historical PP keeps its original parties and project when contract is reassigned',()=>{
 const data=fixture();migratePaymentOrders(data);
 const original=createPaymentRecord(data,data.deals[0],{id:'old-pp'});
 data.parties[1].account='new-bank-account';
 assert.equal(paymentRequisitesChanged(data,original),true);
 data.deals[0].customerId='';data.deals[0].folderId='different-project';
 assert.equal(paymentRequisitesChanged(data,original),false,'do not refresh an unrelated live contract into historical payment');
 assert.equal(paymentRecordView(data,original).folderId,'f');
 assert.equal(paymentRecordParties(data,original).executor.account,'456');
});
