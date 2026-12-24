import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeAppendixReferences} from '../docs/document-references.js';

const paragraph=text=>'<w:p><w:r><w:t xml:space="preserve">'+text+'</w:t></w:r></w:p>';

test('appendix-reference normalization is repeatable and leaves specific documents, headings and party wording unchanged',()=>{
 const original=[
  paragraph('1.1. Исполнитель согласно Спецификации (Приложение № 1 к настоящему договору) оказывает услугу: {{serviceSubject}}.'),
  paragraph('2.1. Рекомендации, указанные в спецификации и касающиеся предмета Договора.'),
  paragraph('2.2.1. Услуги, перечисленные в п. 1.1. Договора и в Спецификации, являющихся неотъемлемой частью Договора;'),
 ].join('');
 const expected=[
  paragraph('1.1. Исполнитель согласно приложениям (спецификациям) к настоящему Договору оказывает услугу: {{serviceSubject}}.'),
  paragraph('2.1. Рекомендации, указанные в приложениях (спецификациях) и касающиеся предмета Договора.'),
  paragraph('2.2.1. Услуги, перечисленные в п. 1.1. Договора и в приложениях (спецификациях), являющихся неотъемлемой частью Договора;'),
 ].join('');
 assert.equal(normalizeAppendixReferences(original),expected);
 assert.equal(normalizeAppendixReferences(expected),expected,'already updated uploads do not accumulate wording changes');
 const unchanged=[
  paragraph('Приложение № 1'),
  paragraph('СПЕЦИФИКАЦИЯ № 1'),
  paragraph('Общая стоимость настоящего Приложения составляет: {{amountWithWords}}'),
  paragraph('1.1. Исполнитель согласно Спецификации (Приложение № 2 к настоящему договору) оказывает услугу: {{serviceSubject}}.'),
  paragraph('1.1. Исполнитель согласно Спецификации (Приложение № 1 к настоящему договору) оказывает отдельно согласованную услугу.'),
  paragraph('2.1. Рекомендации, указанные в спецификации № 2 и касающиеся предмета Договора.'),
  paragraph('Самозанятый {{executorName}}, зарегистрированный в качестве налогоплательщика налога на профессиональный доход от {{npdDate}} № {{npdNumber}}, именуемый в дальнейшем «Исполнитель».'),
  paragraph('{{executorNpdTitle}}'),
 ].join('');
 assert.equal(normalizeAppendixReferences(unchanged),unchanged);
});
