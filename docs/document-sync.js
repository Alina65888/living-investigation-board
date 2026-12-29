// Contract sync is tracked per file. Keep its status separate from saving the
// shared document data, and never concatenate unrelated server messages.
const reviewStates=new Set(['blocked','error','conflict','waiting']);
const pendingStates=new Set(['pending','syncing']);
const readyStates=new Set(['ready','saved']);
const words=(count,one,few,many)=>count%100>=11&&count%100<=14?many:count%10===1?one:count%10>=2&&count%10<=4?few:many;
export const contractCount=count=>`${count} ${words(count,'договор','договора','договоров')}`;

export function contractSyncMessage(link={}){
  if(readyStates.has(link.state)&&link.reviewedWithDifferences)return 'Сверка подтверждена. Различия с версией на Google Диске сохранены.';
  if(readyStates.has(link.state))return 'Последние изменения этого договора сохранены на Google Диске.';
  if(pendingStates.has(link.state))return 'Изменения этого договора сохранены на сайте и ожидают отправки на Google Диск.';
  const message=String(link.message||'').trim();
  if(/Договор изменили на Google Диске/i.test(message))return 'Версия договора на Google Диске отличается от сохраненной. Сверьте ее с данными на сайте перед дальнейшим обновлением.';
  if(/Версия оригинала изменилась во время записи/i.test(message))return 'Версия договора на Google Диске изменилась во время отправки. Проверьте результат перед дальнейшим обновлением.';
  const clean=message.replace(/(?:Синхронизация приостановлена\.|Обновление остановлено\.|Изменения на сайте сохранены\.|Отправка будет повторена\.)\s*/gi,'').trim();
  if(clean)return clean;
  return link.state==='waiting'?'Откройте договор на сайте и проверьте данные для его подготовки.':'Сверьте этот договор на сайте и на Google Диске перед дальнейшим обновлением.';
}

export function documentSyncStatus({site='saved',drive=null,local=false,error='',single=false}={}){
  const siteStates={saving:'Сохраняем на сайте…',saved:local?'Сохранено в этом браузере':'Сохранено на сайте',offline:'Нет связи · изменения ожидают сохранения',error:'Не сохранено на сайте',conflict:'Есть конфликт изменений'};
  const source=Array.isArray(drive)?drive:drive?[drive]:[],seen=new Set();
  const links=source.map(link=>typeof link==='string'?{state:link}:link).filter(link=>{
    if(!link)return false;
    if(!link.deal)return true;
    if(seen.has(link.deal))return false;
    seen.add(link.deal);return true;
  });
  const issues=links.filter(link=>reviewStates.has(link.state)).map(link=>({...link,reason:contractSyncMessage(link)}));
  const pending=links.filter(link=>pendingStates.has(link.state)).length;
  const ready=links.filter(link=>readyStates.has(link.state)).length;
  const unknown=links.length-issues.length-pending-ready;
  let driveState='none',driveLabel=local?'Google Диск недоступен в локальном режиме':'Нет связанного файла на Google Диске';
  if(!local&&issues.length){driveState='review';driveLabel=single?'Google Диск: нужно сверить этот договор':'Google Диск: нужно сверить '+contractCount(issues.length);}
  else if(!local&&pending){driveState='syncing';driveLabel='Синхронизация с Google Диском…';}
  else if(!local&&unknown){driveState='unknown';driveLabel='Статус Google Диска пока неизвестен';}
  else if(!local&&ready){
    driveState='saved';
    driveLabel=links.some(link=>link.reviewedWithDifferences)
      ?single?'Сверка подтверждена. Различия сохранены.':'Сверка завершена. В отдельных договорах сохранены различия.'
      :single?'Договор синхронизирован с Google Диском':'Договоры синхронизированы с Google Диском';
  }
  const siteState=Object.hasOwn(siteStates,site)?site:'saved';
  const state=['error','offline','conflict','saving'].includes(siteState)?siteState:driveState==='review'?'review':driveState==='syncing'?'syncing':'saved';
  return {state,site:siteState,siteState,driveState,siteLabel:siteStates[siteState],driveLabel,detail:error,driveDetail:'',issues:local?[]:issues,
    counts:{total:links.length,review:issues.length,pending,ready,unknown},single};
}
