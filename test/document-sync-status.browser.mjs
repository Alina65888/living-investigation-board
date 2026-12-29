// Actual document UI with synthetic documents and a disposable API. No real Drive requests.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
import {customer,company} from './payment-fixtures.mjs';
import {synchronizeProjectDocuments} from '../docs/project-cards.js';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=resolve(import.meta.dirname,'../docs');
const server=createServer(async(req,res)=>{
  try{
    let name=new URL(req.url,'http://localhost').pathname;
    if(name==='/')name='/index.html';
    const file=resolve(root,'.'+decodeURIComponent(name));
    if(!file.startsWith(root+'/'))throw Error('Invalid path');
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2'})[extname(file)]||'application/octet-stream');
    res.end(await readFile(file));
  }catch{res.statusCode=404;res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const screenshots=process.env.JOURNEY_SCREENSHOTS;
if(screenshots)await mkdir(screenshots,{recursive:true});

const rawReason='Синхронизация приостановлена. Обновление остановлено. Договор изменили на Google Диске. Сверьте обе версии.';
const projectA='Фестиваль культур и творческих инициатив Республики Татарстан';
const projectB='Передвижная выставка национальных культур';
const executorA='Альфа — техническое обеспечение событий и культурных проектов';
const executorB='Бета';
const me={name:'Администратор Тест',email:'document-sync@example.test',role:'admin',active:true};
const workspace={organizations:[{id:'o',name:'Тест'}],projects:[
  {id:'board-a',orgId:'o',name:'Задачи фестиваля',status:'active'},
  {id:'board-b',orgId:'o',name:'Задачи выставки',status:'active'},
  {id:'board-c',orgId:'o',name:'Задачи ЦКД',status:'active'}
],stages:[],tasks:[],events:[],relations:[],milestones:[],archive:[],meta:{demo:false}};

function fixture(){
  const party=(id,shortName)=>({...company,id,name:'Общество с ограниченной ответственностью «'+shortName+'»',shortName:'ООО «'+shortName+'»',ogrn:'1027700132195',address:'г. Казань',signer:'Иванов Петр Сергеевич',signerPosition:'директор'});
  const deal=(id,folderId,projectId,executorId,number,date)=>({id,folderId,projectId,customerId:'c',executorId,number,date,type:'services',city:'Казань',subject:'техническое обеспечение мероприятия',subjectMode:'manual',projectOverrides:{subject:true},period:'с 1 сентября по 31 декабря '+date.slice(0,4)+' года',deadline:date.slice(0,4)+'-12-31',items:[{id:'item-'+id,name:'Техническое обеспечение',unit:'услуга',qty:1,price:1000}],paid:false});
  const docs={version:1,paymentSchemaVersion:2,paymentOrders:[],subjectDictionary:[],estimates:[],folders:[
    {id:'f-a',organization:'МАНТ',name:projectA,code:'ФК',workspaceProjectId:'board-a'},
    {id:'f-b',organization:'МАНТ',name:projectB,code:'ПВ',workspaceProjectId:'board-b'},
    {id:'f-c',organization:'ЦКД',name:'Проект ЦКД без привязки',code:'ЦКД',workspaceProjectId:'board-c'}
  ],parties:[{...customer,own:true,ogrn:'1027700132195',address:'г. Казань',signer:'Петрова Анна Ильинична',signerPosition:'председатель'},party('e-a',executorA),party('e-b',executorB),party('e-ready','Гамма')],deals:[
    // Equal contract numbers and backend messages must not merge distinct contracts.
    deal('blocked-a','f-a','board-a','e-a','07-26/ТЕСТ','2026-09-20'),
    deal('blocked-b','f-b','board-b','e-b','07-26/ТЕСТ','2026-10-25'),
    deal('ready-a26','f-a','board-a','e-ready','08-26/ФК','2026-11-01'),
    deal('ready-a25','f-a','board-a','e-ready','01-25/ФК','2025-11-01'),
    deal('unlinked-c','f-c','board-c','e-ready','01-26/ЦКД','2026-11-01')
  ]};
  // Match a previously saved database, so opening the fixture needs no migration write.
  synchronizeProjectDocuments(docs);
  const links=docs.deals.filter(deal=>deal.id!=='unlinked-c').map(deal=>({deal:deal.id,party:deal.executorId,file:'QA_FILE_'+deal.id.replaceAll('-','_'),canReview:deal.id.startsWith('blocked'),state:deal.id.startsWith('blocked')?'blocked':'ready',message:deal.id.startsWith('blocked')?rawReason:'Изменения сохранены в Google Документе.'}));
  return {docs,links};
}
function deferred(){let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};}

async function setup(width){
  let {docs,links}=fixture(),revision=3,holdSave=null,completePending=false;
  const initialDocs=structuredClone(docs),calls=[],writes=[],errors=[],apiErrors=[],openedFiles=[];
  const context=await browser.newContext({viewport:{width,height:1000},timezoneId:'Europe/Moscow',reducedMotion:'reduce'});
  // Clicking a Drive link opens this disposable page, never the external service.
  await context.route('https://docs.google.com/**',async route=>{openedFiles.push(route.request().url());await route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic linked document</title><p>QA document</p>'});});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/**',async route=>{
    const request=route.request(),path=new URL(request.url()).pathname,method=request.method();
    let body;try{body=request.postDataJSON();}catch{}
    calls.push({path,method});
    try{
      let out;
      if(path==='/api/me'){assert.equal(method,'GET');out={team:true,me,setup:false};}
      else if(path==='/api/workspace'){assert.equal(method,'GET');out={data:workspace,revision:1,me,team:[me]};}
      else if(path==='/api/docs'){
        if(method==='GET')out={data:docs,revision,contractLinks:links,driveBindings:[]};
        else{
          assert.equal(method,'POST');assert.equal(body.revision,revision,'site save uses the current revision');
          assert.match(body.mutationId,/^[a-zA-Z0-9_-]{8,128}$/);
          writes.push(structuredClone(body));
          if(holdSave){const hold=holdSave;holdSave=null;hold.arrived.resolve(body);await hold.release.promise;}
          docs=structuredClone(body.data);revision++;
          links=links.map(link=>link.deal==='ready-a26'?{...link,state:'pending',message:'Изменения на сайте сохранены. Отправка будет повторена.'}:link);
          out={revision,contractLinks:links,driveBindings:[]};
        }
      }else if(path==='/api/google-drive/status'){
        assert.equal(method,'GET','reading document status must never mutate Drive');
        out={connected:true,configured:true,bindings:[],generatedFiles:[{kind:'estimate',documentId:'e-b',deal:'',project:'f-b',year:'2026',file:'QA_ESTIMATE_FOLDER_B',name:'Смета выставки.xlsx',savedAt:'2026-12-09T05:30:00.000Z'}]};
      }else if(path==='/api/google-drive/contract-review'||path==='/api/google-drive/contract-confirm'){
        assert.equal(method,'POST');assert.equal(body.revision,revision);
        assert.equal(body.file,'QA_FILE_blocked_a');assert.equal(body.deal,'blocked-a');
        assert.equal(body.project,'f-a');assert.equal(body.year,'2026');
        assert(body.paragraphs.length>10);assert.ok(Array.isArray(body.rows));
        if(path.endsWith('review'))out={snapshot:'pending-review',sameText:false,siteText:'Текст сайта',driveText:'Текст Диска <b>дополнение</b>'};
        else{
          assert.equal(body.snapshot,'pending-review');assert.equal(body.keepDifferences,true);
          links=links.map(link=>link.deal==='blocked-a'?{...link,canReview:false,state:'ready',message:'',reviewedWithDifferences:true}:link);
          out={contractLinks:links};
        }
      }else if(path==='/api/google-drive/contract-status'){
        assert.equal(method,'GET','background contract polling is read-only');
        if(completePending)links=links.map(link=>link.deal==='ready-a26'?{...link,state:'ready',message:'Изменения сохранены в Google Документе.'}:link);
        out={contractLinks:links};
      }else if(['/api/notifications','/api/problems'].includes(path)){assert.equal(method,'GET');out=[];}
      else throw Error('Unexpected API '+method+' '+path);
      await route.fulfill({json:out});
    }catch(error){apiErrors.push(error.message);await route.fulfill({status:500,json:{error:error.message}});}
  });
  return {page,context,calls,writes,errors,apiErrors,openedFiles,initialDocs,
    docs:()=>docs,links:()=>links,
    holdNextSave(){const hold={arrived:deferred(),release:deferred()};holdSave=hold;return hold;},
    completePending(){completePending=true;}
  };
}

async function states(page,site,drive){
  await page.waitForFunction(({site,drive})=>document.querySelector('[data-sync-site]')?.dataset.state===site&&document.querySelector('[data-sync-drive]')?.dataset.state===drive,{site,drive});
  assert.equal(await page.locator('[data-sync-site] .document-sync-dot').count(),1);
  assert.equal(await page.locator('[data-sync-drive] .document-sync-dot').count(),1);
}
async function assertSavedWithReview(page,count,single=false){
  await states(page,'saved','review');
  assert.equal((await page.locator('[data-sync-site]').innerText()).trim(),'Сохранено на сайте');
  assert.match(await page.locator('[data-sync-drive]').innerText(),single?/нужно сверить этот договор/i:new RegExp('нужно сверить '+count+' договор','i'));
  const colors=await page.evaluate(()=>['site','drive'].map(key=>getComputedStyle(document.querySelector('[data-sync-'+key+'] .document-sync-dot')).backgroundColor));
  const rgb=color=>color.match(/\d+/g).slice(0,3).map(Number),siteColor=rgb(colors[0]);
  assert(siteColor[1]>siteColor[0]&&siteColor[1]>siteColor[2],'successful site saving remains green when another contract needs review');
  assert.notEqual(colors[0],colors[1],'Drive review has its own warning indicator');
}
async function expand(page){
  const button=page.locator('[data-sync-review]');
  await button.waitFor();
  assert.equal(await button.getAttribute('aria-expanded'),'false');
  await button.focus();await page.keyboard.press('Enter');
  assert.equal(await button.getAttribute('aria-expanded'),'true');
  await page.locator('[data-sync-issues]').waitFor();
  const controls=await button.getAttribute('aria-controls');
  assert.ok(controls,'review disclosure identifies its controlled issue list');
  assert.equal(await page.locator('[data-sync-issues]').getAttribute('id'),controls);
}
async function issueIds(page){return page.locator('[data-sync-issue]').evaluateAll(rows=>rows.map(row=>row.dataset.syncIssue).sort());}
async function fits(page,width,label){
  await page.evaluate(()=>document.fonts.ready);
  const dimensions=await page.locator('[data-document-sync]').evaluate(element=>{const r=element.getBoundingClientRect();return {left:r.left,right:r.right,scroll:element.scrollWidth,client:element.clientWidth};});
  assert(dimensions.left>=-1&&dimensions.right<=width+1,label+' stays within the viewport');
  assert(dimensions.scroll<=dimensions.client+1,label+' wraps without horizontal status scrolling');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,label+' does not widen the page');
}

try{
  {
    const app=await setup(390),{page}=app;
    try{
      await page.goto(base+'/#view=docs');
      await assertSavedWithReview(page,2);await expand(page);
      const review=page.locator('[data-sync-confirm="blocked-a"]');
      await review.click();
      await page.locator('[data-cancel-review]').click();
      assert.equal(app.links().filter(link=>link.state==='blocked').length,2);
      await review.click();
      const accept=page.locator('[data-confirm-review]');
      await accept.waitFor();assert.equal(await accept.isDisabled(),true);
      assert.equal(await page.locator('.document-review-pair b').count(),0);
      await page.locator('[data-keep-differences]').check();
      await accept.click();
      await page.locator('.document-tools-dialog').waitFor({state:'detached'});
      await assertSavedWithReview(page,1);
      assert.deepEqual(await issueIds(page),['blocked-b']);
      assert.equal(app.writes.length,0);
      assert.deepEqual(app.docs(),app.initialDocs);
      assert.deepEqual(app.calls.filter(c=>c.method==='POST').map(c=>c.path.split('/').at(-1)),['contract-review','contract-review','contract-confirm']);
      assert.deepEqual(app.apiErrors,[]);assert.deepEqual(app.errors,[]);
      console.log('PASS mobile: read-only preview, cancel, manual differences, one confirmation');
    }finally{await app.context.close();}
  }
  for(const width of [1440,390,320]){
    const app=await setup(width),{page}=app;
    try{
      await page.goto(base+'/#view=docs');
      await assertSavedWithReview(page,2);
      assert.equal(await page.getByRole('button',{name:'Показать договоры',exact:true}).isVisible(),true);
      assert.equal(await page.locator('[data-sync-issues]').isVisible(),false);
      assert.doesNotMatch(await page.locator('[data-document-sync]').innerText(),/Синхронизация приостановлена|Обновление остановлено|Договор изменили на Google Диске/,'the overview does not repeat raw per-contract backend errors');
      await fits(page,width,'Compact global status');
      if(screenshots)await page.screenshot({path:resolve(screenshots,'document-sync-collapsed-'+width+'.png'),animations:'disabled'});
      assert.equal(app.writes.length,0,'opening the status does not save documents');

      await expand(page);
      assert.deepEqual(await issueIds(page),['blocked-a','blocked-b'],'identical numbers and messages still identify two separate contracts');
      assert.match(await page.locator('[data-sync-scope-note]').innerText(),/Другие договоры обрабатываются независимо/);
      for(const [id,date,executor,project] of [['blocked-a','20.09.2026',executorA,projectA],['blocked-b','25.10.2026',executorB,projectB]]){
        const row=page.locator('[data-sync-issue="'+id+'"]'),text=await row.innerText();
        for(const value of ['07-26/ТЕСТ',date,executor,project,'2026'])assert.ok(text.includes(value),'issue '+id+' identifies '+value);
        assert.doesNotMatch(text,/Синхронизация приостановлена|Обновление остановлено|Договор изменили/,'an individual reason does not imply a global stop or assume someone edited the file');
        assert.ok(text.includes('Версия договора на Google Диске отличается от сохраненной'),'the version mismatch remains available as the specific cause');
        assert.equal(await row.locator('[data-sync-open="'+id+'"]').innerText(),'Открыть на сайте');
        const link=row.locator('a[data-sync-file]');
        assert.equal(await link.getAttribute('href'),'https://docs.google.com/document/d/QA_FILE_'+id.replaceAll('-','_')+'/edit');
        assert.equal(await link.getAttribute('target'),'_blank');assert.match(await link.getAttribute('rel'),/\bnoopener\b/);
      }
      await fits(page,width,'Expanded review list');
      if(screenshots)await page.screenshot({path:resolve(screenshots,'document-sync-review-'+width+'.png'),animations:'disabled'});

      const beforeReadOnlyActions=app.calls.filter(call=>call.method!=='GET').length;
      const popupPromise=page.waitForEvent('popup');
      await page.locator('[data-sync-issue="blocked-a"] [data-sync-file]').click();
      const popup=await popupPromise;await popup.waitForLoadState('domcontentloaded');
      assert.equal(popup.url(),'https://docs.google.com/document/d/QA_FILE_blocked_a/edit');await popup.close();
      assert.deepEqual(app.openedFiles,['https://docs.google.com/document/d/QA_FILE_blocked_a/edit']);
      await page.locator('[data-sync-review]').focus();await page.keyboard.press('Enter');
      assert.equal(await page.locator('[data-sync-review]').getAttribute('aria-expanded'),'false');
      assert.equal(await page.locator('[data-sync-issues]').isVisible(),false);
      await expand(page);
      assert.equal(app.calls.filter(call=>call.method!=='GET').length,beforeReadOnlyActions,'review disclosure and opening a file never trigger writes');

      await page.locator('[data-sync-open="blocked-b"]').click();
      await page.locator('[data-step="3"][aria-current="step"]').waitFor();
      assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('deal'),'blocked-b');
      await assertSavedWithReview(page,1,true);
      assert.equal(await page.getByRole('button',{name:'Сверить договор',exact:true}).isVisible(),true);
      assert.doesNotMatch(await page.locator('[data-document-sync]').innerText(),new RegExp(executorA),'the selected editor does not show another contract\'s issue');
      await expand(page);assert.deepEqual(await issueIds(page),['blocked-b']);
      await fits(page,width,'Selected contract status');

      await page.locator('[data-back]').click();
      await page.locator('[data-folder=""]').click();
      await page.locator('[data-folder="f-a"]').click();
      await assertSavedWithReview(page,1);await expand(page);assert.deepEqual(await issueIds(page),['blocked-a']);
      await page.locator('[data-year="2025"]').click();
      await states(page,'saved','saved');
      assert.equal(await page.locator('[data-sync-review]').isVisible(),false,'the healthy prior year does not inherit issues from 2026');
      assert.doesNotMatch(await page.locator('[data-document-sync]').innerText(),/нужно сверить|приостановлена/i);
      await page.locator('[data-year=""]').click();await assertSavedWithReview(page,1);
      await page.locator('[data-doc-org="ЦКД"]').click();await states(page,'saved','none');
      assert.equal(await page.locator('[data-sync-review]').isVisible(),false,'organization filtering excludes another organization\'s errors');
      await page.locator('[data-doc-org="МАНТ"]').click();await assertSavedWithReview(page,2);

      // The independent task-project selector also limits the document overview.
      await page.goto(base+'/?qa=workspace#view=docs&project=board-a');
      await assertSavedWithReview(page,1);await expand(page);assert.deepEqual(await issueIds(page),['blocked-a']);
      await page.goto(base+'/?qa=workspace-ckd#view=docs&project=board-c');
      await states(page,'saved','none');
      assert.doesNotMatch(await page.locator('[data-document-sync]').innerText(),/сохранено файлов/i,'an exported estimate from another task project does not appear in this project\'s status');
      assert.equal(app.writes.length,0,'all scope and navigation checks remain read-only');

      // Editing a healthy contract still saves normally while unrelated links are blocked.
      await page.goto(base+'/?qa=healthy#view=docs&folder=f-a&deal=ready-a26&step=2');
      await states(page,'saved','saved');
      assert.equal(await page.locator('[data-sync-review]').isVisible(),false);
      assert.doesNotMatch(await page.locator('[data-document-sync]').innerText(),/нужно сверить|приостановлена|Обновление остановлено|Договор изменили|Версия договора/);
      const hold=app.holdNextSave(),subject='техническое обеспечение после правки '+width;
      await page.locator('[data-f="subject"]').fill(subject);const request=await hold.arrived.promise;
      await states(page,'saving','saved');
      assert.ok(request.contractUpdates?.['ready-a26']?.paragraphs?.some(text=>text.includes(subject)),'the healthy contract still submits its updated content for Drive synchronization');
      hold.release.resolve();await states(page,'saved','syncing');
      assert.equal(await page.locator('[data-sync-review]').isVisible(),false,'a pending healthy contract does not inherit a blocked sibling');
      await fits(page,width,'Healthy contract pending status');
      app.completePending();
      await page.waitForResponse(response=>response.url().endsWith('/api/google-drive/contract-status')&&response.ok());
      await states(page,'saved','saved');
      assert.equal(await page.locator('[data-f="subject"]').inputValue(),subject);
      assert.equal(app.docs().deals.find(deal=>deal.id==='ready-a26').subject,subject);
      for(const id of ['blocked-a','blocked-b']){
        assert.deepEqual(app.docs().deals.find(deal=>deal.id===id),app.initialDocs.deals.find(deal=>deal.id===id),'healthy save does not alter the blocked contract '+id);
        assert.equal(app.links().find(link=>link.deal===id).state,'blocked');
      }
      await page.locator('[data-back]').click();await page.locator('[data-folder=""]').click();
      await assertSavedWithReview(page,2);
      assert.equal(app.writes.length,1,'status handling introduces no extra document mutations');
      assert.equal(app.calls.some(call=>call.path.startsWith('/api/google-drive/')&&call.method!=='GET'),false,'status checks never upload, replace, unlink or otherwise mutate Drive files');
      assert.deepEqual(app.apiErrors,[]);assert.deepEqual(app.errors,[]);
    }finally{await app.context.close();}
  }
  console.log('Document sync status browser: per-contract review, project/year/organization/workspace scopes, independent save/Drive states, exact links, read-only review and mobile layout passed at 1440/390/320 px.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
