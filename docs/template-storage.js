// Template files are immutable resources. The document registry keeps only the
// current/previous resource identities, and switches them in its existing CAS.
// The transport is configured by workspace-store after team-mode detection;
// importing this module never starts a request or writes an existing template.
const MAX_ASSET_BYTES=4*1024*1024,MAX_INLINE_BYTES=34*1024*1024;
const validId=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
let transport=null;
const uploads=new Map(),reads=new Map();
const invalid=message=>Object.assign(new Error(message),{status:422});

export function configureTemplateStorage(value){transport=value;uploads.clear();reads.clear();}
export const templateIdentity=entry=>entry?.asset||entry?.data||'';
// JSON object key order is not part of a template's identity or version data.
// Keep every value significant, including previous versions and their metadata.
export function templateRecordsEqual(left,right){
  if(left===right)return true;
  if(!left||!right||typeof left!=='object'||typeof right!=='object'||Array.isArray(left)!==Array.isArray(right))return false;
  if(Array.isArray(left)&&left.length!==right.length)return false;
  const keys=Object.keys(left);
  return keys.length===Object.keys(right).length&&keys.every(key=>Object.hasOwn(right,key)&&templateRecordsEqual(left[key],right[key]));
}
export function previousTemplateVersion(entry){
  if(!entry)return null;
  const {previous,...version}=entry;return structuredClone(version);
}
function inlineBytes(data){
  if(typeof data!=='string'||data.length>Math.ceil(MAX_INLINE_BYTES/3)*4)throw invalid('Не удалось прочитать сохраненный шаблон.');
  let binary;try{binary=atob(data);}catch{throw invalid('Не удалось прочитать сохраненный шаблон.');}
  return Uint8Array.from(binary,char=>char.charCodeAt(0)).buffer;
}
export async function templateAssetHash(buffer){
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',buffer))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
export async function loadTemplateData(entry){
  if(!entry?.asset)return inlineBytes(entry?.data);
  if(!validId(entry.asset)||entry.data!==undefined)throw invalid('Некорректная ссылка на сохраненный шаблон.');
  if(!transport)throw invalid('Этот шаблон хранится на сайте. Откройте «Проектную» и войдите в аккаунт.');
  const id=entry.asset;
  if(!reads.has(id)){
    const pending=Promise.resolve().then(()=>transport.read(id)).then(async buffer=>{
      if(!(buffer instanceof ArrayBuffer)||buffer.byteLength>MAX_ASSET_BYTES||await templateAssetHash(buffer)!==id)throw invalid('Полученный шаблон поврежден. Повторите загрузку страницы.');
      return buffer;
    }).catch(error=>{reads.delete(id);throw error;});
    reads.set(id,pending);
    while(reads.size>8)reads.delete(reads.keys().next().value);
  }
  const buffer=await reads.get(id);
  if(entry.bytes!==undefined&&entry.bytes!==buffer.byteLength)throw invalid('Размер сохраненного шаблона не совпадает. Повторите загрузку страницы.');
  return buffer;
}
async function storeInlineTemplate(entry){
  const buffer=inlineBytes(entry.data);
  if(buffer.byteLength>MAX_ASSET_BYTES)throw invalid('Не удалось перенести сохраненный шаблон: его файл превышает 4 МБ. Действующая версия остается прежней.');
  const id=await templateAssetHash(buffer);
  if(!uploads.has(id)){
    const pending=Promise.resolve().then(()=>transport.write(buffer)).then(result=>{
      if(result?.asset!==id||result?.bytes!==buffer.byteLength)throw invalid('Сервер не подтвердил сохранение файла шаблона. Действующая версия остается прежней.');
      return {asset:id,bytes:buffer.byteLength};
    }).catch(error=>{uploads.delete(id);throw error;});
    uploads.set(id,pending);
  }
  const stored=await uploads.get(id);delete entry.data;Object.assign(entry,stored);
}

// Called only for an explicit Apply/Restore. Keep every existing package's bytes
// and metadata intact, including previous versions of unrelated templates.
// A failed upload leaves the caller's registry untouched and can be retried.
export async function persistTemplateRecords(templates){
  const next=structuredClone(templates||{});
  if(!transport)return next;
  const visit=async entry=>{
    if(!entry||typeof entry!=='object'||Array.isArray(entry))return;
    if(entry.asset){
      if(!validId(entry.asset)||entry.data!==undefined)throw invalid('Некорректная ссылка на сохраненный шаблон.');
    }else if(entry.data!==undefined)await storeInlineTemplate(entry);
    if(entry.previous)await visit(entry.previous);
  };
  for(const entry of Object.values(next))await visit(entry);
  return next;
}
