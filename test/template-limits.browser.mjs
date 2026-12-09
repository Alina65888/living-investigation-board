// Real DEFLATE DOCX uploads against the actual app and a disposable team API.
// Package padding is confined to valid XML comments in the reference styles;
// the approved document text, placeholders and relationships are unchanged.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {customer,npd} from './payment-fixtures.mjs';
import {synchronizeProjectDocuments} from '../docs/project-cards.js';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const MiB=1024*1024,root=resolve(import.meta.dirname,'../docs');
const server=createServer(async(req,res)=>{
  try{
    let path=new URL(req.url,'http://localhost').pathname;
    if(path==='/')path='/index.html';
    const file=resolve(root,'.'+decodeURIComponent(path));if(!file.startsWith(root+'/'))throw Error('Invalid path');
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2'})[extname(file)]||'application/octet-stream');
    res.end(await readFile(file));
  }catch{res.statusCode=404;res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const screenshots=process.env.JOURNEY_SCREENSHOTS;if(screenshots)await mkdir(screenshots,{recursive:true});

const crcTable=Uint32Array.from({length:256},(_,n)=>{let value=n;for(let i=0;i<8;i++)value=value&1?0xedb88320^(value>>>1):value>>>1;return value>>>0;});
const crc32=bytes=>{let value=0xffffffff;for(const byte of bytes)value=crcTable[(value^byte)&255]^(value>>>8);return (value^0xffffffff)>>>0;};

// Independent central-directory reader: downloaded files may use STORE or
// DEFLATE. Never use the application's ZIP reader to validate its own output.
function readZip(buffer){
  const zip=Buffer.from(buffer),files={},methods=[];let end=-1;
  for(let offset=zip.length-22;offset>=Math.max(0,zip.length-65557);offset--){
    if(zip.readUInt32LE(offset)===0x06054b50&&offset+22+zip.readUInt16LE(offset+20)===zip.length){end=offset;break;}
  }
  assert(end>=0,'download must contain a complete ZIP directory');
  const count=zip.readUInt16LE(end+10);let offset=zip.readUInt32LE(end+16),expandedBytes=0;
  assert.equal(offset+zip.readUInt32LE(end+12),end);
  for(let index=0;index<count;index++){
    assert.equal(zip.readUInt32LE(offset),0x02014b50);
    const method=zip.readUInt16LE(offset+10),packed=zip.readUInt32LE(offset+20),size=zip.readUInt32LE(offset+24),nameLength=zip.readUInt16LE(offset+28),extraLength=zip.readUInt16LE(offset+30),commentLength=zip.readUInt16LE(offset+32),local=zip.readUInt32LE(offset+42);
    const name=zip.subarray(offset+46,offset+46+nameLength).toString('utf8');
    assert.equal(zip.readUInt32LE(local),0x04034b50);assert.equal(Object.hasOwn(files,name),false);
    const start=local+30+zip.readUInt16LE(local+26)+zip.readUInt16LE(local+28),payload=zip.subarray(start,start+packed);
    assert([0,8].includes(method),'Office ZIP uses a standard compression method');
    const bytes=method===8?inflateRawSync(payload):Buffer.from(payload);
    assert.equal(bytes.length,size,'uncompressed length matches directory for '+name);
    assert.equal(crc32(bytes),zip.readUInt32LE(offset+16),'CRC matches for '+name);
    files[name]=bytes;methods.push(method);expandedBytes+=size;offset+=46+nameLength+extraLength+commentLength;
  }
  assert.equal(offset,end);assert.ok(files['word/document.xml']);assert.ok(files['[Content_Types].xml']);
  return {files,methods,expandedBytes};
}
function wordZip(files,method=8){
  const localParts=[],directory=[];let offset=0;
  for(const [name,value] of Object.entries(files)){
    const filename=Buffer.from(name),bytes=Buffer.from(value),packed=method===8?deflateRawSync(bytes):bytes,crc=crc32(bytes),local=Buffer.alloc(30),central=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(method,8);local.writeUInt32LE(crc,14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(bytes.length,22);local.writeUInt16LE(filename.length,26);
    central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(0x800,8);central.writeUInt16LE(method,10);central.writeUInt32LE(crc,16);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(bytes.length,24);central.writeUInt16LE(filename.length,28);central.writeUInt32LE(offset,42);
    localParts.push(local,filename,packed);directory.push(central,filename);offset+=local.length+filename.length+packed.length;
  }
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(files).length,8);end.writeUInt16LE(Object.keys(files).length,10);end.writeUInt32LE(directory.reduce((sum,part)=>sum+part.length,0),12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...localParts,...directory,end]);
}
const compressedWord=files=>wordZip(files,8);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function withStyleComment(files,comment){
  assert.equal(comment.includes('--'),false,'padding is legal XML comment content');
  const original=files['word/styles.xml'].toString('utf8');assert.ok(original.includes('</w:styles>'));
  return {...files,'word/styles.xml':Buffer.from(original.replace('</w:styles>','<!--'+comment+'--></w:styles>'))};
}
function noisyComment(size){
  // Deterministic incompressible bytes encoded as XML-safe ASCII. This creates
  // a valid DOCX whose physical file size, not only expanded size, exceeds 2 MiB.
  const bytes=Buffer.alloc(size);let state=0x5f17b2a1;
  for(let index=0;index<bytes.length;index++){state^=state<<13;state^=state>>>17;state^=state<<5;bytes[index]=state&255;}
  return bytes.toString('base64');
}
const xmlText=value=>String(value).replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
const paragraphs=files=>[...files['word/document.xml'].toString('utf8').matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)]
  .map(([paragraph])=>[...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g)].map(match=>match[1]===undefined?(match[2]==='tab'?'\t':'\n'):xmlText(match[1])).join(''));
const fieldTokens=files=>[...files['word/document.xml'].toString('utf8').matchAll(/\{\{(?:#|\/)?\w+\}\}/g)].map(([token])=>token).sort();
const assertStyles=(files,expected,label)=>assert.deepEqual(files['word/styles.xml'],expected['word/styles.xml'],label+' retains all reference styles and the legitimate XML comment');
const readDownload=async(page,action)=>{const next=page.waitForEvent('download');await action();const download=await next;assert.equal(await download.failure(),null);return {bytes:await readFile(await download.path()),name:download.suggestedFilename()};};

const me={name:'Администратор Тест',email:'template-limits@example.test',role:'admin',active:true};
const workspace={organizations:[{id:'o',name:'Тест'}],projects:[],stages:[],tasks:[],events:[],relations:[],milestones:[],archive:[],meta:{demo:false}};
// A realistic pre-upgrade registry: all seven approved active Word packages
// plus six distinct previous versions. These are valid legacy stored DOCX
// files, not arbitrary JSON padding. Their base64 alone nearly fills 5 MiB.
const legacyTemplates={};
for(const key of ['services-gph','services','act-npd','supply-ip','services-business','invoice-ip','invoice-org']){
  const bytes=await readFile(resolve(root,'templates',key+'.docx'));
  const current={name:'Рабочий '+key+'.docx',data:bytes.toString('base64'),updatedAt:'2026-10-12T09:00:00.000Z',previous:null};
  if(key!=='services-gph'){
    const files=withStyleComment(readZip(bytes).files,'QA_PREVIOUS_'+key.replaceAll('-','_'));
    current.previous={name:'Предыдущий '+key+'.docx',data:wordZip(files,0).toString('base64'),updatedAt:'2026-10-11T09:00:00.000Z'};
  }
  legacyTemplates[key]=current;
}
let docs={version:1,paymentSchemaVersion:2,paymentOrders:[],subjectDictionary:[],estimates:[],folders:[{id:'f',organization:'МАНТ',name:'Тестовый проект',code:'ТЕСТ'}],parties:[
  {...customer,own:true,ogrn:'1027700132195',address:'г. Казань',signer:'Петрова Анна Ильинична',signerPosition:'председатель'},
  {...npd,npdDate:'2022-01-10',npdNumber:'123456',passport:'0000 000000, выдан 01.01.2020',address:'г. Казань'}
],deals:[{id:'d',folderId:'f',customerId:'c',executorId:'e',type:'services',number:'7/ТЕСТ',date:'2026-03-01',deadline:'2026-03-09',period:'с 1 по 9 марта 2026 г.',city:'Казань',subject:'координатора проекта',subjectMode:'manual',projectOverrides:{subject:true},items:[{id:'i',name:'Руководитель проекта',unit:'услуга',qty:1,price:1000}],paid:false}]};
docs.deals.push({...structuredClone(docs.deals[0]),id:'other',number:'8/ТЕСТ',subject:'технического специалиста'});
docs.templates=structuredClone(legacyTemplates);
synchronizeProjectDocuments(docs);
const initialRegistryBytes=Buffer.byteLength(JSON.stringify(docs));
assert(initialRegistryBytes>4.9*MiB&&initialRegistryBytes<5*MiB,'the existing registry is valid but nearly fills the old shared template/data quota');
const contractLinks=[{deal:'d',party:'e',file:'QA_LINKED_TEMPLATE_CONTRACT',state:'ready',message:'Сохранено.'}];
let revision=0,assetFault='',readFault='',docsFault='',downloadCount=0;
const writes=[],docAttempts=[],assetAttempts=[],calls=[],errors=[],apiErrors=[],assets=new Map(),mutations=new Map();
const context=await browser.newContext({viewport:{width:390,height:960},timezoneId:'Europe/Moscow',reducedMotion:'reduce'}),page=await context.newPage();
page.setDefaultTimeout(20000);
page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());page.on('download',()=>downloadCount++);
await page.route('**/api/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,method=request.method();let body;try{body=request.postDataJSON();}catch{}
  calls.push({path,method});
  try{
    let out;
    if(path==='/api/me'){assert.equal(method,'GET');out={team:true,me,setup:false};}
    else if(path==='/api/workspace'){assert.equal(method,'GET');out={data:workspace,revision:1,me,team:[me]};}
    else if(path==='/api/docs'){
      if(method==='GET')out={data:docs,revision,contractLinks,driveBindings:[]};
      else{
        assert.equal(method,'POST');assert.equal(body.documentProtocol,2);assert.equal(body.templateProtocol,1);
        const encoded=JSON.stringify(body);docAttempts.push({id:body.mutationId,encoded,at:performance.now()});
        if(mutations.has(body.mutationId)){
          assert.equal(encoded,mutations.get(body.mutationId),'lost document responses replay the exact mutation, payload and asset references');
          await route.fulfill({json:{revision,replayed:true,contractLinks,driveBindings:[]}});return;
        }
        assert.equal(body.revision,revision);
        if(docsFault==='cas'){
          docsFault='';docs.deals.find(deal=>deal.id==='other').subject='Правка другого пользователя';revision++;
          await route.fulfill({status:409,json:{error:'Проверочный конфликт версии документов'}});return;
        }
        const dataBytes=Buffer.byteLength(JSON.stringify(body.data));
        // Keep the real 5 MiB registry boundary; assets must solve aggregation
        // without silently increasing the JSON allowance in this mock.
        if(dataBytes>5*MiB){await route.fulfill({status:413,json:{error:'Слишком много данных'}});return;}
        const check=entry=>{assert.equal(entry.data,undefined,'ordinary document saves contain no inline template bytes');assert.ok(assets.has(entry.asset),'every committed template reference already exists');assert.equal(entry.bytes,assets.get(entry.asset).length);if(entry.previous)check(entry.previous);};
        for(const entry of Object.values(body.data.templates))check(entry);
        writes.push({body:structuredClone(body),dataBytes});docs=structuredClone(body.data);revision++;
        mutations.set(body.mutationId,encoded);
        if(docsFault==='lost'){docsFault='';await route.abort('failed');return;}
        out={revision,contractLinks,driveBindings:[]};
      }
    }else if(path==='/api/docs/template-assets'){
      assert.equal(method,'POST');assert.equal(request.headers()['x-hq-template'],'1');
      assert.match(request.headers()['content-type'],/^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document/);
      const bytes=request.postDataBuffer(),id=hash(bytes);assetAttempts.push(id);readZip(bytes);
      if(assetFault==='503'){assetFault='';await route.fulfill({status:503,json:{error:'Проверочный сбой загрузки файла шаблона'}});return;}
      if(assets.has(id))assert.deepEqual(assets.get(id),bytes,'repeating an upload cannot change an immutable asset');else assets.set(id,Buffer.from(bytes));
      if(assetFault==='lost'){assetFault='';await route.abort('failed');return;}
      out={asset:id,bytes:bytes.length};
    }else if(path.startsWith('/api/docs/template-assets/')){
      assert.equal(method,'GET');const id=path.split('/').at(-1);assert.ok(assets.has(id));
      if(readFault===id){readFault='';await route.fulfill({status:503,json:{error:'Проверочный сбой чтения файла шаблона'}});return;}
      await route.fulfill({contentType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',body:assets.get(id)});return;
    }else if(path==='/api/google-drive/status'){assert.equal(method,'GET');out={connected:true,configured:true,bindings:[],generatedFiles:[]};}
    else if(['/api/notifications','/api/problems'].includes(path)){assert.equal(method,'GET');out=[];}
    else throw Error('Unexpected API '+method+' '+path);
    await route.fulfill({json:out});
  }catch(error){apiErrors.push(error.message);await route.fulfill({status:500,json:{error:error.message}});}
});

async function upload(bytes,name){
  await page.locator('[data-template-upload=services]').setInputFiles({name,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:bytes});
}
async function reviewAndApply(bytes,name,expectedFiles,expectedParagraphs,{assetFailures=false,lostResponse=false,fastRepeat=false,casConflict=false}={}){
  const before=writes.length;await upload(bytes,name);
  await page.locator('[data-template-review]:not([hidden])').waitFor();
  assert.equal(await page.locator('[data-template-apply]').isDisabled(),true,'upload alone cannot activate a template');
  await page.locator('[data-template-deal]').selectOption('d');
  const preview=readZip((await readDownload(page,()=>page.locator('[data-template-preview]').click())).bytes);
  assertStyles(preview.files,expectedFiles,'Control preview');
  assert.deepEqual(paragraphs(preview.files),expectedParagraphs,'styles-only upload leaves all approved contract text and populated fields unchanged');
  await page.locator('[data-template-checked]').check();
  if(assetFailures){
    const beforeUpload=JSON.stringify(docs);
    for(const failure of ['503','lost']){
      assetFault=failure;await page.locator('[data-template-apply]').click();await page.locator('[data-template-error]:not([hidden])').waitFor();
      assert.equal(JSON.stringify(docs),beforeUpload,'failed '+failure+' asset upload cannot partially migrate or activate templates');
      assert.equal(writes.length,before);assert.equal(await page.locator('[data-template-review]').isVisible(),true,'the reviewed file remains available for retry');
    }
    assert.equal(assets.size,1,'lost upload response leaves one immutable asset, not a document change');
  }
  const beforeTemplates=JSON.stringify(docs.templates),attemptStart=docAttempts.length;
  if(lostResponse||fastRepeat)docsFault='lost';if(casConflict)docsFault='cas';
  await page.locator('[data-template-apply]').click();
  if(casConflict){
    await page.waitForFunction(()=>document.querySelector('[data-template-error]')?.textContent.includes('Проверочный конфликт версии документов'));
    assert.equal(JSON.stringify(docs.templates),beforeTemplates,'a stale document revision cannot activate its already uploaded asset');
    assert.equal(writes.length,before);return null;
  }
  if(fastRepeat){
    await page.locator('[data-template-error]:not([hidden])').waitFor();
    assert.equal(docAttempts.length,attemptStart+1,'manual retry starts before any automatic request');
    assert.equal(writes.length,before+1,'the first Apply has already committed despite its lost response');
    assert(performance.now()-docAttempts[attemptStart].at<2000,'repeat Apply happens before the two-second automatic retry');
    await page.locator('[data-template-apply]').click();
    await page.waitForFunction(()=>document.querySelector('.toast')?.textContent.includes('Шаблон обновлен. Он будет использован при следующем скачивании.')||document.querySelector('[data-template-error]')?.hidden===false);
    const repeatError=await page.locator('[data-template-error]').evaluate(element=>element.hidden?'':element.textContent);
    assert.equal(repeatError,'','rapid Apply must succeed after its first acknowledgement; '+JSON.stringify({commits:writes.length-before,attempts:docAttempts.slice(attemptStart).map(attempt=>attempt.id),keys:Object.keys(docs.templates.services)}));
    await page.waitForFunction(name=>document.querySelector('[data-template-cards]')?.textContent.includes(name),name);
    const attempts=docAttempts.slice(attemptStart);
    assert.equal(attempts.length,2,'repeat Apply only replays the original request, without a second mutation');
    assert.equal(attempts[0].id,attempts[1].id);assert.equal(attempts[0].encoded,attempts[1].encoded);
    assert.equal(await page.locator('[data-template-error]').isVisible(),false,'the confirmed first Apply must not become a false template conflict');
  }else if(lostResponse){
    await page.waitForFunction(name=>document.querySelector('[data-template-cards]')?.textContent.includes(name),name);
    const attempts=docAttempts.slice(attemptStart);assert.equal(attempts.length,2,'a lost document acknowledgement is retried once');assert.equal(attempts[0].id,attempts[1].id);
  }else await page.locator('[data-template-review][hidden]').waitFor({state:'attached'});
  assert.equal(writes.length,before+1,'activation performs one confirmed document save');
  const saved=writes.at(-1),projection=saved.body.contractUpdates?.d;
  assert.equal(projection?.error,undefined,'automatic Drive projection can decode the compressed custom template');
  assert.deepEqual(projection?.paragraphs,expectedParagraphs,'contractSnapshots sends the same text as the actual control document');
  assert(saved.dataBytes<5*MiB,'active template plus prior revision fits the unchanged server limit');
  const stored=readZip(assets.get(docs.templates.services.asset));
  assert(stored.methods.every(method=>method===8),'the new immutable asset contains an ordinary DEFLATE ZIP');
  assertStyles(stored.files,expectedFiles,'Persisted template');
  return structuredClone(docs.templates.services);
}
async function openTemplates(){await page.locator('[data-back]').click();await page.locator('[data-open-templates]').click();}

try{
  await page.goto(base+'/#view=docs&folder=f&deal=d&step=3');
  const baselineContract=readZip((await readDownload(page,()=>page.locator('[data-make=contract]').click())).bytes);
  const expectedParagraphs=paragraphs(baselineContract.files);
  assert(expectedParagraphs.some(text=>text.includes('координатора проекта')));
  // A real failed autosave must not trap the user outside the manager needed
  // to release template capacity. Keep the unsaved ordinary edit for Apply.
  const capacityDraft='Сохранить эту правку при переносе шаблонов: '+'x'.repeat(80000);
  await page.locator('[data-back]').click();await page.locator('[data-deal=other]').click();await page.locator('[data-step="2"]').click();
  const capacityFailure=page.waitForResponse(response=>response.url().endsWith('/api/docs')&&response.status()===413);
  await page.locator('[data-f=subject]').fill(capacityDraft);await capacityFailure;
  assert.notEqual(docs.deals.find(deal=>deal.id==='other').subject,capacityDraft,'413 has not persisted the ordinary edit');
  await openTemplates();
  await page.locator('[data-template-upload=services]').waitFor();
  const baselineDownload=await readDownload(page,()=>page.locator('[data-template-download=services]').click()),baseline=readZip(baselineDownload.bytes);
  assert(baselineDownload.bytes.length<2*MiB);assert(baseline.methods.every(method=>method===0),'small editable reference remains compatible with existing stored ZIP consumers');
  const expectedTokens=fieldTokens(baseline.files);
  assert(expectedTokens.includes('{{#items}}')&&expectedTokens.includes('{{/items}}'));
  assert.equal(assets.size,0,'opening or downloading legacy templates never silently migrates the registry');assert.equal(writes.length,0);
  const padding='x'.repeat(6*MiB)+' '+noisyComment(1200000);
  const firstFiles=withStyleComment(baseline.files,'QA_STYLE_REVISION_A '+padding),firstBytes=compressedWord(firstFiles);
  const firstArchive=readZip(firstBytes);
  assert(firstBytes.length<2*MiB);assert(firstArchive.expandedBytes>6*MiB&&firstArchive.expandedBytes<32*MiB);assert(firstArchive.methods.every(method=>method===8));
  assert.deepEqual(firstFiles['word/document.xml'],baseline.files['word/document.xml'],'compressed fixture does not change document text or fields');
  const hypothetical=structuredClone(docs);
  const {previous:discardedPrevious,...legacyCurrent}=legacyTemplates.services;
  hypothetical.templates.services={name:'Новый допустимый файл.docx',data:firstBytes.toString('base64'),updatedAt:'2026-12-09T08:30:00.000Z',previous:legacyCurrent};
  assert(Buffer.byteLength(JSON.stringify(hypothetical))>5*MiB,'the valid new file genuinely overflows the v105 aggregate registry; an empty registry would miss this failure');

  const first=await reviewAndApply(firstBytes,'Большой пакет стилей — первая версия.docx',firstFiles,expectedParagraphs,{assetFailures:true});
  assert.equal(docs.deals.find(deal=>deal.id==='other').subject,capacityDraft,'capacity recovery atomically saves the previously rejected typing together with template references');
  assert.equal(first.data,undefined);assert.equal(first.previous.asset,hash(Buffer.from(legacyCurrent.data,'base64')));
  assert.deepEqual(assets.get(first.previous.asset),Buffer.from(legacyCurrent.data,'base64'),'the exact previous legacy DOCX is retained');
  for(const [key,original] of Object.entries(legacyTemplates)){
    if(key==='services')continue;
    const stored=docs.templates[key];
    assert.equal(stored.name,original.name);assert.equal(stored.updatedAt,original.updatedAt);assert.equal(stored.data,undefined);
    assert.deepEqual(assets.get(stored.asset),Buffer.from(original.data,'base64'),'unrelated active template '+key+' is migrated without recompression or text changes');
    if(original.previous){assert.equal(stored.previous.name,original.previous.name);assert.equal(stored.previous.updatedAt,original.previous.updatedAt);assert.deepEqual(assets.get(stored.previous.asset),Buffer.from(original.previous.data,'base64'),'unrelated previous template '+key+' remains exact');}
  }
  assert.equal(assets.size,13,'all proposed active/previous files are present once, despite failed and lost upload responses');
  assert(writes[0].dataBytes<100000,'template files no longer consume the aggregate document JSON quota');
  await page.reload();await page.locator('[data-template-download=services]').waitFor();
  assert.equal(docs.templates.services.asset,first.asset,'reload keeps the exact confirmed asset reference');
  readFault=first.asset;const downloadsBeforeFailure=downloadCount;
  await page.locator('[data-template-download=services]').click();await page.waitForFunction(()=>document.querySelector('[data-template-error]')?.textContent.includes('Проверочный сбой чтения файла шаблона'));
  assert.equal(downloadCount,downloadsBeforeFailure,'failed asset retrieval cannot silently download a built-in fallback');
  assert.equal(docs.templates.services.asset,first.asset,'read failure does not replace the active template');
  const editable=await readDownload(page,()=>page.locator('[data-template-download=services]').click()),editableArchive=readZip(editable.bytes);
  assert(editable.bytes.length<2*MiB,'large editable download is compressed enough to upload again');
  assert(editableArchive.methods.every(method=>method===8));assertStyles(editableArchive.files,firstFiles,'Editable download after reload');
  assert.deepEqual(fieldTokens(editableArchive.files),expectedTokens,'all reference placeholders and repeat markers survive storage and editable download');
  const beforeReupload=JSON.stringify(docs.templates);
  await upload(editable.bytes,'Повторная загрузка скачанного шаблона.docx');await page.locator('[data-template-review]:not([hidden])').waitFor();
  await page.locator('[data-template-cancel]').click();assert.equal(JSON.stringify(docs.templates),beforeReupload,'cancelling a valid re-upload preserves the active version');

  await page.locator('[data-back]').click();await page.locator('[data-deal=d]').click();await page.locator('[data-step="2"]').click();
  await page.locator('[data-preview-kind=contract]').waitFor();
  assert.match(await page.locator('[data-preview-kind=contract] h3').innerText(),/ваш шаблон/);
  const inline=await page.locator('[data-preview-kind=contract] .docs-preview-full p').allTextContents();
  assert.deepEqual(inline,expectedParagraphs.filter(text=>text.trim()),'inline preview decodes the saved compressed template and shows the actual contract paragraphs');
  await page.locator('[data-step="3"]').click();
  const actual=readZip((await readDownload(page,()=>page.locator('[data-make=contract]').click())).bytes);
  assertStyles(actual.files,firstFiles,'Actual contract download');assert.deepEqual(paragraphs(actual.files),expectedParagraphs);
  // An ordinary edit must not accidentally rehydrate the asset bytes into docs
  // or make a subsequent save hit the old aggregate limit again.
  const beforeOrdinary=JSON.stringify(docs.templates),uploadsBeforeOrdinary=assetAttempts.length;
  await page.locator('[data-back]').click();await page.locator('[data-deal=other]').click();await page.locator('[data-step="2"]').click();
  const ordinarySaved=page.waitForResponse(response=>response.url().endsWith('/api/docs')&&response.request().method()==='POST'&&response.ok());
  await page.locator('[data-f=subject]').fill('обычная правка другого договора');await ordinarySaved;
  await page.waitForFunction(()=>document.querySelector('[data-sync-site]')?.dataset.state==='saved');
  assert.equal(docs.deals.find(deal=>deal.id==='other').subject,'обычная правка другого договора');
  assert.equal(JSON.stringify(docs.templates),beforeOrdinary);assert.equal(assetAttempts.length,uploadsBeforeOrdinary,'ordinary saves neither re-upload nor embed templates');
  assert(writes.at(-1).dataBytes<100000);
  await openTemplates();

  // Reject a physically oversized, otherwise valid DEFLATE Word file.
  const oversizedFiles=withStyleComment(baseline.files,'QA_PHYSICAL_FILE_LIMIT '+noisyComment(3*MiB)),oversizedBytes=compressedWord(oversizedFiles);
  assert(oversizedBytes.length>2*MiB);assert(readZip(oversizedBytes).expandedBytes<32*MiB);
  const beforeRejected=JSON.stringify(docs.templates),writesBeforeRejected=writes.length;
  await upload(oversizedBytes,'Физически больше двух мегабайт.docx');await page.locator('[data-template-error]:not([hidden])').waitFor();
  const sizeError=await page.locator('[data-template-error]').innerText();
  assert.match(sizeError,/Файл DOCX/);assert.match(sizeError,/до 2 МБ/);
  const reportedSize=sizeError.match(/(\d+(?:[.,]\d+)?)\s*МБ/);assert(reportedSize&&Number(reportedSize[1].replace(',','.'))>2,'file error reports its actual physical size');
  assert.equal(await page.locator('[data-template-review]').isVisible(),false);

  // A small ZIP must still be rejected if its declared and actual XML content
  // would exceed the separate 32 MiB expansion boundary.
  const expansionFiles=withStyleComment(baseline.files,'QA_UNPACKED_LIMIT '+ 'x'.repeat(33*MiB)),expansionBytes=compressedWord(expansionFiles);
  assert(expansionBytes.length<2*MiB);assert(readZip(expansionBytes).expandedBytes>32*MiB);
  await upload(expansionBytes,'Содержимое больше 32 мегабайт.docx');
  await page.waitForFunction(()=>document.querySelector('[data-template-error]')?.textContent.includes('после распаковки превышает 32 МБ'));
  assert.equal(await page.locator('[data-template-review]').isVisible(),false);
  assert.equal(JSON.stringify(docs.templates),beforeRejected,'both size failures preserve the active template and its version history');
  assert.equal(writes.length,writesBeforeRejected,'invalid archives cause no document save');
  if(screenshots){await page.locator('[data-template-error]').scrollIntoViewIfNeeded();await page.screenshot({path:resolve(screenshots,'template-unpacked-limit-390.png'),animations:'disabled'});}

  const secondFiles=withStyleComment(baseline.files,'QA_STYLE_REVISION_B '+padding),secondBytes=compressedWord(secondFiles);
  const second=await reviewAndApply(secondBytes,'Большой пакет стилей — вторая версия.docx',secondFiles,expectedParagraphs,{lostResponse:true});
  const {previous:oldPrevious,...firstCurrent}=first;
  assert.deepEqual(second.previous,firstCurrent,'the complete previous asset metadata is retained exactly');
  assert.notEqual(second.asset,first.asset,'separate style revisions remain distinguishable without changing document text');
  await page.reload();await page.locator('[data-template-download=services]').waitFor();
  const secondEditable=readZip((await readDownload(page,()=>page.locator('[data-template-download=services]').click())).bytes);
  assertStyles(secondEditable.files,secondFiles,'Second editable version');
  const staleFiles=withStyleComment(baseline.files,'QA_STALE_REVISION '+padding);
  await reviewAndApply(compressedWord(staleFiles),'Неактивированная конфликтная версия.docx',staleFiles,expectedParagraphs,{casConflict:true});
  assert.equal(docs.templates.services.asset,second.asset);assert.equal(docs.templates.services.previous.asset,first.asset);
  await page.locator('[data-back]').click();await page.locator('[data-open-templates]').click();
  await page.locator('.toast').filter({hasText:'Проверочный конфликт версии документов'}).waitFor();
  assert.equal(await page.locator('[data-template-cards]').count(),0,'manager access may recover 413 capacity but must never bypass a 409 conflict');
  await page.reload();await page.locator('[data-open-templates]').click();await page.locator('[data-template-download=services]').waitFor();
  assert.equal(docs.deals.find(deal=>deal.id==='other').subject,'Правка другого пользователя','recovering a CAS failure keeps the remote ordinary edit');
  await page.locator('[data-template-restore=services]').click();
  await page.waitForFunction(name=>document.querySelector('[data-template-cards]')?.textContent.includes(name),first.name);
  assert.equal(docs.templates.services.asset,first.asset,'rollback restores the exact earlier immutable asset');
  assert.deepEqual(writes.at(-1).body.contractUpdates?.d?.paragraphs,expectedParagraphs,'rollback also supplies a valid automatic Drive projection');
  await page.reload();await page.locator('[data-template-download=services]').waitFor();
  const rolledEditable=readZip((await readDownload(page,()=>page.locator('[data-template-download=services]').click())).bytes);
  assertStyles(rolledEditable.files,firstFiles,'Editable version after rollback and reload');assert.deepEqual(fieldTokens(rolledEditable.files),expectedTokens);
  await page.locator('[data-back]').click();await page.locator('[data-deal=d]').click();await page.locator('[data-step="3"]').click();
  const rolledActual=readZip((await readDownload(page,()=>page.locator('[data-make=contract]').click())).bytes);
  assertStyles(rolledActual.files,firstFiles,'Contract after rollback');assert.deepEqual(paragraphs(rolledActual.files),expectedParagraphs);
  assert.equal(writes.length,4,'only two activations, one ordinary edit and one rollback commit document data');

  // Separate from the automatic retry above: the user clicks Apply again
  // immediately after a lost acknowledgement. Completing the exact first job
  // must make this second action a successful no-op, not a local false 409.
  await openTemplates();
  const fastFiles=withStyleComment(baseline.files,'QA_FAST_REPEAT_APPLY '+padding),beforeFast=writes.length;
  const fast=await reviewAndApply(compressedWord(fastFiles),'Быстрое повторное применение.docx',fastFiles,expectedParagraphs,{fastRepeat:true});
  assert.equal(writes.length,beforeFast+1,'rapid repeated Apply commits the template exactly once');
  assert.equal(fast.previous.asset,first.asset,'the previous version is not replaced by a duplicate of the newly applied template');
  const fastTemplates=JSON.stringify(docs.templates);
  // No reload: this save catches a lingering saveFailed flag even if the card
  // already displays the version accepted by the first Apply.
  await page.locator('[data-back]').click();await page.locator('[data-deal=other]').click();await page.locator('[data-step="2"]').click();
  const savedAfterRepeat=page.waitForResponse(response=>response.url().endsWith('/api/docs')&&response.request().method()==='POST'&&response.ok());
  await page.locator('[data-f=subject]').fill('Правка после быстрого повторного применения');await savedAfterRepeat;
  await page.waitForFunction(()=>document.querySelector('[data-sync-site]')?.dataset.state==='saved');
  assert.equal(docs.deals.find(deal=>deal.id==='other').subject,'Правка после быстрого повторного применения');
  assert.equal(JSON.stringify(docs.templates),fastTemplates);
  assert.equal(writes.length,beforeFast+2,'normal document saving continues after the repeated Apply without reload');
  assert.equal(calls.some(call=>call.path.startsWith('/api/google-drive/')&&call.method!=='GET'),false,'test never mutates external Drive files');
  assert.deepEqual(apiErrors,[]);assert.deepEqual(errors,[]);
  console.log('PASS template assets/limits: legacy registry '+initialRegistryBytes+' bytes -> '+writes[0].dataBytes+' bytes with immutable references; DOCX '+firstBytes.length+' bytes / '+firstArchive.expandedBytes+' expanded; exact active/previous migration, failed/lost uploads, failed read retry, automatic and rapid manual retries of lost acknowledgements, stale CAS refusal, ordinary saves without reload, preview/reload/download/rollback; physical >2 MiB and expanded >32 MiB rejected without writes.');
}finally{await context.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
