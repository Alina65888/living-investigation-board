const metadata=new Set(['_rev','_createdRev','_deletedTasks','updatedAt','updatedBy']);
const collections=new Set(['projects','tasks','stages','milestones','organizations','events','archive','relations']);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function content(value){
  if(Array.isArray(value))return value.map(content);
  if(object(value))return Object.fromEntries(Object.keys(value).sort().filter(key=>!metadata.has(key)).map(key=>[key,content(value[key])]));
  return value;
}
const equal=(a,b)=>JSON.stringify(content(a))===JSON.stringify(content(b));
const clone=value=>value===undefined?undefined:structuredClone(value);
function conflict(path){const error=new Error('Пока шло сохранение, другой участник изменил то же поле. Ваши правки остались в этой вкладке. Сохраните копию и загрузите общую версию.');error.status=409;error.path=path;throw error;}
export function mergeWorkspaceState(base,local,server,path=''){
  if(equal(local,base))return clone(server);
  if(equal(server,base)||equal(local,server))return clone(local);
  if(object(base)&&object(local)&&object(server)){
    const result={};
    for(const key of new Set([...Object.keys(base),...Object.keys(server),...Object.keys(local)])){
      if(metadata.has(key)){if(Object.hasOwn(server,key))result[key]=clone(server[key]);continue;}
      const b=Object.hasOwn(base,key),l=Object.hasOwn(local,key),s=Object.hasOwn(server,key),next=path?path+'.'+key:key;
      if(!b){if(l&&s&&!equal(local[key],server[key]))conflict(next);if(l||s)result[key]=clone(l?local[key]:server[key]);}
      else if(!l||!s){if(!l&&s&&!equal(server[key],base[key])||!s&&l&&!equal(local[key],base[key]))conflict(next);}
      else result[key]=mergeWorkspaceState(base[key],local[key],server[key],next);
    }
    return result;
  }
  if(Array.isArray(base)&&Array.isArray(local)&&Array.isArray(server)&&collections.has(path)){
    const maps=[base,local,server].map(list=>new Map(list.map(row=>[row.id,row]))),[bm,lm,sm]=maps,result=[];
    for(const id of new Set([...lm.keys(),...sm.keys(),...bm.keys()])){
      const b=bm.has(id),l=lm.has(id),s=sm.has(id),next=path+'.'+id;
      if(!b){if(l&&s&&!equal(lm.get(id),sm.get(id)))conflict(next);if(l||s)result.push(clone(l?lm.get(id):sm.get(id)));}
      else if(!l||!s){if(!l&&s&&!equal(sm.get(id),bm.get(id))||!s&&l&&!equal(lm.get(id),bm.get(id)))conflict(next);}
      else result.push(mergeWorkspaceState(bm.get(id),lm.get(id),sm.get(id),next));
    }
    return result;
  }
  conflict(path);
}
