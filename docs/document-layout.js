const paragraphText=p=>[...p.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map(m=>m[1]).join('');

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
 return xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g,p=>{
  // A manual trailing line break made the two signature columns uneven.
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
  return p;
 });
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
