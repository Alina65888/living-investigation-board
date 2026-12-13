import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';

export async function testLetterExports(browser){
 const dir=await mkdtemp(join(tmpdir(),'award-pdf-'));
 let page=await browser.newPage({viewport:{width:390,height:844}});
 const parser=await browser.newPage();
 try{
  execFileSync('php',['server/test/letter-pdf-fixtures.php',dir]);
  await parser.addScriptTag({path:'server/public/api/diploma-assets/pdf-lib.min.js'});
  const checkPdf=async(bytes,landscape)=>{
   const sizes=await parser.evaluate(async b=>(await PDFLib.PDFDocument.load(b)).getPages().map(p=>p.getSize()),bytes.toString('base64'));
   assert.equal(sizes.length,landscape?2:1);
   for(const {width,height} of sizes)assert.ok(Math.abs(width-(landscape?842:595))<2&&Math.abs(height-(landscape?595:842))<2,JSON.stringify(sizes));
  };
  const marker=await parser.evaluate(()=>{const c=document.createElement('canvas');c.width=300;c.height=250;const g=c.getContext('2d');g.fillStyle='#8855aa';g.fillRect(0,0,300,250);return c.toDataURL()});
  const failures=[];
  const files=(await readdir(dir)).filter(n=>n.includes('-v1-'));
  assert.equal(files.length,18);
  for(const name of files){
   try{
    const html=(await readFile(join(dir,name),'utf8')).replace('data:image/png;base64,MARKER',marker);
    await page.emulateMedia({media:'screen'});
    await page.setContent(html);
    await page.evaluate(async()=>{await document.fonts.ready;await signatureLayoutReady;});
    await page.emulateMedia({media:'print'});
    const pages=await page.evaluate(()=>{
     fit();
     return Array.from(document.querySelectorAll('.letter-paper'),p=>{
      const s=p.querySelector('img[data-letter-signature]').getBoundingClientRect(),r=p.getBoundingClientRect();
      let gap=Infinity,near='';
      const walk=document.createTreeWalker(p,NodeFilter.SHOW_TEXT),range=document.createRange();
      for(let n;n=walk.nextNode();){
       if(!n.nodeValue.trim()||n.parentElement.closest('svg'))continue;
       range.selectNodeContents(n);
       for(const b of range.getClientRects()){
        const d=Math.max(s.left-b.right,b.left-s.right,s.top-b.bottom,b.top-s.bottom);
        if(d<gap){gap=d;near=n.nodeValue.slice(0,17)}
       }
      }
      return {ready:fits&&s.height>0,order:p.innerText.includes('Приказ №'),city:p.innerText.includes('Казань, 2026 г.'),gap,near,spaces:/[^\S\n]{2}/.test(p.innerText),width:r.width};
     });
    });
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
    await checkPdf(pdf,true);
    console.log('A4 PDF',name,pages.length,'pages, clearance',pages[0].gap.toFixed(1),pages[0].near);
    assert.ok(pages.every(p=>p.ready&&p.gap>=2&&p.order!==name.endsWith('-off.html')&&p.order!==p.city&&!p.spaces),JSON.stringify(pages));
   }catch(e){failures.push(name+' '+e.message.slice(0,370))}
   await page.goto('about:blank');
  }
  await page.emulateMedia({media:'screen'});
  if(failures.length)console.log('PDF issues',failures);
  await page.close();page=await browser.newPage({viewport:{width:390,height:844}});
  page.on('pageerror',e=>console.log(e.message));
  await page.route('http://127.0.0.1/diploma.html',r=>r.fulfill({contentType:'text/html; charset=utf-8',path:join(dir,'diploma.html')}));
  await page.goto('http://127.0.0.1/diploma.html');
  await page.evaluate(()=>document.fonts.ready);
  await page.locator('[data-panel="formal"]').click();
  for(const show of [true,false]){
   await page.locator('#showOrder').setChecked(show);
   if(show){
    assert.ok(!(await page.locator('#ink').textContent()).includes('Казань, 2026 г.'));
    await page.locator('#orderNumber').fill('№  15/Д');
    await page.locator('#orderDate').fill('2026-11-25');
   }
   const ink=await page.locator('#ink').textContent();
   assert.equal(ink.includes('Приказ № 15/Д'),show);
   assert.equal(ink.includes('Казань, 2026 г.'),!show);
   await page.locator('#save-pdf').evaluate(button=>button.click());
   await page.waitForFunction(()=>!document.getElementById('save-pdf').disabled,null,{timeout:20000});
   assert.ok(await page.locator('#pdf-download[href]').count(),(await page.locator('#pdf-status').textContent())+' '+(await page.locator('#notice').textContent()));
   const data=await page.evaluate(async()=>new Promise(async resolve=>{const f=new FileReader();f.onload=()=>resolve(f.result.split(',')[1]);f.readAsDataURL(await (await fetch(document.querySelector('#pdf-download').href)).blob())}));
   await checkPdf(Buffer.from(data,'base64'),false);console.log('A4 PDF diploma',show,'one page');
  }
  assert.deepEqual(failures,[]);
 }finally{await page.close();await parser.close();await rm(dir,{recursive:true,force:true})}
}
