// The requested thirteen-section subsidy structure, exercised through the UI.
// All API responses and documents are synthetic; no production data is used.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
import {sumItems,unzipStored} from '../docs/docgen.js';

const expectedSections=[
 'Оплата труда штатных сотрудников',
 'Оплата труда привлеченных специалистов и обслуживающего персонала',
 'Аренда помещений, приобретение и аренда оборудования',
 'Программное обеспечение, IT-инфраструктура и трансляции',
 'Оформление площадок и монтаж конструкций',
 'Приобретение инвентаря и экипировки',
 'Изготовление и приобретение полиграфической продукции и канцелярских товаров',
 'Изготовление и приобретение наградной атрибутики, сувениров и призов',
 'Информационное сопровождение, фото- и видеосъемка',
 'Проживание, питание и организация поездок',
 'Транспортное обслуживание мероприятий',
 'Медицинское сопровождение и обеспечение безопасности',
 'Организация церемоний, культурных программ и экскурсий'
];
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=resolve(import.meta.dirname,'../docs');
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost'),path=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
  if(!path.startsWith(root+'/'))throw Error('Invalid path');
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'})[extname(path)]||'application/octet-stream');
  res.end(await readFile(path));
 }catch{res.statusCode=404;res.end('Not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const shotDir=process.env.JOURNEY_SCREENSHOTS;
if(shotDir)await mkdir(shotDir,{recursive:true});
const team=[{name:'Руководитель Тест',email:'boss@example.test',role:'admin',active:true}];
const own={id:'own',own:true,kind:'org',name:'Тестовая организация',signer:'Тестов Иван Иванович',signerPosition:'Председатель'};
const contractor={id:'executor',kind:'npd',fio:'Иванова Анна Ивановна'};
const originalItems=[
 {id:'print',section:3,name:'Печать буклетов',description:'Буклеты для участников проекта.',unit:'штука',qty:100,price:45.7},
 {id:'unclear',section:5,name:'Комплекс услуг',description:'Согласованное описание из исходной сметы.',unit:'услуга',qty:1,price:20000},
 {id:'staff',section:0,name:'Бухгалтер',description:'Подготовка расчетов.',unit:'час',qty:2,price:1250}
];
const protectedFields=['id','name','description','unit','qty','price'];
const protectedValues=items=>items.map(i=>Object.fromEntries(protectedFields.map(k=>[k,i[k]])));

async function setup({estimates=[],deals=[],fundingType='subsidy'}={}){
 const context=await browser.newContext({viewport:{width:1280,height:960},timezoneId:'Europe/Moscow'}),page=await context.newPage();
 let revision=1,docRevision=1;
 let workspace={organizations:[{id:'workspace',name:'Тест'}],projects:[{id:'project',orgId:'workspace',name:'Тест'}],stages:[],tasks:[],relations:[],events:[],milestones:[],meta:{demo:false}};
 let docs={version:1,parties:[own,contractor],folders:[{id:'mant-mt',organization:'МАНТ',name:'Тестовая смета',code:'ТС',profiles:{'2026':{customerId:'own',fundingType,signerEnabled:false}}}],deals:structuredClone(deals),estimates:structuredClone(estimates)};
 const calls=[],driveCalls=[],errors=[],docRequests=[],docCommits=[],mutations=new Map();
 let loseNextAck=false;
 page.on('pageerror',error=>errors.push(error.message));
 page.on('dialog',dialog=>dialog.accept());
 await page.route('**/api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;let body=null,out;
  try{body=req.postDataJSON();}catch{}
  calls.push({path,method:req.method(),body});
  if(path==='/api/me')out={team:true,me:team[0],setup:false};
  else if(path==='/api/workspace'){
   if(body){workspace=structuredClone(body.data);revision++;}
   out={data:workspace,revision,me:team[0],team};
  }else if(path==='/api/docs'){
   if(body){
    const encoded=JSON.stringify(body);docRequests.push({id:body.mutationId,encoded});
    if(mutations.has(body.mutationId)){
     const prior=mutations.get(body.mutationId);
     assert.equal(encoded,prior.encoded,'a lost acknowledgement replays the exact request');
     await route.fulfill({json:{revision:prior.revision}});return;
    }
    assert.equal(body.revision,docRevision,'document saves retain CAS ordering');
    assert.equal(body.budgetProtocol,1,'the new structure is protected against stale clients');
    docs=structuredClone(body.data);docRevision++;out={revision:docRevision};
    docCommits.push(structuredClone(body));mutations.set(body.mutationId,{encoded,revision:docRevision});
    if(loseNextAck){loseNextAck=false;await route.abort('failed');return;}
   }else out={data:docs,revision:docRevision};
  }else if(path.startsWith('/api/google-drive/')){
   driveCalls.push(path);
   if(path==='/api/google-drive/status')out={connected:false,configured:false,bindings:[],generatedFiles:[]};
   else if(path==='/api/google-drive/budget-status')out={watching:true,checked:new Date().toISOString(),revision:docRevision};
   else throw Error('Unexpected Drive operation '+path);
  }else if(['/api/notifications','/api/problems','/api/task-files'].includes(path))out=[];
  else throw Error('Unexpected API request '+path);
  await route.fulfill({json:out});
 });
 await page.goto(base);await page.locator('#newTask').waitFor();
 await page.locator('[data-view="docs"]').click();await page.locator('[data-folder="mant-mt"]').click();
 return {page,context,calls,driveCalls,errors,docRequests,docCommits,loseNextAck:()=>{loseNextAck=true;},docs:()=>docs};
}
async function settled(page){
 await page.waitForTimeout(650);
 await page.waitForFunction(()=>document.querySelector('[data-doc-save]')?.textContent==='Сохранено');
}
async function openEstimate(state,id){
 await state.page.locator('[data-estimate="'+id+'"]').first().click();
 await state.page.locator('[data-budget-content]').waitFor();
 await settled(state.page);
}
async function openDetailsFor(locator){
 const parents=locator.page().locator('details:not([open])').filter({has:locator});
 while(await parents.count())await parents.first().locator(':scope > summary').click();
}
async function download(page,button){
 const pending=page.waitForEvent('download');await button.click();const file=await pending;
 assert.equal(await file.failure(),null);return {file,bytes:await readFile(await file.path())};
}
const decodeXml=s=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
function wordRows(bytes){
 const xml=new TextDecoder().decode(unzipStored(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))['word/document.xml']);
 return [...xml.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g)].map(row=>[...row[0].matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g)].map(cell=>[...cell[0].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map(t=>decodeXml(t[1])).join('')));
}
async function sectionOptions(select){return (await select.locator('option').allTextContents()).filter(s=>!s.includes('Выберите раздел')).map(s=>s.replace(/^\d+\.\s*/,''));}
async function addItem(page,{section,name,description,unit,qty,price}){
 const before=new Set(await page.locator('[data-budget-item]').evaluateAll(nodes=>nodes.map(node=>node.dataset.budgetItem)));
 await page.locator('[data-budget-add]').click();
 const id=(await page.locator('[data-budget-item]').evaluateAll(nodes=>nodes.map(node=>node.dataset.budgetItem))).find(id=>!before.has(id));
 assert(id,'the new row is located by its stable id, independent of grouped display order');
 const row=page.locator('[data-budget-item="'+id+'"]');
 await row.locator('[data-budget-it=section]').selectOption(String(section));
 for(const [key,value] of Object.entries({name,description,unit,qty,price}))await row.locator('[data-budget-it='+key+']').fill(String(value));
 return id;
}

try{
 const current=await setup(),p=current.page;
 await p.locator('[data-new-estimate]').click();
 await p.locator('[data-budget-add]').click();
 assert.deepEqual(await sectionOptions(p.locator('[data-budget-it=section]')),expectedSections,'the requested titles are exact and ordered');
 await p.locator('[data-budget-remove]').click();
 await p.setViewportSize({width:320,height:900});
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'the reference panel fits a 320px phone');
 const reference=await download(p,p.locator('[data-budget-reference]'));
 if(shotDir){
  await p.locator('[data-budget-reference]').scrollIntoViewIfNeeded();
  await p.screenshot({path:resolve(shotDir,'subsidy-reference-mobile.png')});
 }
 const referenceRows=wordRows(reference.bytes).filter(row=>expectedSections.includes(row[1]));
 assert.deepEqual(referenceRows.map(row=>row[1]),expectedSections,'the reference file includes all thirteen section titles');
 assert.deepEqual(referenceRows.map(row=>row[0].replace(/\.$/,'')),expectedSections.map((_,i)=>String(i+1)));
 await p.setViewportSize({width:1280,height:960});
 const newRows=[
  {section:1,name:'Звукооператор',description:'Сопровождение программы.',unit:'час',qty:4,price:1500},
  {section:6,name:'Печать буклетов',description:'Раздаточные материалы.',unit:'штука',qty:100,price:45.7},
  {section:12,name:'Экскурсия',description:'Культурная программа.',unit:'услуга',qty:1,price:12500}
 ];
 for(const row of newRows)await addItem(p,row);
 await settled(p);
 const saved=current.docs().estimates.find(e=>e.folderId==='mant-mt');
 assert.equal(saved.format,'competition');assert.equal(saved.sectionSchemaVersion,2);
 assert.deepEqual(saved.items.map(i=>i.section),[1,6,12]);assert.equal(sumItems(saved.items),23070);
 const exported=await download(p,p.locator('[data-budget-download]'));
 const exportedRows=wordRows(exported.bytes),filledTitles=[expectedSections[1],expectedSections[6],expectedSections[12]];
 const groups=exportedRows.filter(row=>filledTitles.includes(row[1]));
 assert.deepEqual(groups.map(row=>row[1]),filledTitles);
 assert.deepEqual(groups.map(row=>row[0].replace(/\.$/,'')),['1','2','3'],'empty categories do not leave numbering gaps');
 for(const number of ['1.1','2.1','3.1'])assert(exportedRows.some(row=>row[0]===number),'consecutive expense row '+number);
 assert.deepEqual(current.errors,[]);
 assert(current.driveCalls.every(path=>path.endsWith('/status')),'reference and regular downloads never write to Drive');
 await current.context.close();

 const imported=await setup(),ip=imported.page;
 await ip.locator('[data-new-estimate]').click();
 await ip.locator('[data-budget-file]').setInputFiles({name:'Смета расходов.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:exported.bytes});
 await ip.locator('[data-import-apply]').waitFor();
 assert.deepEqual(await ip.locator('[data-import-section]').evaluateAll(nodes=>nodes.map(n=>Number(n.value))),[1,6,12],'printed consecutive numbers do not replace section identities on import');
 await ip.locator('[data-import-apply]').click();await settled(ip);
 const roundTrip=imported.docs().estimates.find(e=>e.folderId==='mant-mt');
 assert.equal(roundTrip.sectionSchemaVersion,2);assert.equal(sumItems(roundTrip.items),23070);
 assert.deepEqual(roundTrip.items.map(({section,name,description,unit,qty,price})=>({section,name,description,unit,qty,price})),newRows);
 assert.deepEqual(imported.errors,[]);await imported.context.close();

 const old={id:'legacy',folderId:'mant-mt',year:'2026',format:'competition',customerId:'own',heading:'Смета расходов',items:originalItems};
 const linked={id:'deal',folderId:'mant-mt',customerId:'own',executorId:'executor',number:'1',date:'2026-10-01',type:'supply',subject:'Печать буклетов',items:[{...originalItems[0],id:'deal-item',estimateId:'legacy',estimateItemId:'print',contractName:'буклетов',paymentName:'печать буклетов'}]};
 const legacy=await setup({estimates:[old],deals:[linked]}),lp=legacy.page;
 await openEstimate(legacy,'legacy');
 const before=structuredClone(legacy.docs().estimates.find(e=>e.id==='legacy')),beforeDeal=structuredClone(legacy.docs().deals.find(d=>d.id==='deal'));
 const upgrade=lp.locator('[data-budget-upgrade]');await openDetailsFor(upgrade);await upgrade.click();
 await lp.locator('[data-budget-upgrade-preview]').waitFor({state:'visible'});
 await lp.setViewportSize({width:320,height:900});
 assert(await lp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'the legacy review panel fits a 320px phone');
 if(shotDir){
  await lp.locator('[data-upgrade-section="0"]').scrollIntoViewIfNeeded();
  await lp.screenshot({path:resolve(shotDir,'subsidy-migration-mobile.png')});
  await lp.locator('[data-upgrade-apply]').scrollIntoViewIfNeeded();
  await lp.screenshot({path:resolve(shotDir,'subsidy-migration-actions-mobile.png')});
 }
 assert.equal(await lp.locator('[data-upgrade-section="1"]').inputValue(),'-1','a broad legacy service must be reviewed');
 assert.equal(await lp.locator('[data-upgrade-apply]').isDisabled(),true);
 assert.deepEqual(legacy.docs().estimates.find(e=>e.id==='legacy'),before,'preview leaves the saved source untouched');
 await lp.locator('[data-upgrade-cancel]').click();
 assert.deepEqual(legacy.docs().estimates.find(e=>e.id==='legacy'),before,'cancel never reclassifies old numeric sections');
 await upgrade.click();await lp.locator('[data-budget-upgrade-preview]').waitFor({state:'visible'});
 for(const [row,section] of [[0,6],[1,12],[2,0]])await lp.locator('[data-upgrade-section="'+row+'"]').selectOption(String(section));
 assert.equal(await lp.locator('[data-upgrade-apply]').isDisabled(),false);
 const priorRequests=legacy.docRequests.length,priorCommits=legacy.docCommits.length;
 legacy.loseNextAck();
 await lp.locator('[data-upgrade-apply]').click();
 await lp.waitForFunction(()=>!document.querySelector('[data-budget-upgrade-preview]')||document.querySelector('[data-budget-upgrade-preview]').hidden);
 await settled(lp);
 const replay=legacy.docRequests.slice(priorRequests);
 assert.equal(replay.length,2,'a lost migration acknowledgement retries exactly once');
 assert.equal(replay[0].id,replay[1].id);assert.equal(replay[0].encoded,replay[1].encoded);
 assert.equal(legacy.docCommits.length,priorCommits+1,'the migration commits once despite the lost acknowledgement');
 assert.equal(await lp.locator('[data-conflict-reload]').count(),0,'recovery does not become a false version conflict');
 const upgraded=legacy.docs().estimates.find(e=>e.id==='legacy');
 assert.equal(upgraded.sectionSchemaVersion,2);assert.deepEqual(upgraded.items.map(i=>i.section),[6,12,0]);
 assert.deepEqual(protectedValues(upgraded.items),protectedValues(before.items));assert.equal(sumItems(upgraded.items),sumItems(before.items));
 assert.deepEqual(legacy.docs().deals.find(d=>d.id==='deal').items,beforeDeal.items,'migration never refreshes an existing contract implicitly');
 const updatedDescription='Уточнение после восстановления связи.';
 await lp.locator('[data-budget-item="unclear"] [data-budget-it=description]').fill(updatedDescription);
 await settled(lp);
 assert.equal(legacy.docs().estimates.find(e=>e.id==='legacy').items.find(i=>i.id==='unclear').description,updatedDescription,'ordinary editing works after the retry without reloading');
 const expectedAfterEdit=structuredClone(before.items);expectedAfterEdit.find(i=>i.id==='unclear').description=updatedDescription;
 await lp.reload();await lp.locator('[data-budget-item]').first().waitFor();await settled(lp);
 assert.equal(legacy.docs().estimates.find(e=>e.id==='legacy').sectionSchemaVersion,2);
 assert.deepEqual(protectedValues(legacy.docs().estimates.find(e=>e.id==='legacy').items),protectedValues(expectedAfterEdit));
 assert.equal(await lp.locator('[data-budget-upgrade]').count(),0,'confirmed version is not offered for repeated migration');
 assert.deepEqual(legacy.errors,[]);await legacy.context.close();

 const grant=await setup({fundingType:'grant',estimates:[{id:'grant',folderId:'mant-mt',year:'2026',format:'grant',customerId:'own',items:[{id:'grant-row',section:0,name:'Координатор',description:'Работа команды.',unit:'час',qty:2,price:10000,cofinancing:5000}]}]}),gp=grant.page;
 await openEstimate(grant,'grant');
 assert.equal(await gp.locator('[data-budget-upgrade]').count(),0,'the approved grant form is not migrated to subsidy categories');
 assert.equal(await gp.locator('[data-budget-it=section] option').count(),12,'the existing grant structure has eleven selectable subcategories');
 const grantDoc=await download(gp,gp.locator('[data-budget-download]'));
 assert(wordRows(grantDoc.bytes).flat().some(text=>text.includes('Софинансирование')));
 assert(wordRows(grantDoc.bytes).flat().some(text=>text.includes('15 000,00')));
 assert.equal(grant.docs().estimates.find(e=>e.id==='grant').sectionSchemaVersion,undefined);
 assert.deepEqual(grant.errors,[]);await grant.context.close();

 const driveEstimate={id:'drive',folderId:'mant-mt',year:'2026',format:'subsidy',customerId:'own',driveFile:'SYNTHETIC_DRIVE_DOCUMENT',driveTitle:'Рабочая смета',driveSections:['Раздел оригинала'],items:[{id:'remote-item',section:0,name:'Исходная позиция',description:'Авторское описание.',unit:'услуга',qty:2,price:700}]};
 const drive=await setup({estimates:[driveEstimate]}),dp=drive.page;
 await openEstimate(drive,'drive');
 assert.deepEqual(await sectionOptions(dp.locator('[data-budget-it=section]')),['Раздел оригинала']);
 assert.equal(await dp.locator('[data-budget-format]').isDisabled(),true);
 const driveUpgrade=dp.locator('[data-budget-upgrade]');
 assert.equal(await driveUpgrade.count()===0||await driveUpgrade.isDisabled(),true,'a linked original cannot be silently restructured');
 assert.deepEqual(drive.docs().estimates.find(e=>e.id==='drive').driveSections,['Раздел оригинала']);
 assert.deepEqual(protectedValues(drive.docs().estimates.find(e=>e.id==='drive').items),protectedValues(driveEstimate.items));
 assert.equal(drive.docs().estimates.find(e=>e.id==='drive').sectionSchemaVersion,undefined);
 assert(drive.driveCalls.every(path=>['/api/google-drive/status','/api/google-drive/budget-status'].includes(path)),'opening a linked estimate performs status reads only');
 assert.deepEqual(drive.errors,[]);await drive.context.close();
 console.log('PASS thirteen subsidy sections: exact choices and blank reference, sparse consecutive Word export/import, reviewed legacy migration/cancel/reload, lost acknowledgement with one commit and continued editing, stable amounts/IDs/contract links, 320px mobile panels, unchanged approved grant and linked Drive original.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
