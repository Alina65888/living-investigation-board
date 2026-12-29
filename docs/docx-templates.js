import {compactDocumentLayout,normalizeTemplateLayout} from './document-layout.js?v=118';
import {normalizeAppendixReferences} from './document-references.js?v=118';
// Fill the approved Word packages without rebuilding their styles, sections or tables.
import {projectReferenceText, shortCounterpartyName} from './document-library.js?v=118';
import * as G from './docgen.js?v=118';

const encode = new TextEncoder(), decode = new TextDecoder();
const xml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
const digits = s => String(s ?? '').replace(/\D/g, '');
const cache = new Map();

// Transaction type and legal status are independent. One service layout handles
// both business statuses; dynamic party fields provide their different requisites.
const CONTRACT_TEMPLATES = {
  services: {person:'services-gph', npd:'services', ip:'services-business', org:'services-business'},
  supply: {ip:'supply-ip', org:'supply-org'},
};
const GPH_TERMS={
  monthly:'в размере 100% ежемесячной оплаты в течение 15 календарных дней с момента окончания расчетного месяца',
  act:'в размере 100% оплаты в течение 15 (Пятнадцати) календарных дней с момента подписания Акта об оказании услуг',
};
const validGphRate=d=>!String(d.gphTaxRate??'').trim()||(/^\d{1,2}(?:[.,]\d{1,2})?$/.test(String(d.gphTaxRate))&&Number(String(d.gphTaxRate).replace(',','.'))>0);
function gphTax(d){
  if(!validGphRate(d))throw Error('Проверьте ставку НДФЛ или оставьте поле пустым.');
  const rate=String(d.gphTaxRate??'').trim().replace('.',',');
  return 'Сумма указана с учетом НДФЛ'+(rate?' ('+rate+'%)':'')+'.';
}
const paymentTerms = (type, executor) => type === 'services' && executor?.kind === 'npd'
  ? 'в течение 15 (Пятнадцати) календарных дней с момента подписания Акта об оказании услуг'
  : 'в течение 15 (Пятнадцати) рабочих дней с момента подписания Акта об исполнении обязательств и/или УПД';

export function templateName(kind, deal, executor) {
  if (kind === 'invoice') return executor.kind === 'ip' ? 'invoice-ip' : 'invoice-org';
  if (kind === 'act') return executor.kind === 'npd' && deal.type === 'services' ? 'act-npd' : 'act';
  return CONTRACT_TEMPLATES[deal.type]?.[executor?.kind] || null;
}

export function contractTemplateInfo(deal, executor) {
  const name = templateName('contract', deal, executor);
  if (!name) return null;
  if(name==='services-gph')return {title:'Услуги — ГПХ с физическим лицом',payment:Object.hasOwn(GPH_TERMS,deal.gphPayment)?'Оплата '+GPH_TERMS[deal.gphPayment]+'.':'Выберите срок оплаты на шаге 2.'};
  const status = {npd:'самозанятый', ip:'ИП', org:'организация (ООО, НКО)'}[executor.kind];
  return {title:G.DEAL_TYPES[deal.type].short+' — '+status, payment:'Оплата 100% '+paymentTerms(deal.type,executor).replace(' (Пятнадцати)','')+'.'};
}

export async function loadTemplate(name) {
  if (!cache.has(name)) {
    const url = new URL(`./templates/${name}.docx`, import.meta.url);
    url.search = new URL(import.meta.url).search;
    const request = fetch(url).then(async r => {
      if (!r.ok) throw new Error('Не удалось загрузить шаблон документа. Обновите страницу и попробуйте ещё раз.');
      const buffer = await r.arrayBuffer();
      // Detect HTML fallbacks before putting them into the cache.
      if (!G.unzipStored(buffer)['word/document.xml']) throw new Error('Повреждён шаблон документа');
      return buffer;
    }).catch(error => { cache.delete(name); throw error; });
    cache.set(name, request);
  }
  return cache.get(name);
}

function partyData(p, side, role, tail) {
  const title = G.partyTitle(p), personal = p.kind === 'npd' || p.kind === 'person';
  const preamble = G.partyPreamble(p, role);
  const lead = personal ? preamble.slice(0, preamble.indexOf(',')) : title;
  const fields = {
    Title: title, ShortTitle: G.partyShortTitle(p), Role: role, RoleColon: role + ':',
    BusinessTitle: p.kind==='ip' ? `ИП ${p.fio}` : G.partyShortTitle(p).replace(/^Общество с ограниченной ответственностью\s+/i,'ООО '),
    HeadTitle: p.kind === 'ip' ? 'Индивидуальный предприниматель' : title,
    HeadName: p.kind === 'ip' ? p.fio : '',
    PreambleName: lead, PreambleTail: preamble.slice(lead.length) + ', ' + tail,
    RegistrationLabel: personal ? 'Паспорт' : p.kind === 'ip' ? 'ОГРНИП' : 'ОГРН',
    Registration: personal ? p.passport : p.ogrn,
    TaxLabel: p.kind === 'org' ? 'ИНН / КПП' : 'ИНН',
    Tax: p.kind === 'org' ? `${digits(p.inn)} / ${digits(p.kpp)}` : digits(p.inn),
    Inn: digits(p.inn), Kpp: p.kind === 'org' ? digits(p.kpp) : '',
    AddressLabel: 'Адрес', Address: p.address, AccountLabel: 'Р/с', Account: p.account,
    BankLabel: 'Банк', Bank: p.bank, CorrLabel: 'К/с', Corr: p.corr,
    BikLabel: 'БИК', Bik: p.bik, EmailLabel: 'E-mail', Email: p.email,
    Position: p.kind === 'org' ? cap(p.signerPosition || 'Директор') : p.kind === 'ip' ? 'Индивидуальный предприниматель' : p.fio,
    Signature: G.initials(p.kind === 'org' ? p.signer : p.fio), Stamp: personal ? '' : 'М. П.',
  };
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [side + key, value ?? '']));
}

// Never infer an expense category from the executor's legal status.
// One merged heading covers the specification. If several sections were
// selected, list each once, preserving the order and numbering of the items.
export function specificationHeading(deal) {
  const manual = String(deal.itemGroup ?? '').trim();
  const names = (deal.items || []).map(item => String(item.estimateDefaults?.sectionTitle ?? '').trim());
  const fromBudget = names.length && names.every(Boolean) ? [...new Set(names)].join('\n') : '';
  const fallback = deal.type === 'supply' ? 'Товары' : deal.type === 'works' ? 'Работы' : 'Услуги';
  return { title: manual || fromBudget || fallback, manual, fromBudget, fallback };
}

// Existing NPD and GPH templates, including saved copies, use a fixed label
// instead of {{itemGroup}}. Only bind the two-cell header just before the
// repeated specification rows. Never replace the same words in the contract.
function bindSpecificationHeading(source) {
  const at = source.search(/<!--items:\d+:start-->/);
  if (at < 0) return source;
  const prefix = source.slice(0, at);
  const row = [...prefix.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g)].at(-1);
  if (!row || prefix.slice(row.index + row[0].length).trim()) return source;
  const cells = [...row[0].matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g)];
  const content = cell => cell[0].replace(/<[^>]*>/g, '').trim();
  if (cells.length !== 2 || content(cells[0]) !== '1' || content(cells[1]) !== 'Услуги') return source;
  const offset = row.index + cells[1].index;
  let inserted = false;
  const cell = cells[1][0].replace(/(<w:t\b[^>]*>)([^<]+)(<\/w:t>)/g, (all, open, text, close) => {
    if (!text.trim()) return all;
    const value = inserted ? '' : '{{itemGroup}}';
    inserted = true;
    return open + value + close;
  });
  return source.slice(0, offset) + cell + source.slice(offset + cells[1][0].length);
}

function dataFor(deal, customer, executor) {
  const t = G.DEAL_TYPES[deal.type], total = G.sumItems(deal.items),project=deal.projectInfo||{},projectReference=projectReferenceText(project);
  const period = deal.period ? ' ' + G.formatServicePeriod(deal.period) : '', reference = `Договору ${executor.kind==='person'&&deal.type==='services'?'возмездного оказания услуг':t.title} № ${deal.number} от ${G.longDate(deal.date).replace(/ г\.$/, ' года')}${projectReference}`;
  const customerBy = deal.type === 'supply' ? 'Покупателем' : 'Заказчиком';
  const executorBy = deal.type === 'supply' ? 'Поставщиком' : deal.type === 'works' ? 'Подрядчиком' : 'Исполнителем';
  const businessPeriod=G.formatServicePeriod(deal.period||'').trim().replace(/^в период\s+/i,'').replace(/ г\.$/,' года');
  const payment = `${t.cust} оплачивает Стоимость по Договору ${t.execDat} путем перечисления денежных средств на расчетный счет ${t.execGen} в размере 100% оплаты ${paymentTerms(deal.type,executor)}.`;
  const subject = deal.type === 'supply'
    ? `1.1. Поставщик обязуется поставить в течение срока действия Договора Товары по заданию Покупателя согласно приложениям (спецификациям) к настоящему Договору: ${deal.subject}${period}, а Покупатель в случае отсутствия мотивированных возражений обязуется принять и оплатить Товар.`
    : deal.type === 'services'
      ? `1.1. Исполнитель обязуется оказать Услуги в течение срока действия Договора по заданию Заказчика согласно приложениям (спецификациям) к настоящему Договору: ${deal.subject}${period}, а Заказчик в случае отсутствия мотивированных возражений обязуется принять и оплатить данную услугу.`
      : `1.1. ${t.exec} обязуется по заданию Заказчика ${t.verb} ${t.objAcc} согласно приложениям (спецификациям) к настоящему Договору: ${deal.subject}${period}, а Заказчик в случае отсутствия мотивированных возражений обязуется принять и оплатить ${t.objAcc}.`;
  return {
    ...partyData(customer, 'customer', t.cust, 'с другой стороны,'),
    ...partyData(executor, 'executor', t.exec, 'с одной стороны, и'),
    projectName:project.name||'',projectOfficialName:project.officialName||'',projectContractName:project.contractName||'',projectCustomer:project.externalCustomer||'',projectStartDate:project.startDate?G.longDate(project.startDate):'',projectEndDate:project.endDate?G.longDate(project.endDate):'',projectAgreementNumber:project.agreementNumber||'',projectAgreementDate:project.agreementDate?G.longDate(project.agreementDate):'',
    executorGen: t.execGen, executorDat: t.execDat, executorInstrumental: executorBy,
    customerGen: t.custGen, customerDat: t.custDat, customerInstrumental: customerBy,
    verbObject: `${t.verb} ${t.objAcc}`, objectQuality: deal.type === 'works' ? 'Работ, выполняемых' : 'Услуг, оказываемых',
    contractTitle: `${t.title} № ${deal.number}`,
    city: /^(г\.|с\.|пос\.|п\.|д\.)\s/.test(deal.city || '') ? deal.city : `г. ${deal.city || 'Казань'}`,
    date: G.longDate(deal.date), subjectClause: G.formatServicePeriod(G.padDateDays(subject)), paymentClause: '3.2. ' + payment,
    businessSubject: G.padDateDays(deal.subject).trim()+(businessPeriod?' в период '+businessPeriod:''),
    priceLead: `3.1. Стоимость ${t.objGen.toLowerCase()} по настоящему договору составляет: `,
    amountWithWords: G.amountWithWords(total), vatLine: G.vatLine(total, executor),
    appendixContract: `к Договору ${t.title}`, appendixReference: `№ ${deal.number} от ${G.longDate(deal.date).replace(/ (года|г\.)$/, '\u00a0$1')}`,
    itemGroup: specificationHeading(deal).title,
    businessAppendixReference: `№ ${deal.number} от ${G.longDate(deal.date).replace(/ г\.$/,' года').replace(/ (года|г\.)$/, '\u00a0$1')}`,
    contractNumber: deal.number, contractDateYear: G.longDate(deal.date).replace(/ г\.$/,' года'),
    businessDeadline: deal.deadline ? `${t.term}: ${G.longDate(deal.deadline)}` : deal.period ? `${t.term}: ${G.formatServicePeriod(deal.period)}` : '',
    totalLabel: G.vatPayer(executor) ? 'ИТОГО с НДС:' : executor.kind === 'npd' ? 'ИТОГО:' : 'ИТОГО без НДС:', total: G.money(total),
    appendixPayment: `Порядок расчетов: оплата производится ${customerBy} путем перечисления денежных средств на расчетный счет ${t.execGen} в размере 100% оплаты в соответствии с п. 3.2 Договора.`,
    appendixTotal: `Общая стоимость настоящего Приложения составляет: ${G.amountWithWords(total)} ${G.vatLine(total, executor)}`,
    deadline: deal.type==='services'&&deal.period ? `${t.term}: ${G.formatServicePeriod(deal.period)}` : deal.deadline ? `${t.term}: ${G.longDate(deal.deadline)}` : '',
    businessServiceDeadline: deal.deadline ? `Срок оказания услуг: ${G.longDate(deal.deadline)}` : deal.period ? `Срок оказания услуг: ${G.formatServicePeriod(deal.period)}` : '',
    invoiceTitle: `Счет на оплату № ${deal.invoiceNumber || deal.number} от ${G.longDate(deal.invoiceDate || deal.date)}`,
    invoiceExecutor: `${G.partyTitle(executor)}, ИНН: ${digits(executor.inn)}`,
    invoiceCustomer: `${G.partyTitle(customer)}, ИНН: ${digits(customer.inn)}`,
    invoiceBasis: `Договор ${t.title} № ${deal.number} от ${G.shortDate(deal.date)}${projectReference}`,
    invoiceVatLabel: G.vatPayer(executor) ? `В том числе НДС ${G.vatRate(executor)}%:` : 'НДС:',
    invoiceVat: G.vatPayer(executor) ? G.money(G.vatAmount(total, executor)) : '–',
    invoiceCount: `Всего наименований ${deal.items.length} на сумму: ${G.money(total).split(',')[0]} руб. – ${G.money(total).split(',')[1]} коп.`,
    amountWords: G.amountWords(total),
    actTitle: 'Акт об исполнении обязательств по', actReference: reference, actContractReference: reference,
    actDate: G.longDate(deal.actDate || deal.deadline || deal.date),
    actIntro: 'совместно именуемые «Стороны», составили настоящий акт, в дальнейшем «Акт», о нижеследующем:',
    actDelivery: `1. Обязательства ${t.execGen} по ${reference}${period} выполнены в полном объеме в соответствии с Договором и приложениями (спецификациями) к нему.`,
    actPayment: `2. Стоимость ${t.objGen.toLowerCase()} составляет: ${G.amountWithWords(total)} ${executor.kind==='person'&&deal.type==='services'?gphTax(deal):G.vatLine(total, executor)} ${deal.paid ? `Оплачена ${customerBy} в полном объеме.` : 'Оплата производится в соответствии с п. 3.2 Договора.'}`,
    actClaims: '3. Акт подтверждает отсутствие претензий к объему и качеству исполнения и составлен в двух экземплярах, имеющих одинаковую юридическую силу, по одному для каждой из Сторон.',
  };
}

function fill(xmlText, values) {
  return xmlText.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!Object.hasOwn(values, key)) throw new Error('Не заполнено поле шаблона: ' + key);
    // Line breaks stay inside the existing run, inheriting its exact font and size.
    return String(values[key] ?? '').split(/\r?\n/).map(xml).join('</w:t><w:br/><w:t xml:space="preserve">');
  });
}

function fillItems(document, items, approved=false) {
  const money=n=>approved?G.money(n).replace(/\u00a0/g,' '):G.money(n);
  const re = /<!--items:\d+:start-->([\s\S]*?)<!--items:\d+:end-->/g;
  const matches = [...document.matchAll(re)];
  if (!matches.length) return document;
  const rows = items.map((it, i) => fill(matches[Math.min(i, matches.length-1)][1], {
    itemNumber: `1.${i+1}`, invoiceItemNumber: String(i+1), itemName: it.name,
    itemDescription: it.description || '', itemFullName: [it.name,it.description].filter(Boolean).join('\n'),
    itemInlineDescription: [it.name,it.description].filter(Boolean).join(' '),
    itemUnit: it.unit || '', itemQuantity: G.qty(it.qty), itemPrice: money(it.price), itemTotal: money(it.qty * it.price),
  })).join('');
  let first = true;
  return document.replace(re, () => { const result = first ? rows : ''; first = false; return result; });
}

// Select from all supplied references. Never substitute a different deal or tax status.
export function contractAvailability(deal, customer, executor) {
  if(!customer||!executor)return {message:'Выберите заказчика и исполнителя.',step:1,field:!customer?'customerId':'executorId',action:'Выбрать стороны'};
  if(customer.kind!=='org')return {message:'В предоставленных образцах заказчик — организация. Проверьте карточку заказчика.',step:1,party:'customerId',action:'Проверить заказчика'};
  if(executor.kind==='person'){
    if(deal.type!=='services')return {message:'Образец ГПХ с физлицом предоставлен только для услуг.',step:2,field:'type',action:'Выбрать услуги'};
    if(!executor.fio?.trim()||!executor.passport?.trim()||!/^\d{11}$/.test(String(executor.snils||'').replace(/[-\s]/g,'')))return {message:'Для ГПХ заполните ФИО, паспорт и СНИЛС (11 цифр) в карточке исполнителя.',step:1,party:'executorId',action:'Открыть реквизиты'};
    if(!deal.period?.trim())return {message:'Укажите период оказания услуг по ГПХ.',step:2,field:'period',action:'Указать период'};
    if(!Object.hasOwn(GPH_TERMS,deal.gphPayment))return {message:'Выберите срок оплаты по ГПХ: он будет одинаковым в договоре и спецификации.',step:2,field:'gphPayment',action:'Выбрать срок оплаты'};
    if(!validGphRate(deal))return {message:'Проверьте ставку НДФЛ или оставьте поле пустым.',step:2,field:'gphTaxRate',action:'Проверить ставку'};
  }
  if(!templateName('contract',deal,executor)){
    const commercial=['ip','org'].includes(executor.kind);
    return {message:commercial?'Для ИП и организаций доступны договоры услуг и поставки. Сейчас выбран другой тип сделки. Выберите подходящий предмет на шаге 2; статус контрагента менять не нужно.':executor.kind==='npd'?'Для самозанятого подключен ваш договор услуг. Проверьте тип сделки; для другого предмета нужен соответствующий образец.':'Среди предоставленных образцов нет договора с физлицом без статуса ИП или НПД. Проверьте карточку контрагента.',step:commercial||executor.kind==='npd'?2:1,...(commercial||executor.kind==='npd'?{field:'type'}:{party:'executorId'}),action:commercial||executor.kind==='npd'?'Проверить тип сделки':'Проверить контрагента'};
  }
  if(executor.kind==='npd'&&!String(deal.period||'').trim())return {message:'Укажите период оказания услуг, например: с 20 сентября по 31 октября 2026 г.',step:2,field:'period',action:'Указать период услуг'};
  return null;
}
export function contractIssue(deal, customer, executor) {
  return contractAvailability(deal,customer,executor)?.message||'';
}
function approvedContractData(deal, customer, executor) {
  const values=dataFor(deal,customer,executor);
  const servicePeriod=G.formatServicePeriod(deal.period).trim().replace(/^в период\s+/i,'');
  const period=servicePeriod?' в период '+servicePeriod.replace(/ г\.$/,' года'):'', reference=values.actContractReference;
  const amount=G.amountWithWords(G.sumItems(deal.items)).replace(/\u00a0/g,' ');
  const tax='НДС не облагается в связи с применением Исполнителем специального налогового режима «Налог на профессиональный доход» на основании Федерального закона от 27.11.2018 № 422-ФЗ.';
  return {...values,
    amountWithWords:amount,total:G.money(G.sumItems(deal.items)).replace(/\u00a0/g,' '),
    executorName:executor.fio,npdDate:G.shortDate(executor.npdDate),npdNumber:executor.npdNumber,
    executorNpdTitle:'Самозанятый '+executor.fio,
    customerTitle:customer.name,customerShortTitle:G.partyShortTitle(customer),
    customerSignerGen:`${customer.signerPositionGen||G.positionGenitive(customer.signerPosition)} ${customer.signerGen||G.fioGenitive(customer.signer,customer.signerGender||G.personGender(customer.signer))}`,
    customerBasis:customer.basis||'устава',customerTax:`${digits(customer.inn)}/ ${digits(customer.kpp)}`,
    serviceSubject:`${G.padDateDays(deal.subject).trim()}${period}`,
    servicePeriod,appendixReference:`№ ${deal.number} от ${G.longDate(deal.date).replace(/ г\.$/,' года').replace(/ (года|г\.)$/, '\u00a0$1')}`,
    npdActDelivery:`Обязательства Исполнителя по ${reference}${period} выполнены в полном объеме в соответствии с Договором и приложениями (спецификациями) к нему;`,
    npdActPayment:deal.paid
      ? `Обязательства Заказчика по ${reference}${period} выполнены в полном объеме, оплата составила: ${amount} ${tax} Оплачена Заказчиком в полном объеме;`
      : `Стоимость услуг по ${reference} составляет: ${amount} ${tax} Оплата производится в порядке, установленном Договором и соответствующими приложениями (спецификациями) к нему;`,
  };
}

function gphData(deal,customer,executor){
  const period=G.formatServicePeriod(deal.period).trim().replace(/^в период\s+/i,'');
  const female=(executor.gender||G.personGender(executor.fio))==='f';
  return {...dataFor(deal,customer,executor),gphPerson:(female?'Гражданка ':'Гражданин ')+executor.fio,
    gphPersonTail:', '+(female?'именуемая':'именуемый')+' в дальнейшем «Исполнитель», с одной стороны, и ',
    gphCustomerTail:G.partyPreamble(customer,'Заказчик').slice(customer.name.length+2)+', с другой стороны, ',
    gphSubject:G.padDateDays(deal.subject)+' в период '+period.replace(/ г\.$/,' года'),gphPeriod:period,
    gphTerms:GPH_TERMS[deal.gphPayment],gphTax:gphTax(deal),gphSnils:String(executor.snils).replace(/[-\s]/g,'').replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,'$1-$2-$3 $4')};
}

async function generate(kind, deal, customer, executor, buffer) {
  if(kind==='contract'){const issue=contractIssue(deal,customer,executor);if(issue)throw new Error(issue);}
  const files = G.unzipStored(buffer || await loadTemplate(templateName(kind, deal, executor)));
  if (!files['word/document.xml']) throw new Error('В шаблоне отсутствует документ Word');
  const values = kind==='contract'&&executor.kind==='person'?gphData(deal,customer,executor):['contract','act'].includes(kind)&&executor.kind==='npd'&&deal.type==='services'?approvedContractData(deal,customer,executor):dataFor(deal, customer, executor);
  // MANT uses lower case in the preamble and title case in both signature blocks.
  // Format the generated fields only, preserving the shared party card and acts.
  if (kind === 'contract' && executor.kind === 'npd' && deal.type === 'services' &&
      shortCounterpartyName(customer) === 'МАНТ' && /^председатель\s+совета$/iu.test(values.customerPosition.trim())) {
    values.customerPosition = 'Председатель Совета';
    values.customerPreambleTail = values.customerPreambleTail.replace(
      /^,\s*в лице\s+председателя\s+совета(?=\s)/iu, title => title.toLowerCase());
  }
  for (const name of Object.keys(files)) {
    if (!/^word\/(document|header\d+|footer\d+)\.xml$/.test(name)) continue;
    // Fill scalar fields first so user-entered {{braces}} are never evaluated as placeholders.
    let text = decode.decode(files[name]);
    if(name==='word/document.xml'&&(kind==='contract'||kind==='act'))text=normalizeTemplateLayout(normalizeAppendixReferences(text));
    if(!text.includes('{{')&&!text.includes('<!--items:')&&!(name==='word/document.xml'&&(kind==='contract'||kind==='act')))continue;
    if (kind === 'contract' && name === 'word/document.xml' && ['npd','person'].includes(executor.kind)) {
      text = bindSpecificationHeading(text);
    }
    const itemRows = [];
    text = text.replace(/<!--items:\d+:start-->[\s\S]*?<!--items:\d+:end-->/g, row => {
      itemRows.push(row); return `<!--item-slot:${itemRows.length-1}-->`;
    });
    text = fill(text, values);
    text = text.replace(/<!--item-slot:(\d+)-->/g, (_, i) => itemRows[+i]);
    text = fillItems(text, deal.items,kind==='contract');
    // Repeated rows need fresh paragraph identities; this metadata has no visual effect.
    let paragraphId = 0;
    text = text.replace(/w14:paraId="[A-Fa-f0-9]+"/g, () => `w14:paraId="${(++paragraphId).toString(16).padStart(8,'0')}"`);
    if(name==='word/document.xml'&&(kind==='contract'||kind==='act'))text=compactDocumentLayout(text);
    files[name] = encode.encode(text);
  }
  return new Blob([G.zip(files)], {type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}

export const contractDocx = (deal, customer, executor, buffer) => generate('contract', deal, customer, executor, buffer);
export const invoiceDocx = (deal, customer, executor, buffer) => generate('invoice', deal, customer, executor, buffer);
export const actDocx = (deal, customer, executor, buffer) => generate('act', deal, customer, executor, buffer);
