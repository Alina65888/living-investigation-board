export const transientSaveError=error=>!error?.status||[408,425,429].includes(error.status)||error.status>=500;
const id=()=>crypto.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const identified=values=>Array.isArray(values)&&values.every(value=>object(value)&&typeof value.id==='string');
const mergeConflict=(message,path)=>Object.assign(new Error(message),{status:409,committed:true,path});
const budgetRecord=value=>object(value)&&typeof value.format==='string'&&Array.isArray(value.items);
const budgetLayout=value=>({format:value?.format,sectionSchemaVersion:value?.sectionSchemaVersion,driveSections:value?.driveSections});
function budgetLayoutChange(before,after){
  if(!(budgetRecord(before)||budgetRecord(after))||!(Number(before?.sectionSchemaVersion)>=2||Number(after?.sectionSchemaVersion)>=2))return null;
  const previous=budgetLayout(before),next=budgetLayout(after);
  return equal(previous,next)?null:{before:previous,after:next};
}
function preflightBudgetLayout(current,before,after,path){
  const change=budgetLayoutChange(before,after);if(!change)return false;
  const layout=budgetLayout(current);
  // An already acknowledged layout is in its new coordinate system. Replaying
  // old indexes must not overwrite edits made after that acknowledgement.
  if(equal(layout,change.after))return true;
  if(!equal(layout,change.before))throw mergeConflict('Сервер подтвердил обновление разделов сметы, но ее структура уже изменена в этой вкладке. Загрузите общую версию и сверьте черновик перед продолжением.',path);
  const message='Сервер подтвердил обновление разделов сметы, но после отправки появились новые позиции или изменения их разделов. Эти правки остались в этой вкладке. Загрузите общую версию и сверьте черновик перед продолжением.';
  if(!identified(before.items)||!identified(current.items)){
    if(!equal(current.items,before.items))throw mergeConflict(message,[...path,'items']);
    return false;
  }
  const previous=new Map(before.items.map(item=>[item.id,item]));
  for(const item of current.items){
    const old=previous.get(item.id);
    if(!old)throw mergeConflict(message,[...path,'items',item.id]);
    if(!equal(item.section,old.section))throw mergeConflict(message,[...path,'items',item.id,'section']);
  }
  return false;
}

// Validate the whole acknowledgement before applying any field. Otherwise a
// deleted deal edited during a retry could survive locally while its PP moved
// to trash, and a subsequent autosave would silently resurrect half a bundle.
function preflightConfirmedChange(current,before,after,path=[]){
  if(preflightBudgetLayout(current,before,after,path))return;
  for(const key of new Set([...Object.keys(before||{}),...Object.keys(after||{})])){
    const old=before?.[key],next=after?.[key],live=current[key],at=[...path,key];
    if(equal(old,next))continue;
    if(!Object.hasOwn(after,key)){
      if(Object.hasOwn(current,key)&&!equal(live,old))throw mergeConflict('Сервер подтвердил удаление, но после отправки появились новые правки. Они сохранены в этой вкладке. Загрузите общую версию и сверьте черновик перед продолжением.',at);
      continue;
    }
    if(object(old)&&object(next)&&object(live)){preflightConfirmedChange(live,old,next,at);continue;}
    if(identified(old)&&identified(next)&&identified(live)){
      const oldMap=new Map(old.map(value=>[value.id,value])),nextMap=new Map(next.map(value=>[value.id,value])),liveMap=new Map(live.map(value=>[value.id,value]));
      for(const entry of old){
        const found=liveMap.get(entry.id);
        if(!nextMap.has(entry.id)&&found&&!equal(found,entry))throw mergeConflict('Сервер подтвердил удаление записи, которую вы успели изменить. Ваши правки и связанные документы сохранены в этой вкладке. Загрузите общую версию и сверьте черновик перед продолжением.',[...at,entry.id]);
      }
      for(const entry of next){
        const previous=oldMap.get(entry.id),found=liveMap.get(entry.id);
        if(!previous&&found&&!equal(found,entry))throw mergeConflict('После сохранения обнаружены разные записи с одним идентификатором. Локальные данные сохранены. Загрузите общую версию и сверьте черновик перед продолжением.',[...at,entry.id]);
        if(previous&&found)preflightConfirmedChange(found,previous,entry,[...at,entry.id]);
      }
    }
  }
}

// Apply an acknowledged transaction without discarding typing done while it was
// in flight. Preserve object identities used by open editors and event handlers.
export function applyConfirmedDocumentChange(current,before,after){
  preflightConfirmedChange(current,before,after);
  return applyConfirmedChange(current,before,after);
}
function applyConfirmedChange(current,before,after){
  const layoutChange=budgetLayoutChange(before,after);
  if(layoutChange&&equal(budgetLayout(current),layoutChange.after))return current;
  for(const key of new Set([...Object.keys(before||{}),...Object.keys(after||{})])){
    const old=before?.[key],next=after?.[key],live=current[key];
    if(equal(old,next))continue;
    if(!Object.hasOwn(after,key)){if(equal(live,old))delete current[key];continue;}
    if(object(old)&&object(next)&&object(live)){applyConfirmedChange(live,old,next);continue;}
    if(Array.isArray(old)&&Array.isArray(next)&&Array.isArray(live)&&[...old,...next,...live].every(v=>object(v)&&typeof v.id==='string')){
      const oldMap=new Map(old.map(v=>[v.id,v])),nextIds=new Set(next.map(v=>v.id));
      for(let index=live.length-1;index>=0;index--)if(oldMap.has(live[index].id)&&!nextIds.has(live[index].id)&&equal(live[index],oldMap.get(live[index].id)))live.splice(index,1);
      for(const entry of next){const found=live.find(v=>v.id===entry.id),previous=oldMap.get(entry.id);if(found&&previous)applyConfirmedChange(found,previous,entry);else if(!found&&!previous)live.push(structuredClone(entry));}
      continue;
    }
    if(equal(live,old))current[key]=structuredClone(next);
  }
  return current;
}

// Keep the exact failed request before accepting a newer snapshot. A server may
// have committed the first request even when its response was lost in transit.
export function createDocumentSaveQueue({write,onCommit=()=>{},onError=()=>{}}){
  let tail=Promise.resolve(),failed=null,pending=0,blocked=null;
  async function attempt(job){
    let result;
    try{
      result=await write(job.data,job.binding,{mutationId:job.id});
    }catch(error){
      if(transientSaveError(error))failed=job;
      else if(failed===job)failed=null;
      if(error.status===409)blocked=error;
      onError(error);throw error;
    }
    if(failed===job)failed=null;
    try{await job.commit?.(job.data,result);await onCommit(job.data,result);}
    catch(cause){const error=new Error(cause?.status===409?cause.message:'Сервер сохранил изменения, но не удалось обновить страницу. Загрузите общую версию перед продолжением.',{cause});error.status=409;error.committed=true;blocked=error;onError(error);throw error;}
    return result;
  }
  function save(snapshot,binding,commit){
    pending++;
    const run=tail.catch(()=>{}).then(async()=>{
      if(blocked){if(snapshot===null)return;throw blocked;}
      if(failed)await attempt(failed);
      const data=typeof snapshot==='function'?await snapshot():snapshot;
      if(data==null)return;
      return attempt({id:id(),data:structuredClone(data),binding:binding?structuredClone(binding):undefined,commit});
    }).finally(()=>pending--);
    tail=run;return run;
  }
  return {save,retry:()=>save(null),settle:()=>tail,isPending:()=>pending>0,hasRetry:()=>!!failed};
}
