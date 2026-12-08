// Isolated conflict UI + real upload module, with synthetic Google API responses.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=resolve(import.meta.dirname,'../docs');
const styles=(await readFile(resolve(root,'index.html'),'utf8')).match(/<link\b[^>]*rel="stylesheet"[^>]*>/g).join('');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/test.html'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+styles+'<button id="start">Сохранить</button>');return;}
  const file=resolve(root,'.'+decodeURIComponent(path));if(!file.startsWith(root+'/'))throw Error();
  res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));
 }catch{res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const screenshotDir=process.env.JOURNEY_SCREENSHOTS;if(screenshotDir)await mkdir(screenshotDir,{recursive:true});
try{
 for(const width of [320,390,1440]){
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[],uploads=[];
  const name='2026.09.20 Счет № 01-26/МТ ИП Иванов И. И. (МТ).docx';
  let canReplace=true,secondConflict=false;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/api/me')return route.fulfill({json:{team:true,setup:false}});
   if(path==='/api/google-drive/status')return route.fulfill({json:{connected:true,bindings:[{project:'p',year:'2026'}]}});
   assert.equal(path,'/api/google-drive/upload');
   const body=route.request().postDataJSON();uploads.push(body);
   if(!body.resolveConflict||(secondConflict&&body.resolveConflict.version==='version-one'))return route.fulfill({status:409,json:{error:'В этом файле есть ручные изменения.',code:'drive_file_changed',conflict:{file:'existing-file-001',version:body.resolveConflict?'version-two':'version-one',name,canReplace}}});
   assert.equal(body.resolveConflict.file,'existing-file-001');
   await route.fulfill({json:{id:'saved-file-002',name,kind:'invoice',documentId:'d',updated:true}});
  });
  await page.goto(base+'/test.html');
  await page.evaluate(async name=>{
   const {saveToDrive}=await import('/google-drive.js');
   window.saved=[];window.addEventListener('document-drive-saved',e=>window.saved.push(e.detail));
   document.querySelector('#start').onclick=()=>{window.outcome='pending';saveToDrive(new Blob(['generated']),'2026.09.20 Счет № 01-26/МТ ИП Иванов И. И. (МТ).docx','p',2026,{deal:'d',kind:'invoice',revision:2,path:['ИП Иванов И. И.']}).then(x=>window.outcome=x).catch(e=>window.outcome=e.message);};
  },name);
  await page.locator('#start').click();await page.getByRole('dialog').waitFor();
  assert.equal(await page.locator('[data-choice="copy"]').textContent(),'Сохранить отдельную копию');
  assert.equal(await page.getByRole('link',{name:'Открыть файл ↗'}).getAttribute('href'),'https://drive.google.com/file/d/existing-file-001/view');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'conflict fits viewport '+width);
  const bounds=await page.getByRole('dialog').boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width);
  if(screenshotDir)await page.screenshot({path:resolve(screenshotDir,'drive-conflict-'+width+'.png')});
  await page.locator('[data-choice="copy"]').click();await page.waitForFunction(()=>window.outcome?.id==='saved-file-002');
  assert.equal(uploads.at(-1).resolveConflict.action,'copy');assert.equal(uploads.at(-1).name,name);assert.equal(await page.evaluate(()=>window.saved.length),1);
  const count=uploads.length;
  await page.locator('#start').click();await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');
  await page.waitForFunction(()=>typeof window.outcome==='string'&&window.outcome.includes('отменено'));
  assert.equal(uploads.length,count+1,'cancel sends no replacement request');assert.equal(await page.evaluate(()=>window.saved.length),1);
  secondConflict=true;
  await page.locator('#start').click();await page.locator('[data-choice="replace"]').click();await page.getByRole('dialog').waitFor();
  await page.locator('[data-choice="replace"]').click();await page.waitForFunction(()=>window.outcome?.id==='saved-file-002');
  assert.equal(uploads.at(-1).resolveConflict.version,'version-two','new external change requires another concrete review');
  canReplace=false;secondConflict=false;
  await page.locator('#start').click();await page.getByRole('dialog').waitFor();assert.equal(await page.locator('[data-choice="replace"]').count(),0,'nonreplaceable originals only allow copy or cancel');await page.locator('[data-choice="cancel"]').first().click();
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS Drive conflict UI: 320/390/1440, original-file link, explicit copy/replace, cancel/Escape, changed-version recheck, sync event, no accidental overwrite');
}finally{await browser.close();await new Promise(r=>server.close(r));}
