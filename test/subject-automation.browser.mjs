// Isolated synthetic API; actual app, active DOCX templates and downloaded XLS.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
import * as G from '../docs/docgen.js';
import {customer,company} from './payment-fixtures.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=resolve(import.meta.dirname,'../docs');
const server=createServer(async(req,res)=>{
  try{
    let name=new URL(req.url,'http://localhost').pathname;if(name==='/')name='/index.html';
    const path=resolve(root,'.'+decodeURIComponent(name));if(!path.startsWith(root+'/'))throw Error();
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'})[extname(path)]||'application/octet-stream');res.end(await readFile(path));
  }catch{res.statusCode=404;res.end('Not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const files=G.unzipStored(Uint8Array.from(await readFile(resolve(root,'templates/supply-org.docx'))).buffer);
files['word/document.xml']=new TextEncoder().encode(new TextDecoder().decode(files['word/document.xml']).replace('{{subjectClause}}','Контрольный шаблон. {{subjectClause}}'));
const custom=Buffer.from(await G.zip(files).arrayBuffer()).toString('base64');
const plain=s=>s.replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
const norm=s=>s.replace(/\s+/gu,' ').trim();

try{
  for(const width of [1440,390]){
    const context=await browser.newContext({viewport:{width,height:960},timezoneId:'Europe/Moscow'}),page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
    const me={name:'Администратор Тест',email:'qa@example.test',role:'admin',active:true};
    const item={id:'item-1',name:'Футболка белая',description:'Хлопок, модель QX-7',unit:'штука',qty:5,price:1000,estimateId:'estimate',estimateItemId:'source-1'};
    const baseDeal={folderId:'f',customerId:'c',executorId:'e',type:'supply',number:'1/ТЕСТ',date:'2026-09-20',deadline:'2026-12-15',period:'с 20 сентября по 15 декабря 2026 года',city:'Казань',paid:false,items:[item]};
    let revision=0,paymentChecks=0,rejectPaymentRemoval=false,autoPaymentId='';
    let docs={version:1,parties:[{...customer,own:true,ogrn:'1027700132195',address:'г. Казань',signer:'Петрова Анна Ильинична',signerPosition:'председатель'},{...company,ogrn:'1027700132195',address:'г. Казань',signer:'Иванов Петр Сергеевич',signerPosition:'директор'}],
      folders:[{id:'f',organization:'ЦКД',name:'Тестовый проект',code:'ТЕСТ',profiles:{2026:{startDate:'2026-09-20',endDate:'2026-12-15',customerId:'c',contractName:'проекта «Тестовый проект» в 2026 году',purchaseContext:'для проекта «Тестовый проект» в 2026 году'},2025:{startDate:'2025-01-15',endDate:'2025-11-30',purchaseContext:'для проекта «Тестовый проект» в 2025 году'}}},{id:'csv',organization:'ЦКД',name:'=Тест CSV',code:'CSV'}],
      deals:[{...structuredClone(baseDeal),id:'auto',estimateId:'estimate',subject:'',subjectMode:'auto',subjectVersion:1,projectDefaults:{subject:'',date:'2026-09-20'},projectBinding:{folderId:'f',year:'2026'}},
        {...structuredClone(baseDeal),id:'legacy',folderId:'csv',subject:'Согласованная формулировка старого договора',paymentNumber:'29',paymentDate:'2026-10-29'},
        {...structuredClone(baseDeal),id:'duplicate',subject:'Другой договор с тем же номером в том же проекте',subjectMode:'manual'},
        ...Array.from({length:18},(_,i)=>({...structuredClone(baseDeal),id:'archive-'+i,folderId:'csv',subject:'Архивная строка для сравнения',subjectMode:'manual',paymentNumber:String(100+i),paymentDate:'2026-10-01'}))],
      estimates:[{id:'estimate',folderId:'f',year:'2026',format:'competition',items:[{...item,id:'source-1',section:0,name:'Футболка белая',qty:12}]}],
      templates:{'supply-org':{data:custom}},subjectDictionary:[]};
    const oldSubject=docs.deals[1].subject;
    const workspace={organizations:[{id:'o',name:'Тест'}],projects:[],stages:[],tasks:[],events:[],relations:[],milestones:[],archive:[],meta:{demo:false}};
    await page.route('**/api/**',async route=>{
      const request=route.request(),path=new URL(request.url()).pathname;let body;try{body=request.postDataJSON();}catch{}let out;
      if(path==='/api/me')out={team:true,me,setup:false};
      else if(path==='/api/workspace')out={data:workspace,revision:1,me,team:[me]};
      else if(path==='/api/docs'){
        if(body){assert.equal(body.revision,revision,'serial compare-and-swap revision');if(rejectPaymentRemoval&&docs.paymentOrders?.some(p=>p.dealId==='auto')&&!body.data.paymentOrders?.some(p=>p.dealId==='auto')){rejectPaymentRemoval=false;await route.fulfill({status:422,json:{error:'Контрольный отказ сохранения'}});return;}docs=structuredClone(body.data);out={revision:++revision};}
        else out={data:docs,revision};
      }else if(path==='/api/docs/payment-check'){assert.equal(body.revision,revision);paymentChecks++;out={ok:true};}
      else if(path==='/api/google-drive/status')out={connected:false,configured:false,bindings:[]};
      else if(['/api/notifications','/api/problems'].includes(path))out=[];
      else throw Error('Unexpected API '+path);
      await route.fulfill({json:out});
    });
    const getDeal=id=>docs.deals.find(d=>d.id===id);
    const getPayment=id=>(docs.paymentOrders||[]).find(p=>p.dealId===id);
    const saved=async(action,predicate=()=>true)=>{
      const response=page.waitForResponse(r=>r.url().endsWith('/api/docs')&&r.request().method()==='POST'&&predicate(r.request().postDataJSON().data));
      await action();await response;
    };
    const field=key=>page.locator(`[data-f="${key}"]`);
    await page.goto(base);await page.locator('[data-view="docs"]').click();await page.locator('[data-folder="f"]').click();await page.locator('[data-deal="auto"]').click();await page.locator('[data-step="2"]').click();
    await page.waitForFunction(()=>document.querySelector('[data-f=subject]').value.includes('футболки белые'));
    assert.match(await field('subject').inputValue(),/для проекта «Тестовый проект» в 2026 году/);
    assert.equal(getDeal('legacy').subject,oldSubject,'merely opening auto deal must preserve the older subject');
    await page.waitForFunction(()=>document.querySelector('[data-preview-kind=contract]')?.textContent.includes('Контрольный шаблон.'));
    assert.match(await page.locator('[data-subject-payment-preview]').textContent(),/за поставку футболок белых/);
    assert.equal(await page.locator('[data-it=name]').inputValue(),'Футболка белая');

    // An explicitly saved per-item correction is reused, and survives estimate refresh.
    await saved(()=>page.locator('[data-it=contractName]').fill('белые футболки согласованной модели'),x=>x.deals.find(d=>d.id==='auto').items[0].contractName==='белые футболки согласованной модели');
    await saved(()=>page.locator('[data-remember-subject]').click(),x=>x.subjectDictionary.length===1);
    await saved(()=>page.locator('[data-refresh-estimate]').click(),x=>x.deals.find(d=>d.id==='auto').items[0].qty===12);
    assert.equal(getDeal('auto').items[0].contractName,'белые футболки согласованной модели');
    assert.equal(getDeal('auto').items[0].description,item.description);

    // A handwritten subject remains authoritative through item changes and reload.
    const manual='Согласованная ручная формулировка «Тест»';
    await saved(()=>field('subject').fill(manual),x=>x.deals.find(d=>d.id==='auto').subject===manual);
    await saved(()=>page.locator('[data-it=qty]').fill('14'),x=>x.deals.find(d=>d.id==='auto').items[0].qty===14);
    assert.equal(await field('subject').inputValue(),manual);
    assert.equal(getDeal('auto').subjectMode,'manual');
    await page.reload();await field('subject').waitFor();assert.equal(await field('subject').inputValue(),manual);
    await saved(()=>page.locator('[data-use-subject]').click(),x=>x.deals.find(d=>d.id==='auto').subjectMode==='auto');
    assert.match(await field('subject').inputValue(),/белые футболки согласованной модели/);
    await saved(()=>page.locator('[data-freeze-subject]').click(),x=>x.deals.find(d=>d.id==='auto').subjectMode==='manual');

    // Preview contains the actual custom DOCX paragraph, not a second approximation.
    await page.waitForFunction(()=>document.querySelector('[data-preview-kind=contract] [data-preview-excerpt]')?.textContent.includes('белые футболки согласованной модели'));
    const preview=await page.locator('[data-preview-kind=contract] [data-preview-excerpt]').allTextContents();
    await page.locator('[data-step="3"]').click();
    const pending=page.waitForEvent('download');await page.locator('[data-make="contract"]').click();const download=await pending;
    assert.equal(await download.failure(),null,'a duplicate contract number does not block DOCX');
    assert.match(download.suggestedFilename(),/Договор № 1∕ТЕСТ .* \(ТЕСТ\)\.docx$/,'local download keeps a readable slash, never an underscore');
    assert.ok(!download.suggestedFilename().includes('_'));
    const xml=new TextDecoder().decode(G.unzipStored(Uint8Array.from(await readFile(await download.path())).buffer)['word/document.xml']);
    const actual=[...xml.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)].map(m=>plain(m[0]));
    assert.ok(preview.length>0);for(const paragraph of preview)assert.ok(actual.some(text=>norm(text)===norm(paragraph)),'preview and downloaded DOCX paragraph agree');
    assert.ok(plain(xml).includes(item.name));assert.ok(plain(xml).includes(item.description));

    // Opening Documents never creates a PP; creation is explicit and independent.
    assert.equal(getPayment('auto'),undefined);
    await page.locator('[data-payment-panel]').evaluate(el=>el.open=true);
    await saved(()=>page.locator('[data-create-payment]').click(),x=>x.paymentOrders.some(p=>p.dealId==='auto'));
    await field('paymentNumber').waitFor();autoPaymentId=getPayment('auto').id;
    // The full registry edits the same PP record without touching contract number/date.
    await saved(()=>field('paymentPurpose').fill('Оплата по согласованному назначению'),x=>x.paymentOrders.find(p=>p.dealId==='auto').paymentPurpose==='Оплата по согласованному назначению');
    await saved(()=>field('paymentNumber').fill('29'),x=>x.paymentOrders.find(p=>p.dealId==='auto').paymentNumber==='29');
    await saved(()=>field('paymentDate').fill('2026-10-29'),x=>x.paymentOrders.find(p=>p.dealId==='auto').paymentDate==='2026-10-29');
    await page.locator('[data-back]').click();await page.locator('[data-tab="payments"]').click();
    assert.ok((await page.locator('[data-pp-rows]').textContent()).includes('Тестовый проект'));
    const fullDelete=page.locator(`[data-pp-delete="${autoPaymentId}"]`);
    assert.equal((await fullDelete.textContent()).trim(),'×','compact deletion icon');
    assert.match(await fullDelete.getAttribute('aria-label'),/Удалить ПП/);
    const fullDeleteBox=await fullDelete.boundingBox();assert.ok(fullDeleteBox.width<=44&&fullDeleteBox.height<=44,'compact but touchable deletion control');
    const payerLabel=page.locator('[data-pp-rows] .pp-party-label').filter({hasText:'Плательщик'}).first();
    assert.equal(await payerLabel.getAttribute('title'),customer.name,'full payer name remains available');
    assert.ok((await payerLabel.textContent()).length<customer.name.length,'payer is abbreviated in the table');
    await page.locator('[data-pp-search]').fill(customer.name);
    assert.equal(await page.locator(`[data-pp-number="${autoPaymentId}"]`).count(),1,'full legal name remains searchable');
    await page.locator('[data-pp-search]').fill('');
    await saved(async()=>{await page.locator(`[data-pp-number="${autoPaymentId}"]`).fill('30');await page.locator(`[data-pp-number="${autoPaymentId}"]`).press('Tab');},x=>x.paymentOrders.find(p=>p.dealId==='auto').paymentNumber==='30');
    await saved(async()=>{await page.locator(`[data-pp-date="${autoPaymentId}"]`).fill('2026-11-02');await page.locator(`[data-pp-date="${autoPaymentId}"]`).press('Tab');},x=>x.paymentOrders.find(p=>p.dealId==='auto').paymentDate==='2026-11-02');
    assert.equal(getDeal('auto').number,baseDeal.number);assert.equal(getDeal('auto').date,'2026-09-20');
    const csvPending=page.waitForEvent('download');await page.locator('[data-export-pp]').click();const csv=await csvPending;
    const csvText=await readFile(await csv.path(),'utf8');assert.ok(csvText.includes('"\'=Тест CSV"'));assert.ok(!csvText.includes('function folderList'));
    await page.locator(`[data-pp-open="${autoPaymentId}"]`).click();
    assert.equal(await field('paymentNumber').inputValue(),'30');assert.equal(await field('paymentDate').inputValue(),'2026-11-02');
    await page.locator('[data-payment-panel]').evaluate(el=>el.open=true);
    await page.locator('[data-toggle-payment-register]').click();
    assert.equal(await page.locator('[data-document-preview-panel]').isVisible(),false,'subject preview stays on step 2 and cannot push the payment editor down');
    const inlineRegister=page.locator('[data-payment-register]'),currentRow=page.locator(`[data-reg-row="${autoPaymentId}"]`);
    assert.ok(await inlineRegister.isVisible());assert.equal(await currentRow.getAttribute('aria-current'),'true');
    assert.equal((await currentRow.locator('[data-reg-delete]').textContent()).trim(),'×');
    assert.match(await currentRow.locator('[data-reg-delete]').getAttribute('aria-label'),/Удалить ПП/);
    assert.equal(await currentRow.locator('.pp-party-label').first().getAttribute('title'),customer.name);
    assert.ok(await currentRow.locator('.pp-party-label').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=14),'readable counterparty label');
    assert.ok(await inlineRegister.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'registry has no horizontal overflow');
    const registryRows=page.locator('[data-reg-rows]');
    assert.ok(await registryRows.evaluate(el=>el.scrollHeight>el.clientHeight&&['auto','scroll'].includes(getComputedStyle(el).overflowY)),'long registry scrolls independently of the PP editor');
    const captureRegistry=async size=>{
      if(process.env.SUBJECT_OUTPUT){await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-payment-panel]')).opacity==='1');await mkdir(process.env.SUBJECT_OUTPUT,{recursive:true});await page.screenshot({path:resolve(process.env.SUBJECT_OUTPUT,'payment-registry-'+size+'.png'),fullPage:true});}
    };
    const assertBesideEditor=async()=>{
      const editor=await page.locator('[data-payment-editor]').boundingBox(),registry=await inlineRegister.boundingBox();
      assert.ok(registry.x>=editor.x+editor.width-2,'registry opens beside the PP editor');
      assert.ok(registry.y<editor.y+editor.height&&registry.y+registry.height>editor.y,'editor and registry can be compared without scrolling to another section');
      const editorNumber=await field('paymentNumber').boundingBox(),registerNumber=await page.locator(`[data-reg-number="${autoPaymentId}"]`).boundingBox();
      for(const fieldBox of [editorNumber,registerNumber])assert.ok(fieldBox.y>=0&&fieldBox.y+fieldBox.height<=960,'both PP numbers remain in the viewport: '+JSON.stringify({editorNumber,registerNumber}));
    };
    if(width>1000){
      await captureRegistry(width);await assertBesideEditor();
      await page.setViewportSize({width:1280,height:960});await field('paymentNumber').scrollIntoViewIfNeeded();await assertBesideEditor();await captureRegistry(1280);
      await page.setViewportSize({width,height:960});
    }else await captureRegistry(width);
    await saved(async()=>{await page.locator(`[data-reg-number="${autoPaymentId}"]`).fill('31');await page.locator(`[data-reg-number="${autoPaymentId}"]`).press('Tab');},x=>x.paymentOrders.find(p=>p.dealId==='auto').paymentNumber==='31');
    await saved(async()=>{await page.locator(`[data-reg-date="${autoPaymentId}"]`).fill('2026-11-03');await page.locator(`[data-reg-date="${autoPaymentId}"]`).press('Tab');},x=>x.paymentOrders.find(p=>p.dealId==='auto').paymentDate==='2026-11-03');
    assert.equal(await field('paymentNumber').inputValue(),'31');assert.equal(await field('paymentDate').inputValue(),'2026-11-03');
    assert.equal(getDeal('auto').number,baseDeal.number);assert.equal(getDeal('auto').date,'2026-09-20');
    assert.ok(await inlineRegister.isVisible(),'editing keeps the registry open');
    await page.locator('[data-payment-register-close]').click();
    await saved(()=>field('paymentNumber').fill('30'),x=>x.paymentOrders.find(p=>p.dealId==='auto').paymentNumber==='30');
    await saved(()=>field('paymentDate').fill('2026-11-02'),x=>x.paymentOrders.find(p=>p.dealId==='auto').paymentDate==='2026-11-02');
    await page.locator('[data-toggle-payment-register]').click();
    assert.equal(await page.locator(`[data-reg-number="${autoPaymentId}"]`).inputValue(),'30');assert.equal(await page.locator(`[data-reg-date="${autoPaymentId}"]`).inputValue(),'2026-11-02');
    await page.locator('[data-payment-register-close]').click();
    const xlsPending=page.waitForEvent('download');await page.locator('[data-make=payment]').click();const xls=await xlsPending;
    assert.equal(await xls.failure(),null);assert.ok(paymentChecks>0);assert.match(xls.suggestedFilename(),/2026.11.02.*30/);
    assert.ok((await readFile(await xls.path())).includes(Buffer.from('Оплата по согласованному назначению','utf16le')));
    assert.equal(getDeal('auto').paid,false);
    await page.locator('[data-step="2"]').click();assert.match(await page.locator('[data-subject-payment-preview]').textContent(),/Оплата по согласованному назначению/);

    // Deleting a PP commits its move to the recoverable trash, never the deal.
    await page.locator('[data-back]').click();await page.locator('[data-tab=payments]').click();
    const beforeDelete=structuredClone(getDeal('auto')),paymentBefore=structuredClone(getPayment('auto')),otherBefore=structuredClone(getDeal('legacy')),otherPaymentBefore=structuredClone(getPayment('legacy')),estimatesBefore=structuredClone(docs.estimates);
    page.removeAllListeners('dialog');page.once('dialog',dialog=>dialog.dismiss());
    await page.locator(`[data-pp-delete="${autoPaymentId}"]`).click();
    assert.equal(await page.locator(`[data-pp-delete="${autoPaymentId}"]`).count(),1);
    assert.deepEqual(getDeal('auto'),beforeDelete);assert.deepEqual(getPayment('auto'),paymentBefore);
    page.on('dialog',dialog=>dialog.accept());
    rejectPaymentRemoval=true;
    const rejected=page.waitForResponse(r=>r.url().endsWith('/api/docs')&&r.status()===422);
    await page.locator(`[data-pp-delete="${autoPaymentId}"]`).click();await rejected;
    await page.waitForFunction(()=>!document.querySelector('.main-scroll').inert);
    assert.equal(await page.locator(`[data-pp-delete="${autoPaymentId}"]`).count(),1);
    assert.deepEqual(getDeal('auto'),beforeDelete);assert.deepEqual(getPayment('auto'),paymentBefore);
    await saved(()=>page.locator(`[data-pp-delete="${autoPaymentId}"]`).click(),x=>!x.paymentOrders.some(p=>p.dealId==='auto')&&x.documentTrash.some(entry=>entry.kind==='payment'&&entry.entityId===autoPaymentId));
    await page.locator(`[data-pp-delete="${autoPaymentId}"]`).waitFor({state:'detached'});
    assert.equal(getPayment('auto'),undefined);assert.deepEqual(docs.documentTrash.find(entry=>entry.entityId===autoPaymentId).record,paymentBefore,'deleted PP can be restored exactly');
    assert.deepEqual(getDeal('auto'),beforeDelete,'no contract or financial-status field changed');
    assert.deepEqual(getDeal('legacy'),otherBefore);assert.deepEqual(getPayment('legacy'),otherPaymentBefore);assert.deepEqual(docs.estimates,estimatesBefore);
    const csvAfterPending=page.waitForEvent('download');await page.locator('[data-export-pp]').click();const csvAfter=await csvAfterPending;
    assert.ok(!(await readFile(await csvAfter.path(),'utf8')).includes('Тестовый проект'));
    await page.reload();await page.locator('[data-pp-rows]').waitFor();assert.equal(await page.locator(`[data-pp-delete="${autoPaymentId}"]`).count(),0);
    await page.locator('[data-tab=deals]').click();await page.locator('[data-deal=auto]').click();await page.locator('[data-step="3"]').click();
    await page.locator('[data-payment-panel]').evaluate(panel=>panel.open=true);
    assert.equal(await field('paymentNumber').inputValue(),'');assert.equal(await field('paymentDate').inputValue(),'');assert.equal(getPayment('auto'),undefined);
    await saved(()=>page.locator('[data-create-payment]').click(),x=>x.paymentOrders.some(p=>p.dealId==='auto'));await field('paymentNumber').waitFor();autoPaymentId=getPayment('auto').id;
    await saved(()=>page.locator('[data-next-payment-number]').click(),x=>!!x.paymentOrders.find(p=>p.dealId==='auto').paymentNumber);
    assert.ok(getPayment('auto').paymentDate);
    await page.locator('[data-toggle-payment-register]').click();
    await saved(()=>page.locator(`[data-reg-delete="${autoPaymentId}"]`).click(),x=>!x.paymentOrders.some(p=>p.dealId==='auto'));
    await page.waitForFunction(()=>document.querySelector('[data-f=paymentDate]').value==='');
    assert.equal(await page.locator(`[data-reg-delete="${autoPaymentId}"]`).count(),0);
    assert.ok(await page.locator('[data-payment-register]').isVisible(),'deletion keeps the comparison registry open');
    await page.locator('[data-payment-register-close]').click();
    assert.equal(getDeal('auto').number,baseDeal.number);
    // Reuse a remembered form in a new deal. Unknown rows are kept and flagged.
    await page.locator('[data-back]').click();await page.locator('[data-tab=deals]').click();await page.locator('[data-new-deal]').click();
    await field('executorId').selectOption('e');await page.locator('[data-step="2"]').click();await page.locator('[data-type=supply]').click();
    await saved(()=>page.locator('[data-it=name]').fill('Футболка белая'),x=>x.deals[0].items[0].name==='Футболка белая');
    assert.match(await field('subject').inputValue(),/белые футболки согласованной модели/);
    assert.match(await page.locator('[data-contract-source]').textContent(),/сохраненная формулировка/);
    assert.equal(await page.locator('[data-it=contractName]').inputValue(),'','dictionary is a suggestion, not a hidden per-item override');
    await page.locator('[data-add-item]').click();await saved(()=>page.locator('[data-it=name]').nth(1).fill('Комплекс QX-7'),x=>x.deals[0].items[1]?.name==='Комплекс QX-7');
    assert.ok((await field('subject').inputValue()).includes('Комплекс QX-7'),'unrecognized rows must never disappear');
    assert.ok((await page.locator('[data-subject-warnings]').textContent()).length>0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'layout fits mobile viewport');
    if(process.env.SUBJECT_OUTPUT){await mkdir(process.env.SUBJECT_OUTPUT,{recursive:true});await page.screenshot({path:resolve(process.env.SUBJECT_OUTPUT,'subject-'+width+'.png'),fullPage:true});}
    assert.deepEqual(errors,[]);await context.close();
  }
  console.log('PASS subject automation: desktop/mobile, manual and automatic modes, dictionary reuse, estimate refresh, actual custom DOCX preview/download, original specification, unknown rows, PP register, CSV and XLS, duplicate contract numbers');
}finally{await browser.close();await new Promise(r=>server.close(r));}
