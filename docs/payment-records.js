import {sumItems} from './docgen.js?v=106';
import {paymentBasis,paymentVariant} from './payment-orders.js?v=106';
import {projectDocumentYear,resolvedProject} from './project-cards.js?v=106';

// A payment is a separate document. Its amount and source details must not follow
// subsequent edits to the contract or counterparty silently.
export const PAYMENT_FIELDS=['paymentNumber','paymentDate','paymentAmount','paymentBasis','paymentPurpose','paymentIncomeCode','paymentUin'];
const clone=value=>value==null?value:structuredClone(value);
const nonempty=value=>value!==undefined&&value!==null&&String(value).trim()!=='';
const now=()=>new Date().toISOString();
const localDate=()=>{const d=new Date();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,10);};
const newId=()=>crypto.randomUUID?.()||'pp-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);

function paymentSource(data,deal){
  const saved=clone(deal);
  for(const key of Object.keys(saved))if(key.startsWith('payment'))delete saved[key];
  delete saved.projectInfo;
  const folder=data.folders?.find(f=>f.id===deal.folderId);
  return {version:1,deal:saved,
    customer:clone(data.parties?.find(p=>p.id===deal.customerId))||null,
    executor:clone(data.parties?.find(p=>p.id===deal.executorId))||null,
    projectInfo:clone(folder?resolvedProject(folder,projectDocumentYear(deal)):deal.projectInfo||{})};
}

export function migratePaymentOrders(data){
  let changed=false;
  if(!Array.isArray(data.paymentOrders)){data.paymentOrders=[];changed=true;}
  if(Number(data.paymentSchemaVersion)>=2)return changed;
  const ids=new Set(data.paymentOrders.map(p=>p.id));
  for(const deal of data.deals||[]){
    if(!deal.paymentRemoved&&(nonempty(deal.paymentNumber)||nonempty(deal.paymentDate))&&!ids.has(deal.id)){
      const source=paymentSource(data,deal),record={id:deal.id,dealId:deal.id,source,
        createdAt:deal.updatedAt||deal.createdAt||now(),migrated:true};
      for(const field of PAYMENT_FIELDS)if(Object.hasOwn(deal,field))record[field]=clone(deal[field]);
      if(!nonempty(record.paymentAmount))record.paymentAmount=sumItems(deal.items||[]);
      record.paymentBasis=paymentBasis(record,source.executor);
      data.paymentOrders.push(record);ids.add(record.id);
    }
    // Keep previously created incomplete entries; opening the old editor may have
    // set a date, but there is no evidence that such a record can be discarded.
    for(const key of Object.keys(deal))if(key.startsWith('payment'))delete deal[key];
  }
  data.paymentSchemaVersion=2;
  return true;
}

export const paymentsForDeal=(data,dealId)=>(data.paymentOrders||[]).filter(p=>p.dealId===dealId);
export function paymentRecordView(data,record){
  if(!record)return null;
  const current=data.deals?.find(d=>d.id===record.dealId)||{};
  const view=clone(record.source?.deal??current);
  for(const key of PAYMENT_FIELDS)view[key]=record[key]??'';
  return {...view,id:record.dealId,dealId:record.dealId,paymentId:record.id,
    projectInfo:clone(record.source?.projectInfo||{}),paymentRecord:true};
}
export function paymentRecordParties(data,record){
  const deal=data.deals?.find(d=>d.id===record?.dealId);
  return {customer:record?.source?record.source.customer:data.parties?.find(p=>p.id===deal?.customerId),
    executor:record?.source?record.source.executor:data.parties?.find(p=>p.id===deal?.executorId)};
}
export function paymentRegistryRows(data){
  return (data.paymentOrders||[]).map(record=>({...paymentRecordView(data,record),id:record.id,
    ...paymentRecordParties(data,record),record}));
}

export function createPaymentRecord(data,deal,{id=newId(),date=localDate()}={}){
  if(!deal?.id||!data.deals?.some(d=>d.id===deal.id))throw Error('Сначала сохраните договор.');
  if(data.paymentOrders?.some(p=>p.id===id))throw Error('Платежное поручение с таким идентификатором уже существует.');
  const source=paymentSource(data,deal);
  if(!source.customer)throw Error('Выберите плательщика в карточке договора.');
  if(!paymentVariant(source.executor))throw Error('ПП доступно для организаций, ИП и самозанятых.');
  const record={id,dealId:deal.id,paymentNumber:'',paymentDate:date,paymentAmount:sumItems(deal.items||[]),
    paymentBasis:paymentBasis({},source.executor),paymentPurpose:'',paymentIncomeCode:'',paymentUin:'',
    source,createdAt:now(),updatedAt:now()};
  (data.paymentOrders??=[]).push(record);data.paymentSchemaVersion=2;
  return record;
}

// Detect later edits to the actual bank cards without silently changing a
// saved payment. The editor can offer an explicit refresh before Drive upload.
export function paymentRequisitesChanged(data,record){
 if(!record?.source)return false;
 const deal=data.deals?.find(d=>d.id===record.dealId);
 if(!deal)return false;
 // A historical PP must not inherit a different payer, payee or project from
 // a later reassignment of the contract. Only compare the same party cards.
 const original=record.source.deal;
 if(!original||deal.customerId!==original.customerId||deal.executorId!==original.executorId||deal.folderId!==original.folderId)return false;
 const keys=['id','kind','name','fio','inn','kpp','account','bik','corr','bank','vatRate'];
 const comparable=p=>keys.map(k=>String(p?.[k]??'').trim());
 return [['customer','customerId'],['executor','executorId']].some(([role,key])=>{
  const current=data.parties?.find(p=>p.id===deal[key]);
  const saved=record.source[role];
  return JSON.stringify(comparable(current))!==JSON.stringify(comparable(saved));
 });
}

export function refreshPaymentRecord(data,record){
  const deal=data.deals?.find(d=>d.id===record?.dealId);
  if(!deal)throw Error('Договор не найден. Сначала восстановите его из корзины.');
  const source=paymentSource(data,deal);
  if(!source.customer||!paymentVariant(source.executor))throw Error('Заполните стороны договора перед обновлением реквизитов.');
  record.source=source;record.updatedAt=now();
  // The chosen partial amount, payment number/date and handwritten purpose are
  // deliberately retained even when the user refreshes the source details.
  return record;
}
