import test from 'node:test';
import assert from 'node:assert/strict';
import {compactDocumentLayout} from '../docs/document-layout.js';
test('compact document removes empty paragraphs but retains page breaks and cell endings',()=>{
 const x=compactDocumentLayout('<w:body><w:p/><w:p><w:r><w:t> </w:t></w:r></w:p><w:p><w:pPr><w:spacing w:after="200" w:before="80" w:line="240"/></w:pPr><w:r><w:t>Текст</w:t></w:r></w:p><w:p><w:r><w:br w:type="page"/></w:r></w:p><w:tbl><w:tr><w:tc><w:tcPr/><w:p/></w:tc></w:tr></w:tbl></w:body>');
 assert.doesNotMatch(x,/w:after="200"|w:before="80"|<w:t> <\/w:t>/);
 assert.match(x,/w:line="240"/);assert.match(x,/w:after="0"/);assert.match(x,/w:type="page"/);
 assert.match(x,/<\/w:p><\/w:tc>/);assert.equal(compactDocumentLayout(x),x);
});
