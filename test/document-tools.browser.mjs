// Document tools are exercised against disposable snapshots. No external API or Drive calls.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
import {customer,npd,deal as paymentDeal,project} from './payment-fixtures.mjs';
import {unzipStored} from '../docs/docgen.js';

const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=resolve(import.meta.dirname,'../docs');
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname==='/fixture.html'){
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app-v20.css"><link rel="stylesheet" href="/theme-v1.css"><style>body{margin:0;padding:24px;box-sizing:border-box}main{max-width:1100px;margin:auto}.btn{padding:9px 14px;cursor:pointer}h1{font-size:26px}*{box-sizing:border-box}@media(max-width:600px){body{padding:12px}}</style></head><body><main><h1>Документы</h1><div id="tools"></div></main></body></html>');return;
    }
    const file=resolve(root,'.'+decodeURIComponent(url.pathname));if(!file.startsWith(root+'/'))throw Error('Invalid path');
    res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));
  }catch{res.statusCode=404;res.end('Not found');}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const screenshots=process.env.JOURNEY_SCREENSHOTS;if(screenshots)await mkdir(screenshots,{recursive:true});
function fixture(){
  const deal={...paymentDeal,folderId:'f1',subject:'питание',period:'с 10 сентября по 19 октября 2026 года'};
  return {version:1,folders:[{id:'f1',name:'Многоликий Татарстан',code:'МТ',organization:'МАНТ'}],parties:[customer,npd],deals:[deal],estimates:[],paymentOrders:[{id:'pp1',dealId:'d',paymentNumber:'28',paymentDate:'2026-10-29',paymentAmount:100,paymentBasis:'contract',source:{deal:structuredClone(deal),customer:structuredClone(customer),executor:structuredClone(npd),projectInfo:{...project,name:'Многоликий Татарстан',code:'МТ'}}}]};
}
try{
  for(const width of [1440,390,320]){
    const page=await browser.newPage({viewport:{width,height:960},timezoneId:'Europe/Moscow'}),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base+'/fixture.html');
    await page.evaluate(async data=>{
      const tools=await import('/document-tools.js');window.testTools=tools;window.data=data;window.opened=[];window.toasts=[];window.failRestore=true;window.site='error';window.error='Временная ошибка сети';
      const before=structuredClone(data);data.deals[0].number='2/К';tools.appendDocumentHistory(data,tools.documentChanges(before,data,{actor:'Анна Тест',at:'2026-12-09T08:30:00.000Z'}));
      window.bar=tools.mountDocumentTools(document.querySelector('#tools'),{getData:()=>window.data,open:result=>window.opened.push(result),commit:async change=>{const next=structuredClone(window.data);change(next);await new Promise(resolve=>setTimeout(resolve,30));if(window.failRestore){window.failRestore=false;throw Error('Временная ошибка сохранения. Повторите.');}window.data=next;},toast:message=>window.toasts.push(message),onRestored:()=>window.bar.refresh(),getStatus:()=>({site:window.site,error:window.error,drive:{state:'pending'}}),onRetry:async()=>{window.site='saved';window.error='';},generateBundle:async()=>{
        const blob=await tools.buildDocumentBundle([{name:'2026.09.20 Договор № 2/К Иванова (МТ).docx',blob:new Blob(['document-one'])},{name:'Акт БН Иванова.docx',blob:new Blob(['document-two'])}]);
        const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download='Комплект документов.zip';document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
      }});
    },fixture());
    await page.getByRole('button',{name:'Повторить сохранение'}).click();
    await page.getByText('Сохранено на сайте',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Повторить сохранение'}).isVisible(),false);
    assert.match(await page.locator('[data-document-sync]').innerText(),/Синхронизация с Google Диском/);

    await page.getByRole('button',{name:'Поиск',exact:true}).click();
    await page.locator('[data-document-search]').fill('МТ 2026 Иванова');
    await page.locator('[data-document-kind]').selectOption('payment');
    assert.equal(await page.locator('[data-document-result]').count(),1);
    assert.match(await page.locator('[data-document-result]').innerText(),/ПП № 28/);
    await page.evaluate(()=>document.fonts.ready);
    const bounds=await page.locator('dialog').boundingBox();assert(bounds.x>=0&&bounds.x+bounds.width<=width+1,'dialog must fit viewport');
    assert.equal(await page.evaluate(()=>document.querySelector('.document-tools-body').scrollWidth<=document.querySelector('.document-tools-body').clientWidth+1),true,'search has no horizontal overflow');
    if(screenshots)await page.screenshot({path:resolve(screenshots,'document-tools-search-'+width+'.png')});
    await page.locator('[data-document-search]').press('Enter');
    await page.locator('dialog').waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.opened[0].id),'pp1');assert.equal(await page.evaluate(()=>window.opened[0].dealId),'d');
    assert.equal(await page.getByRole('button',{name:'Поиск',exact:true}).evaluate(button=>button===document.activeElement),true,'focus returns to the opener');

    await page.getByRole('button',{name:'История',exact:true}).click();
    assert.equal(await page.locator('.document-history-entry').count(),1);await page.locator('.document-history-entry summary').click();
    assert.match(await page.locator('.document-history-entry').innerText(),/Анна Тест/);assert.match(await page.locator('.document-history-entry').innerText(),/1\/К/);assert.match(await page.locator('.document-history-entry').innerText(),/2\/К/);
    assert.equal(await page.evaluate(()=>document.querySelector('.document-tools-body').scrollWidth<=document.querySelector('.document-tools-body').clientWidth+1),true,'history has no horizontal overflow');
    await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'detached'});

    await page.evaluate(()=>{window.testTools.moveToDocumentTrash(window.data,'deal','d',{actor:'Анна Тест'});window.bar.refresh();});
    await page.getByRole('button',{name:'Корзина · 1',exact:true}).click();
    assert.match(await page.locator('.document-trash-list').innerText(),/ПП в комплекте: 1/);
    await page.getByRole('button',{name:'Восстановить',exact:true}).click();
    await page.getByRole('alert').filter({hasText:'Временная ошибка сохранения'}).waitFor();
    assert.equal(await page.evaluate(()=>window.data.deals.length),0,'failed save must leave trash and live data unchanged');
    assert.equal(await page.evaluate(()=>window.data.documentTrash.length),1);
    await page.getByRole('button',{name:'Восстановить',exact:true}).click();
    await page.getByText('В корзине нет документов.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.data.deals[0].id),'d');assert.equal(await page.evaluate(()=>window.data.paymentOrders[0].id),'pp1');
    await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'detached'});
    await page.evaluate(()=>{window.bundleChoice=undefined;window.testTools.chooseDocumentBundle([{id:'contract',title:'Договор и спецификация',name:'Договор № 2/К.docx',issues:[],blocked:false},{id:'act',title:'Акт',name:'Акт БН Иванова.docx',issues:['Проверьте дату акта.'],blocked:false},{id:'pp1',title:'ПП № 28',name:'ПП № 28.xls',issues:['Укажите сумму платежа.'],blocked:true}]).then(result=>window.bundleChoice=result);});
    assert.equal(await page.locator('[data-bundle-entry]:checked').count(),2);
    assert.equal(await page.locator('[data-bundle-entry="2"]').isDisabled(),true);
    assert.equal(await page.getByText('Укажите сумму платежа.',{exact:true}).isVisible(),true);
    assert.equal(await page.getByText('Проверьте дату акта.',{exact:true}).isVisible(),true);
    await page.locator('[data-bundle-entry="1"]').uncheck();
    assert.match(await page.locator('[data-bundle-count]').innerText(),/1 из 3/);
    assert.equal(await page.evaluate(()=>document.querySelector('.document-tools-body').scrollWidth<=document.querySelector('.document-tools-body').clientWidth+1),true,'bundle choices fit mobile viewport');
    await page.locator('[data-bundle-download]').click();await page.locator('dialog').waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>window.bundleChoice),['contract'],'the exact reviewed selection is returned, blocked PP is never included');
    await page.evaluate(()=>{window.bundleChoice='pending';window.testTools.chooseDocumentBundle([{id:'pp',title:'ПП',name:'ПП.xls',blocked:true,issues:['Не указан номер.']}]).then(result=>window.bundleChoice=result);});
    assert.equal(await page.locator('[data-bundle-download]').isDisabled(),true);await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.bundleChoice),null);
    const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Скачать комплект ZIP'}).click();const download=await downloadPromise;
    assert.equal(download.suggestedFilename(),'Комплект документов.zip');const zip=await readFile(await download.path()),files=unzipStored(zip.buffer.slice(zip.byteOffset,zip.byteOffset+zip.byteLength));
    assert.deepEqual(Object.keys(files),['2026.09.20 Договор № 2∕К Иванова (МТ).docx','Акт БН Иванова.docx']);assert.equal(new TextDecoder().decode(files['Акт БН Иванова.docx']),'document-two');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'toolbar fits mobile viewport');
    assert.deepEqual(errors,[]);await page.close();
  }
  await (await import('./letter-exports.mjs')).testLetterExports(browser);
  console.log('Document tools browser: search, history, atomic restore retry, ZIP and status passed at 1440/390/320 px.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
