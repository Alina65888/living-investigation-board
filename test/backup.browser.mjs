// Real PHP API + isolated SQLite data + browser UI. No production service calls.
import assert from 'node:assert/strict';
import {mkdtemp,cp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {createServer} from 'node:net';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const repo=resolve(import.meta.dirname,'..'),dir=await mkdtemp(join(tmpdir(),'hq-backup-browser-'));
const socket=createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
const php=process.env.PHP_BINARY||'php';
await cp(join(repo,'server/public/api'),join(dir,'api'),{recursive:true,filter:path=>!/(?:config\.php|config\.deploy\.php|google-drive\.local\.php)$/.test(path)});
await writeFile(join(dir,'api/config.php'),`<?php return ['admin_email'=>'boss@example.test','db'=>['driver'=>'sqlite','path'=>${JSON.stringify(join(dir,'test.sqlite'))}],'data_dir'=>${JSON.stringify(join(dir,'private'))}];`);
await writeFile(join(dir,'router.php'),`<?php $path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);if(str_starts_with($path,'/api/')){require __DIR__.'/api/index.php';return true;}if($path==='/backup-test.html'){header('Content-Type: text/html; charset=utf-8');echo '<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Backup test</title></head><body><main>Изолированный тест резервной копии</main></body></html>';return true;}return false;`);
const child=spawn(php,['-S',`127.0.0.1:${port}`,'-t',join(repo,'docs'),join(dir,'router.php')],{stdio:['ignore','pipe','pipe']});let log='';child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
let browser;
try{
  const base=`http://127.0.0.1:${port}`;
  for(let n=0;;n++){try{const r=await fetch(base+'/api/me');if(r.ok)break;}catch{}if(n>80)throw Error('PHP test server did not start: '+log);await new Promise(r=>setTimeout(r,75));}
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  const context=await browser.newContext({viewport:{width:1280,height:900}}),api=context.request;
  const call=async(path,data)=>{const r=await api.fetch(base+path,{method:data?'POST':'GET',data});const value=await r.json();assert.equal(r.status(),200,JSON.stringify(value));return value;};
  await call('/api/setup',{email:'boss@example.test',name:'Тестовый руководитель',password:'isolated-password-123'});
  const uploadAsset=async name=>{
    const bytes=await readFile(join(repo,'docs/templates',name+'.docx'));
    const response=await api.post(base+'/api/docs/template-assets',{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','X-HQ-Template':'1'},data:bytes});
    const record=await response.json();assert.equal(response.status(),200,JSON.stringify(record));
    return {...record,name:name+'.docx',updatedAt:'2026-12-01T10:00:00.000Z'};
  };
  const active=await uploadAsset('services'),previous=await uploadAsset('act-npd');
  const workspace={projects:[{id:'p1',name:'Original project'}],tasks:[],stages:[],relations:[],milestones:[],organizations:[],archive:[],events:[]};
  await call('/api/workspace',{action:'sync',syncProtocol:2,revision:0,data:workspace});
  const docs={version:1,paymentSchemaVersion:2,parties:[],folders:[],deals:[{id:'d1',number:'1',subject:'Original document',items:[]}],paymentOrders:[],estimates:[],templates:{services:{...active,previous}}};
  const request={data:docs,revision:0,documentProtocol:2,templateProtocol:1,mutationId:'browser-save-0001'};
  const first=await call('/api/docs',request),retry=await call('/api/docs',request);
  assert.equal(first.revision,1);assert.equal(retry.revision,1);assert.equal(retry.replayed,true,'HTTP replay does not repeat commit');
  const page=await context.newPage();page.on('dialog',dialog=>dialog.accept());
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/backup-test.html');
  const open=()=>page.evaluate(async()=>{const {openBackupManager}=await import('/backup-ui.js');const store=await import('/workspace-store.js');const state=await store.loadWorkspace();openBackupManager({getState:()=>state,restoreProject:async id=>{state.projects.find(project=>project.id===id).archived=false;await store.saveWorkspace(state);},flush:async()=>{},toast:message=>window.lastToast=message,onRestored:result=>window.restored=result,importWorkspace:value=>window.legacy=value});});
  await open();await page.locator('[data-backup-export]').waitFor();
  const download=page.waitForEvent('download');await page.locator('[data-backup-export]').click();const file=await download;
  assert.match(file.suggestedFilename(),/^\d{4}\.\d{2}\.\d{2} Резервная копия Проектная\.json$/);
  const copy=JSON.parse(await readFile(await file.path(),'utf8'));
  assert.equal(copy.format,'proektnaya-site-backup');assert.equal(Object.keys(copy.sections).length,7);
  assert.equal(copy.version,2);assert.equal(copy.sections.documents.templateAssets.length,2,'download contains active and previous template bytes');
  assert.deepEqual(copy.sections.documents.templateAssets.map(row=>row.id).sort(),[active.asset,previous.asset].sort());
  assert.ok(!JSON.stringify(copy).includes('isolated-password-123'));assert.ok(!JSON.stringify(copy).includes('pw_hash'));assert.ok(!copy.sections.drive.tables.google_drive_state.some(x=>x.k==='connection'));
  const replacement=await uploadAsset('invoice-ip'),changed=structuredClone(docs);changed.deals[0].subject='Current edited document';changed.templates={ 'invoice-ip':replacement};await call('/api/docs',{data:changed,revision:1,documentProtocol:2,templateProtocol:1,mutationId:'browser-save-0002'});
  await page.locator('[data-backup-export]').waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('[data-backup-export]').disabled);
  const upload=async value=>{const response=page.waitForResponse(r=>r.url().endsWith('/api/backup/preview'));await page.locator('[data-backup-import]').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});await response;await page.waitForFunction(()=>{const el=document.querySelector('[data-backup-import]');return el&&!el.disabled;});};
  await upload(copy);await page.locator('[data-backup-section][value="documents"]').waitFor();
  assert.match(await page.locator('.backup-section').filter({has:page.locator('[value="documents"]')}).innerText(),/1 шаблонов документов.*2 файлов шаблонов/,'preview describes both saved versions');
  await page.waitForFunction(()=>document.querySelector('[data-backup-restore]')?.disabled===false);await page.locator('[data-backup-section][value="documents"]').check();
  const liveWorkspace=await call('/api/workspace');liveWorkspace.data.projects[0].name='Project edited after preview';await call('/api/workspace',{action:'sync',syncProtocol:2,revision:liveWorkspace.revision,data:liveWorkspace.data});
  await page.locator('[data-backup-restore]').click();await page.waitForFunction(()=>document.querySelector('[data-backup-error]')?.textContent.includes('данные на сайте изменились'));
  assert.equal((await call('/api/docs')).data.deals[0].subject,'Current edited document','stale preview cannot write');
  await upload(copy);await page.locator('[data-backup-section][value="documents"]').waitFor();await page.waitForFunction(()=>document.querySelector('[data-backup-restore]')?.disabled===false);await page.locator('[data-backup-section][value="documents"]').check();
  const staged=await uploadAsset('supply-ip');
  await page.locator('[data-backup-restore]').click();await page.waitForFunction(()=>window.restored?.ok);
  const restored=await call('/api/docs');
  assert.equal(restored.data.deals[0].subject,'Original document','selected section restored despite an unrelated staged upload after preview');
  assert.deepEqual(restored.data.templates,docs.templates,'template references restored with document section');
  for(const entry of [active,previous,replacement,staged]){
    const response=await api.get(base+'/api/docs/template-assets/'+entry.asset);assert.equal(response.status(),200);
    assert.deepEqual(await response.body(),await readFile(join(repo,'docs/templates',entry.name)),'restored and preexisting assets retain exact DOCX bytes');
  }
  assert.equal((await call('/api/workspace')).data.projects[0].name,'Project edited after preview','unselected section unchanged');
  const snapshots=await call('/api/backup/snapshots');assert.ok(snapshots.snapshots.length>=2,'automatic and pre-restore snapshots available');
  const recovery=await call('/api/backup/snapshot?id='+encodeURIComponent(await page.evaluate(()=>window.restored.snapshotId)));
  assert.equal(JSON.parse(recovery.sections.documents.tables.docs[0].data).templates['invoice-ip'].asset,replacement.asset);
  assert.deepEqual(recovery.sections.documents.templateAssets.map(row=>row.id),[replacement.asset],'safety copy embeds the template used immediately before restore');
  await open();await page.waitForFunction(()=>!document.querySelector('[data-backup-import]').disabled);const bad=structuredClone(copy);bad.sections.documents.tables.docs[0].data='{}';await upload(bad);
  await page.waitForFunction(()=>document.querySelector('[data-backup-error]')?.textContent.includes('Контрольная сумма'));
  await page.locator('.backup-window .window-close').click();
  const archivedWorkspace=await call('/api/workspace');archivedWorkspace.data.projects[0].archived=true;await call('/api/workspace',{action:'sync',syncProtocol:2,revision:archivedWorkspace.revision,data:archivedWorkspace.data});
  await open();await page.locator('[data-restore-project="p1"]').click();await page.waitForFunction(()=>window.lastToast==='Проект восстановлен');
  assert.equal((await call('/api/workspace')).data.projects[0].archived,false,'existing archived-project restore remains available in the backup window');
  const anon=await browser.newContext();assert.equal((await anon.request.get(base+'/api/backup')).status(),401);await anon.close();
  const user=await call('/api/team',{email:'member@example.test',name:'Участник',role:'member',active:true});
  const member=await browser.newContext();await member.request.post(base+'/api/login',{data:{email:'member@example.test',password:user.tempPassword}});await member.request.post(base+'/api/password',{data:{next:'member-password-123'}});assert.equal((await member.request.get(base+'/api/backup')).status(),403);await member.close();
  assert.deepEqual(errors,[],'no uncaught UI errors');
  console.log('PASS backup browser: portable active/previous DOCX bytes, template counts, staged-upload isolation, exact restored bytes, recovery templates, actual full download/name, seven sections, no credentials, mutation replay, preview CAS, selective restore, tamper rejection, archived-project restore, anonymous/member guards');
}catch(error){error.message+='\nPHP server: '+log.slice(-6000);throw error;}
finally{await browser?.close();if(child.exitCode===null){const exited=new Promise(r=>child.once('exit',r));child.kill();await exited;}await rm(dir,{recursive:true,force:true});}
