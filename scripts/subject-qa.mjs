// Produce anonymous real-template documents for visual review. Never contacts
// the application API or modifies workspace/customer records.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import * as G from '../docs/docgen.js';
import * as PP from '../docs/payment-orders.js';
import {proposedSubject} from '../docs/project-cards.js';
import {subjectCases,annualReferenceCase,fixture} from '../test/subject-reference-fixtures.mjs';

const destination=resolve(process.argv[2]||'../subject-qa');
await mkdir(destination,{recursive:true});
const report=[];
for(const testCase of [...subjectCases,annualReferenceCase]){
 const {deal,folder,customer,executor}=fixture(testCase);
 deal.subject=proposedSubject(deal,folder,testCase.year);
 const kinds=['contract','act',...(['ip','org'].includes(executor.kind)?['invoice']:[])];
 const outputs=[];
 for(const kind of kinds){
  const source=await readFile(new URL('../docs/templates/'+G.templateName(kind,deal,executor)+'.docx',import.meta.url));
  const buffer=source.buffer.slice(source.byteOffset,source.byteOffset+source.byteLength);
  const blob=await G[kind+'Docx'](deal,customer,executor,buffer);
  const filename=testCase.id+'-'+kind+'.docx';
  await writeFile(resolve(destination,filename),Buffer.from(await blob.arrayBuffer()));outputs.push(filename);
 }
 report.push({id:testCase.id,template:testCase.template,subject:deal.subject,expectedSubject:testCase.expectedSubject,payment:PP.paymentPurpose(deal,executor,deal.projectInfo),items:deal.items,outputs});
}
await writeFile(resolve(destination,'manifest.json'),JSON.stringify({notice:'Учебные образцы. Не для подписания или оплаты.',cases:report},null,2)+'\n');
console.log(JSON.stringify({destination,documents:report.reduce((n,r)=>n+r.outputs.length,0),cases:report.length}));
