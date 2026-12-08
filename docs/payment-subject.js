// Decline recognised goods for «за поставку …». Do not guess the case of
// unfamiliar words, brands or complements such as «с нанесением для участниц».
const GOODS = [
 ['футболка','футболки','футболки','футболок'],['кепка','кепки','кепки','кепок'],
 ['толстовка','толстовки','толстовки','толстовок'],['рубашка','рубашки','рубашки','рубашек'],
 ['свитшот','свитшота','свитшоты','свитшотов'],['костюм','костюма','костюмы','костюмов'],
 ['худи','худи','худи','худи'],['поло','поло','поло','поло'],
 ['пакет','пакета','пакеты','пакетов'],['сумка','сумки','сумки','сумок'],
 ['шоппер','шоппера','шопперы','шопперов'],['рюкзак','рюкзака','рюкзаки','рюкзаков'],
 ['баннер','баннера','баннеры','баннеров'],['стенд','стенда','стенды','стендов'],
 ['стойка','стойки','стойки','стоек'],['плакат','плаката','плакаты','плакатов'],
 ['буклет','буклета','буклеты','буклетов'],['листовка','листовки','листовки','листовок'],
 ['сувенир','сувенира','сувениры','сувениров'],['подарок','подарка','подарки','подарков'],
 ['фонд','фонда','фонды','фондов'],
 ['приз','приза','призы','призов'],['кубок','кубка','кубки','кубков'],
 ['медаль','медали','медали','медалей'],['диплом','диплома','дипломы','дипломов'],
 ['грамота','грамоты','грамоты','грамот'],['сертификат','сертификата','сертификаты','сертификатов'],
 ['статуэтка','статуэтки','статуэтки','статуэток'],['лента','ленты','ленты','лент'],
 ['бейдж','бейджа','бейджи','бейджей'],['значок','значка','значки','значков'],
 ['блокнот','блокнота','блокноты','блокнотов'],['ручка','ручки','ручки','ручек'],
 ['карандаш','карандаша','карандаши','карандашей'],['папка','папки','папки','папок'],
 ['бумага','бумаги',null,null],['книга','книги','книги','книг'],
 ['кружка','кружки','кружки','кружек'],['тарелка','тарелки','тарелки','тарелок'],
 ['бутылка','бутылки','бутылки','бутылок'],['вода','воды',null,null],
 ['букет','букета','букеты','букетов'],['цветок','цветка','цветы','цветов'],
 ['гвоздика','гвоздики','гвоздики','гвоздик'],['роза','розы','розы','роз'],
 ['набор','набора','наборы','наборов'],['комплект','комплекта','комплекты','комплектов'],
 ['товар','товара','товары','товаров'],['материал','материала','материалы','материалов'],
 ['изделие','изделия','изделия','изделий'],['оборудование','оборудования',null,null],
 ['продукция','продукции',null,null],['мебель','мебели',null,null],
 ['стол','стола','столы','столов'],['стул','стула','стулья','стульев'],
 ['микрофон','микрофона','микрофоны','микрофонов'],['колонка','колонки','колонки','колонок'],
 ['экран','экрана','экраны','экранов'],['проектор','проектора','проекторы','проекторов'],
];
const lower=s=>String(s||'').trim().toLocaleLowerCase('ru');
const adjective=w=>/(?:ый|ой|ий|ая|яя|ое|ее|ые|ие|ого|его|ей|ых|их)$/.test(w);
const pluralAdjective=w=>/(?:ые|ие)$/.test(w);
function genitiveAdjective(word,plural){
 const w=lower(word);
 if(plural){if(/(?:ие|ий|яя|ее)$/.test(w)||/[гкхжчшщ](?:ая|ое|ой|ый)$/.test(w))return w.replace(/(?:ие|ий|яя|ее|ая|ое|ой|ый)$/,'их');return w.replace(/(?:ые|ый|ой|ая|ое)$/,'ых');}
 return w.replace(/(?:ый|ой)$/,'ого').replace(/ий$/,/[гкх]ий$/.test(w)?'ого':'его')
  .replace(/ая$/,/[жчшщ]ая$/.test(w)&&!/(?:большая|чужая)$/.test(w)?'ей':'ой').replace(/яя$/,'ей').replace(/ое$/,'ого').replace(/ее$/,'его');
}
function declinePhrase(phrase,items,preferGenitive){
 const words=[...phrase.matchAll(/[а-яё]+(?:-[а-яё]+)*/giu)];
 if(!words.length||phrase.slice(0,words[0].index).trim())return phrase;
 let head=0;
 while(head<words.length&&!GOODS.some(f=>f.includes(lower(words[head][0])))&&adjective(lower(words[head][0])))head++;
 const token=words[head];if(!token)return phrase;
 // Only adjacent leading adjectives belong to the noun; quoted names and punctuation stop parsing.
 for(let i=1;i<=head;i++)if(phrase.slice(words[i-1].index+words[i-1][0].length,words[i].index).trim())return phrase;
 const w=lower(token[0]),forms=GOODS.find(f=>f.includes(w));if(!forms)return phrase;
 const fromItem=!preferGenitive&&(items||[]).some(it=>{const name=lower(it.name);const value=lower(phrase);return name&&(value===name||value.startsWith(name+' '));});
 const matching=(items||[]).filter(it=>{const name=lower(it.name);const value=lower(phrase);return name&&(value===name||value.startsWith(name+' '));});
 const countPlural=!preferGenitive&&w===forms[0]&&forms[3]&&matching.length===1&&Number(matching[0].qty)>1&&(!matching[0].unit||/^(?:шт\.?|штук[аи]?|компл\.?|комплект(?:а|ов)?)$/iu.test(String(matching[0].unit).trim()));
 const plural= countPlural||w===forms[2]&&(words.slice(0,head).some(t=>pluralAdjective(lower(t[0])))||(forms[0]!==forms[2]&&(w!==forms[1]||fromItem)));
 if(w!==forms[0]&&!plural)return phrase;
 const replacement=plural?forms[3]:forms[1];
 const edits=[{start:token.index,end:token.index+token[0].length,value:replacement}];
 for(const t of words.slice(0,head))edits.push({start:t.index,end:t.index+t[0].length,value:genitiveAdjective(t[0],plural)});
 // Postpositive adjectives: «футболка белая» → «футболки белой».
 const feminine=/[ая]$/.test(forms[0])||['медаль','мебель'].includes(forms[0]);
 const neuter=/[ое]$/.test(forms[0])||forms[0]==='худи';
 const postpositive=plural?/(?:ые|ие)$/:feminine?/(?:ая|яя)$/:neuter?/(?:ое|ее)$/:/(?:ый|ий)$/;
 for(let i=head+1;i<words.length;i++){
  const t=words[i],previous=words[i-1];
  if(phrase.slice(previous.index+previous[0].length,t.index).trim()||!postpositive.test(lower(t[0])))break;
  edits.push({start:t.index,end:t.index+t[0].length,value:genitiveAdjective(t[0],plural)});
 }
 for(const edit of edits.sort((a,b)=>b.start-a.start))phrase=phrase.slice(0,edit.start)+edit.value+phrase.slice(edit.end);
 return phrase;
}
export function supplyPaymentSubject(subject,items=[],preferGenitive=false){
 const value=String(subject||'').trim(),closers=[],pairs={'(':')','[':']','«':'»','„':'“','“':'”','"':'"'};let result='',start=0;
 // Split independent items only, preserving quoted names and parenthetical descriptions.
 for(let i=0;i<value.length;i++){
  const c=value[i];
  if(closers.length&&c===closers.at(-1)){closers.pop();continue;}
  if(pairs[c]){closers.push(pairs[c]);continue;}
  if(closers.length)continue;
  const separator=value.slice(i).match(/^(?:[,;]\s*|\s+и\s+)/);
  if(!separator)continue;
  result+=declinePhrase(value.slice(start,i),items,preferGenitive)+separator[0];i+=separator[0].length-1;start=i+1;
 }
 return result+declinePhrase(value.slice(start),items,preferGenitive);
}
