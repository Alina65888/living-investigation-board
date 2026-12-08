import test from 'node:test';
import assert from 'node:assert/strict';
import {supplyPaymentSubject} from '../docs/payment-subject.js';
import {paymentDescription,paymentPurpose} from '../docs/payment-orders.js';
import {deal,company,npd} from './payment-fixtures.mjs';

test('supply purpose declines goods and agreeing adjectives, preserving descriptions and quoted project titles',()=>{
 const cases=[
  ['футболка с нанесением для участниц для проведения фестиваля «Жемчужина мира» в 2026 году','футболки с нанесением для участниц для проведения фестиваля «Жемчужина мира» в 2026 году'],
  ['Подарочный пакет с нанесением','подарочного пакета с нанесением'],
  ['Белая футболка с логотипом','белой футболки с логотипом'],
  ['Синяя футболка','синей футболки'],
  ['Футболка белая с нанесением','футболки белой с нанесением'],
  ['Подарочный фонд (Книги)','подарочного фонда (Книги)'],
  ['Подарочный набор (ручка и блокнот), футболка','подарочного набора (ручка и блокнот), футболки'],
  ['Большая кружка','большой кружки'],
  ['Хорошая книга','хорошей книги'],
  ['Большой баннер','большого баннера'],
  ['Хороший подарок','хорошего подарка'],
  ['Набор сувенирной продукции','набора сувенирной продукции'],
  ['Комплект подарочных пакетов','комплекта подарочных пакетов'],
  ['Полиграфическая продукция','полиграфической продукции'],
  ['Звуковое оборудование','звукового оборудования'],
  ['Теплое худи','теплого худи'],
  ['Футболка и подарочный пакет, баннер','футболки и подарочного пакета, баннера'],
  ['Футболка для проекта «Кубок, Подарок и Баннер»','футболки для проекта «Кубок, Подарок и Баннер»'],
  ['Футболка для проекта «Наш «Кубок» и Подарок»','футболки для проекта «Наш «Кубок» и Подарок»'],
 ];
 for(const [name,expected] of cases)assert.equal(supplyPaymentSubject(name,[{name}]),expected,name);
});
test('plural source names decline without re-declining existing genitives or guessing unknown goods',()=>{
 assert.equal(supplyPaymentSubject('Футболки с нанесением',[{name:'Футболки с нанесением'}]),'футболок с нанесением');
 assert.equal(supplyPaymentSubject('белые футболки'),'белых футболок');
 assert.equal(supplyPaymentSubject('футболки с нанесением',[{name:'Футболка с нанесением'}]),'футболки с нанесением');
 assert.equal(supplyPaymentSubject('футболки',[{name:'Футболки'}],true),'футболки');
 for(const value of ['футболок с нанесением','подарочного пакета','сувенирной продукции','Худи «МАНТ»','Модель X-200'])assert.equal(supplyPaymentSubject(value),value==='Худи «МАНТ»'?'худи «МАНТ»':value);
});
test('all payee types get the correct supply case while manually entered payment purpose stays intact',()=>{
 const d={...deal,type:'supply',subject:'футболка с нанесением',items:[{name:'Футболка с нанесением',qty:10,price:1000}]};
 for(const payee of [company,{...npd,kind:'ip'},npd]){
  assert.match(paymentDescription(d,payee,{}),/ за поставку футболок с нанесением$/);
  assert.match(paymentDescription({...d,subject:'поставка футболки с нанесением'},payee,{}),/ за поставку футболки с нанесением$/);
 }
 const manual='Аванс за поставку по спецификации № 2';
 assert.equal(paymentPurpose({...d,paymentPurpose:manual},company,{}).split('\n')[0],manual);
 assert.equal(d.subject,'футболка с нанесением');assert.equal(d.items[0].name,'Футболка с нанесением');
});

test('quantity-aware supply and service payment wording',()=>{
 assert.equal(supplyPaymentSubject('Брендированная футболка',[{name:'Брендированная футболка',qty:5,unit:'шт.'}]),'брендированных футболок');
 assert.equal(supplyPaymentSubject('Питьевая вода',[{name:'Питьевая вода',qty:50,unit:'л'}]),'питьевой воды');
 assert.match(paymentDescription({...deal,type:'services',subject:'логистические услуги'},company,{}),/за логистические услуги$/);
});
