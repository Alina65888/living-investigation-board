// UI regression tests with synthetic team API responses. No production data or accounts.
// npm install --no-save playwright && npx playwright install chromium
// node test/journeys.browser.mjs
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, mkdir} from 'node:fs/promises';
import {unzipStored} from '../docs/docgen.js';
import {resolve, extname} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=resolve(import.meta.dirname,'../docs');
const server=createServer(async(req,res)=>{try{const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname==='/'?'/index.html':new URL(req.url,'http://localhost').pathname));if(!path.startsWith(root+'/'))throw Error();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'})[extname(path)]||'application/octet-stream');res.end(await readFile(path));}catch{res.statusCode=404;res.end('Not found');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const shotDir=process.env.JOURNEY_SCREENSHOTS;
if(shotDir)await mkdir(shotDir,{recursive:true});
const team=[{name:'Руководитель Тест',email:'boss@example.test',role:'admin',active:true},{name:'Анна Тест',email:'anna@example.test',role:'member',active:true}];
const date='2026-10-29';
function fixture(){const task=(id,title,extra={})=>({id,title,projectId:'p1',stageId:'s1',status:'doing',dueDate:date,assignee:team[1].name,lead:team[1].name,assigneeEmail:team[1].email,assigneeEmails:[team[1].email],checklist:[],progress:30,priority:'medium',...extra});return {organizations:[{id:'o1',name:'Тестовое пространство'}],projects:[{id:'p1',orgId:'o1',name:'Форум',owner:team[0].name},{id:'p2',orgId:'o1',name:'Выставка'}],stages:[{id:'s1',projectId:'p1',name:'Подготовка',order:1}],tasks:[task('simple','Позвонить на площадку'),task('review','Подготовить договор',{requiresReview:true}),task('approval','Проверить программу',{status:'approval',requiresReview:true,result:{text:'Программа подготовлена',url:'https://example.test/result',fileIds:[]}}),task('inbox','Распределить поручение',{projectId:'',assignee:'',assigneeEmail:'',assigneeEmails:[]}),task('later','Дальняя задача',{dueDate:'2099-01-01'})],relations:[],events:[],milestones:[],meta:{demo:false}};}
async function setup(role='admin',width=1440,extraParties=[]){
  const context=await browser.newContext({viewport:{width,height:960},timezoneId:'Europe/Moscow'}),page=await context.newPage();
  let data=fixture(),revision=1,docs={parties:[{id:'own',own:true,kind:'org',name:'Тестовая организация',signer:'Тестов Иван Иванович',signerPosition:'Председатель'},{id:'exec',kind:'npd',fio:'Иванова Анна Ивановна'},...extraParties],deals:[],version:1},docRevision=0;
  const calls=[],errors=[],threads={},files={},problems=[{id:'help',task_id:'review',title:'Нужны реквизиты',detail:'Пришлите реквизиты исполнителя',author:team[1].email,status:'open',response:'Реквизиты будут утром',created_at:new Date().toISOString()}];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  const me=team[role==='admin'?0:1];
  await page.route('**/api/**',async route=>{
    const req=route.request(),u=new URL(req.url()),path=u.pathname,body=req.postDataJSON?.bind(req);let out;
    let b=null;try{b=body();}catch{}
    if(req.method()==='POST')calls.push({path,body:b});
    if(path==='/api/me')out={team:true,me,setup:false};
    else if(path==='/api/workspace'){
      if(b){data=structuredClone(b.data);revision++;}
      out={data,revision,me,team};
    }else if(path==='/api/docs'){
      if(role!=='admin'){await route.fulfill({status:403,json:{error:'Нет доступа'}});return;}
      if(b){assert.equal(b.revision,docRevision,'document saves must serialize revisions');docs=structuredClone(b.data);docRevision++;out={revision:docRevision};}else out={data:docs,revision:docRevision};
    }else if(path==='/api/task-actions'){
      const t=data.tasks.find(t=>t.id===b.id);
      if(b.action==='submit'){t.result={text:b.text,url:b.url,fileIds:b.fileIds,review:null};t.status=t.requiresReview||b.review?'approval':'done';}
      if(b.action==='accept'){t.status='done';t.result={...t.result,review:{decision:'accept',note:b.note}};}
      if(b.action==='return'){t.status='doing';t.result={...t.result,review:{decision:'return',note:b.note}};}
      if(b.action==='assign')for(const id of b.ids){const task=data.tasks.find(t=>t.id===id);Object.assign(task,b.patch);if('lead' in b.patch){task.contributors=(b.patch.contributors??task.contributors??[]).filter(n=>n!==b.patch.lead);task.assignee=[b.patch.lead,...task.contributors].filter(Boolean).join(', ');}}
      revision++;out={ok:true,revision};
    }else if(path==='/api/task-thread'){
      if(b){(threads[b.id]??=[]).push({body:b.text,author:me.email,created_at:new Date().toISOString()});out={ok:true};}else out=threads[u.searchParams.get('id')]||[];
    }else if(path==='/api/task-files'){out=files[u.searchParams.get('taskId')]||[];}
    else if(path==='/api/problems'){if(b){b.id?Object.assign(problems.find(p=>p.id===b.id),b):problems.push({...b,id:'question-'+problems.length,task_id:b.taskId,author:me.email,status:'open',created_at:new Date().toISOString()});out={ok:true};}else out=problems;}
    else if(path==='/api/google-drive/status'){assert.equal(req.method(),'GET','document status is read-only');out={connected:false,configured:false,bindings:[],generatedFiles:[]};}
    else if(path==='/api/notifications')out=[];
    else throw Error('Unexpected API path '+path);
    await route.fulfill({json:out});
  });
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00Z'));
  await page.goto(base+'/#view=home');await page.locator('.topbar').waitFor();
  return {page,context,calls,errors,data:()=>data,docs:()=>docs};
}
async function waitForSaved(page){await page.waitForFunction(()=>[...document.querySelectorAll('[data-doc-save]')].some(el=>el.textContent==='Сохранено'));}

try{
 const mobile=await setup('admin',390),p=mobile.page;
 const driveCalls=[],uploads=[],downloads=[];
 let bound=false,failUpload=false;
 p.on('download',file=>downloads.push(file.suggestedFilename()));
 await p.route('**/api/google-drive/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  driveCalls.push(path);
  if (path.endsWith('/status')) {
   assert.equal(req.method(),'GET','status reads must never become Drive writes');
   await route.fulfill({json:{connected:true,bindings:bound?[{project:'mant-mt',year:'2026'}]:[]}});
   return;
  }
  assert.equal(path,'/api/google-drive/upload');
  const file=req.postDataJSON();
  assert.equal(file.project,'mant-mt');
  assert.equal(file.year,'2026');
  assert.ok(Buffer.from(file.content,'base64').subarray(0,2).equals(Buffer.from('PK')));
  if (failUpload) {
   await route.fulfill({status:503,json:{error:'Диск временно недоступен'}});
   return;
  }
  uploads.push(file.name);
  await route.fulfill({json:{id:'fixture-file'}});
 });
 async function saveOnDrive(button){
  const n=downloads.length;
  const response=p.waitForResponse(r=>r.url().endsWith('/api/google-drive/upload'));
  await button.click();
  await response;
  await p.waitForFunction(()=>[...document.querySelectorAll('[data-destination="drive"]')].every(b=>!b.disabled));
  assert.equal(downloads.length,n,'a Drive save must not download a local copy');
 }
 const initialDriveStatus=p.waitForResponse(response=>response.url().endsWith('/api/google-drive/status')&&response.ok());
 await p.locator('[data-view="docs"]').click();await initialDriveStatus;
 await p.locator('[data-folder="mant-mt"]').click();await p.locator('[data-new-estimate]').click();
 assert.equal(await p.locator('[data-budget-format]').inputValue(),'competition');
 const signatureToggle=p.locator('[data-budget-sign-enabled]');
 await signatureToggle.uncheck();
 assert.equal(await p.locator('[data-budget-signer=signerName]').isVisible(),false);
 await signatureToggle.check();await p.locator('[data-budget-signer=signerName]').fill('И. И. Тестов');
 await signatureToggle.uncheck();await signatureToggle.check();
 assert.equal(await p.locator('[data-budget-signer=signerName]').inputValue(),'И. И. Тестов');
 await p.locator('[data-budget-second-sign-enabled]').check();
 await p.locator('[data-budget-signer=secondSignerName]').fill('А. А. Второй');
 await p.locator('[data-budget-signer=secondSignerPosition]').fill('Руководитель проекта');
 await p.locator('[data-budget-second-sign-enabled]').uncheck();
 assert.equal(await p.locator('[data-budget-signer=secondSignerName]').isVisible(),false);
 await p.locator('[data-budget-second-sign-enabled]').check();
 assert.equal(await p.locator('[data-budget-signer=secondSignerName]').inputValue(),'А. А. Второй');
 await p.locator('[data-budget-field=year]').fill('2026');
 await p.locator('[data-budget-add]').click();
 await p.locator('[data-budget-it=name]').fill('Руководитель проекта');
 await p.locator('[data-budget-it=description]').fill('Координация работы команды и исполнителей');
 await p.locator('[data-budget-it=unit]').fill('месяц');await p.locator('[data-budget-it=qty]').fill('2');await p.locator('[data-budget-it=price]').fill('10000');
 await p.locator('[data-budget-select]').check();
 const requestsBeforeEstimate=[...driveCalls];assert.ok(requestsBeforeEstimate.every(path=>path==='/api/google-drive/status'),'initial mounting reads status only');assert.deepEqual(uploads,[]);
 const dl=p.waitForEvent('download');await p.locator('[data-budget-download]').click();const estimate=await dl;assert.equal(estimate.suggestedFilename(),'Смета (МТ 26).docx');assert.equal(await estimate.failure(),null);
 assert.deepEqual(driveCalls,requestsBeforeEstimate,'the local download itself must not add any Drive request, including status reads');
 await p.locator('[data-budget-drive]').click();
 await p.locator('[data-budget-error]').filter({hasText:'не привязана папка'}).waitFor();
 assert.deepEqual(uploads,[]);assert.equal(downloads.length,1);
 bound=true;
 failUpload=true;
 await p.locator('[data-budget-drive]').click();
 await p.locator('[data-budget-error]').filter({hasText:'Диск временно недоступен'}).waitFor();
 assert.equal(downloads.length,1,'a failed upload must not fall back to a download');assert.deepEqual(uploads,[]);
 failUpload=false;
 await saveOnDrive(p.locator('[data-budget-drive]'));
 assert.equal(uploads.at(-1),estimate.suggestedFilename());
 if(shotDir){await estimate.saveAs(resolve(shotDir,'estimate.docx'));await p.screenshot({path:resolve(shotDir,'estimate-mobile.png'),fullPage:true});}
 await p.locator('[data-budget-create]').click();await p.locator('[data-f=executorId]').selectOption('exec');
 await p.locator('[data-step="2"]').click();
 assert.equal(await p.locator('[data-it=name]').inputValue(),'Руководитель проекта');assert.equal(await p.locator('[data-it=description]').inputValue(),'Координация работы команды и исполнителей');assert.equal(await p.locator('[data-it=qty]').inputValue(),'2');
 await p.locator('[data-f=number]').fill('1/ЖМ');await p.locator('[data-f=date]').fill('2026-03-01');
 await p.locator('[data-source-estimate]').click();
 assert.equal(await p.locator('[data-budget-select]').isDisabled(),false,'a linked position remains available for another contract');
 await p.locator('[data-budget-it=price]').fill('12000');
 await p.locator('[data-budget-deal]').click();await p.locator('[data-step="2"]').click();assert.equal(await p.locator('[data-it=price]').inputValue(),'10000');
 await p.locator('[data-refresh-estimate]').click();assert.equal(await p.locator('[data-it=price]').inputValue(),'12000');
 await p.locator('[data-step="3"]').click();
 await saveOnDrive(p.locator('[data-make-drive="act"]'));
 assert.match(uploads.at(-1),/Акт.*\.docx$/);
 const requestsBeforeLocal=driveCalls.length;
 const localAct=p.waitForEvent('download');
 await p.locator('[data-make="act"]').click();
 assert.equal((await localAct).suggestedFilename(),uploads.at(-1));
 assert.equal(driveCalls.length,requestsBeforeLocal,'a local deal document must not contact Drive');
 await p.locator('[data-source-estimate]').click();await p.locator('[data-budget-view=register]').click();
 await p.getByText('Договор № 1/ЖМ от 01.03.2026',{exact:true}).waitFor();
 const reg=p.waitForEvent('download');await p.locator('[data-budget-download]').click();const registry=await reg;assert.equal(registry.suggestedFilename(),'Реестр (МТ 26).docx');assert.equal(await registry.failure(),null);
 assert.equal(driveCalls.length,requestsBeforeLocal,'a local register must not contact Drive');
 await saveOnDrive(p.locator('[data-budget-drive]'));
 assert.equal(uploads.at(-1),registry.suggestedFilename());
 if(shotDir){await registry.saveAs(resolve(shotDir,'registry.docx'));await p.screenshot({path:resolve(shotDir,'registry-mobile.png'),fullPage:true});}
 await p.reload();await p.locator('[data-reg-type=contract]').waitFor();assert.match(p.url(),/docMode=register/);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'register fits mobile');
 assert.equal(mobile.docs().estimates.length,2);assert.equal(mobile.docs().deals.length,1);assert.equal(mobile.docs().deals[0].items[0].price,12000);assert.deepEqual(mobile.errors,[]);
 console.log('PASS budget workflow: mobile form, Word, linked contract, explicit refresh, register, persistence');
 await mobile.context.close();
 const flow=await setup('admin',390),f=flow.page;
 await f.locator('[data-view="docs"]').click();await f.locator('[data-folder="mant-national"]').click();await f.locator('[data-folder-edit]').click();
 await f.locator('[name=customerId]').selectOption('own');await f.locator('[name=agreementNumber]').fill('С-1');await f.locator('[name=agreementDate]').fill('2026-08-01');await f.locator('[name=amount]').fill('120000');await f.locator('[name=startDate]').fill('2026-09-01');await f.locator('[name=endDate]').fill('2026-10-31');
 await f.locator('[name=contractName]').fill('межвузовского фестиваля «Тест»');await f.locator('[name=officialName]').fill('Оказание услуг по организации межвузовского фестиваля «Тест»');await f.locator('[name=externalCustomer]').fill('Фонд для проверки');await f.locator('[name=fundingType]').selectOption('grant');
 await f.locator('[name=signerEnabled]').check();await f.locator('[name=signerPosition]').fill('Председатель');await f.locator('[name=signerName]').fill('И. И. Тестов');await f.getByRole('button',{name:'Сохранить карточку',exact:true}).click();
 await f.locator('[data-new-estimate]').click();assert.deepEqual(await f.locator('[data-budget-format] option').allTextContents(),['Субсидия','Грант']);assert.equal(await f.locator('[data-budget-format]').inputValue(),'grant');
 await f.locator('[data-budget-add]').click();await f.locator('[data-budget-it=name]').fill('Руководитель проекта');await f.locator('[data-budget-it=qty]').fill('2');await f.locator('[data-budget-it=price]').fill('10000');await f.locator('[data-budget-it=cofinancing]').fill('5000');
 assert.match(await f.locator('[data-budget-requested]').textContent(),/15.000,00/);await f.locator('[data-budget-sign-enabled]').uncheck();
 let pending=f.waitForEvent('download');await f.locator('[data-budget-download]').click();let grantDownload=await pending;
 // The approved grant template prints officialName; the grantmaker remains card metadata.
 const bytes=await readFile(await grantDownload.path()),xml=new TextDecoder().decode(unzipStored(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))['word/document.xml']);assert.doesNotMatch(xml,/И. И. Тестов/);assert.equal(flow.docs().estimates.find(e=>e.folderId==='mant-national').externalCustomer,'Фонд для проверки');assert.match(xml,/Оказание услуг по организации межвузовского фестиваля «Тест»/);assert.match(xml,/15 000,00/);
 if(shotDir){await grantDownload.saveAs(resolve(shotDir,'grant.docx'));await f.screenshot({path:resolve(shotDir,'grant-mobile.png'),fullPage:true});}
 await f.locator('[data-budget-select]').check();await f.locator('[data-budget-create]').click();await f.locator('[data-f=executorId]').selectOption('exec');await f.locator('[data-step="2"]').click();
 assert.equal(await f.locator('[data-f=number]').inputValue(),'01-26/НА');assert.equal(await f.locator('[data-f=date]').inputValue(),'2026-09-01');assert.equal(await f.locator('[data-f=deadline]').inputValue(),'2026-10-31');assert.equal(await f.locator('[data-f=subject]').inputValue(),'руководителя проекта межвузовского фестиваля «Тест»');
 await f.locator('[data-copy]').click();assert.equal(await f.locator('[data-f=number]').inputValue(),'02-26/НА');await f.locator('[data-f=subject]').fill('Ручной текст договора');await f.locator('[data-f=date]').fill('2026-09-08');await f.locator('[data-step="3"]').click();await f.locator('[data-payment-panel]').evaluate(el=>el.open=true);assert.equal(await f.locator('[data-payment-fields]').isVisible(),false,'a copied contract has no PP until explicit creation');await f.locator('[data-create-payment]').click();await f.locator('[data-f=paymentDate]').waitFor();await f.locator('[data-f=paymentDate]').fill('2026-11-01');await f.locator('[data-back]').click();await f.locator('[data-folder-edit]').click();assert.equal(await f.locator('[name=signerEnabled]').isChecked(),false);assert.equal(await f.locator('[name=externalCustomer]').inputValue(),'Фонд для проверки');
 assert.ok(await f.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'card fits mobile');await f.getByRole('button',{name:'Сохранить карточку',exact:true}).click();
 await f.waitForTimeout(650);await f.reload();await f.locator('[data-folder-edit]').click();assert.equal(await f.locator('[name=amount]').inputValue(),'120000');
 await f.locator('[name=name]').fill('Обновленный проект');await f.locator('[name=startDate]').fill('2026-09-05');await f.locator('[name=endDate]').fill('2026-11-30');await f.locator('[name=contractName]').fill('обновленного фестиваля «Тест»');await f.locator('[name=officialName]').fill('Оказание услуг по обновленному проекту');await f.locator('[name=externalCustomer]').fill('Новый фонд');await f.locator('[name=agreementNumber]').fill('С-2');await f.getByRole('button',{name:'Сохранить карточку',exact:true}).click();
 await f.waitForTimeout(650);const linked=flow.docs().deals.find(d=>d.number==='01-26/НА'),custom=flow.docs().deals.find(d=>d.number==='02-26/НА');
 assert.equal(linked.date,'2026-09-05');assert.equal(linked.deadline,'2026-11-30');assert.equal(linked.subject,'руководителя проекта обновленного фестиваля «Тест»');assert.equal(custom.subject,'Ручной текст договора');assert.equal(flow.docs().paymentOrders.find(payment=>payment.dealId===custom.id).paymentDate,'2026-11-01','chosen PP date survives a project-card edit');assert.equal(custom.paymentDate,undefined,'PP date is stored independently from the contract');assert.equal(custom.date,'2026-09-08','manual contract date survives a project-card edit');assert.equal(custom.projectOverrides.date,true);
 await f.reload();
 const linkedRow=f.locator('[data-deal="'+linked.id+'"]');
 await linkedRow.waitFor({state:'attached'});
 const closedFolders=f.locator('.deal-archive-folder:not([open])').filter({has:linkedRow});
 while(await closedFolders.count())await closedFolders.first().locator(':scope > summary').click();
 await linkedRow.click();await f.locator('[data-step="2"]').click();assert.equal(await f.locator('[data-f=date]').inputValue(),'2026-09-05');assert.equal(await f.locator('[data-f=date]').getAttribute('readonly'),null);assert.equal(await f.locator('[data-f=number]').inputValue(),'01-26/НА');
 await f.locator('[data-f=date]').fill('2027-01-05');await f.waitForTimeout(650);await f.reload();await f.locator('[data-step="2"]').click();
 assert.equal(await f.locator('[data-f=date]').inputValue(),'2027-01-05');assert.equal(flow.docs().deals.find(d=>d.id===linked.id).projectBinding.year,'2026','editing the contract date does not change the selected annual profile');
 await f.locator('[data-reset-project-field=date]').click();assert.equal(await f.locator('[data-f=date]').inputValue(),'2026-09-05');await f.waitForTimeout(650);
 assert.equal(flow.docs().deals.find(d=>d.id===linked.id).projectOverrides?.date,undefined,'reset explicitly restores the project default');
 if(shotDir){await f.locator('[data-f=subject]').scrollIntoViewIfNeeded();await f.screenshot({path:resolve(shotDir,'subject-form-mobile.png'),fullPage:true});await f.locator('[data-document-preview-panel]').scrollIntoViewIfNeeded();await f.screenshot({path:resolve(shotDir,'subject-preview-mobile.png'),fullPage:true});}
 await f.locator('[data-source-estimate]').click();assert.equal(await f.locator('[data-budget-field=agreementNumber]').inputValue(),'С-2');assert.match(await f.locator('[data-budget-field=registryTitle]').inputValue(),/Обновленный проект/);
 pending=f.waitForEvent('download');await f.locator('[data-budget-download]').click();grantDownload=await pending;const current=await readFile(await grantDownload.path()),currentXml=new TextDecoder().decode(unzipStored(current.buffer.slice(current.byteOffset,current.byteOffset+current.byteLength))['word/document.xml']);assert.equal(flow.docs().estimates.find(e=>e.folderId==='mant-national').externalCustomer,'Новый фонд');assert.match(currentXml,/Оказание услуг по обновленному проекту/);assert.doesNotMatch(currentXml,/Оказание услуг по организации межвузовского фестиваля «Тест»/);
 if(shotDir)await grantDownload.saveAs(resolve(shotDir,'updated-grant.docx'));
 assert.deepEqual(flow.errors,[]);await flow.context.close();console.log('PASS project card, grant form and cofinancing, signature setting, date/subject defaults, sequential copies and reload');

 const multi=await setup('admin',390,[{id:'exec2',kind:'npd',fio:'Петров Петр Петрович'},{id:'exec3',kind:'npd',fio:'Сидорова Мария Ивановна'}]),m=multi.page;
 await m.locator('[data-view="docs"]').click();await m.locator('[data-folder="mant-mt"]').click();await m.locator('[data-new-estimate]').click();
 await m.locator('[data-budget-field=year]').fill('2026');await m.locator('[data-budget-field=customerId]').selectOption('own');
 await m.locator('[data-budget-add]').click();await m.locator('[data-budget-it=name]').fill('Администратор проекта');await m.locator('[data-budget-it=description]').fill('Работа двух специалистов по одной услуге');
 await m.locator('[data-budget-it=unit]').fill('услуга');await m.locator('[data-budget-it=qty]').fill('2');await m.locator('[data-budget-it=price]').fill('10000');await waitForSaved(m);
 const source=multi.docs().estimates.find(e=>e.folderId==='mant-mt'&&String(e.year)==='2026'),originalItems=structuredClone(source.items);
 const currentId=()=>new URLSearchParams(new URL(m.url()).hash.slice(1)).get('deal');
 await m.locator('[data-budget-select]').check();await m.locator('[data-budget-create]').click();await m.locator('[data-f=executorId]').selectOption('exec');await m.locator('[data-step="2"]').click();
 const sectionField=m.locator('[data-f=itemGroup]');
 assert.ok(await sectionField.isVisible(),'the heading is editable for self-employed contractors');
 const sourceHeading=await sectionField.getAttribute('placeholder');
 assert.ok(sourceHeading&&sourceHeading!=='Услуги');
 assert.match(await m.locator('[data-section-source]').textContent(),/из выбранных позиций сметы/);
 await m.locator('[data-section-choice]').selectOption({label:sourceHeading});
 assert.equal(await sectionField.inputValue(),sourceHeading);
 await sectionField.fill('Особый заголовок');await waitForSaved(m);
 assert.equal(multi.docs().deals.find(d=>d.id===currentId()).itemGroup,'Особый заголовок');
 await sectionField.fill('');await waitForSaved(m);
 assert.equal(await sectionField.getAttribute('placeholder'),sourceHeading);
 const firstId=currentId(),firstNumber=await m.locator('[data-f=number]').inputValue();assert.ok(firstId&&firstNumber);
 assert.equal(await m.locator('[data-it=qty]').inputValue(),'2');await m.locator('[data-it=qty]').fill('1');await waitForSaved(m);
 const firstItems=structuredClone(multi.docs().deals.find(d=>d.id===firstId).items);
 await m.locator('[data-source-estimate]').click();
 assert.equal(await m.locator('[data-budget-select]').isDisabled(),false);
 assert.match(await m.locator('[data-budget-allocation]').textContent(),/в договорах: 10.000,00 ₽\. Остаток: 10.000,00 ₽/);
 await m.locator('[data-budget-select]').check();await m.locator('[data-budget-create]').click();
 assert.equal(await m.locator('[data-f=executorId]').inputValue(),'','a second contract asks for its own executor');
 await m.locator('[data-f=executorId]').selectOption('exec2');await m.locator('[data-step="2"]').click();
 const secondId=currentId(),secondNumber=await m.locator('[data-f=number]').inputValue();assert.notEqual(secondId,firstId);assert.notEqual(secondNumber,firstNumber);
 assert.equal(await m.locator('[data-it=qty]').inputValue(),'2','the source is copied independently instead of silently dividing its quantity');
 assert.equal(await m.locator('[data-it=price]').inputValue(),'10000');await m.locator('[data-it=qty]').fill('1');await waitForSaved(m);
 const secondItems=structuredClone(multi.docs().deals.find(d=>d.id===secondId).items);
 assert.notEqual(firstItems[0].id,secondItems[0].id);assert.deepEqual(multi.docs().deals.find(d=>d.id===firstId).items,firstItems);
 assert.deepEqual(multi.docs().estimates.find(e=>e.id===source.id).items,originalItems,'creating contracts never rewrites the estimate');
 await m.locator('[data-source-estimate]').click();await m.reload();await m.locator('[data-budget-select]').waitFor();
 assert.equal(await m.locator('[data-budget-deal]').count(),2);assert.equal(await m.locator('[data-budget-select]').isDisabled(),false);
 assert.match(await m.locator('[data-budget-item]').textContent(),/Иванова Анна Ивановна/);assert.match(await m.locator('[data-budget-item]').textContent(),/Петров Петр Петрович/);
 assert.match(await m.locator('[data-budget-allocation]').textContent(),/в договорах: 20.000,00 ₽\. Остаток: 0,00 ₽/);
 assert.match(await m.locator('[data-budget-summary]').textContent(),/По договорам\s*20.000,00 ₽/);
 for(const [id,executor,number] of [[firstId,'exec',firstNumber],[secondId,'exec2',secondNumber]]){
  await m.locator('[data-budget-deal="'+id+'"]').click();assert.equal(await m.locator('[data-f=executorId]').inputValue(),executor);await m.locator('[data-step="2"]').click();
  assert.equal(await m.locator('[data-f=number]').inputValue(),number);assert.equal(await m.locator('[data-it=qty]').inputValue(),'1');assert.equal(await m.locator('[data-it=price]').inputValue(),'10000');
  await m.locator('[data-source-estimate]').click();
 }
 await m.locator('[data-budget-view=register]').click();assert.equal(await m.locator('.budget-reg-row').count(),2);
 const register=await m.locator('[data-budget-content]').textContent();for(const value of [firstNumber,secondNumber,'Иванова Анна Ивановна','Петров Петр Петрович'])assert.ok(register.includes(value),value+' remains separately visible in the register');
 await m.locator('[data-budget-view=estimate]').click();await m.locator('[data-budget-it=qty]').fill('1');
 assert.match(await m.locator('[data-budget-allocation]').textContent(),/Превышение: 10.000,00 ₽/,'allocation updates as the estimate quantity changes');
 assert.equal(await m.locator('[data-budget-allocation]').evaluate(el=>el.classList.contains('docs-warn')),true);
 await m.locator('[data-budget-it=qty]').fill('2');assert.match(await m.locator('[data-budget-allocation]').textContent(),/Остаток: 0,00 ₽/);
 assert.equal(await m.locator('[data-budget-allocation]').evaluate(el=>el.classList.contains('docs-warn')),false);
 await m.locator('[data-budget-it=qty]').fill('1');await waitForSaved(m);const sourceBeforeThird=structuredClone(multi.docs().estimates.find(e=>e.id===source.id).items);
 await m.locator('[data-budget-select]').check();assert.equal(await m.locator('[data-budget-create]').isDisabled(),false,'an actual excess is a warning, not a ban on another executor');
 await m.locator('[data-budget-create]').click();await m.locator('[data-f=executorId]').selectOption('exec3');await waitForSaved(m);
 const thirdId=currentId();assert.ok(thirdId&&thirdId!==firstId&&thirdId!==secondId);assert.equal(multi.docs().deals.length,3);
 assert.deepEqual(multi.docs().deals.find(d=>d.id===firstId).items,firstItems);assert.deepEqual(multi.docs().deals.find(d=>d.id===secondId).items,secondItems);
 assert.deepEqual(multi.docs().estimates.find(e=>e.id===source.id).items,sourceBeforeThird);
 await m.locator('[data-source-estimate]').click();assert.equal(await m.locator('[data-budget-deal]').count(),3);assert.equal(await m.locator('[data-budget-select]').isDisabled(),false);
 assert.match(await m.locator('[data-budget-allocation]').textContent(),/в договорах: 30.000,00 ₽\. Превышение: 20.000,00 ₽/);
 assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'multiple contract links fit the mobile estimate');
 if(shotDir)await m.screenshot({path:resolve(shotDir,'multiple-contracts-mobile.png'),fullPage:true});
 assert.deepEqual(multi.errors,[]);await multi.context.close();console.log('PASS multiple executors per estimate item: independent contracts, persisted amounts, links, register and non-blocking excess');

}finally{await browser.close();await new Promise(r=>server.close(r));}
