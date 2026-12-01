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
