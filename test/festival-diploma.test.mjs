import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const html=readFileSync(new URL('../server/public/api/diploma-assets/festival.html',import.meta.url),'utf8');
test('Festival source: all 24 filled records and embedded artwork/fonts are preserved exactly',()=>{
 const json=html.match(/<script id="initial" type="application\/json">([\s\S]*?)<\/script>/)[1];
 assert.equal(JSON.parse(json).records.length,24);
 assert.equal(createHash('sha256').update(json).digest('hex'),'b54dd2fcacc948d8ab7eb1b6eb6da37976be5959a2068c24537da2f1a9abdf8d');
 const assets=html.match(/data:(?:font|image)\/[^"\s)]+/g);
 assert.equal(assets.length,8);assert.equal(createHash('sha256').update(assets.join('\n')).digest('hex'),'354c7330e8d18e9c36ff1791bed89f6ed3f7397d37b380358720221fd580c7af');
 for(const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g))assert.doesNotThrow(()=>new vm.Script(match[1]));
});

test('Festival typography uses two-line long recipient names and a centered signer',()=>{
 const render=html.slice(html.indexOf('function wrap('),html.indexOf("$('showOrder').addEventListener")).replace(/  row=Object\.fromEntries[^\n]*\n/,'').replace("if(!(row.showOrder??!!(row.orderNumber?.trim()||row.orderDate)))put('Место и год вручения'", "put('Место и год вручения'").replace('  paintOrder(row,put,cx);\n  paintStamp(ink);\n','');
 assert.equal(createHash('sha256').update(render).digest('hex'),'b99e782ffe79464a1a62c44ab7c24fbc304f63a46bbfc0ac9388b93dcf4ee236');
});

test('Order is optional, uses a dedicated footer and leaves the original diploma intact',()=>{
 const drawOrder=vm.runInNewContext('('+html.slice(html.indexOf('function paintOrder('),html.indexOf('function wrap('))+')');
 const labels=[];
 const record=(...args)=>labels.push(args);
 drawOrder({},record,297.6);
 drawOrder({showOrder:false,orderDate:'2026-11-25',orderNumber:'12'},record,297.6);
 assert.equal(labels.length,0);
 drawOrder({orderNumber:'15/Д',orderDate:'2026-11-25'},record,297.6);
 assert.equal(labels.length,1);
 assert.deepEqual(labels[0].slice(0,4),['Приказ','Приказ № 15/Д от «25» ноября 2026 г.',297.6,800]);
 assert.match(html,/paintOrder\(row,put,cx\);\s+paintStamp\(ink\);/);
});
