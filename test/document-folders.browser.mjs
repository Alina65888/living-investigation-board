// UI regression tests with synthetic team API responses. No production data or accounts.
// npm install --no-save playwright && npx playwright install chromium
// node test/journeys.browser.mjs
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, mkdir} from 'node:fs/promises';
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
async function setup(role='admin',width=1440){
  const context=await browser.newContext({viewport:{width,height:960},timezoneId:'Europe/Moscow'}),page=await context.newPage();
  let data=fixture(),revision=1,docs={parties:[],deals:[],version:1},docRevision=0;
  let bindings=[{project:'mant-mt',year:'2026',folder:'ORIGINAL_FOLDER_2026',name:'2026'}];
  let contractLinks=[],budgetIssues=[];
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
      if(b){
        assert.equal(b.revision,docRevision,'document saves must serialize revisions');
        if(b.driveBinding){
          const {project,year,folder,previous}=b.driveBinding;
          assert(b.data.folders.some(f=>f.id===project&&f.organization==='МАНТ'));
          const existing=bindings.find(x=>x.project===project&&x.year===year);
          assert.equal(previous,existing?.folder||'');
          if(folder==='INACCESSIBLE_FOLDER'){await route.fulfill({status:403,json:{error:'Нет прав редактора в папке проекта.'}});return;}
          bindings=bindings.filter(x=>x!==existing);
          if(folder)bindings.push({project,year,folder,name:year});
        }
        docs=structuredClone(b.data);docRevision++;out={revision:docRevision,driveBindings:bindings,contractLinks};
      }else out={data:docs,revision:docRevision,driveBindings:bindings,contractLinks};
    }else if(path==='/api/google-drive/directory'){
      out={project:{id:b.yearFolder,name:'Год после переименования'}};
    }else if(path==='/api/google-drive/browse-folders'){
      out={id:'root',name:'Организация',choices:[{name:'Новая папка',id:'NEXT_FOLDER_TEST',writable:true}]};
    }else if(path==='/api/google-drive/project-links'){
      out={token:'review',summary:{name:'Форум',board:'Проект',year:b.year,deals:1,payments:1,amount:18.75,orders:['41'],
        duplicate:'Старая карточка',oldDeals:2,oldEstimates:1,oldNumbers:['01','02'],oldYears:['0202','2026']}};
    }else if(path==='/api/google-drive/upload'){
      assert.equal(b.revision,docRevision);assert.equal(b.kind,'contract');
      assert.match(b.name,/Договор № 1\/МТ Иванова \(МТ(?:26)?\)\.docx$/,'Drive receives the original slash and archive short name');
      assert.doesNotMatch(b.name,/[∕_]/);
      assert.deepEqual(b.path,['СЗН','Иванова А. И.']);
      assert(b.paragraphs.some(p=>p.includes('Иванова'))&&b.rows.length===1);
      const id='SYNTHETIC_CONTRACT_1';
      contractLinks=[{deal:b.deal,file:id,state:'ready'}];out={id,contractLinks};
    }else if(path==='/api/google-drive/contract-unlink'){
      assert.equal(b.file,contractLinks[0].file);contractLinks=[];out={contractLinks};
    }else if(path==='/api/google-drive/contract-link'){
      assert.match(b.url,/EXISTING_CONTRACT/);assert(b.paragraphs.length>2);
      contractLinks=[{deal:b.deal,file:'EXISTING_CONTRACT',state:'ready'}];out={contractLinks};
    }else if(path==='/api/google-drive/status'){out={connected:true,bindings};
    }else if(path==='/api/google-drive/budget-issues'){
      assert.equal(req.method(),'GET');out={issues:budgetIssues};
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
    else if(path==='/api/notifications')out=[];
    else throw Error('Unexpected API path '+path);
    await route.fulfill({json:out});
  });
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00Z'));
  await page.goto(base+'/#view=home');await page.locator('.topbar').waitFor();
  return {page,context,calls,errors,data:()=>data,docs:()=>docs,setBudgetIssues:issues=>{budgetIssues=structuredClone(issues);}};
}
async function waitForSaved(page){await page.waitForFunction(()=>!document.querySelector('#saveState')?.textContent.includes('Сохраняю'));}

try{
  {
    const sample=await setup('admin',390),page=sample.page;
    try{
      await page.locator('[data-view=docs]').click();
      await page.locator('[data-folder="mant-pearl"]').click();
      await page.locator('[data-year="2026"]').click();
      await page.locator('[data-document-sync]').getByText('Сохранено на сайте',{exact:true}).waitFor();
      await page.locator('[data-project-links]').click();
      const dialog=page.locator('dialog.document-links');
      await dialog.locator('select').first().selectOption('p1');
      await dialog.locator('select').last().selectOption('mant-mt');
      await dialog.getByText('Проверить связи',{exact:true}).click();
      const apply=dialog.getByText('Связать проект и переместить дубликат в корзину');
      await apply.waitFor();
      assert.equal(await apply.isEnabled(),false);
      await dialog.locator('input').fill('Старая карточка');
      assert.equal(await apply.isEnabled(),true);
      await dialog.locator('select').last().selectOption('');
      assert.equal(await apply.count(),0);
      await page.keyboard.press('Escape');
      await page.locator('[data-folder=""]').click();
      await page.locator('[data-folder="mant-mt"]').click();
      await page.locator('[data-folder-edit]').click();
      await page.getByText('Год после переименования',{exact:false}).first().waitFor();
      await page.locator('[data-drive-field]').getByText('Выбрать существующую папку').click();
      await dialog.locator('select').selectOption('NEXT_FOLDER_TEST');
      await dialog.getByText('Подставить ссылку').click();
      assert.match(await page.locator('[name=driveFolder]').inputValue(),/NEXT_FOLDER_TEST$/);
      assert.equal(sample.calls.filter(x=>x.path.endsWith('/upload')||x.body.apply).length,0);
      assert.deepEqual(sample.errors,[]);
    }finally{await sample.context.close();}
  }
  {
    const group=await setup('admin',390),page=group.page;
    try{
      await page.locator('[data-view=docs]').click();
      await page.locator('[data-folder="mant-pearl"]').click();
      await page.locator('[data-folder-edit]').click();
      await page.locator('[data-folder-delete]').click();
      assert.match(await page.locator('[data-card-error]').innerText(),/сметы/);
      await page.keyboard.press('Escape');
      await page.locator('[data-folder=""]').click();
      await page.locator('[data-folder="mant-meetings"]').click();
      await page.locator('[data-folder-edit]').click();
      page.removeAllListeners('dialog');page.once('dialog',dialog=>dialog.dismiss());
      await page.locator('[data-folder-delete]').click();
      assert.ok(await page.locator('[data-folder-form]').isVisible());
      page.once('dialog',dialog=>dialog.accept());
      await page.locator('[data-folder-delete]').click();
      await page.locator('[data-folder-new]').waitFor();
      assert.equal(await page.locator('[data-folder="mant-meetings"]').count(),0);
      assert.equal(group.docs().documentTrash[0].entityId,'mant-meetings');
      assert.equal(group.docs().documentHistory.at(-1).action,'trashed');
      await page.reload();
      await page.locator('[data-document-tool=trash]').click();
      await page.locator('[data-restore-document]').click();
      await page.locator('[data-folder="mant-meetings"]').waitFor({state:'attached'});
      assert.equal(group.docs().documentHistory.at(-1).action,'restored');
      assert.equal(group.docs().folders.filter(x=>x.id==='mant-meetings').length,1);
      assert.deepEqual(group.errors,[]);
      console.log('PASS mobile: protected populated folder, cancel, trash and restore');
    }finally{await group.context.close();}
  }
  const mobile=await setup('admin',390),r=mobile.page;
  await r.locator('[data-view="docs"]').click();
  await r.locator('[data-folder]').first().waitFor();
  assert.equal(await r.locator('[data-folder]').count(),20);
  if(shotDir)await r.screenshot({path:resolve(shotDir,'folders-mobile.png'),fullPage:true});
  await r.locator('[data-doc-org="МАНТ"]').click();
  assert.equal(await r.locator('[data-folder]').count(),11);
  await r.locator('[data-folder="mant-mt"]').click();
  await r.locator('[data-new-deal]').click();
  await r.locator('[data-k="name"]').fill('Организация');
  await r.locator('[data-back]').click();
  assert.equal(await r.locator('[data-f="folderId"]').inputValue(),'mant-mt');
  await r.locator('[data-new-exec]').click();
  await r.locator('[data-kind="npd"]').click();
  await r.locator('[data-k="fio"]').fill('Иванова Анна Ивановна');
  await r.locator('[data-back]').click();
  await r.locator('[data-step="2"]').click();
  await r.locator('[data-f="number"]').fill('1/МТ');
  await r.locator('[data-f="date"]').fill('2026-09-20');
  await r.locator('[data-f="deadline"]').fill('2026-10-31');
  await r.locator('[data-f="subject"]').fill('Проведение мастер-класса в рамках межвузовского фестиваля «Жемчужина мира»');
  await r.locator('[data-f="period"]').fill('с 20 сентября по 31 октября 2026 г.');
  await r.locator('[data-it="name"]').fill('Мастер-класс');
  await r.locator('[data-it="price"]').fill('1000');
  await r.locator('[data-step="3"]').click();
  const expected='2026.09.20 Договор № 1/МТ Иванова (МТ).docx';
  await r.getByText(expected,{exact:true}).waitFor();
  await r.evaluate(()=>document.fonts.ready);
  for(const width of [320,390,820,1366]){
    await r.setViewportSize({width,height:960});
    // Resizing can place the last pointer position over Delete. Measure the
    // normal state deliberately, after its color transition has settled.
    await r.mouse.move(0,0);
    await r.waitForFunction(()=>{
      const button=document.querySelector('.docs-page > .page-head [data-del]');
      return button&&!button.matches(':hover')&&getComputedStyle(button).color==='rgb(164, 31, 50)';
    });
    const layout=await r.locator('.docs-page > .page-head').evaluate(header=>{
      const bounds=header.getBoundingClientRect();
      const measure=button=>{
        const range=document.createRange();
        range.selectNodeContents(button);
        const box=button.getBoundingClientRect();
        return {lines:new Set([...range.getClientRects()].map(rect=>rect.top)).size,
          fits:box.left>=bounds.left-1 && box.right<=bounds.right+1,
          top:Math.round(box.top),left:box.left,right:box.right,bottom:box.bottom,
          color:getComputedStyle(button).color};
      };
      return [...header.querySelectorAll('button')].map(measure);
    });
    if(width<=390){
      assert.ok(await r.locator('.view-tabs .tab').evaluateAll(tabs=>tabs.every(t=>t.scrollWidth<=t.clientWidth+1)),
        'bottom navigation shows every label at '+width);
    }
    assert.equal(layout.length,2);
    const [copy,remove]=layout;
    assert.ok(layout.every(b=>b.fits && b.lines===1),'whole action labels at '+width);
    assert.ok(remove.left>=copy.right || remove.top>=copy.bottom-1,'actions do not overlap at '+width);
    assert.equal(remove.color,'rgb(164, 31, 50)');
    assert.notEqual(copy.color,remove.color);
    if(width===1366)assert.equal(copy.top,remove.top,'desktop actions share one row');
  }
  await r.setViewportSize({width:390,height:960});

  assert.ok(await r.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'filenames fit mobile');
  if(shotDir){await r.locator('[data-out]').scrollIntoViewIfNeeded();await r.screenshot({path:resolve(shotDir,'filenames-mobile.png'),fullPage:true});}
  const pending=r.waitForEvent('download');await r.locator('[data-make="contract"]').click();
  const download=await pending;assert.equal(download.suggestedFilename(),expected.replace('/','∕'));assert.equal(await download.failure(),null);
  await r.locator('[data-make-drive="contract"]').click();
  const docLink=r.getByRole('link',{name:'Открыть связанный договор'});
  await docLink.waitFor();
  assert.match(await docLink.getAttribute('href'),/SYNTHETIC_CONTRACT_1/);
  await r.locator('[data-step="2"]').click();
  await r.locator('[data-it="price"]').fill('2399');
  await r.waitForResponse(async res=>{
    if(!res.url().endsWith('/api/docs')||res.request().method()!=='POST')return false;
    const changes=Object.values(res.request().postDataJSON().contractUpdates||{});
    return changes.some(c=>c.paragraphs?.some(p=>p.replace(/\s/g,'').includes('2399')));
  });
  assert.equal(mobile.calls.filter(c=>c.path==='/api/google-drive/upload').length,1);
  await r.locator('[data-step="3"]').click();
  await r.locator('[data-unlink-contract]').click();
  await r.getByText('Привязать существующий Google Документ',{exact:true}).click();
  await r.locator('[data-contract-url]').fill('https://docs.google.com/document/d/EXISTING_CONTRACT/edit');
  await r.locator('[data-link-contract]').click();await docLink.waitFor();
  assert.match(await docLink.getAttribute('href'),/EXISTING_CONTRACT/);

  await r.locator('[data-back]').click();
  await r.locator('[data-year="2026"]').click();
  assert.equal(await r.locator('[data-deal]').count(),1);
  await r.reload();await r.locator('[data-deal]').waitFor();
  assert.equal(await r.locator('[data-deal]').count(),1,'folder/year context survives reload');
  await r.locator('[data-folder-edit]').click();
  assert.match(await r.locator('[name=driveFolder]').inputValue(),/ORIGINAL_FOLDER_2026$/);
  await r.locator('[name="code"]').fill('МТ26');
  await r.locator('[name="name"]').fill('Многоликий Татарстан — проверка');
  await r.locator('[name="startDate"]').fill('2026-09-01');
  await r.locator('[name="endDate"]').fill('2026-11-30');
  await r.locator('[name="contractName"]').fill('обновленной фотовыставки');
  await r.locator('[data-folder-form] [type=submit]').click();
  await r.locator('[data-deal]').click();
  await r.locator('[data-step="2"]').click();
  assert.equal(await r.locator('[data-f="date"]').inputValue(),'2026-09-20','manual date is not overwritten by newly filled project dates');
  assert.equal(await r.locator('[data-f="deadline"]').inputValue(),'2026-10-31');
  assert.equal(await r.locator('[data-f="subject"]').inputValue(),'Проведение мастер-класса в рамках межвузовского фестиваля «Жемчужина мира»','manual wording remains verbatim after renaming the project');
  await r.locator('[data-step="3"]').click();
  await r.getByText(expected.replace('(МТ)','(МТ26)'),{exact:true}).waitFor();
  await r.locator('[data-step="1"]').click();
  await r.locator('[data-f="folderId"]').selectOption('ckd-dictation');
  await r.locator('[data-back]').click();
  assert.equal(await r.locator('[data-deal]').count(),0,'moved deal leaves former folder');
  await r.locator('[data-doc-org="ЦКД"]').click();
  await r.locator('[data-folder="ckd-dictation"]').click();
  assert.equal(await r.locator('[data-deal]').count(),1,'moved deal appears in destination');
  await r.locator('[data-folder=""]').click();
  await r.locator('[data-folder-new]').click();
  assert.equal(await r.locator('[name=driveFolder]').isVisible(),false);
  await r.locator('[name="name"]').fill('Новый проект');
  await r.locator('[name="code"]').fill('НП');
  await r.locator('[data-folder-form] [type=submit]').click();
  await r.waitForFunction(()=>document.querySelector('[data-folder-edit]'));
  await r.waitForTimeout(700);
  assert.ok(mobile.docs().folders.some(f=>f.name==='Новый проект'&&f.organization==='ЦКД'));
  assert.equal(mobile.docs().deals.length,1);
  assert.equal(mobile.docs().deals[0].folderId,'ckd-dictation');
  assert.ok(await r.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'folder view fits mobile');
  assert.deepEqual(mobile.errors,[]);
  console.log('PASS document folders: navigation, years, rename, move, persistence and exact download name');
  await r.locator('[data-folder=""]').click();
  await r.locator('[data-doc-org="МАНТ"]').click();
  await r.locator('[data-folder-new]').click();
  const form=r.locator('[data-folder-form]'),url=id=>'https://drive.google.com/drive/folders/'+id;
  await form.locator('[name=name]').fill('Фестиваль');
  await form.locator('[name=year]').fill('2027');
  await form.locator('[name=driveFolder]').fill(url('INACCESSIBLE_FOLDER'));
  await form.locator('[type=submit]').click();
  await form.getByText('Нет прав редактора в папке проекта.').waitFor();
  assert.equal(mobile.docs().folders.filter(f=>f.name==='Фестиваль').length,0);
  await form.locator('[name=driveFolder]').fill(url('FESTIVAL_FOLDER_2027')+'?usp=sharing');
  await form.locator('[type=submit]').click();
  await r.locator('[data-folder-edit]').waitFor();
  const festival=mobile.docs().folders.find(f=>f.name==='Фестиваль');
  assert(festival.profiles['2027']);
  await r.reload();await r.locator('[data-folder-edit]').click();
  assert.equal(await form.locator('[name=driveFolder]').inputValue(),url('FESTIVAL_FOLDER_2027'));
  await r.locator('[data-card-year]').fill('2028');await r.locator('[data-card-year-open]').click();
  assert.equal(await form.locator('[name=driveFolder]').inputValue(),'');
  await r.locator('[data-card-year]').fill('2027');await r.locator('[data-card-year-open]').click();
  await form.locator('[name=driveFolder]').fill('');await form.locator('[type=submit]').click();
  await r.locator('[data-folder-edit]').click();assert.equal(await form.locator('[name=driveFolder]').inputValue(),'');
  console.log('PASS annual Drive field: existing binding, new project, rejected folder, retry, reload, year boundaries and detach');
  await form.locator('[name=code]').fill('Не сохранять');
  r.removeAllListeners('dialog');r.once('dialog',d=>d.dismiss());
  await r.getByRole('button',{name:'Закрыть карточку проекта'}).click();
  assert.equal(await form.locator('[name=code]').inputValue(),'Не сохранять');
  r.on('dialog',d=>d.accept());await r.keyboard.press('Escape');
  await form.waitFor({state:'detached'});
  assert.equal(await r.locator('[data-folder-edit]').evaluate(el=>el===document.activeElement),true);
  const picker=r.locator('[data-budget-year-form]');
  await r.getByText('Выбрать год сметы',{exact:true}).click();
  assert.equal(await picker.locator('button').isDisabled(),true);
  await picker.locator('input').fill('2031');
  await picker.getByRole('button',{name:'Создать смету за 2031 год'}).click();
  await r.locator('[data-budget-back]').click();
  await r.getByText('Выбрать год сметы',{exact:true}).click();await picker.locator('input').fill('2031');
  await picker.getByRole('button',{name:'Открыть смету за 2031 год'}).click();
  await r.locator('[data-budget-back]').click();await r.waitForTimeout(650);
  assert.equal(mobile.docs().estimates.filter(e=>e.folderId===festival.id&&e.year==='2031').length,1);
  for(const size of [{width:390,height:800},{width:1366,height:810},{width:1920,height:960},{width:320,height:600}]){
    await r.setViewportSize(size);
    const pageWidth=await r.locator('#main').evaluate(el=>el.clientWidth);
    const docsWidth=await r.locator('.main-scroll.docs-page').evaluate(el=>el.getBoundingClientRect().width);
    assert(Math.abs(pageWidth-docsWidth)<=1,'Documents should fill the available workspace');
    await r.locator('[data-folder-edit]').click();
    const body=r.locator('.card-window-body'),cross=r.locator('.project-card-window .window-close');
    const spacing=await form.locator('[name=name]').evaluate(input=>{
      const field=input.closest('label');
      const caption=field.querySelector('span').getBoundingClientRect();
      const next=field.nextElementSibling.getBoundingClientRect();
      return {labelGap:input.getBoundingClientRect().top-caption.bottom,fieldGap:next.top-field.getBoundingClientRect().bottom};
    });
    assert(spacing.labelGap>=0&&spacing.labelGap<=7,'Keep the caption with its input');
    assert(spacing.fieldGap>=24,'Leave space before the next field');
    await form.locator('[name=signerEnabled]').check();
    assert(await form.locator('[name=signerName]').isVisible());
    await form.locator('[name=signerEnabled]').uncheck();
    assert.equal(await form.locator('[name=signerName]').isVisible(),false);
    await body.evaluate(el=>el.scrollTop=el.scrollHeight);
    assert(await body.evaluate(el=>el.scrollWidth<=el.clientWidth));
    const top=await cross.boundingBox(),save=await form.locator('[type=submit]').boundingBox();
    assert(top.y>=0&&top.width>=44&&save.y+save.height<=size.height);
    if(shotDir)await r.screenshot({path:resolve(shotDir,'project-card-'+size.width+'.png'),animations:'disabled'});
    await cross.click();
  }
  await r.setViewportSize({width:390,height:960});
  await r.locator('#mobileMenu').click();await r.locator('[data-menu-action=project]').click();
  await r.locator('.modal .window-close').click();
  await r.locator('#mobileMenu').click();await r.locator('[data-menu-action=project]').click();
  const wizard=r.locator('.wizard-step[data-step="1"]');
  await wizard.locator('#prName').fill('Новый проект с Диском');
  await wizard.locator('#prStart').fill('2028-01-20');
  await wizard.locator('[name=driveFolder]').fill(url('BOARD_FOLDER_2028'));
  await r.locator('[data-next]').click();await r.locator('[data-next]').click();await r.locator('[data-create]').click();
  await r.waitForFunction(()=>!document.querySelector('.modal-backdrop'));
  const boardProject=mobile.data().projects.find(p=>p.name==='Новый проект с Диском');
  const boardFolder=mobile.docs().folders.find(f=>f.workspaceProjectId===boardProject.id);
  assert(boardFolder.profiles['2028']);
  assert(!JSON.stringify(boardProject).includes('BOARD_FOLDER_2028'));
  const inspector=r.locator('#inspector [name=driveFolder]');
  await inspector.waitFor({state:'attached'});
  assert.equal(await inspector.inputValue(),url('BOARD_FOLDER_2028'));

  assert(mobile.calls.some(call=>call.body?.driveBinding?.project===boardFolder.id&&call.body.driveBinding.folder==='BOARD_FOLDER_2028'));
  assert.deepEqual(mobile.errors,[]);
  console.log('PASS main project wizard binds the folder for the year of project start');
  const removalBudget=mobile.docs().estimates.find(entry=>entry.year==='2031');
  const removalDeal=mobile.docs().deals[0];
  await r.goto(base+'/#view=docs&folder='+removalBudget.folderId+'&estimate='+removalBudget.id);
  await r.reload();await r.getByRole('button',{name:'Удалить смету с сайта'}).click();
  await r.locator('[data-folder-edit]').waitFor();
  assert(!mobile.docs().estimates.some(e=>e.id===removalBudget.id));
  assert(mobile.docs().deals.some(d=>d.id===removalDeal.id));
  await r.goto(base+'/#view=docs&deal='+removalDeal.id);
  await r.reload();await r.getByRole('button',{name:'Удалить договор с сайта'}).click();
  await r.locator('[data-folder-edit]').waitFor();
  assert(!mobile.docs().deals.some(d=>d.id===removalDeal.id));
  console.log('PASS removing a budget preserves deals, deleting a deal returns to its project');
  await mobile.context.close();
  const windows=await setup(),w=windows.page;
  await w.locator('[data-view=docs]').click();
  await w.locator('[data-open-drive]').click();
  const issuesPanel=w.getByRole('region',{name:'Проверка связанных смет'});
  await issuesPanel.getByText('Нет смет с зафиксированными ошибками.',{exact:true}).waitFor();
  assert.equal(await issuesPanel.getByRole('link').count(),0);
  await w.locator('.drive-manager .window-close').click();
  await w.locator('.drive-manager').waitFor({state:'detached'});
  await w.locator('[data-folder="mant-mt"]').click();
  // Default documents also contain the seeded Pearl estimate; wait for this project.
  const budgetSaved=w.waitForResponse(res=>res.url().endsWith('/api/docs')&&res.request().method()==='POST'&&res.request().postDataJSON().data.estimates?.some(e=>e.folderId==='mant-mt'));
  await w.locator('[data-new-estimate]').click();await budgetSaved;
  const issueEstimate=windows.docs().estimates.find(e=>e.folderId==='mant-mt'),issueFolder=windows.docs().folders.find(f=>f.id===issueEstimate.folderId);
  await w.locator('[data-budget-back]').click();
  const issueMessage='В Google Документе дважды указан номер позиции 1.1.';
  windows.setBudgetIssues([
    {id:issueEstimate.id,project:issueEstimate.folderId,year:issueEstimate.year,title:'Смета <проверка>',error:issueMessage,available:true},
    {id:'missing-estimate',project:issueEstimate.folderId,year:issueEstimate.year,title:'Удалённая смета',error:'Смета не найдена.',available:false}
  ]);
  await w.locator('[data-open-drive]').click();
  await issuesPanel.getByText('Требуют внимания: 2',{exact:true}).waitFor();
  assert.equal(await issuesPanel.locator('strong').first().textContent(),issueFolder.name+' · '+issueEstimate.year+' · Смета <проверка>');
  await issuesPanel.getByText(issueMessage,{exact:true}).waitFor();
  await issuesPanel.getByText('Смета не найдена.',{exact:true}).waitFor();
  const issueLink=issuesPanel.getByRole('link',{name:'Открыть смету',exact:true});
  assert.equal(await issueLink.count(),1,'only an available estimate has an open link');
  assert.deepEqual(Object.fromEntries(new URLSearchParams((await issueLink.getAttribute('href')).slice(1))),{view:'docs',folder:issueEstimate.folderId,year:issueEstimate.year,estimate:issueEstimate.id});
  await issueLink.click();await w.locator('.drive-manager').waitFor({state:'detached'});
  await w.locator('[data-budget-back]').waitFor();
  assert.equal(new URLSearchParams(new URL(w.url()).hash.slice(1)).get('estimate'),issueEstimate.id);
  assert.equal(await w.locator('[data-budget-field=year]').inputValue(),issueEstimate.year);
  await w.locator('[data-budget-back]').click();
  const unavailableIssues=route=>route.fulfill({status:503,json:{error:'Временная ошибка проверки'}});
  await w.route('**/api/google-drive/budget-issues',unavailableIssues);
  await w.locator('[data-open-drive]').click();
  await issuesPanel.getByText('Не удалось загрузить результаты сверки. Откройте карточку сметы или повторите позже.',{exact:true}).waitFor();
  await w.locator('.drive-manager .window-close').click();
  await w.locator('.drive-manager').waitFor({state:'detached'});
  await w.unroute('**/api/google-drive/budget-issues',unavailableIssues);
  console.log('PASS linked budget issues: empty state, exact errors, available links, estimate navigation and request failure');
  await w.goto(base+'/#view=board');
  await w.locator('.board8-head [data-back]').waitFor();
  await w.locator('[data-perspective=multi]').click();await w.locator('[data-projects]').click();
  await w.getByRole('dialog',{name:'Проекты на доске'}).getByRole('button',{name:'Закрыть окно'}).click();
  assert(await w.locator('.board8-head [data-back]').isVisible());
  await w.setViewportSize({width:390,height:800});
  const boardBack=await w.locator('.board8-head [data-back]').boundingBox();
  assert(boardBack.x<50&&boardBack.y<60);
  await w.locator('.board8-head [data-back]').click();
  await w.route('**/api/letter*',route=>route.fulfill({json:[]}));
  await w.goto(base+'/letters.html');await w.locator('[data-tab=library]').click();
  await w.reload();
  assert.equal(await w.locator('[data-tab=library]').getAttribute('aria-selected'),'true');
  await w.locator('[data-tab=pending]').click();await w.getByText('Писем на согласовании нет').waitFor();
  await w.locator('[data-search]').fill('Волонтёры');await w.getByRole('button',{name:'Сбросить фильтры'}).click();
  assert.equal(await w.locator('[data-search]').inputValue(),'');
  await w.locator('[data-tab=library]').click();
  await w.locator('[data-upload]').click();
  const letter=w.getByRole('dialog',{name:'Добавить макет'});
  await letter.getByRole('button',{name:'Закрыть окно'}).click();
  await letter.waitFor({state:'detached'});
  assert.deepEqual(windows.errors,[]);
  await windows.context.close();
  console.log('PASS close controls in Google Drive, board and letters');
}finally{await browser.close();await new Promise(r=>server.close(r));}
