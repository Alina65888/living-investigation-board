import * as G from './docgen.js?v=107';
import {loadTemplate} from './docx-templates.js?v=107';
import {compactDocumentLayout} from './document-layout.js?v=107';
import {SUBSIDY_SECTIONS,visibleBudgetGroups,estimateHeading,budgetIssues,registryRows,cofinancingTotal,requestedAmount} from './project-budget.js?v=107';
const enc=new TextEncoder(),dec=new TextDecoder();
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const fill=(s,v)=>s.replace(/\{\{(\w+)\}\}/g,(_,k)=>{if(!Object.hasOwn(v,k))throw new Error('Не заполнено поле '+k);return String(v[k]??'').split(/\r?\n/).map(escape).join('</w:t><w:br/><w:t xml:space="preserve">');});
const prototype=(xml,name)=>{const r=new RegExp(`<!--${name}:start-->([\\s\\S]*?)<!--${name}:end-->`),m=xml.match(r);if(!m)throw new Error('Поврежден шаблон: '+name);return m[1];};
const money=n=>G.money(n).replace(/\u00a0/g,' ');
function fields(e,customer={}){return {heading:estimateHeading(e),officialName:e.officialName||e.subtitle||'',externalCustomer:e.externalCustomer?'Заказчик / грантодатель: '+e.externalCustomer:'',subtitle:e.subtitle||'',agreementNumber:e.agreementNumber||'_____________',agreementDate:e.agreementDate?G.longDate(e.agreementDate):`«__» ________ ${e.year} г.`,registryTitle:e.registryTitle||e.subtitle||'',signerPosition:e.signerPosition||customer.signerPosition||'Должность',signerName:e.signerName||G.initials(customer.signer||'')||'И. О. Фамилия',secondSignerPosition:e.secondSignerPosition||'',secondSignerName:e.secondSignerName||''};}
function doubleSignature(values){
 const p=text=>'<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr><w:t xml:space="preserve">'+escape(text)+'</w:t></w:r></w:p>';
 const cell=(position,name)=>'<w:tc><w:tcPr><w:tcW w:w="2500" w:type="pct"/><w:tcMar><w:top w:w="180" w:type="dxa"/><w:right w:w="150" w:type="dxa"/></w:tcMar></w:tcPr>'+p(position)+p('________________ / '+name)+'</w:tc>';
 return '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(edge=>'<w:'+edge+' w:val="nil"/>').join('')+'</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr>'+cell(values.signerPosition,values.signerName)+cell(values.secondSignerPosition,values.secondSignerName)+'</w:tr></w:tbl>';
}
async function generate(template,values,makeRows,buffer,signerEnabled=true,secondSignerEnabled=false){
 const files=G.unzipStored(buffer||await loadTemplate(template));let xml=dec.decode(files['word/document.xml']);
 // Keep project funding metadata in the card, and export a compact estimate heading.
 if(template.startsWith('estimate-'))xml=xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g,paragraph=>{
  if(paragraph.includes('{{externalCustomer}}'))return '';
  return /\{\{(?:heading|officialName|subtitle)\}\}/.test(paragraph)?compactDocumentLayout(paragraph):paragraph;
 });
 if(!signerEnabled){xml=xml.replace(/<!--signature:start-->[\s\S]*?<!--signature:end-->/g,'');xml=xml.replace(/<w:tbl[ >][\s\S]*?<\/w:tbl>/g,table=>table.includes('{{signerPosition}}')? '':table);}
 if(signerEnabled&&secondSignerEnabled){
  const signature=doubleSignature(values);
  if(xml.includes('<!--signature:start-->'))xml=xml.replace(/<!--signature:start-->[\s\S]*?<!--signature:end-->/,()=>signature);
  else xml=xml.replace(/<w:tbl[ >][\s\S]*?<\/w:tbl>/g,table=>table.includes('{{signerPosition}}')?signature:table);
 }
 for(const key of ['officialName','externalCustomer'])if(!values[key])xml=xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g,p=>p.includes('{{'+key+'}}')?'':p);
 const rows=makeRows(xml);xml=xml.replace(/<!--body:start-->[\s\S]*?<!--body:end-->/,'<!--filled-body-->');
 xml=fill(xml,values).replace('<!--filled-body-->',rows);files['word/document.xml']=enc.encode(xml);
 return new Blob([G.zip(files)],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
export async function estimateDocx(e,customer,buffer){
 const issues=budgetIssues(e);if(issues.length)throw new Error(issues.join('\n'));
 if(e.format==='grant')return grantDocx(e,customer,buffer);
 return generate(e.format==='competition'?'estimate-competition':'estimate-subsidy',{...fields(e,customer),total:money(G.sumItems(e.items))},xml=>{
  const section=prototype(xml,'section'),item=prototype(xml,'item'),subtotal=prototype(xml,'subtotal');
  return visibleBudgetGroups(e).map(g=>fill(section,{sectionNumber:g.number,sectionName:g.name})+g.items.map((i,n)=>fill(item,{itemNumber:`${g.number}.${n+1}`,itemText:[i.name,i.description].filter(Boolean).join('\n'),itemName:i.name,itemDescription:i.description||'',itemUnit:i.unit,itemQuantity:G.qty(i.qty),itemPrice:money(i.price),itemTotal:money(G.sumItems([i]))})).join('')+fill(subtotal,{subtotal:money(g.total)})).join('');
 },buffer,e.signerEnabled!==false,e.secondSignerEnabled===true);
}
// A fillable reference uses the approved table geometry, with every current
// section visible. Empty costs are intentional: this is a form, not a budget.
export async function estimateReferenceDocx(buffer){
 return generate('estimate-competition',{heading:'Смета расходов',officialName:'',externalCustomer:'',total:''},xml=>{
  const section=prototype(xml,'section'),item=prototype(xml,'item'),subtotal=prototype(xml,'subtotal');
  return SUBSIDY_SECTIONS.map((name,index)=>{
   const number=String(index+1);
   return fill(section,{sectionNumber:number,sectionName:name})+
    fill(item,{itemNumber:number+'.1',itemText:'',itemName:'',itemDescription:'',itemUnit:'',itemQuantity:'',itemPrice:'',itemTotal:''})+
    fill(subtotal,{subtotal:''});
  }).join('');
 },buffer,false);
}
async function grantDocx(e,customer,buffer){
 const total=G.sumItems(e.items),cofinancing=cofinancingTotal(e.items);
 return generate('estimate-grant',{...fields(e,customer),total:money(total),cofinancing:money(cofinancing),requested:money(total-cofinancing)},xml=>{
  const section=prototype(xml,'section'),item=prototype(xml,'item'),groups=visibleBudgetGroups(e);
  const sectionRow=(number,name,total,cofinancing)=>fill(section,{sectionNumber:number,sectionName:name,sectionTotal:money(total),sectionCofinancing:money(cofinancing),sectionRequested:money(total-cofinancing)});
  const labour=groups.filter(g=>g.index<3).flatMap(g=>g.items);
  return (labour.length?sectionRow('1','Оплата труда',G.sumItems(labour),cofinancingTotal(labour)):'')+groups.map(g=>sectionRow(g.number,g.name,g.total,g.cofinancing)+g.items.map((i,n)=>fill(item,{itemNumber:g.number+'.'+(n+1),itemText:[i.name,i.description].filter(Boolean).join('\n'),itemTotal:money(G.sumItems([i])),itemCofinancing:money(Number(i.cofinancing||0)),itemRequested:money(requestedAmount(i))})).join('')).join('');
 },buffer,e.signerEnabled!==false,e.secondSignerEnabled===true);
}
export async function registryDocx(e,deals,parties,customer,buffer){
 const rows=registryRows(e,deals,parties);if(!rows.length)throw new Error('В проекте за выбранный год еще нет договоров.');
 if(rows.some(r=>r.issues.length))throw new Error('Заполните номера, даты, контрагентов и позиции договоров перед скачиванием реестра.');
 return generate('project-register',{...fields(e,customer),total:money(G.sumItems(rows.map(r=>({qty:1,price:r.total}))))},xml=>rows.map(r=>fill(prototype(xml,'registry'),{rowNumber:r.number,rowName:r.name,rowParty:r.counterparty,rowDocuments:r.documents,rowTotal:money(r.total)})).join(''),buffer);
}
