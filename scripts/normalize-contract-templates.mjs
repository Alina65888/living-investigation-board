// Update the anonymous builtin packages with the same repairs used on download.
// This also repairs old uploaded templates without replacing their wording/styles.
import {readFile,writeFile} from 'node:fs/promises';
import {unzipStored,zip} from '../docs/docgen.js';
import {normalizeTemplateLayout,compactDocumentLayout} from '../docs/document-layout.js';
const encode=new TextEncoder(),decode=new TextDecoder();
for(const name of ['services','services-gph','services-business','supply-ip','supply-org','act','act-npd']){
 const path=new URL('../docs/templates/'+name+'.docx',import.meta.url),b=await readFile(path);
 const files=unzipStored(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));
 const before=decode.decode(files['word/document.xml']);
 const after=compactDocumentLayout(normalizeTemplateLayout(before));
 if(before!==after){files['word/document.xml']=encode.encode(after);await writeFile(path,new Uint8Array(await zip(files).arrayBuffer()));console.log(name);}
}
