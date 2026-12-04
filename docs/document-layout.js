const paragraphText=p=>[...p.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map(m=>m[1]).join('');

// Positions may occupy a different number of lines. Put the signatures in a
// shared table row below them. Actual blank lines are added separately.
function alignSignatureRows(xml) {
 return xml.replace(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g,row=>{
  if((row.match(/<w:tr\b/g)||[]).length!==1||/<w:vMerge\b/.test(row))return row;
  const cells=[...row.matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g)].map(m=>m[0]);
  if(cells.length!==2)return row;
  const parts=cells.map((cell,i)=>{
   const other=cell.replace(/^<w:tc\b[^>]*>|<\/w:tc>$/g,'').replace(/<w:tcPr\b[^>]*>[\s\S]*?<\/w:tcPr>/,'').replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g,'').trim();
   if(other)return null; // Leave custom content controls/other structures intact.
   const paragraphs=[...cell.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)].map(m=>m[0]);
   const at=paragraphs.findIndex(p=>paragraphText(p).includes('{{'+(i?'executor':'customer')+'Signature}}'));
   if(at<1||/<w:tbl\b/.test(cell))return null;
   // Only the standard position/name + signature blocks use this layout.
   if(!paragraphs.slice(0,at).some(p=>/\{\{(?:customer|executor)(?:Position|Title)\}\}/.test(paragraphText(p))))return null;
   return {cell,paragraphs,at};
  });
  if(parts.some(p=>!p))return row;
  const opening=row.match(/^<w:tr\b[^>]*>/)[0];
  let properties=row.match(/<w:trPr\b[^>]*>[\s\S]*?<\/w:trPr>/)?.[0]||'<w:trPr></w:trPr>';
  properties=properties.replace(/<w:(?:trHeight|cantSplit)\b[^>]*\/>/g,'').replace('</w:trPr>','<w:cantSplit/></w:trPr>');
  const makeCell=({cell,paragraphs,at},signature)=>{
   let props=cell.match(/<w:tcPr\b[^>]*>[\s\S]*?<\/w:tcPr>/)?.[0]||'<w:tcPr></w:tcPr>';
   props=props.replace(/<w:vAlign\b[^>]*\/>/g,'').replace('</w:tcPr>','<w:vAlign w:val="top"/></w:tcPr>');
   const margin=signature?'<w:top w:w="0" w:type="dxa"/>':'<w:bottom w:w="0" w:type="dxa"/>';
   const tag=signature?'top':'bottom';
   if(/<w:tcMar\b[^>]*\/>/.test(props))props=props.replace(/<w:tcMar\b[^>]*\/>/,'<w:tcMar>'+margin+'</w:tcMar>');
   else if(/<w:tcMar\b/.test(props))props=props.replace(/<w:tcMar\b[^>]*>[\s\S]*?<\/w:tcMar>/,m=>m.replace(new RegExp('<w:'+tag+'\\b[^>]*/>','g'),'').replace('</w:tcMar>',margin+'</w:tcMar>'));
   else props=props.replace('</w:tcPr>','<w:tcMar>'+margin+'</w:tcMar></w:tcPr>');
   const content=signature?paragraphs.slice(at):paragraphs.slice(0,at).map(p=>{
    if(/<w:keepNext\b/.test(p))return p.replace(/<w:keepNext\b[^>]*\/>/g,'<w:keepNext/>');
    if(/<w:pPr\b[^>]*\/>/.test(p))return p.replace(/<w:pPr\b[^>]*\/>/,'<w:pPr><w:keepNext/></w:pPr>');
    return /<w:pPr\b/.test(p)?p.replace('</w:pPr>','<w:keepNext/></w:pPr>'):p.replace(/(<w:p\b[^>]*>)/,'$1<w:pPr><w:keepNext/></w:pPr>');
   });
   return cell.match(/^<w:tc\b[^>]*>/)[0]+props+content.join('')+'</w:tc>';
  };
  return [false,true].map(signature=>opening+properties+parts.map(p=>makeCell(p,signature)).join('')+'</w:tr>').join('');
 });
}

// Use a real blank text line, not cell padding: keep it in Word and when the
// document is converted to Google Docs. This also repairs already split rows.
function addSignatureWritingLines(xml) {
 return xml.replace(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g,row=>{
  if((row.match(/<w:tr\b/g)||[]).length!==1)return row;
  const cells=[...row.matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g)].map(m=>m[0]);
  if(cells.length!==2||!cells.every((cell,i)=>{
   const first=cell.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/)?.[0]||'';
   return paragraphText(first).includes('{{'+(i?'executor':'customer')+'Signature}}');
  }))return row;
  return row.replace(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g,cell=>{
   cell=cell.replace(/<w:tcMar\b[^>]*>[\s\S]*?<\/w:tcMar>/,m=>m.replace(/<w:top\b[^>]*\/>/,'<w:top w:w="0" w:type="dxa"/>'));
   return cell.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/,p=>{
    const textAt=p.search(/<w:t\b/);
    if(/<w:br\s*\/>/.test(p.slice(0,textAt)))return p;
    const line='<w:r><w:br/></w:r>';
    return p.replace(/^(<w:p\b[^>]*>)(<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>|<w:pPr\b[^>]*\/>)?/,(all)=>all+line);
   });
  });
 });
}

// Signature rules are ordinary-weight underscores, independent of inherited bold.
function normalSignatureRule(p) {
 if(!/\{\{executorSignature\}\}/.test(paragraphText(p)))return p;
 return p.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g,run=>{
  if(!/<w:t\b[^>]*>[^<]*_+/.test(run))return run;
  const off='<w:b w:val="0"/><w:bCs w:val="0"/>';
  const normal=props=>props.replace(/<w:b(?:Cs)?\b[^>]*\/>/g,'').replace('</w:rPr>',off+'</w:rPr>');
  const m=run.match(/^(<w:r\b[^>]*>)(<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>|<w:rPr\b[^>]*\/>)?(<w:t\b[^>]*>)([^<]*)(<\/w:t><\/w:r>)$/);
  if(!m){
   if(/<w:rPr\b[^>]*\/>/.test(run))return run.replace(/<w:rPr\b[^>]*\/>/,'<w:rPr>'+off+'</w:rPr>');
   if(/<w:rPr\b/.test(run))return run.replace(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/,normal);
   return run.replace(/^(<w:r\b[^>]*>)/,'$1<w:rPr>'+off+'</w:rPr>');
  }
  const [,open,props='',tag,value,end]=m;
  const plain=props.endsWith('/>')||!props?'<w:rPr>'+off+'</w:rPr>':normal(props);
  return value.split(/(_+)/).filter(Boolean).map(s=>open+(/^_+$/.test(s)?plain:props)+tag.replace(/\s+xml:space="[^"]*"/,'').replace(/>$/,' xml:space="preserve">')+s+end).join('');
 });
}

// Repair only known template fields/layouts; preserve Word runs and their styles.
export function normalizeTemplateLayout(xml) {
 xml=xml.replace(/(<w:body\b[^>]*>\s*)(<w:p\b[^>]*>[\s\S]*?<\/w:p>)\s*(<w:p\b[^>]*>[\s\S]*?<\/w:p>)/,(all,body,first,second)=>{
  const a=paragraphText(first).trim(),b=paragraphText(second).trim();
  const standalone=a==='Акт'&&b.startsWith('об исполнении обязательств по');
  const reference=a==='{{actTitle}}'&&b==='{{actReference}}';
  if(!standalone&&!reference)return all;
  const content=second.replace(/^<w:p\b[^>]*>/,'').replace(/<\/w:p>$/,'').replace(/^<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>|^<w:pPr\b[^>]*\/>/,'');
  const separator=standalone?'<w:r><w:t xml:space="preserve"> </w:t></w:r>':'<w:r><w:br/></w:r>';
  return body+first.replace(/<\/w:p>$/,separator+content+'</w:p>');
 });
 // The old NPD reference left a space on each side of a Word run boundary.
 xml=xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g,p=>{
  // Move the old position break to the shared signature row on both sides.
  if(/^\{\{(?:customer|executor)Position\}\}$/.test(paragraphText(p).trim())){
   p=p.replace(/<w:br\b(?=[^>]*\/\>)(?![^>]*w:type="(?:page|column)")[^>]*\/>/g,'');
  }
  for(const m of [...paragraphText(p).matchAll(/(_+)\s*\/\s*(\{\{(?:customer|executor)Signature\}\})/g)].reverse()){
   const from=m.index+m[1].length,to=m.index+m[0].length-m[2].length;let pos=0,inserted=false;
   p=p.replace(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/g,(all,open,s,close)=>{
    const start=pos;pos+=s.length;
    if(pos<=from||start>=to)return all;
    const value=s.slice(0,Math.max(0,from-start))+(inserted?'':' / ')+s.slice(Math.max(0,to-start));
    inserted=true;
    return open.replace(/\s+xml:space="[^"]*"/,'').replace(/>$/,' xml:space="preserve">')+value+close;
   });
  }
  // Appendix reference is right-aligned across the full text width.
  if(/\{\{(?:businessAppendixReference|appendixReference)\}\}/.test(paragraphText(p))){
   p=p.replace(/<w:ind\b[^>]*\/>/g,'<w:ind w:left="0" w:right="0" w:firstLine="0"/>');
  }
  return normalSignatureRule(p);
 });
 return addSignatureWritingLines(alignSignatureRows(xml));
}

// Compact paragraph layout for contracts and acts, including user-uploaded templates.
export function compactDocumentLayout(xml) {
  const spacing = '<w:spacing w:before="0" w:after="0" w:beforeAutospacing="0" w:afterAutospacing="0"/>';
  xml = xml.replace(/<w:p\b[^>]*\/>/g, '');
  xml = xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, paragraph => {
    if ((paragraph.match(/<w:p\b/g) || []).length > 1) return paragraph;
    const visible = [...paragraph.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].some(match => match[1].trim());
    const structural = /<w:(?:drawing|pict|object|sectPr|fldChar|instrText|bookmarkStart|commentRangeStart|sdt)\b|<w:br\b[^>]*w:type=["'](?:page|column)["']|<w:pageBreakBefore\b(?![^>]*w:val=["'](?:0|false)["'])/.test(paragraph);
    if (!visible && !structural) return '';
    if (/<w:pPr\b[^>]*\/>/.test(paragraph)) paragraph = paragraph.replace(/<w:pPr\b[^>]*\/>/, '<w:pPr>'+spacing+'</w:pPr>');
    else if (!/<w:pPr\b/.test(paragraph)) paragraph = paragraph.replace(/(<w:p\b[^>]*>)/, '$1<w:pPr>'+spacing+'</w:pPr>');
    else if (!/<w:spacing\b/.test(paragraph)) paragraph = paragraph.replace('</w:pPr>', spacing+'</w:pPr>');
    return paragraph.replace(/<w:spacing\b[^>]*\/>/g, tag => tag.replace(/\s+w:(?:before|after|beforeLines|afterLines|beforeAutospacing|afterAutospacing)="[^"]*"/g, '').replace('/>', ' w:before="0" w:after="0" w:beforeAutospacing="0" w:afterAutospacing="0"/>'));
  });
  // Word requires a final paragraph in every cell, even after a nested table.
  xml = xml.replace(/<\/w:tc>/g, (close, offset) => {
    const before = xml.slice(0, offset).trimEnd();
    return /<\/w:p>$|<w:p\b[^>]*\/>$/.test(before) ? close : '<w:p><w:pPr>'+spacing+'<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>'+close;
  });
  return xml;
}
