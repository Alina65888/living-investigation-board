// Real browser storage client; all workspace responses are synthetic and local.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=resolve(import.meta.dirname,'../docs');
const server=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');if(url.pathname==='/queue-test.html'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><title>Isolated workspace queue QA</title>');return;}const path=resolve(root,'.'+decodeURIComponent(url.pathname));if(!path.startsWith(root+'/'))throw Error();res.setHeader('Content-Type',extname(path)==='.js'?'text/javascript':'application/octet-stream');res.end(await readFile(path));}catch{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const me={name:'Администратор Тест',email:'queue@example.test',role:'admin',active:true};
const fixture=()=>({projects:[{id:'p1',name:'Исходный проект',description:'Исходное описание'}],organizations:[],tasks:[],stages:[],milestones:[],relations:[],events:[],archive:[],meta:{demo:false}});
try{
  for(const collide of [false,true]){
    const context=await browser.newContext(),page=await context.newPage(),errors=[],requests=[];page.on('pageerror',error=>errors.push(error.message));
    let release,firstStarted,revision=1,current=fixture();
    const held=new Promise(resolve=>release=resolve),started=new Promise(resolve=>firstStarted=resolve);
    await page.route('**/api/**',async route=>{
      const request=route.request(),path=new URL(request.url()).pathname;let body;try{body=request.postDataJSON();}catch{}
      if(path==='/api/me'){await route.fulfill({json:{team:true,me,setup:false}});return;}
      assert.equal(path,'/api/workspace');
      if(!body){await route.fulfill({json:{data:current,revision,me,team:[me]}});return;}
      requests.push(structuredClone(body));assert.equal(body.revision,revision,'queued write must use latest acknowledged revision');
      if(requests.length===1){
        firstStarted();await held;current=structuredClone(body.data);
        current.projects.push({id:'remote-project',name:'Проект другого участника'});
        if(collide)current.projects[0].name='Название другого участника';
      }else{
        assert.equal(collide,false,'conflict must stop subsequent writes');
        assert.ok(body.data.projects.some(project=>project.id==='remote-project'),'next queued payload retains remote project from first acknowledgement');
        assert.equal(body.data.projects[0].description,'Описание введено во время сохранения');
        current=structuredClone(body.data);
      }
      revision++;await route.fulfill({json:{data:current,revision,me,team:[me]}});
    });
    await page.goto(base+'/queue-test.html');
    await page.evaluate(async()=>{window.store=await import('/workspace-store.js');window.workspace=await window.store.loadWorkspace();window.results=[];});
    await page.evaluate(()=>{window.workspace.projects[0].name='Первое локальное название';window.firstSave=window.store.saveWorkspace(window.workspace).then(()=>window.results.push({write:1,ok:true}),error=>window.results.push({write:1,ok:false,status:error.status,message:error.message}));});
    await started;
    await page.evaluate(collide=>{if(collide)window.workspace.projects[0].name='Новое название во время сохранения';else window.workspace.projects[0].description='Описание введено во время сохранения';window.secondSave=window.store.saveWorkspace(window.workspace).then(()=>window.results.push({write:2,ok:true}),error=>window.results.push({write:2,ok:false,status:error.status,message:error.message}));},collide);
    release();await page.evaluate(()=>Promise.all([window.firstSave,window.secondSave]));
    const result=await page.evaluate(()=>({state:window.workspace,results:window.results,conflict:window.store.hasConflict(),pending:window.store.isPending()}));
    if(collide){assert.equal(requests.length,1);assert.equal(result.conflict,true);assert.equal(result.results.find(result=>result.write===1).status,409);assert.equal(result.results.every(result=>!result.ok),true);assert.equal(result.state.projects[0].name,'Новое название во время сохранения','conflict preserves newer local typing');}
    else{assert.equal(requests.length,2);assert.equal(result.conflict,false);assert.equal(result.results.every(result=>result.ok),true);assert.equal(result.state.projects[0].name,'Первое локальное название');assert.equal(result.state.projects[0].description,'Описание введено во время сохранения');assert.ok(result.state.projects.some(project=>project.id==='remote-project'));assert.equal(revision,3);}
    assert.equal(result.pending,false);assert.deepEqual(errors,[]);await context.close();
  }
  console.log('PASS workspace browser queue: queued writes retain remote projects and later typing; same-field in-flight conflict blocks further writes without discarding local input.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
