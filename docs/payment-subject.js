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
const clean=value=>String(value??'').trim();
const lower=value=>clean(value).toLocaleLowerCase('ru');
const nominalAdjective=word=>/(?:ый|ой|ий|ая|яя|ое|ее|ые|ие)$/.test(word);
const anyAdjective=word=>/(?:ый|ой|ий|ая|яя|ое|ее|ые|ие|ого|его|ой|ей|ых|их)$/.test(word);
const pluralAdjective=word=>/(?:ые|ие)$/.test(word);
const pieceUnit=unit=>!clean(unit)||/^(?:шт\.?|штук[аи]?|ед\.?|единиц[аы]?)$/iu.test(clean(unit));
function countableQuantity(item,head){
 const count=Number(String(item?.qty??'').replace(',','.'));
 if(!Number.isFinite(count)||count<=1)return false;
 const unit=clean(item?.unit);
 return pieceUnit(unit)||(head==='комплект'&&/^(?:компл\.?|комплект(?:а|ов)?)$/iu.test(unit))||(head==='набор'&&/^набор(?:а|ов)?$/iu.test(unit));
}
export function inflectAdjective(word,{plural=false,grammaticalCase='genitive'}={}){
 const w=lower(word);
 if(!nominalAdjective(w))return w;
 if(plural){
  const soft=/(?:ие|ий|яя|ее)$/.test(w)||/[гкхжчшщ](?:ая|ое|ой|ый)$/.test(w);
  return w.replace(/(?:ые|ие|ый|ой|ий|ая|яя|ое|ее)$/,grammaticalCase==='nominative'?(soft?'ие':'ые'):(soft?'их':'ых'));
 }
 if(grammaticalCase==='nominative')return w;
 return w.replace(/(?:ый|ой)$/,'ого').replace(/ий$/,/[гкх]ий$/.test(w)?'ого':'его')
  .replace(/ая$/,/[жчшщ]ая$/.test(w)&&!/(?:большая|чужая)$/.test(w)?'ей':'ой').replace(/яя$/,'ей').replace(/ое$/,'ого').replace(/ее$/,'его');
}
// Delimiters inside quotations and descriptions are data, not separate items.
export function mapSubjectPhrases(value,transform,{conjunctions=true,commas=true}={}){
 value=String(value??'');
 const closers=[],pairs={'(':')','[':']','«':'»','„':'“','“':'”','"':'"'};
 let result='',start=0;
 for(let i=0;i<value.length;i++){
  const char=value[i];
  if(closers.length&&char===closers.at(-1)){closers.pop();continue;}
  if(pairs[char]){closers.push(pairs[char]);continue;}
  if(closers.length)continue;
  const separator=value.slice(i).match(conjunctions?(commas?/^(?:[,;]\s*|\s+и\s+)/:/^(?:;\s*|\s+и\s+)/):(commas?/^[,;]\s*/:/^;\s*/));
  if(!separator)continue;
  result+=transform(value.slice(start,i))+separator[0];i+=separator[0].length-1;start=i+1;
 }
 return result+transform(value.slice(start));
}
function inspectGoods(phrase){
 const words=[...phrase.matchAll(/[а-яё]+(?:-[а-яё]+)*/giu)];
 if(!words.length||phrase.slice(0,words[0].index).trim())return null;
 let head=0;
 while(head<words.length&&!GOODS.some(forms=>forms.includes(lower(words[head][0])))&&anyAdjective(lower(words[head][0])))head++;
 const token=words[head];if(!token)return null;
 for(let i=1;i<=head;i++)if(phrase.slice(words[i-1].index+words[i-1][0].length,words[i].index).trim())return null;
 const value=lower(token[0]),forms=GOODS.find(row=>row.includes(value));if(!forms)return null;
 const leading=words.slice(0,head);
 const following=words[head+1];
 const adjacentFollowing=following&&!phrase.slice(token.index+token[0].length,following.index).trim()?lower(following[0]):'';
 const visiblyPlural=leading.some(t=>pluralAdjective(lower(t[0])))||pluralAdjective(adjacentFollowing);
 return {words,head,token,value,forms,leading,visiblyPlural};
}
function rewriteGoods(phrase,{item,grammaticalCase='genitive',preferGenitive=false,fromItem=false}={}){
 const info=inspectGoods(phrase);if(!info)return {text:phrase,recognized:false};
 const {words,head,token,value,forms,leading,visiblyPlural}=info;
 // A previously supplied genitive is authoritative. Ambiguous forms such as
 // «футболки» mean a plural only when their source or adjective establishes it.
 const originalPlural=!!forms[2]&&value===forms[2]&&(visiblyPlural||(forms[0]!==forms[2]&&(value!==forms[1]||fromItem)));
 const isNominative=value===forms[0]||originalPlural;
 if(preferGenitive||!isNominative)return {text:phrase,recognized:true,grammaticalCase:'genitive',plural:originalPlural};
 const plural=!!forms[2]&&(originalPlural||countableQuantity(item,forms[0]));
 const replacement=grammaticalCase==='nominative'?(plural?forms[2]:forms[0]):(plural?forms[3]:forms[1]);
 if(!replacement)return {text:phrase,recognized:true,plural};
 const edits=[{start:token.index,end:token.index+token[0].length,value:replacement}];
 for(const t of leading)edits.push({start:t.index,end:t.index+t[0].length,value:inflectAdjective(t[0],{plural,grammaticalCase})});
 // Recognize an adjective using the SOURCE number/gender, then inflect it to
 // the TARGET number. This covers «футболка белая» with qty > 1 correctly.
 const feminine=/[ая]$/.test(forms[0])||['медаль','мебель'].includes(forms[0]);
 const neuter=/[ое]$/.test(forms[0])||forms[0]==='худи';
 const postpositive=originalPlural?/(?:ые|ие)$/:feminine?/(?:ая|яя)$/:neuter?/(?:ое|ее)$/:/(?:ый|ий|ой)$/;
 for(let i=head+1;i<words.length;i++){
  const t=words[i],previous=words[i-1];
  if(phrase.slice(previous.index+previous[0].length,t.index).trim()||!postpositive.test(lower(t[0])))break;
  const next=words[i+1];
  if(!originalPlural&&!feminine&&!neuter&&/ой$/iu.test(t[0])&&next&&!/^(?:с|со|для|по|без|на|в|во|под)$/iu.test(next[0])&&!/(?:ый|ий)$/iu.test(next[0]))break;
  edits.push({start:t.index,end:t.index+t[0].length,value:inflectAdjective(t[0],{plural,grammaticalCase})});
 }
 for(const edit of edits.sort((a,b)=>b.start-a.start))phrase=phrase.slice(0,edit.start)+edit.value+phrase.slice(edit.end);
 return {text:phrase,recognized:true,plural,grammaticalCase};
}
export function goodsSubjectForm(item={}){
 const value=clean(item.name);
 let recognized=true,any=false,needsReview=false;
 const text=mapSubjectPhrases(value,phrase=>{
  const result=rewriteGoods(phrase,{item,grammaticalCase:'nominative',fromItem:true});
  any=true;recognized&&=result.recognized;needsReview||=result.grammaticalCase==='genitive';
  return result.text;
 });
 return {text:recognized?text:value,recognized:any&&recognized,needsReview};
}
export function supplyPaymentSubject(subject,items=[],preferGenitive=false,{preserveNumber=false}={}){
 const value=clean(subject);if(preferGenitive)return value;
 const parts=text=>{const out=[];mapSubjectPhrases(text,phrase=>{out.push(clean(phrase));return phrase;});return out;};
 const starts=(text,name)=>!!name&&(text===name||text.startsWith(name+' '));
 const sources=(items||[]).map(item=>({item,automatic:goodsSubjectForm(item)}));
 // Incomplete compound names are one unresolved phrase, not a license to
 // decline only their first half («Футболка черная и белая»).
 if(sources.some(({item,automatic})=>!automatic.recognized&&starts(lower(value),lower(item.contractName||item.name))))return value;
 if(parts(value).some(part=>/^[а-яё-]+$/iu.test(part)&&nominalAdjective(lower(part))&&!inspectGoods(part)))return value;
 return mapSubjectPhrases(value,phrase=>{
  const normalized=lower(phrase),matches=name=>starts(normalized,lower(name));
  const matching=sources.map(({item,automatic})=>({item,
   source:[item.name,...parts(item.name)].some(matches)||(!preserveNumber&&!clean(item.contractName)&&automatic.recognized&&[automatic.text,...parts(automatic.text)].some(matches)),
   manual:[item.contractName,...parts(item.contractName)].some(matches),
  })).filter(match=>match.source||match.manual);
  const unique=matching.length===1?matching[0].item:undefined;
  return rewriteGoods(phrase,{item:preserveNumber||clean(unique?.contractName)?undefined:unique,fromItem:matching.some(match=>match.source),preferGenitive}).text;
 });
}
