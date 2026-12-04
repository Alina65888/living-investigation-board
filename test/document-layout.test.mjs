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
