const paragraphText = paragraph => [...paragraph.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map(match => match[1]).join('');

// Word may split a reference across styled runs. Change only the matched text,
// retaining every run, its formatting, and the rest of the paragraph.
function replaceText(paragraph, from, length, replacement) {
  let position = 0, inserted = false;
  return paragraph.replace(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/g, (all, open, value, close) => {
    const start = position;
    position += value.length;
    if (position <= from || start >= from + length) return all;
    const next = value.slice(0, Math.max(0, from - start)) + (inserted ? '' : replacement) + value.slice(Math.max(0, from + length - start));
    inserted = true;
    return open.replace(/\s+xml:space="[^"]*"/, '').replace(/>$/, ' xml:space="preserve">') + next + close;
  });
}

// Migrate only the known contract clauses, before filling any user values.
// Appendix headings and references to other specific numbered documents stay intact.
export function normalizeAppendixReferences(xml) {
  return xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, paragraph => {
    const text = paragraphText(paragraph);
    let pattern, replacement;
    if (/^\s*1\.1\.\s/.test(text) && /\{\{(?:serviceSubject|gphSubject|businessSubject)\}\}/.test(text)) {
      pattern = /согласно\s+Спецификации\s*\(Приложение\s+№\s*1\s+к\s+настоящему\s+договору\)/;
      replacement = 'согласно приложениям (спецификациям) к настоящему Договору';
      // The business-services reference had no appendix link in clause 1.1.
      if (!pattern.test(text) && text.startsWith('1.1. Исполнитель обязуется оказать в течение срока действия Договора Услуги по заданию Заказчика: {{businessSubject}}')) {
        pattern = /по заданию Заказчика:/;
        replacement = 'по заданию Заказчика согласно приложениям (спецификациям) к настоящему Договору:';
      }
    } else if (/^\s*2\.1\.\s/.test(text)) {
      pattern = /указанные\s+в\s+спецификации\s+и\s+касающиеся\s+предмета\s+Договора/;
      replacement = 'указанные в приложениях (спецификациях) и касающиеся предмета Договора';
    } else if (/^\s*2\.2\.1\.\s/.test(text)) {
      pattern = /перечисленные\s+в\s+п\.\s*1\.1\.\s*Договора\s+и\s+в\s+Спецификации,\s*являющихся\s+неотъемлемой\s+частью\s+Договора/;
      replacement = 'перечисленные в п. 1.1. Договора и в приложениях (спецификациях), являющихся неотъемлемой частью Договора';
    }
    const match = pattern?.exec(text);
    return match ? replaceText(paragraph, match.index, match[0].length, replacement) : paragraph;
  });
}
