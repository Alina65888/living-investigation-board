import {withEstimateSections} from './project-budget.js?v=118';
import {counterpartyName} from './document-library.js?v=118';
import {contractDocx,templateName,unzipStored} from './docgen.js?v=118';
import {projectDocumentYear,resolvedProject} from './project-cards.js?v=118';
import {templateBytes} from './template-editor.js?v=118';
import {templateIdentity} from './template-storage.js?v=118';

// Use after copying a deal or choosing a different executor. An explicit archive
// folder belongs to that executor, even when the remaining deal fields are copied.
export function resetArchiveDestination(deal){
  delete deal.archiveFolderName;
  delete deal.archivePartyId;
  return deal;
}

export const archiveNameForDeal=(deal,link)=>link&&link.party===deal.executorId?link.archiveName||'':'';

export function archivePath(deal,party,boundName){
  if(!party)return ['Без контрагента'];
  const personal=party.kind==='npd';
  const leaf=(deal.archiveFolderName||'').trim()||boundName||counterpartyName(party);
  return personal?['СЗН',leaf]:[leaf];
}

export async function contractParagraphs(blob){
  const files=unzipStored(await blob.arrayBuffer());
  const source=new DOMParser().parseFromString(new TextDecoder().decode(files['word/document.xml']),'application/xml');
  if(source.querySelector('parsererror'))throw Error('Не удалось прочитать шаблон договора.');
  const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const elements=Array.from(source.getElementsByTagNameNS(ns,'p'));
  const paragraphs=elements.map(p=>Array.from(p.getElementsByTagNameNS(ns,'*'))
    .filter(el=>['t','tab','br','cr'].includes(el.localName))
    .map(el=>el.localName==='t'?el.textContent:el.localName==='tab'?'\t':'\n').join(''));
  const rows=[];
  for(const row of source.getElementsByTagNameNS(ns,'tr')){
    const cells=Array.from(row.children).filter(el=>el.localName==='tc').map(cell=>Array.from(cell.getElementsByTagNameNS(ns,'p'),p=>elements.indexOf(p)));
    if(cells.length>=6&&/^1\.\d+$/.test(paragraphs[cells[0][0]]?.trim()))rows.push(cells);
  }
  return {paragraphs,rows};
}

export async function contractSnapshots(data,links,cache){
  const out={};
  for(const link of links){
    const deal=data.deals?.find(d=>d.id===link.deal);
    if(!deal)continue;
    try{
      const folder=data.folders.find(f=>f.id===deal.folderId);
      const customer=data.parties.find(p=>p.id===deal.customerId);
      const executor=data.parties.find(p=>p.id===deal.executorId);
      if(!folder||!customer||!executor)throw Error('Заполните проект и обе стороны договора.');
      const projectInfo=resolvedProject(folder,projectDocumentYear(deal));
      const template=data.templates?.[templateName('contract',deal,executor)];
      const contract=withEstimateSections(deal,data.estimates);
      const signature=cache&&JSON.stringify([contract,projectInfo,customer,executor,templateIdentity(template)]);
      const previous=cache?.get(link.file);
      if(previous&&previous.signature===signature&&link.state!=='waiting')continue;
      const bytes=template?await templateBytes(template):undefined;
      out[deal.id]=await contractParagraphs(await contractDocx({...contract,projectInfo},customer,executor,bytes));
      cache?.set(link.file,{signature});
    }catch(e){out[deal.id]={error:e.message};}
  }
  return out;
}
