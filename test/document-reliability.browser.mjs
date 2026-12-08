// Actual application and Office files; every API response uses disposable data.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
import {customer,company} from './payment-fixtures.mjs';
import {unzipStored} from '../docs/docgen.js';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=resolve(import.meta.dirname,'../docs');
const server=createServer(async(req,res)=>{try{let name=new URL(req.url,'http://localhost').pathname;if(name==='/')name='/index.html';const file=resolve(root,'.'+decodeURIComponent(name));if(!file.startsWith(root+'/'))throw Error();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const output=process.env.JOURNEY_SCREENSHOTS;if(output)await mkdir(output,{recursive:true});
const asArrayBuffer=buffer=>buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength);
const plain=xml=>xml.replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"');
const workspace={organizations:[{id:'o',name:'Тест'}],projects:[],stages:[],tasks:[],events:[],relations:[],milestones:[],archive:[],meta:{demo:false}};
const me={name:'Администратор Тест',email:'reliability@example.test',role:'admin',active:true};
const originalBank=company.bank;
let docs={version:1,paymentSchemaVersion:2,paymentOrders:[],subjectDictionary:[],estimates:[],folders:[{id:'f',organization:'МАНТ',name:'Тестовый проект',code:'ТЕСТ'},{id:'other',organization:'ЦКД',name:'Другой проект',code:'ДРУГ'}],parties:[{...customer,own:true,ogrn:'1027700132195',address:'г. Казань',signer:'Петрова Анна Ильинична',signerPosition:'председатель'},{...company,ogrn:'1027700132195',address:'г. Казань',signer:'Иванов Петр Сергеевич',signerPosition:'директор'}],deals:[{id:'d',folderId:'f',customerId:'c',executorId:'e',type:'services',number:'1/ТЕСТ',date:'2026-09-20',deadline:'2026-10-29',period:'с 20 сентября по 29 октября 2026 года',city:'Казань',subject:'аренда оборудования',subjectMode:'manual',projectOverrides:{subject:true},items:[{id:'i',name:'Аренда оборудования',unit:'услуга',qty:1,price:1000}],paid:false}]};
let revision=0,fault='',lostSignal=null,restoreReject=false,generatedFiles=[];
const mutations=new Map(),requests=[],accepted=[],errors=[];
const context=await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'Europe/Moscow'}),page=await context.newPage();
page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
await page.route('**/api/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;let body;try{body=request.postDataJSON();}catch{}let out;
  if(path==='/api/me')out={team:true,me,setup:false};
  else if(path==='/api/workspace')out={data:workspace,revision:1,me,team:[me]};
  else if(path==='/api/docs'){
    if(!body)out={data:docs,revision,contractLinks:[],driveBindings:[]};
    else{
      assert.match(body.mutationId,/^[a-zA-Z0-9_-]{8,128}$/);const encoded=JSON.stringify(body);requests.push({id:body.mutationId,encoded,data:structuredClone(body.data)});
      const previous=mutations.get(body.mutationId);
      if(previous){assert.equal(encoded,previous.encoded,'lost-response retry must replay the exact original payload including history/revision');assert.equal(revision,previous.revision,'no hidden reordering between failed mutation and newer typing');out={revision,replayed:true,contractLinks:[],driveBindings:[]};}
      else{
        assert.equal(body.revision,revision,'document writes use compare-and-swap revision');
        if(fault==='503'){fault='';await route.fulfill({status:503,json:{error:'Временная недоступность сервера'}});return;}
        if(restoreReject&&docs.documentTrash?.some(entry=>entry.kind==='deal')&&body.data.deals.some(deal=>deal.id==='d')){restoreReject=false;await route.fulfill({status:422,json:{error:'Проверочный отказ восстановления'}});return;}
        docs=structuredClone(body.data);revision++;mutations.set(body.mutationId,{encoded,revision});accepted.push(body.mutationId);
        if(fault==='lost'){fault='';lostSignal?.();await route.abort('failed');return;}
        out={revision,contractLinks:[],driveBindings:[]};
      }
    }
  }else if(path==='/api/docs/payment-check'){assert.equal(body.revision,revision);assert.ok(docs.paymentOrders.some(payment=>payment.id===body.id));out={ok:true};}
  else if(path==='/api/google-drive/status')out={connected:true,configured:true,bindings:[{project:'f',year:'2026',folder:'SYNTHETIC_PROJECT_FOLDER'}],generatedFiles};
  else if(path==='/api/google-drive/upload'){
    assert.equal(body.kind,'payment');assert.equal(body.project,'f','PP uploads into saved MANT project, not current contract folder');assert.equal(body.year,'2026');assert.equal(body.revision,revision);
    assert.ok(docs.paymentOrders.some(payment=>payment.id===body.documentId));assert.ok(Buffer.from(body.content,'base64').includes(Buffer.from(originalBank,'utf16le')));
    assert.match(body.name,/\(ТЕСТ\)\.xls$/);out={id:'SYNTHETIC_PAYMENT_FILE',kind:'payment',documentId:body.documentId,project:body.project,year:body.year,party:'e',name:body.name,version:'1',savedAt:new Date().toISOString()};generatedFiles=[{...out,file:out.id}];
  }
  else if(['/api/notifications','/api/problems'].includes(path))out=[];
  else throw Error('Unexpected API '+path);
  await route.fulfill({json:out});
});
const field=key=>page.locator(`[data-f="${key}"]`);
const saved=async(action,predicate)=>{const response=page.waitForResponse(response=>response.url().endsWith('/api/docs')&&response.request().method()==='POST'&&response.ok()&&(!predicate||predicate(response.request().postDataJSON().data)));await action();await response;await page.waitForFunction(()=>document.querySelector('[data-document-sync] strong')?.textContent==='Сохранено на сайте');};
const payment=id=>docs.paymentOrders.find(payment=>payment.id===id);
try{
  await page.goto(base);await page.locator('[data-view=docs]').click();await page.locator('[data-folder=f]').click();await page.locator('[data-deal=d]').click();
  await page.locator('[data-step="3"]').click();await page.locator('[data-payment-panel]').evaluate(panel=>panel.open=true);
  assert.equal(docs.paymentOrders.length,0);assert.equal(await page.locator('[data-payment-empty]').isVisible(),true);assert.equal(await page.locator('[data-payment-fields]').isVisible(),false);
  await saved(()=>page.locator('[data-create-payment]').click(),data=>data.paymentOrders.length===1);const firstId=docs.paymentOrders[0].id;
  await saved(async()=>{await field('paymentNumber').fill('10');await field('paymentDate').fill('2026-10-29');await field('paymentAmount').fill('400');await field('paymentPurpose').fill('Оплата аванса за аренду оборудования');},data=>data.paymentOrders[0].paymentAmount==='400'&&data.paymentOrders[0].paymentPurpose.includes('аванса'));
  await saved(()=>page.locator('[data-create-payment]').click(),data=>data.paymentOrders.length===2);const secondId=docs.paymentOrders[1].id;
  await saved(async()=>{await field('paymentNumber').fill('11');await field('paymentDate').fill('2026-10-30');await field('paymentAmount').fill('600');await field('paymentPurpose').fill('Окончательная оплата аренды оборудования');},data=>data.paymentOrders[1].paymentAmount==='600'&&data.paymentOrders[1].paymentPurpose.includes('Окончательная'));
  const frozen=structuredClone(docs.paymentOrders);
  assert.notEqual(firstId,secondId);assert.equal(docs.deals[0].paymentNumber,undefined);assert.equal(docs.deals[0].paid,false);
  await page.locator('[data-step="2"]').click();
  await saved(async()=>{await field('subject').fill('аренда обновленного оборудования');await page.locator('[data-it=price]').fill('2000');},data=>data.deals[0].subject==='аренда обновленного оборудования'&&data.deals[0].items[0].price===2000);
  await page.locator('[data-step="1"]').click();await page.locator('[data-edit-exec]').click();
  await saved(()=>page.locator('[data-k=bank]').fill('Банк после изменения карточки'),data=>data.parties.find(party=>party.id==='e').bank==='Банк после изменения карточки');
  await page.locator('[data-back]').click();await page.locator('[data-step="3"]').click();await page.locator('[data-payment-panel]').evaluate(panel=>panel.open=true);
  assert.deepEqual(docs.paymentOrders,frozen,'editing the contract and requisites never mutates prior PP sources or chosen amounts');
  await page.reload();await page.locator('[data-payment-select]').waitFor();
  for(const [id,amount,number,purpose] of [[firstId,'400','10','аванса'],[secondId,'600','11','Окончательная']]){
    await page.locator('[data-payment-select]').selectOption(id);await field('paymentAmount').waitFor();
    assert.equal(await field('paymentAmount').inputValue(),amount);assert.equal(await field('paymentNumber').inputValue(),number);assert.ok((await field('paymentPurpose').inputValue()).includes(purpose));
    const pending=page.waitForEvent('download');await page.locator('[data-make=payment]').click();const download=await pending,bytes=await readFile(await download.path());
    assert.ok(bytes.includes(Buffer.from(originalBank,'utf16le')),'XLS uses frozen bank name');assert.ok(!bytes.includes(Buffer.from('Банк после изменения карточки','utf16le')));assert.ok(bytes.includes(Buffer.from(amount+'-00','utf16le')),'XLS contains independent partial amount');
  }

  // The download selection lists every file, including both independent PP.
  await page.locator('[data-document-tool=bundle]').click();await page.locator('.document-bundle-form').waitFor();
  assert.equal(await page.locator('[data-bundle-entry]').count(),6);assert.equal(await page.locator('[data-bundle-entry]:checked').count(),6);assert.equal(await page.locator('[data-bundle-entry]:disabled').count(),0);
  assert.match(await page.locator('.document-bundle-list').innerText(),/ПП № 10/);assert.match(await page.locator('.document-bundle-list').innerText(),/ПП № 11/);
  if(output)await page.screenshot({path:resolve(output,'document-reliability-bundle.png')});
  const zipPending=page.waitForEvent('download');await page.locator('[data-bundle-download]').click();const zipDownload=await zipPending,zip=await readFile(await zipDownload.path()),files=unzipStored(asArrayBuffer(zip));
  assert.equal(Object.keys(files).length,6);assert.equal(Object.keys(files).some(name=>name.includes('/')),false,'number slashes stay filename characters in ZIP');
  assert.equal(Object.keys(files).filter(name=>name.endsWith('.xls')).length,2);assert.equal(Object.keys(files).filter(name=>name.endsWith('.xlsx')).length,1);assert.equal(Object.keys(files).filter(name=>name.endsWith('.docx')).length,3);
  const contractName=Object.keys(files).find(name=>name.includes('Договор'));const contractFiles=unzipStored(files[contractName].buffer);const contractText=plain(new TextDecoder().decode(contractFiles['word/document.xml']));
  assert.ok(contractText.includes('обновленного оборудования'),'contract in bundle uses current subject');
  for(const [number,amount] of [['10','400'],['11','600']]){const name=Object.keys(files).find(name=>name.includes('ПП № '+number+' '));assert.ok(name);const bytes=Buffer.from(files[name]);assert.ok(bytes.includes(Buffer.from(amount+'-00','utf16le')));assert.ok(bytes.includes(Buffer.from(originalBank,'utf16le')));}

  // Historical PP uses its own parties and MANT destination even if the current
  // contract loses its customer or moves to a project of another organization.
  await page.locator('[data-step="1"]').click();
  await saved(()=>field('customerId').selectOption(''),data=>data.deals[0].customerId==='');
  await saved(()=>field('folderId').selectOption('other'),data=>data.deals[0].folderId==='other');
  await page.locator('[data-step="3"]').click();
  assert.equal(await page.locator('[data-make=contract]').count(),0,'incomplete current contract is not offered for export');
  assert.equal(await page.locator('[data-make=payment]').isVisible(),true,'saved PP remains downloadable without current contract customer');
  assert.equal(await page.locator('[data-make-drive=payment]').isVisible(),true,'saved MANT PP keeps its Drive destination');
  const frozenPending=page.waitForEvent('download');await page.locator('[data-make=payment]').click();const frozenDownload=await frozenPending;
  assert.match(frozenDownload.suggestedFilename(),/\(ТЕСТ\)\.xls$/);assert.ok((await readFile(await frozenDownload.path())).includes(Buffer.from(originalBank,'utf16le')));
  const driveSaved=page.waitForResponse(response=>response.url().endsWith('/api/google-drive/upload')&&response.ok());await page.locator('[data-make-drive=payment]').click();await driveSaved;
  await page.locator('[data-step="1"]').click();await saved(()=>field('customerId').selectOption('c'),data=>data.deals[0].customerId==='c');await page.locator('[data-step="3"]').click();
  assert.equal(await page.locator('[data-make=contract]').isVisible(),true);assert.equal(await page.locator('[data-make-drive=contract]').count(),0,'current CKD contract follows its current folder');assert.equal(await page.locator('[data-make-drive=payment]').isVisible(),true);
  await page.locator('[data-step="1"]').click();await saved(()=>field('folderId').selectOption('f'),data=>data.deals[0].folderId==='f');
  assert.deepEqual(docs.paymentOrders,frozen,'temporary contract-party/folder changes do not rewrite PP snapshots');

  // A transient failure retries without reload and with a stable mutation ID.
  await page.locator('[data-step="2"]').click();fault='503';const requestStart=requests.length;
  const unavailable=page.waitForResponse(response=>response.url().endsWith('/api/docs')&&response.status()===503);
  await field('subject').fill('аренда после временного сбоя');await unavailable;
  await page.waitForResponse(response=>response.url().endsWith('/api/docs')&&response.ok()&&response.request().postDataJSON()?.data.deals[0]?.subject==='аренда после временного сбоя');
  await page.waitForFunction(()=>document.querySelector('[data-document-sync] strong')?.textContent==='Сохранено на сайте');
  const failedRequests=requests.slice(requestStart);assert.equal(failedRequests.length,2);assert.equal(failedRequests[0].id,failedRequests[1].id);assert.equal(failedRequests[0].encoded,failedRequests[1].encoded);
  assert.equal(docs.documentHistory.filter(event=>event.fields?.some(field=>field.field==='subject'&&field.after==='аренда после временного сбоя')).length,1);

  // The server commits, but the client loses that response and keeps typing.
  fault='lost';const lostReady=new Promise(resolve=>lostSignal=resolve),lostStart=requests.length;
  await field('subject').fill('первая правка с потерянным ответом');await lostReady;
  await saved(()=>field('subject').fill('более новая правка после потери ответа'),data=>data.deals[0].subject==='более новая правка после потери ответа');
  const lostRequests=requests.slice(lostStart),firstMutation=lostRequests[0].id;
  assert.equal(lostRequests.filter(request=>request.id===firstMutation).length,2,'first accepted mutation is replayed once before newer data');
  assert.equal(lostRequests[0].encoded,lostRequests.find((request,index)=>index&&request.id===firstMutation).encoded);
  assert.equal(docs.deals[0].subject,'более новая правка после потери ответа');assert.equal(await field('subject').inputValue(),'более новая правка после потери ответа');
  for(const after of ['первая правка с потерянным ответом','более новая правка после потери ответа'])assert.equal(docs.documentHistory.filter(event=>event.fields?.some(field=>field.field==='subject'&&field.after===after)).length,1,'history records each accepted edit once');
  assert.equal(new Set(accepted).size,accepted.length);assert.equal(new Set(docs.documentHistory.map(event=>event.id)).size,docs.documentHistory.length);

  // Deleting and recovering a whole contract retains its two immutable PP.
  const beforeDelete=structuredClone(docs.deals[0]),paymentsBefore=structuredClone(docs.paymentOrders);
  await saved(()=>page.locator('[data-del]').click(),data=>data.deals.length===0&&data.paymentOrders.length===0&&data.documentTrash?.some(entry=>entry.kind==='deal'));
  await page.locator('[data-document-tool=trash]').waitFor();assert.equal(docs.documentTrash.find(entry=>entry.kind==='deal').related.paymentOrders.length,2);
  for(const [kind,id] of [['deal','d'],['payment',firstId],['payment',secondId]])assert.equal(docs.documentHistory.filter(event=>event.kind===kind&&event.entityId===id&&event.action==='trashed').length,1);
  restoreReject=true;await page.locator('[data-document-tool=trash]').click();await page.locator('.document-trash-list').waitFor();
  const rejection=page.waitForResponse(response=>response.url().endsWith('/api/docs')&&response.status()===422);await page.getByRole('button',{name:'Восстановить',exact:true}).click();await rejection;
  await page.getByRole('alert').filter({hasText:'Проверочный отказ восстановления'}).waitFor();assert.equal(docs.deals.length,0);assert.equal(docs.paymentOrders.length,0);assert.equal(docs.documentTrash.length,1);
  const restored=page.waitForResponse(response=>response.url().endsWith('/api/docs')&&response.ok()&&response.request().postDataJSON()?.data.deals.some(deal=>deal.id==='d'));
  await page.getByRole('button',{name:'Восстановить',exact:true}).click();await restored;await page.getByText('В корзине нет документов.',{exact:true}).waitFor();
  assert.deepEqual(docs.deals[0],beforeDelete);assert.deepEqual(docs.paymentOrders,paymentsBefore);assert.equal(docs.documentTrash.length,0);
  for(const [kind,id] of [['deal','d'],['payment',firstId],['payment',secondId]])assert.equal(docs.documentHistory.filter(event=>event.kind===kind&&event.entityId===id&&event.action==='restored').length,1);
  await page.keyboard.press('Escape');await page.locator('.document-tools-dialog').waitFor({state:'detached'});await page.locator('[data-document-tool=history]').click();
  assert.ok(await page.locator('.document-history-entry').count()>=10);assert.ok((await page.locator('.document-history-list').innerText()).includes('Восстановлено'));assert.ok((await page.locator('.document-history-list').innerText()).includes('Администратор Тест'));
  await page.keyboard.press('Escape');await page.reload();await page.locator('[data-deal=d]').waitFor();assert.deepEqual(docs.paymentOrders,paymentsBefore);
  assert.equal(docs.deals[0].paid,false);

  // A deletion that initially failed may later be acknowledged after the user
  // resumes typing. The acknowledgement must not split live records and trash,
  // or automatically upload a resurrection of the deleted contract.
  await page.locator('[data-deal=d]').click();await page.locator('[data-step="2"]').click();
  const conflictPayments=structuredClone(docs.paymentOrders),deleteStart=requests.length;fault='503';
  const failedDelete=page.waitForResponse(response=>response.url().endsWith('/api/docs')&&response.status()===503);await page.locator('[data-del]').click();await failedDelete;
  await page.waitForFunction(()=>!document.querySelector('.main-scroll').inert);
  await field('subject').fill('Новая правка после неудачного удаления');
  await page.waitForFunction(()=>document.querySelector('[data-document-sync] strong')?.textContent==='Есть конфликт изменений');
  assert.equal(await field('subject').inputValue(),'Новая правка после неудачного удаления');
  assert.equal(docs.deals.length,0);assert.equal(docs.paymentOrders.length,0);assert.equal(docs.documentTrash.length,1,'server deletion was committed once');
  const readDraft=async()=>new Promise(resolve=>{const open=indexedDB.open('living-project-hq',1);open.onsuccess=()=>{const db=open.result,request=db.transaction('workspace','readonly').objectStore('workspace').get('docs-draft:reliability@example.test');request.onsuccess=()=>{db.close();resolve(request.result);};request.onerror=()=>{db.close();resolve(null);};};open.onerror=()=>resolve(null);});
  await page.waitForFunction(async source=>{const read=(0,eval)('('+source+')'),draft=await read();window.observedDocumentDraft=draft;return draft?.data?.deals?.[0]?.subject==='Новая правка после неудачного удаления';},readDraft.toString());
  const draft=await page.evaluate(()=>window.observedDocumentDraft);
  assert.equal(draft.data.deals.length,1);assert.deepEqual(draft.data.paymentOrders,conflictPayments);assert.equal((draft.data.documentTrash||[]).length,0,'local draft is intact, never half-applied alongside trash');
  await field('subject').fill('Еще более новая локальная правка при конфликте');
  await page.waitForTimeout(2300); // Includes both the typing debounce and previous scheduled retry.
  assert.equal(await field('subject').inputValue(),'Еще более новая локальная правка при конфликте');
  assert.equal(requests.length-deleteStart,2,'only initial failed deletion and its exact retry reached the server; no resurrection write');
  assert.equal(requests[deleteStart].id,requests[deleteStart+1].id);assert.equal(requests[deleteStart].encoded,requests[deleteStart+1].encoded);
  assert.deepEqual(errors,[]);
  console.log('PASS document reliability browser: explicit independent PP, frozen snapshots and real XLS/ZIP,503 retry,lost-response idempotency with newer typing,exact history,whole-deal trash/restoration and committed-delete typing conflict.');
}finally{await context.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
