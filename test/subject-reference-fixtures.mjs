// Anonymous regression examples checked against the subject clauses and
// specifications of the supplied 2025–2026 MT, TD and IES contracts.
// Only project names and wording are retained. Parties and all requisites below
// are synthetic, so QA outputs cannot be mistaken for an existing agreement.
export const customer={
 id:'qa-customer',kind:'org',own:true,name:'Региональная общественная организация «Учебный пример»',shortName:'РОО «Учебный пример»',
 signer:'Примеров Иван Иванович',signerPosition:'председатель',basis:'устава',
 inn:'0000000000',kpp:'000000000',ogrn:'0000000000000',address:'Тестовый адрес заказчика',
 bank:'Тестовый банк',bik:'000000000',corr:'00000000000000000000',account:'00000000000000000000',
};
const individual={
 id:'qa-executor',fio:'Образцова Анна Ивановна',gender:'f',address:'Тестовый адрес исполнителя',
 inn:'000000000000',passport:'0000 000000, учебный образец',snils:'00000000000',
 npdNumber:'QA-ONLY',npdDate:'2022-01-01',ogrn:'000000000000000',
 bank:'Тестовый банк',bik:'000000000',corr:'00000000000000000000',account:'00000000000000000000',
};
export const executors={
 npd:{...individual,kind:'npd'},person:{...individual,kind:'person'},ip:{...individual,kind:'ip'},
 org:{...customer,id:'qa-executor',name:'Общество с ограниченной ответственностью «Учебный подрядчик»',shortName:'ООО «Учебный подрядчик»',own:false,signer:'Образцова Анна Ивановна',signerPosition:'директор'},
};
export const mtRoleContext='организации передвижной фотовыставки «Многоликий Татарстан» в 2026 году';
export const mtPurposeContext='для '+mtRoleContext;
export const iesRoleContext='проведения просветительских мероприятий и привлечения молодежных сообществ к изучению и развитию истории, культуры и нематериального наследия Республики Татарстан, их популяризации посредством проведения историко-этнологических и краеведческих конференций студентов, молодых ученых и школьников-краеведов в 2026 году';
const item=(name,extra={})=>({id:'qa-row',name,description:'Описание из сметы: 25 часов; маркировка «Тест & образец» (без изменений).',unit:'услуга',qty:1,price:15000,...extra});

export const subjectCases=[
 {id:'npd-role-mt',type:'services',executorKind:'npd',template:'services',year:'2026',projectName:'Многоликий Татарстан',roleContext:mtRoleContext,purposeContext:mtPurposeContext,
  items:[item('Руководитель проекта')],expectedSubject:'руководителя проекта '+mtRoleContext},
 {id:'gph-long-role-ies',type:'services',executorKind:'person',template:'services-gph',year:'2026',projectName:'Историко-этнологические конференции',roleContext:iesRoleContext,purposeContext:'для проведения историко-этнологических конференций в 2026 году',
  items:[item('Руководитель проекта',{contractName:'руководителя'})],expectedSubject:'руководителя '+iesRoleContext},
 {id:'ip-logistics-mt',type:'services',executorKind:'ip',template:'services-business',year:'2026',projectName:'Многоликий Татарстан',roleContext:mtRoleContext,purposeContext:mtPurposeContext,
  items:[item('Логистические услуги')],expectedSubject:'логистические услуги '+mtPurposeContext},
 {id:'org-action-mt',type:'services',executorKind:'org',template:'services-business',year:'2026',projectName:'Многоликий Татарстан',roleContext:mtRoleContext,purposeContext:mtPurposeContext,
  items:[item('Организация выставки')],expectedSubject:'организация выставки '+mtPurposeContext},
 {id:'ip-goods-plural',type:'supply',executorKind:'ip',template:'supply-ip',year:'2026',projectName:'Фестиваль',roleContext:'фестиваля',purposeContext:'для проекта «Фестиваль»',
  items:[item('Футболка белая',{unit:'штука',qty:5,price:850})],expectedSubject:'футболки белые для проекта «Фестиваль»'},
 {id:'org-action-supply-mt',type:'supply',executorKind:'org',template:'supply-org',year:'2026',projectName:'Многоликий Татарстан',roleContext:mtRoleContext,purposeContext:mtPurposeContext,
  items:[item('Изготовление мобильного выставочного стенда с фотопортретами',{unit:'штука',qty:4,price:47500})],expectedSubject:'изготовление мобильного выставочного стенда с фотопортретами '+mtPurposeContext},
];

export const annualReferenceCase={id:'npd-role-td-2025',type:'services',executorKind:'npd',template:'services',year:'2025',projectName:'Тотальный диктант',
 roleContext:'международного Тотального диктанта по русскому языку в 2025 году',purposeContext:'для проведения международного Тотального диктанта по русскому языку в 2025 году',
 items:[item('Координатор проекта (в т. ч. налог на проф. доход 6%)',{contractName:'координатора'})],
 expectedSubject:'координатора международного Тотального диктанта по русскому языку в 2025 году'};

export function fixture(testCase){
 const year=testCase.year;
 const profile={startDate:year+'-09-20',endDate:year+'-12-15',contractName:testCase.roleContext,purchaseContext:testCase.purposeContext,officialName:'Полное название: '+testCase.projectName};
 const folder={id:'qa-'+testCase.id,name:testCase.projectName,code:'ТЕСТ',profiles:{[year]:profile}};
 const deal={id:'qa-'+testCase.id,folderId:folder.id,customerId:customer.id,executorId:executors[testCase.executorKind].id,type:testCase.type,
  number:'ТЕСТ-01/'+year,date:profile.startDate,deadline:profile.endDate,actDate:year+'-12-16',period:'с 20 сентября по 15 декабря '+year+' года',
  invoiceNumber:'ТЕСТ-СЧЕТ',invoiceDate:profile.startDate,paymentDate:year+'-12-17',paymentNumber:'1',paymentBasis:'contract',
  projectBinding:{folderId:folder.id,year},projectInfo:{id:folder.id,name:folder.name,year,...profile},
  subject:'',gphPayment:'act',gphTaxRate:'13',paid:false,items:structuredClone(testCase.items)};
 return {deal,folder,customer:structuredClone(customer),executor:structuredClone(executors[testCase.executorKind])};
}
