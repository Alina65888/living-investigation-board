// Real UI on loopback. Account, Drive metadata and ledger entries are synthetic.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {extname, resolve, sep} from 'node:path';
import {SUBSIDY_13_SECTIONS} from '../docs/project-budget.js';
import {synchronizeProjectDocuments} from '../docs/project-cards.js';

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const engine = process.env.PROJECT_BROWSER || 'chromium';
const output = process.env.PROJECT_QA_OUTPUT;
const baseline = process.env.PROJECT_BASELINE_DOCS;
const root = resolve(import.meta.dirname, '../docs');
const contentTypes = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.woff2':'font/woff2', '.json':'application/json'};
const docsRoute = '#view=docs&folder=forum&year=2026';
const taskRoute = '#view=list&project=board-a&task=task-a';
const widths = [320, 375, 390, 430, 768, 1024, 1440];
const profiles = {'2026':{},'2025':{fundingType:'grant'}};
const folders = [
  {id:'forum', code:'ФОР', organization:'МАНТ', name:'Форум «Городские инициативы»', workspaceProjectId:'board-a', profiles},
  {id:'school', code:'ШК', organization:'ЦКД', name:'Школа молодых руководителей культурных проектов муниципальных районов', profiles},
  {id:'archive-empty', organization:'МАНТ', name:'Папка в корзине', profiles},
];
const parties = [
  {id:'payer', kind:'org', own:true, name:'АНО «Тестовая площадка»'},
  {id:'maker', kind:'npd', fio:'Александрова Маргарита Константиновна'},
  {id:'second-maker', kind:'ip', fio:'Петров Святослав Игоревич'},
];
const edition = {id:'estimate-a', folderId:'forum', year:'2026', customerId:'payer', format:'competition', sectionSchemaVersion:2, fundingType:'subsidy', heading:'Смета расходов', items:SUBSIDY_13_SECTIONS.map((_,section)=>({id:`cost-${section}`, name:`Позиция ${section+1}`, section, unit:'услуга', qty:1, price:100+section}))};
const oldEstimate = {id:'old-estimate', folderId:'forum', year:'2025', format:'competition', heading:'Смета расходов', items:[{id:'old-line', section:3, name:'Историческая позиция', unit:'штука', qty:1, price:302}]};
const contract = {id:'deal-a', folderId:'forum', projectId:'board-a', taskId:'task-a', type:'services', number:'01-26/ФОР', date:'2026-03-19', subject:'аренда звукового оборудования', subjectMode:'manual', customerId:'payer', executorId:'maker', estimateId:edition.id, paid:false, items:[{id:'deal-cost-a', name:'Позиция 1', unit:'услуга', qty:1, price:55, estimateId:edition.id, estimateItemId:'cost-0'}]};
const second = {...contract, id:'deal-b', executorId:'second-maker', number:'02-26/ФОР', items:[{...contract.items[0], id:'deal-cost-b', price:45}]};
const payments = ['31','32'].map((number,index)=>({id:`payment-${index}`, dealId:'deal-a', paymentNumber:number, paymentDate:'2026-03-25', paymentAmount:String(20+15*index), source:{deal:structuredClone(contract), customer:parties[0], executor:parties[1], projectInfo:{id:'forum', name:folders[0].name, organization:'МАНТ', code:'ФОР', year:'2026'}}}));
const ledger = {version:1, paymentSchemaVersion:2, subjectDictionary:[], folders, parties, deals:[contract,second], estimates:[edition,oldEstimate], paymentOrders:payments, documentTrash:[{id:'removed-folder', kind:'folder', entityId:'archive-empty', record:folders[2]}]};
synchronizeProjectDocuments(ledger);
const me = {name:'Александра Тестовая', email:'lead@example.test', role:'admin', active:true};
const member = {name:'Светлана Тестовая', email:'member@example.test', role:'member', active:true};
const workspace = {organizations:[{id:'org-a',name:'Тестовая команда'}], projects:[{id:'board-a',orgId:'org-a',name:'Задачи форума'}], stages:[], tasks:[{id:'task-a',projectId:'board-a',title:'Проверить программу форума',status:'doing',assignee:member.name,assigneeEmail:member.email,assigneeEmails:[member.email],checklist:[]}], relations:[], events:[], milestones:[], archive:[], meta:{demo:false}};
const generated = {file:'SYNTHETIC_DRIVE_DOCUMENT', kind:'payment', deal:'deal-a', project:'forum', year:'2026', name:'2026.03.25 ПП № 31 (ФОР).xls', documentId:'payment-0'};
const contractLink = {deal:'deal-a', file:'SYNTHETIC_DRIVE_CONTRACT', state:'ready', name:'Оригинал договора для сверки.docx'};
const digest = value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function serve(directory) {
  const server = createServer(async (req,res)=>{
    try {
      const path = new URL(req.url,'http://localhost').pathname;
      const file = resolve(directory, '.'+decodeURIComponent(path==='/'?'/index.html':path));
      if(!file.startsWith(directory+sep)) throw Error('Outside fixture');
      res.setHeader('Content-Type',contentTypes[extname(file)]||'application/octet-stream');
      res.end(await readFile(file));
    } catch {res.writeHead(404).end();}
  });
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  return {server, origin:`http://127.0.0.1:${server.address().port}`};
}

const servers = [];
const browser = await playwright[engine].launch(engine==='chromium'?{
  executablePath:process.env.CHROMIUM_EXECUTABLE,
  args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],
}:{});

async function setup(origin,width,account=me) {
  const context = await browser.newContext({viewport:{width,height:width>=768?980:844}, isMobile:width<768, hasTouch:width<768, timezoneId:'UTC'});
  context.setDefaultTimeout(12000);
  const page = await context.newPage();
  const requests = [], errors = [], calls = [];
  let data=structuredClone(ledger), revision=7;
  let delayedRead;
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',async route=>{
    const request=route.request(), url=new URL(request.url());
    if(url.origin!==origin) {await route.abort();return;}
    requests.push(url.pathname);
    if(!url.pathname.startsWith('/api/')) {await route.continue();return;}
    calls.push(`${request.method()} ${url.pathname}`);
    if(url.pathname==='/api/me') return route.fulfill({json:{team:true,me:account,setup:false}});
    if(url.pathname==='/api/workspace') return route.fulfill({json:{data:workspace,revision:3,me:account,team:[me,member]}});
    if(url.pathname==='/api/docs') {
      if(account.role!=='admin') return route.fulfill({status:403,json:{error:'Нет доступа'}});
      if(request.method()==='POST') {
        const body=request.postDataJSON();
        assert.equal(body.revision,revision);
        data=body.data;
        return route.fulfill({json:{revision:++revision}});
      }
      if(delayedRead) {
        const {started,whenReleased}=delayedRead;
        delayedRead=null;
        started();
        await whenReleased;
        return route.fulfill({status:503,json:{error:'Временная недоступность'}});
      }
      return route.fulfill({json:{data,revision,contractLinks:[contractLink],driveBindings:[]}});
    }
    if(url.pathname==='/api/google-drive/status') return route.fulfill({json:{connected:true,configured:true,bindings:[],generatedFiles:[generated]}});
    if(url.pathname==='/api/google-drive/contract-status') return route.fulfill({json:{contractLinks:[contractLink]}});
    if(url.pathname==='/api/problems'||url.pathname==='/api/notifications') return route.fulfill({json:[]});
    if(url.pathname==='/api/task-thread'||url.pathname==='/api/task-files') return route.fulfill({json:[]});
    return route.fulfill({status:404,json:{error:'Тестовый маршрут не настроен'}});
  });
  const holdNextRead=()=>{
    let started,release;
    const whenStarted=new Promise(resolve=>started=resolve);
    const whenReleased=new Promise(resolve=>release=resolve);
    delayedRead={started,whenReleased};
    return {whenStarted,release};
  };
  return {context,page,requests,errors,calls,holdNextRead,snapshot:()=>[revision,digest(data)]};
}

async function noOverflow(page,width) {
  const measured=await page.evaluate(()=>({page:document.documentElement.scrollWidth, viewport:document.documentElement.clientWidth}));
  assert.ok(measured.page<=measured.viewport,`document scroll width at ${width}px: ${JSON.stringify(measured)}`);
}

async function capture(page,label,width) {
  if(output) await page.screenshot({path:resolve(output,`${label}-${width}.png`),animations:'disabled'});
}

async function stats(page) {
  return page.evaluate(()=>{
    const resources=performance.getEntriesByType('resource');
    const bytes=pattern=>resources.filter(row=>pattern.test(new URL(row.name).pathname)).reduce((sum,row)=>sum+row.decodedBodySize,0);
    const firstContentfulPaint=performance.getEntriesByName('first-contentful-paint')[0];
    return {jsBytes:bytes(/\.js$/), cssBytes:bytes(/\.css$/), fontsBytes:bytes(/\.woff2$/), jsRequests:resources.filter(row=>new URL(row.name).pathname.endsWith('.js')).length, fcpMs:Math.round(firstContentfulPaint?.startTime)||null};
  });
}

try {
  if(output) await mkdir(output,{recursive:true});
  const after=await serve(root);servers.push(after.server);
  const before=baseline?await serve(resolve(baseline)):null;
  if(before) servers.push(before.server);
  const measurements=[];
  for(const width of widths) {
    const sample=await setup(after.origin,width);
    try {
      const {page,requests,errors,calls,snapshot}=sample;
      const start=snapshot();
      await page.goto(after.origin);
      await page.getByRole('heading',{name:'Проекты',exact:true}).waitFor();
      const folder=page.locator(`a[href="${docsRoute}"]`).first();
      await folder.waitFor();
      await noOverflow(page,width);
      if(width<760) {
        const bars=await page.evaluate(()=>({top:document.querySelector('.topbar').getBoundingClientRect().bottom,
          bottom:document.querySelector('.view-tabs').getBoundingClientRect().top}));
        assert.ok(bars.bottom>bars.top,`top bar and mobile navigation remain separate at ${width}px`);
      }
      assert.equal(requests.includes('/board-v8.js'),false,'board module is deferred on the project home');
      assert.equal(requests.includes('/hq.js'),false,'graph module is deferred on the project home');
      assert.equal(calls.filter(call=>call==='GET /api/docs').length,1,'one ledger read on startup');
      assert.equal(calls.some(call=>call.startsWith('POST ')),false,'reading the directory performs no writes');
      assert.deepEqual(snapshot(),start);
      if([390,1440].includes(width)) {
        await capture(page,'after-projects',width);
        measurements.push({build:'after',width,...await stats(page)});
      }
      if(width===390) {
        const search=page.getByRole('searchbox',{name:'Поиск по документам'});
        await search.fill('Александрова');
        const foundContract=page.locator('a[href$="deal=deal-a"]').first();
        await foundContract.waitFor();
        const beforeOpening=snapshot();
        await foundContract.click();
        await page.locator('[data-step="1"]').waitFor();
        await page.goBack();
        await search.waitFor();
        assert.equal(await search.inputValue(),'Александрова');
        await page.goForward();
        await page.locator('[data-step="1"]').waitFor();
        await page.goBack();
        await search.waitFor();
        assert.deepEqual(snapshot(),beforeOpening,'opening a current contract and traversing history does not save it');
        await noOverflow(page,width);
        await search.fill('2026.03.25 ПП');
        await page.locator('a[href*="payment=payment-0"],a[href*="SYNTHETIC_DRIVE_DOCUMENT"]').first().waitFor();
        await search.fill('');
        assert.deepEqual(snapshot(),start,'project and document search leave records and revision intact');
        await folder.click();
        await page.locator('[data-deal="deal-a"]').waitFor({state:'attached'});
        await noOverflow(page,width);
        await page.goBack();
        await folder.waitFor();
        await page.goForward();
        await page.locator('[data-deal="deal-a"]').waitFor({state:'attached'});
        await page.goBack();
        await folder.waitFor();
        const menu=page.locator('#mobileMenu');
        await menu.focus();
        await page.keyboard.press('Enter');
        const tasks=page.locator('[data-menu-action="all"]');
        await tasks.waitFor();
        await page.keyboard.press('Escape');
        await tasks.waitFor({state:'hidden'});
        assert.equal(await menu.evaluate(button=>button===document.activeElement),true,'Escape restores focus to the menu button');
        await menu.click();
        await tasks.click();
        await page.waitForURL(/view=list/);
        await noOverflow(page,width);
      }
      await page.goto(after.origin+'/'+docsRoute+'&deal=deal-a&step=2');
      await page.locator('[data-f=subject]').waitFor();
      assert.equal(await page.locator('[data-f=subject]').inputValue(),contract.subject);
      await noOverflow(page,width);
      if([390,1440].includes(width)) await capture(page,'after-contract',width);
      await page.goto(after.origin+'/'+docsRoute+'&estimate=estimate-a');
      const sections=page.locator('[data-budget-it=section]').first();
      await sections.waitFor();
      assert.deepEqual(await sections.locator('option').allTextContents(),['Выберите раздел',...SUBSIDY_13_SECTIONS]);
      assert.equal(await page.locator('[data-budget-deal=deal-a]').count(),1);
      assert.equal(await page.locator('[data-budget-deal=deal-b]').count(),1);
      await noOverflow(page,width);
      if(width===390) {
        await page.goto(after.origin+'/#view=docs&folder=forum&year=2025&estimate=old-estimate');
        const oldSections=page.locator('[data-budget-item=old-line] [data-budget-it=section]');
        await oldSections.waitFor();
        assert.equal(await oldSections.inputValue(),'3');
        assert.equal(await oldSections.locator('option').count(),8,'old estimate keeps its seven-section structure');
        assert.match(await oldSections.locator('option:checked').textContent(),/Закупка непроизведенных активов/);
      }
      assert.deepEqual(errors,[]);
    } finally {await sample.context.close();}
    if(before&&[390,1440].includes(width)) {
      const sample=await setup(before.origin,width);
      try {
        await sample.page.goto(before.origin);
        await sample.page.locator('#newTask').waitFor();
        await capture(sample.page,'before-home',width);
        measurements.push({build:'before',width,...await stats(sample.page)});
        await sample.page.goto(before.origin+'/'+docsRoute+'&deal=deal-a&step=2');
        await sample.page.locator('[data-f=subject]').waitFor();
        await capture(sample.page,'before-contract',width);
      } finally {await sample.context.close();}
    }
  }
  const role=await setup(after.origin,390,member);
  try {
    await role.page.goto(after.origin+'/'+taskRoute);
    await role.page.locator('.inspector').getByText(workspace.tasks[0].title,{exact:true}).first().waitFor();
    assert.equal(role.calls.some(call=>call.includes('/api/docs')),false,'member task deep link does not fetch privileged documents');
    await role.page.goto(after.origin+'/#view=projects');
    await role.page.locator('.topbar').waitFor();
    assert.equal(await role.page.getByRole('searchbox',{name:'Поиск по документам'}).count(),0);
    assert.deepEqual(role.errors,[]);
  } finally {await role.context.close();}
  const slow=await setup(after.origin,390);
  try {
    const {page,holdNextRead,snapshot}=slow;
    const initial=snapshot();
    const initialRead=holdNextRead();
    await page.goto(after.origin);
    await initialRead.whenStarted;
    initialRead.release();
    await page.getByRole('button',{name:'Повторить',exact:true}).click();
    const project=page.locator(`a[href="${docsRoute}"]`).first();
    await project.waitFor();

    const staleRead=holdNextRead();
    await page.getByRole('button',{name:'Документы',exact:true}).click();
    await staleRead.whenStarted;
    await page.getByRole('button',{name:'Проекты',exact:true}).click();
    await project.waitFor();
    const staleResponse=page.waitForResponse(response=>response.url().endsWith('/api/docs')&&response.status()===503);
    staleRead.release();
    await (await staleResponse).finished();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await project.isVisible(),true,'a slow error from a previous screen cannot replace the current projects');
    assert.deepEqual(snapshot(),initial);
    assert.deepEqual(slow.errors,[]);
  } finally {await slow.context.close();}
  if(output) await writeFile(resolve(output,'measurements.json'),JSON.stringify(measurements,null,2)+'\n');
  console.log(`PASS ${engine}: project landing and layout at ${widths.join(', ')}, deferred board and graph, read-only search, browser history, secondary menu focus, member task deep links and recovery from stale reads.`);
} finally {
  await browser.close();
  await Promise.all(servers.map(server=>new Promise(ok=>server.close(ok))));
}
