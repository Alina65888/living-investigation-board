import test from 'node:test';
import assert from 'node:assert/strict';
import {configureTemplateStorage,persistTemplateRecords,loadTemplateData,previousTemplateVersion,templateIdentity,templateAssetHash,templateRecordsEqual} from '../docs/template-storage.js';

const buffer=value=>Uint8Array.from(Buffer.from(value)).buffer;
const record=(name,value)=>({name,data:Buffer.from(value).toString('base64'),updatedAt:'2026-12-09T10:00:00.000Z'});
function server(){
  const files=new Map(),posts=[];let readCount=0;
  return {files,posts,get readCount(){return readCount;},
    async write(bytes){const asset=await templateAssetHash(bytes);posts.push(asset);if(!files.has(asset))files.set(asset,bytes.slice(0));return {asset,bytes:bytes.byteLength};},
    async read(id){readCount++;if(!files.has(id))throw Object.assign(Error('Missing template'),{status:404});return files.get(id).slice(0);}
  };
}
test.afterEach(()=>configureTemplateStorage(null));

test('acknowledged template references keep their identity after a merge reorders keys, without hiding version changes',()=>{
  const previous={name:'Previous',asset:'b'.repeat(64),bytes:3,updatedAt:'2026-12-08'};
  const proposed={services:{name:'Current',updatedAt:'2026-12-09',previous,asset:'a'.repeat(64),bytes:7}};
  const merged={services:{name:'Current',updatedAt:'2026-12-09',asset:'a'.repeat(64),bytes:7,previous:{bytes:3,updatedAt:'2026-12-08',asset:'b'.repeat(64),name:'Previous'}}};
  assert.equal(templateRecordsEqual(proposed,merged),true);
  for(const field of ['name','updatedAt','asset','bytes']){
    const changed=structuredClone(merged);changed.services.previous[field]=field==='bytes'?4:'Changed';
    assert.equal(templateRecordsEqual(proposed,changed),false,'a changed previous '+field+' must remain a conflict');
  }
  const missing=structuredClone(merged);delete missing.services.previous;assert.equal(templateRecordsEqual(proposed,missing),false);
  assert.equal(templateRecordsEqual(proposed,{...merged,invoice:merged.services}),false);
});

test('local templates remain inline and conversion never mutates the caller',async()=>{
  configureTemplateStorage(null);
  const input={services:{...record('Current','current'),previous:record('Previous','old')}};
  const result=await persistTemplateRecords(input);assert.deepEqual(result,input);assert.notEqual(result,input);
  assert.deepEqual(Buffer.from(await loadTemplateData(result.services)),Buffer.from('current'));
});

test('every current and previous file becomes a verified reference, identical bytes upload once',async()=>{
  const remote=server();configureTemplateStorage(remote);
  const input={services:{...record('Current','current'),previous:record('Previous','old')},invoice:record('Same current with a different name','current')};
  const before=structuredClone(input),stored=await persistTemplateRecords(input);
  assert.deepEqual(input,before);assert.equal(remote.files.size,2);assert.equal(remote.posts.length,2);
  assert.equal(stored.services.data,undefined);assert.equal(stored.services.previous.data,undefined);
  assert.equal(stored.services.asset,stored.invoice.asset);assert.equal(stored.invoice.name,input.invoice.name);
  assert.equal(stored.services.updatedAt,input.services.updatedAt);assert.equal(stored.services.previous.updatedAt,input.services.previous.updatedAt);
  assert.deepEqual(Buffer.from(await loadTemplateData(stored.services)),Buffer.from('current'));
  assert.deepEqual(Buffer.from(await loadTemplateData(stored.services.previous)),Buffer.from('old'));
  await loadTemplateData(stored.services);assert.equal(remote.readCount,2,'verified files are reused without new network reads');
});

test('a lost asset-upload response is retryable without replacing the registry or duplicating the file',async()=>{
  const remote=server();let lost=true;
  configureTemplateStorage({...remote,write:async bytes=>{
    const saved=await remote.write(bytes);
    if(Buffer.from(bytes).toString()==='old'&&lost){lost=false;throw Object.assign(Error('Network response lost'),{status:503});}
    return saved;
  }});
  const input={services:{...record('Current','current'),previous:record('Previous','old')}},before=structuredClone(input);
  await assert.rejects(persistTemplateRecords(input),/response lost/);
  assert.deepEqual(input,before);assert.equal(remote.files.size,2,'server may have stored the unacknowledged resource');
  const stored=await persistTemplateRecords(input);
  assert.deepEqual(input,before);assert.equal(remote.files.size,2);assert.equal(remote.posts.length,3,'retry repeats only the unacknowledged content-addressed upload');
  assert.equal(stored.services.previous.asset,await templateAssetHash(buffer('old')));
});

test('missing or altered assets fail explicitly, and failed reads can be retried',async()=>{
  const remote=server();configureTemplateStorage(remote);
  const expected=buffer('expected'),asset=await templateAssetHash(expected),entry={name:'Current',asset,bytes:expected.byteLength};
  await assert.rejects(loadTemplateData(entry),error=>error.status===404);
  remote.files.set(asset,buffer('wrong bytes'));await assert.rejects(loadTemplateData(entry),/поврежден/);
  remote.files.set(asset,expected);assert.deepEqual(Buffer.from(await loadTemplateData(entry)),Buffer.from('expected'));
  await assert.rejects(loadTemplateData({...entry,bytes:999}),/Размер/);
  await assert.rejects(loadTemplateData({...entry,data:Buffer.from('legacy').toString('base64')}),/ссылка/);
});

test('server acknowledgement must match both the sent bytes and hash',async()=>{
  const remote=server();configureTemplateStorage({...remote,write:async bytes=>({...await remote.write(bytes),bytes:bytes.byteLength+1})});
  const input={services:record('Current','current')};
  await assert.rejects(persistTemplateRecords(input),/не подтвердил/);
  assert.equal(input.services.data,Buffer.from('current').toString('base64'));
});

test('previous-version and synchronization identity retain asset references',()=>{
  const first={name:'First',asset:'a'.repeat(64),bytes:100,updatedAt:'2026-12-09',previous:{data:'older'}};
  const previous=previousTemplateVersion(first);assert.deepEqual(previous,{name:first.name,asset:first.asset,bytes:100,updatedAt:first.updatedAt});
  assert.equal(first.previous.data,'older');assert.equal(previousTemplateVersion(null),null);
  assert.equal(templateIdentity(first),first.asset);assert.notEqual(templateIdentity(first),templateIdentity({...first,asset:'b'.repeat(64)}));
  assert.equal(templateIdentity({data:'legacy'}),'legacy');
});

test('template file totals above the registry budget leave only small metadata in the saved registry',async()=>{
  const remote=server();configureTemplateStorage(remote);
  const first=Buffer.alloc(2*1024*1024,65),second=Buffer.alloc(2*1024*1024,66);
  const input={services:{...record('Current',first),previous:record('Previous',second)}};
  assert.ok(Buffer.byteLength(JSON.stringify(input))>5*1024*1024);
  const stored=await persistTemplateRecords(input);
  assert.ok(Buffer.byteLength(JSON.stringify(stored))<1024);assert.equal(remote.files.size,2);
  assert.deepEqual(Buffer.from(await loadTemplateData(stored.services)),first);
  assert.deepEqual(Buffer.from(await loadTemplateData(stored.services.previous)),second);
});
