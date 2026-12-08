import test from 'node:test';
import assert from 'node:assert/strict';
import {compactDocumentLayout,normalizeTemplateLayout} from '../docs/document-layout.js';
test('compact document removes empty paragraphs but retains page breaks and cell endings',()=>{
 const x=compactDocumentLayout('<w:body><w:p/><w:p><w:r><w:t> </w:t></w:r></w:p><w:p><w:pPr><w:spacing w:after="200" w:before="80" w:line="240"/></w:pPr><w:r><w:t>Текст</w:t></w:r></w:p><w:p><w:r><w:br w:type="page"/></w:r></w:p><w:tbl><w:tr><w:tc><w:tcPr/><w:p/></w:tc></w:tr></w:tbl></w:body>');
 assert.doesNotMatch(x,/w:after="200"|w:before="80"|<w:t> <\/w:t>/);
 assert.match(x,/w:line="240"/);assert.match(x,/w:after="0"/);assert.match(x,/w:type="page"/);
 assert.match(x,/<\/w:p><\/w:tc>/);assert.equal(compactDocumentLayout(x),x);
});

test('legacy act title joins the first line while the contract reference keeps its break',()=>{
 const first='<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Акт</w:t></w:r></w:p>';
 const second='<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>об исполнении обязательств по </w:t><w:br/><w:t>{{actContractReference}}</w:t></w:r></w:p>';
 const xml='<w:body>'+first+second+'<w:p><w:r><w:t>Другие условия</w:t></w:r></w:p></w:body>';
 const fixed=normalizeTemplateLayout(xml),heading=fixed.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/)[0];
 assert.equal((fixed.match(/<w:p>/g)||[]).length,2);
 assert.equal(heading.replace(/<[^>]*>/g,''),'Акт об исполнении обязательств по {{actContractReference}}');
 assert.match(heading,/<w:br\/>/);assert.match(heading,/<w:rPr><w:b\/><\/w:rPr>/);
 assert.equal(normalizeTemplateLayout(fixed),fixed);
 const custom=xml.replace('Акт</w:t>','Акт приёма-передачи</w:t>');
 assert.equal(normalizeTemplateLayout(custom),custom,'do not rewrite other types of acts');
});

test('signature separator has one space and retains the line and name formatting',()=>{
 const xml='<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>_____________________ / </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t> {{executorSignature}}</w:t></w:r></w:p>';
 const fixed=normalizeTemplateLayout(xml);
 assert.equal(fixed.replace(/<[^>]*>/g,''),'_____________________ / {{executorSignature}}');
 assert.match(fixed,/<w:rPr><w:i\/><\/w:rPr><w:t[^>]*>\{\{executorSignature\}\}/);
 assert.equal(normalizeTemplateLayout(fixed),fixed);
 const position='<w:p><w:r><w:t>{{customerPosition}}</w:t><w:br/></w:r></w:p>';
 assert.doesNotMatch(normalizeTemplateLayout(position),/<w:br/);
 const page=position.replace('<w:br/>','<w:br w:type="page"/>');
 assert.equal(normalizeTemplateLayout(page),page);
});

test('both signature lines occupy one shared row after a full line of writing space',()=>{
 const p=text=>'<w:p><w:r><w:t>'+text+'</w:t></w:r></w:p>';
 const cell=side=>'<w:tc><w:tcPr><w:tcW w:w="5000" w:type="dxa"/><w:gridSpan w:val="2"/><w:vAlign w:val="bottom"/></w:tcPr>'+p('{{'+side+'Position}}')+p('___________ / {{'+side+'Signature}}')+(side==='customer'?p('{{customerStamp}}'):'')+'</w:tc>';
 const xml='<w:tbl><w:tr><w:trPr><w:trHeight w:val="100" w:hRule="exact"/></w:trPr>'+cell('customer')+cell('executor')+'</w:tr></w:tbl>';
 const fixed=compactDocumentLayout(normalizeTemplateLayout(xml)),rows=[...fixed.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g)].map(m=>m[0]);
 assert.equal(rows.length,2);
 assert.match(rows[0],/customerPosition/);assert.match(rows[0],/executorPosition/);assert.doesNotMatch(rows[0],/Signature/);
 assert.match(rows[1],/customerSignature/);assert.match(rows[1],/executorSignature/);assert.doesNotMatch(rows[1],/Position/);
 assert.equal((rows[1].match(/<w:top w:w="0" w:type="dxa"\/>/g)||[]).length,2);
 assert.equal((rows[1].match(/<w:r><w:br\/><\/w:r>/g)||[]).length,2,'each signature has an actual blank line, not cell padding');
 assert.equal((rows[1].match(/<w:vAlign w:val="top"\/>/g)||[]).length,2);
 assert.equal((fixed.match(/<w:gridSpan w:val="2"\/>/g)||[]).length,4);
 assert.doesNotMatch(fixed,/hRule="exact"/);assert.match(rows[0],/<w:keepNext\/>/);
 assert.equal(compactDocumentLayout(normalizeTemplateLayout(fixed)),fixed);
 const filled=fixed.replace('{{customerPosition}}','Председатель совета').replace('{{executorPosition}}','Директор по подготовке и реализации культурных и образовательных проектов региона');
 assert.equal((filled.match(/<w:tr>/g)||[]).length,2,'long positions expand the shared upper row, never one signature cell');
});

test('old cell-padding signature rows gain a real blank line on each side',()=>{
 const cell=side=>'<w:tc><w:tcPr><w:tcMar><w:top w:w="240" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:t>___________ / {{'+side+'Signature}}</w:t></w:r></w:p></w:tc>';
 const xml='<w:tbl><w:tr>'+cell('customer')+cell('executor')+'</w:tr></w:tbl>';
 const fixed=compactDocumentLayout(normalizeTemplateLayout(xml));
 assert.doesNotMatch(fixed,/w:top w:w="240"/);
 const cells=[...fixed.matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g)].map(m=>m[0]);
 assert.equal(cells.length,2);
 for(const cell of cells){
  const firstText=cell.search(/<w:t\b/);
  assert.equal((cell.slice(0,firstText).match(/<w:r><w:br\/><\/w:r>/g)||[]).length,1,'each cell has one writing line before its first text run, including styled signature rules');
 }
 assert.equal(compactDocumentLayout(normalizeTemplateLayout(fixed)),fixed);
 const filled=fixed.replace('{{customerSignature}}','А. И. Петрова').replace('{{executorSignature}}','П. С. Иванов');
 assert.equal((compactDocumentLayout(filled).match(/<w:br\/>/g)||[]).length,2,'compacting after filling preserves the writing lines');
});
