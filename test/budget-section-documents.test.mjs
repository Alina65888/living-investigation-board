import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipStored} from '../docs/docgen.js';
import {estimateDocx,estimateReferenceDocx} from '../docs/project-docx.js';
import {parseBudgetTables} from '../docs/project-budget-import.js';
import {SUBSIDY_SECTIONS} from '../docs/project-budget.js';

const expectedSections=[
 'Оплата труда штатных сотрудников',
 'Оплата труда привлеченных специалистов и обслуживающего персонала',
 'Аренда помещений, приобретение и аренда оборудования',
 'Программное обеспечение, IT-инфраструктура и трансляции',
 'Оформление площадок и монтаж конструкций',
 'Приобретение инвентаря и экипировки',
 'Изготовление и приобретение полиграфической продукции и канцелярских товаров',
 'Изготовление и приобретение наградной атрибутики, сувениров и призов',
 'Информационное сопровождение, фото- и видеосъемка',
 'Проживание, питание и организация поездок',
 'Транспортное обслуживание мероприятий',
 'Медицинское сопровождение и обеспечение безопасности',
 'Организация церемоний, культурных программ и экскурсий'
];
const decode=value=>value.replace(/&(lt|gt|amp|quot|apos);/g,(_,name)=>({lt:'<',gt:'>',amp:'&',quot:'"',apos:"'"}[name]));
const text=xml=>[...xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:br\b[^>]*\/\s*>/g)].map(match=>match[1]===undefined?'\n':decode(match[1])).join('');
function rows(xml){
 return [...xml.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map(match=>[...match[0].matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)].map(cell=>text(cell[0])));
}
const header=['№','Наименование','Ед. изм.','Кол-во','Стоимость за ед. (руб.)','Сумма (руб.)'];
async function source(){const bytes=await readFile(new URL('../docs/templates/estimate-competition.docx',import.meta.url));return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);}
const unpack=buffer=>{const files=unzipStored(buffer);return {files,xml:new TextDecoder().decode(files['word/document.xml'])};};
const item=(index)=>({id:'i'+index,section:index,name:'Позиция '+(index+1),description:'Описание <'+(index+1)+'> & детали',unit:'услуга',qty:2,price:100.25+index});
const estimate=items=>({id:'current',folderId:'test',year:'2026',format:'competition',sectionSchemaVersion:2,signerEnabled:false,heading:'Смета расходов',items});

test('the downloadable reference contains all approved sections, blank costs and the unchanged six-column Word layout',async()=>{
 assert.deepEqual(SUBSIDY_SECTIONS,expectedSections);
 const original=await source(),before=unpack(original),result=unpack(await (await estimateReferenceDocx(original)).arrayBuffer());
 const table=rows(result.xml);
 assert.deepEqual(table[0],header);
 assert.equal(table.length,41,'header, thirteen section/item/subtotal groups, and grand total');
 for(let index=0;index<13;index++){
  assert.deepEqual(table[1+index*3],[String(index+1)+'.',expectedSections[index]]);
  assert.deepEqual(table[2+index*3],[String(index+1)+'.1','','','','','']);
  assert.deepEqual(table[3+index*3],['','ИТОГО:','']);
 }
 assert.deepEqual(table.at(-1),['Общий ИТОГ:','']);
 assert.doesNotMatch(result.xml,/\{\{|Подписант|Фамилия|Должность/);
 assert.equal(result.xml.match(/<w:tblGrid\b[\s\S]*?<\/w:tblGrid>/)[0],before.xml.match(/<w:tblGrid\b[\s\S]*?<\/w:tblGrid>/)[0]);
 assert.equal(result.xml.match(/<w:pgMar\b[^>]*\/\s*>/)[0],before.xml.match(/<w:pgMar\b[^>]*\/\s*>/)[0]);
 for(const [name,bytes] of Object.entries(before.files))if(name!=='word/document.xml')assert.deepEqual(result.files[name],bytes,name+' remains identical to the approved source');
});

test('all thirteen populated sections export and reimport with their names, text, quantities and totals intact',async()=>{
 const e=estimate(Array.from({length:13},(_,index)=>item(index))),before=structuredClone(e);
 const result=unpack(await (await estimateDocx(e,{},await source())).arrayBuffer()),table=rows(result.xml);
 assert.deepEqual(table.filter(row=>row.length===2&&/^\d+\.$/.test(row[0])).map(row=>row[1]),expectedSections);
 const imported=parseBudgetTables([table]);
 assert.equal(imported.format,'competition');assert.equal(imported.sectionSchemaVersion,2);assert.deepEqual(imported.warnings,[]);
 assert.deepEqual(imported.items.map(row=>({section:row.section,name:row.name,description:row.description,unit:row.unit,qty:row.qty,price:row.price})),e.items.map(({id,...value})=>value));
 assert.deepEqual(e,before,'export never changes the estimate or source item identities');
});

test('populated current sections print consecutive numbers while reimport recovers canonical indexes from titles',async()=>{
 const e=estimate([item(3),item(9),item(12)]),result=unpack(await (await estimateDocx(e,{},await source())).arrayBuffer()),table=rows(result.xml);
 assert.deepEqual(table.filter(row=>row.length===2&&/^\d+\.$/.test(row[0])).map(row=>row[0]),['1.','2.','3.']);
 assert.deepEqual(table.filter(row=>row.length===6&&/^\d+\.\d+$/.test(row[0])).map(row=>row[0]),['1.1','2.1','3.1']);
 assert.deepEqual(parseBudgetTables([table]).items.map(row=>row.section),[3,9,12]);
});

test('a partially completed reference ignores unfilled rows without inventing costs or dropping completed positions',async()=>{
 const result=unpack(await (await estimateReferenceDocx(await source())).arrayBuffer()),table=rows(result.xml);
 table[2+11*3]=['12.1','Медицинское сопровождение\nДежурство бригады','услуга','1','15000','15000'];
 table[3+11*3]=['','ИТОГО:','15000'];table[table.length-1]=['Общий ИТОГ:','15000'];
 const imported=parseBudgetTables([table]);
 assert.equal(imported.items.length,1);assert.equal(imported.items[0].section,11);assert.equal(imported.items[0].price,15000);assert.deepEqual(imported.warnings,[]);
});

test('unknown and broad old headings retain source wording instead of using their old printed numbers as current categories',()=>{
 const imported=parseBudgetTables([[header,['4.','Закупка непроизведенных активов, нематериальных активов, материальных запасов и основных средств'],['4.1','Оборудование','комплект','1','5000','5000'],['13.','Специальные расходы'],['13.1','Другая позиция','услуга','1','6000','6000']]]);
 assert.equal(imported.sectionSchemaVersion,2);assert.deepEqual(imported.items.map(row=>row.section),[-1,-1]);
 assert.equal(imported.items[0].sourceSection,'Закупка непроизведенных активов, нематериальных активов, материальных запасов и основных средств');
 assert.equal(imported.items[1].sourceSection,'Специальные расходы');assert.equal(imported.items.reduce((sum,row)=>sum+row.qty*row.price,0),11000);
});
