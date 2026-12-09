import test from 'node:test';
import assert from 'node:assert/strict';
import {crc32,deflateRawSync,inflateRawSync} from 'node:zlib';
import * as G from '../docs/docgen.js';
import {readWordZip,templateBytes,templateRecord} from '../docs/template-editor.js';

const MiB=1024*1024,UPLOAD_LIMIT=2*MiB,EXPANDED_LIMIT=32*MiB;
const bytes=value=>Buffer.isBuffer(value)?value:Buffer.from(value);
const arrayBuffer=value=>value.buffer.slice(value.byteOffset,value.byteOffset+value.byteLength);
const baseFiles=()=>({
  '[Content_Types].xml':Buffer.from('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
  'word/document.xml':Buffer.from('<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Договор № {{number}} — Казань</w:t></w:r></w:p></w:body></w:document>'),
});

// Independent input fixtures use Node's zlib and CRC implementation, not G.zip.
// Offsets are returned so malformed fixtures change exactly one ZIP property.
function fixtureZip(files,{method=8}={}){
  const entries=Array.isArray(files)?files:Object.entries(files),locals=[],centrals=[],offsets=[];
  let localOffset=0,centralOffset=0;
  for(const [name,value] of entries){
    const body=bytes(value),filename=Buffer.from(name),packed=method===8?deflateRawSync(body):body;
    const local=Buffer.alloc(30),central=Buffer.alloc(46),checksum=crc32(body);
    local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(method,8);
    local.writeUInt32LE(checksum,14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(body.length,22);local.writeUInt16LE(filename.length,26);
    central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(0x800,8);central.writeUInt16LE(method,10);
    central.writeUInt32LE(checksum,16);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(body.length,24);central.writeUInt16LE(filename.length,28);central.writeUInt32LE(localOffset,42);
    offsets.push({name,local:localOffset,central:centralOffset,payload:localOffset+30+filename.length,packed:packed.length});
    locals.push(local,filename,packed);centrals.push(central,filename);
    localOffset+=local.length+filename.length+packed.length;centralOffset+=central.length+filename.length;
  }
  for(const entry of offsets)entry.central+=localOffset;
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(centralOffset,12);end.writeUInt32LE(localOffset,16);
  return {buffer:Buffer.concat([...locals,...centrals,end]),offsets};
}

// Independent output verification decodes DEFLATE with Node, checks ZIP metadata
// and CRC, and compares each complete byte sequence, including embedded images.
function inspectZip(value){
  const buffer=bytes(value),end=buffer.length-22,out={};
  assert.equal(buffer.readUInt32LE(end),0x06054b50,'ZIP has a complete end record');
  const count=buffer.readUInt16LE(end+10);let pos=buffer.readUInt32LE(end+16);
  assert.equal(pos+buffer.readUInt32LE(end+12),end,'central directory has the declared size');
  for(let i=0;i<count;i++){
    assert.equal(buffer.readUInt32LE(pos),0x02014b50);
    const method=buffer.readUInt16LE(pos+10),packed=buffer.readUInt32LE(pos+20),size=buffer.readUInt32LE(pos+24);
    const nameLength=buffer.readUInt16LE(pos+28),name=buffer.toString('utf8',pos+46,pos+46+nameLength),local=buffer.readUInt32LE(pos+42);
    assert.equal(buffer.readUInt32LE(local),0x04034b50);
    assert.equal(buffer.readUInt16LE(local+8),method);
    assert.equal(buffer.readUInt32LE(local+18),packed);assert.equal(buffer.readUInt32LE(local+22),size);
    const start=local+30+buffer.readUInt16LE(local+26)+buffer.readUInt16LE(local+28),compressed=buffer.subarray(start,start+packed);
    assert.ok(method===0||method===8,'standard STORE/DEFLATE entry');
    const body=method===8?inflateRawSync(compressed):compressed;
    assert.equal(body.length,size);assert.equal(crc32(body),buffer.readUInt32LE(pos+16));assert.equal(buffer.readUInt32LE(local+14),buffer.readUInt32LE(pos+16));
    assert.ok(!Object.hasOwn(out,name),'no duplicate file names');out[name]={body,method};
    pos+=46+nameLength+buffer.readUInt16LE(pos+30)+buffer.readUInt16LE(pos+32);
  }
  assert.equal(pos,end);return out;
}
function equalFiles(actual,expected){
  assert.deepEqual(Object.keys(actual).sort(),Object.keys(expected).sort());
  for(const name of Object.keys(expected))assert.ok(bytes(actual[name]).equals(bytes(expected[name])),name+' keeps every original byte');
}
function expandedFiles(size,{split=false}={}){
  const files=baseFiles(),remaining=size-Object.values(files).reduce((sum,value)=>sum+value.length,0);
  assert.ok(remaining>=0);
  if(split){const first=Math.floor(remaining/2);files['word/media/first.bin']=Buffer.alloc(first,0x4b);files['word/media/second.bin']=Buffer.alloc(remaining-first,0x71);}
  else files['word/media/large.bin']=Buffer.alloc(remaining,0x57);
  return files;
}
function exactUpload(size){
  const files={...baseFiles(),'word/media/image.bin':Buffer.alloc(0)};
  files['word/media/image.bin']=Buffer.alloc(size-fixtureZip(files,{method:0}).buffer.length,0x59);
  const packed=fixtureZip(files,{method:0});assert.equal(packed.buffer.length,size);return packed.buffer;
}

test('compressed DOCX preserves XML, Cyrillic names, media bytes and uses STORE when compression expands a file',async()=>{
  const image=Buffer.alloc(65536);let seed=0x94db7213;
  for(let i=0;i<image.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;image[i]=seed&255;}
  assert.ok(deflateRawSync(image).length>=image.length,'fixture image is incompressible');
  const files={...baseFiles(),'word/styles.xml':'<styles>'+('Стиль текста &amp; поля. '.repeat(4000))+'</styles>','word/media/печать.png':image,'word/empty.xml':Buffer.alloc(0)};
  const result=await G.zipCompressed(files);assert.ok(result instanceof Blob);
  const packed=Buffer.from(await result.arrayBuffer()),decoded=inspectZip(packed);
  equalFiles(Object.fromEntries(Object.entries(decoded).map(([name,value])=>[name,value.body])),files);
  assert.equal(decoded['word/styles.xml'].method,8);assert.equal(decoded['word/media/печать.png'].method,0);assert.equal(decoded['word/empty.xml'].method,0);
  equalFiles(await readWordZip(arrayBuffer(packed)),files);
});

test('a DOCX below 2 MiB can expand to 6 MiB without a false file-size error',async()=>{
  const files=expandedFiles(6*MiB),packed=fixtureZip(files).buffer;
  assert.ok(packed.length<UPLOAD_LIMIT);assert.ok(Object.values(files).reduce((sum,file)=>sum+file.length,0)>UPLOAD_LIMIT);
  equalFiles(await readWordZip(arrayBuffer(packed)),files);
});

test('the uploaded ZIP limit accepts exactly 2 MiB and rejects one additional byte',async()=>{
  for(const size of [UPLOAD_LIMIT-1,UPLOAD_LIMIT]){
    const packed=exactUpload(size),result=await readWordZip(arrayBuffer(packed));
    assert.ok(result['word/document.xml']);
  }
  await assert.rejects(readWordZip(arrayBuffer(exactUpload(UPLOAD_LIMIT+1))),/до 2 МБ/);
});

test('the expanded limit accepts exactly 32 MiB and counts the sum of separate entries',async()=>{
  for(const size of [EXPANDED_LIMIT-1,EXPANDED_LIMIT]){
    const files=expandedFiles(size,{split:true}),packed=fixtureZip(files).buffer;
    assert.ok(packed.length<UPLOAD_LIMIT,'upload bytes do not cause this boundary check');
    const result=await readWordZip(arrayBuffer(packed));
    assert.equal(Object.values(result).reduce((sum,file)=>sum+file.length,0),size);equalFiles(result,files);
  }
  const tooLarge=fixtureZip(expandedFiles(EXPANDED_LIMIT+1,{split:true})).buffer;
  assert.ok(tooLarge.length<UPLOAD_LIMIT);
  await assert.rejects(readWordZip(arrayBuffer(tooLarge)),/после распаковки превышает 32 МБ/);
});

test('internal stored-package allowance changes only input size, never the expanded safety limit',async()=>{
  const packed=exactUpload(UPLOAD_LIMIT+1);
  assert.ok((await readWordZip(arrayBuffer(packed),{maxFileBytes:packed.length}))['word/document.xml']);
  const bomb=fixtureZip(expandedFiles(EXPANDED_LIMIT+1)).buffer;
  await assert.rejects(readWordZip(arrayBuffer(bomb),{maxFileBytes:64*MiB}),/после распаковки превышает 32 МБ/);
});

test('a forged uncompressed size cannot hide extra output during DEFLATE',async()=>{
  const {buffer,offsets}=fixtureZip(expandedFiles(6*MiB)),large=offsets.find(entry=>entry.name==='word/media/large.bin');
  buffer.writeUInt32LE(1,large.local+22);buffer.writeUInt32LE(1,large.central+24);
  await assert.rejects(readWordZip(arrayBuffer(buffer)),/размер|Поврежден/);
});

test('wrong CRC, invalid DEFLATE data and truncated ZIPs are rejected',async()=>{
  const checksum=fixtureZip(baseFiles()),entry=checksum.offsets[1];
  checksum.buffer.writeUInt32LE((checksum.buffer.readUInt32LE(entry.central+16)^1)>>>0,entry.central+16);
  checksum.buffer.writeUInt32LE(checksum.buffer.readUInt32LE(entry.central+16),entry.local+14);
  await assert.rejects(readWordZip(arrayBuffer(checksum.buffer)),/Поврежден/);
  const malformed=fixtureZip(baseFiles());malformed.buffer[malformed.offsets[1].payload]=7; // Reserved DEFLATE block type.
  await assert.rejects(readWordZip(arrayBuffer(malformed.buffer)));
  const intact=fixtureZip(baseFiles()).buffer;
  await assert.rejects(readWordZip(arrayBuffer(intact.subarray(0,intact.length-1))));
});

test('encrypted entries, traversal, duplicates and too many files still fail before activation',async()=>{
  const encrypted=fixtureZip(baseFiles()),entry=encrypted.offsets[1];
  encrypted.buffer.writeUInt16LE(0x801,entry.local+6);encrypted.buffer.writeUInt16LE(0x801,entry.central+8);
  await assert.rejects(readWordZip(arrayBuffer(encrypted.buffer)),/пароль/);
  await assert.rejects(readWordZip(arrayBuffer(fixtureZip({...baseFiles(),'../outside.xml':Buffer.from('bad')}).buffer)),/структура/);
  await assert.rejects(readWordZip(arrayBuffer(fixtureZip([...Object.entries(baseFiles()),['word/document.xml',Buffer.from('duplicate')]]).buffer)),/структура/);
  const files=baseFiles();for(let i=0;i<179;i++)files['word/media/'+i+'.bin']=Buffer.from('x');
  await assert.rejects(readWordZip(arrayBuffer(fixtureZip(files).buffer)),/архив/);
});

test('current and previous 6 MiB templates remain compressed through JSON storage and decode without byte changes',async()=>{
  const oldFiles=expandedFiles(6*MiB),newFiles={...oldFiles,'word/document.xml':Buffer.from(baseFiles()['word/document.xml'].toString().replace('Казань','Казань — новая редакция'))};
  const old=await templateRecord(arrayBuffer(fixtureZip(oldFiles,{method:0}).buffer),'Договор — первая редакция.docx');
  const current={...await templateRecord(arrayBuffer(fixtureZip(newFiles,{method:0}).buffer),'Договор — вторая редакция.docx'),previous:{name:old.name,data:old.data,updatedAt:old.updatedAt}};
  const serialized=JSON.stringify({deals:[],parties:[],templates:{services:current}});
  assert.ok(Buffer.byteLength(serialized,'utf8')<5*MiB,'both versions fit the real aggregate /api/docs budget');
  const persisted=JSON.parse(serialized).templates.services;
  for(const [record,expected] of [[persisted,newFiles],[persisted.previous,oldFiles]]){
    assert.ok(Number.isFinite(Date.parse(record.updatedAt)));assert.ok(record.name.endsWith('.docx'));
    const onDisk=inspectZip(Buffer.from(record.data,'base64'));
    assert.equal(onDisk['word/media/large.bin'].method,8,'stored data is compressed, not merely an expanded ZIP in base64');
    equalFiles(Object.fromEntries(Object.entries(onDisk).map(([name,value])=>[name,value.body])),expected);
    const decoded=await templateBytes(record);
    equalFiles(G.unzipStored(decoded),expected);
    assert.ok(Object.values(inspectZip(Buffer.from(decoded))).every(entry=>entry.method===0),'existing generators receive their supported stored ZIP');
  }
});

test('legacy stored ZIP templates above the upload limit remain readable and can be compressed on an explicit update',async()=>{
  const files=expandedFiles(6*MiB),legacy={name:'Ранее сохраненный шаблон.docx',data:fixtureZip(files,{method:0}).buffer.toString('base64'),updatedAt:'2026-12-09T08:30:00.000Z'};
  const original=structuredClone(legacy),decoded=await templateBytes(legacy);
  equalFiles(G.unzipStored(decoded),files);assert.deepEqual(legacy,original,'reading does not migrate or overwrite saved data');
  const replacement=await templateRecord(decoded,legacy.name);
  assert.ok(replacement.data.length<legacy.data.length/10);equalFiles(G.unzipStored(await templateBytes(replacement)),files);
});

test('saved base64 templates are also subject to the 32 MiB expansion limit',async()=>{
  const data=fixtureZip(expandedFiles(EXPANDED_LIMIT+1)).buffer.toString('base64');
  await assert.rejects(templateBytes({name:'Поврежденный шаблон.docx',data}),/после распаковки превышает 32 МБ/);
  await assert.rejects(templateBytes({name:'Некорректный шаблон.docx',data:'not base64 data!'}));
});
