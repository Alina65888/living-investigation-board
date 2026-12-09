import * as G from './docgen.js?v=107';
import {contractParagraphs} from './deal-archive.js?v=107';
import {templateBytes} from './template-editor.js?v=107';

const normalized=value=>String(value||'').replace(/\s+/gu,' ').trim();
const LABELS={contract:'Договор',act:'Акт',invoice:'Счет'};

// Read the files produced by the same generators and active templates as Download.
// This preview never writes a document, changes a deal or marks a payment as paid.
export async function buildDocumentPreview(deal,customer,executor,templates={}){
  if(!customer||!executor)return {documents:[],messages:['Выберите обе стороны, чтобы увидеть текст документов.']};
  const documents=[],messages=[];
  const kinds=G.documentSet(executor).map(item=>item.id).filter(kind=>Object.hasOwn(LABELS,kind));
  for(const kind of kinds){
    if(kind==='contract'){
      const issue=G.contractIssue(deal,customer,executor);
      if(issue){messages.push(issue);continue;}
    }
    try{
      const name=G.templateName(kind,deal,executor);
      const bytes=templates[name]?await templateBytes(templates[name]):undefined;
      const generate={contract:G.contractDocx,act:G.actDocx,invoice:G.invoiceDocx}[kind];
      const {paragraphs}=await contractParagraphs(await generate(deal,customer,executor,bytes));
      const subject=normalized(G.padDateDays(deal.subject));
      const excerpts=paragraphs.filter(text=>{
        const value=normalized(text);
        if(!value)return false;
        if(kind==='contract')return subject&&value.includes(subject);
        if(kind==='act')return /(?:Обязательства|Стоимость (?:услуг|работ|товаров)|Оплачен|Оплата производится)/iu.test(value);
        return /Договор/iu.test(value)&&(!deal.number||value.includes(String(deal.number)));
      });
      documents.push({kind,title:LABELS[kind],custom:!!templates[name],paragraphs:paragraphs.filter(text=>normalized(text)),excerpts});
    }catch(error){messages.push(LABELS[kind]+': '+error.message);}
  }
  return {documents,messages};
}
