import test from 'node:test';
import assert from 'node:assert/strict';
import {documentSyncStatus,contractSyncMessage,contractCount} from '../docs/document-sync.js';

const message='Синхронизация приостановлена. Обновление остановлено. Договор изменили на Google Диске. Сверьте обе версии.';

test('one contract conflict never changes the saved site indicator or hides independent pending work',()=>{
  const status=documentSyncStatus({site:'saved',drive:[{deal:'a',file:'file-A',state:'blocked',message},{deal:'b',file:'file-B',state:'pending'},{deal:'c',file:'file-C',state:'ready'}]});
  assert.equal(status.siteState,'saved');assert.equal(status.siteLabel,'Сохранено на сайте');assert.equal(status.driveState,'review');
  assert.equal(status.driveLabel,'Google Диск: нужно сверить 1 договор');assert.equal(status.detail,'');
  assert.deepEqual(status.counts,{total:3,review:1,pending:1,ready:1,unknown:0});
  assert.deepEqual(status.issues.map(issue=>issue.deal),['a']);
  assert.match(status.issues[0].reason,/Версия договора на Google Диске отличается/);
  assert.doesNotMatch(status.issues[0].reason,/приостановлена|Обновление остановлено|Договор изменили/);
});

test('identical errors and contract numbers keep both distinct contract identities',()=>{
  const status=documentSyncStatus({drive:[{deal:'a',title:'Договор № 1',state:'blocked',message},{deal:'b',title:'Договор № 1',state:'blocked',message}]});
  assert.equal(status.driveLabel,'Google Диск: нужно сверить 2 договора');
  assert.deepEqual(status.issues.map(issue=>issue.deal),['a','b']);assert.equal(status.detail,'');
  const repeated=documentSyncStatus({drive:[{deal:'a',state:'blocked',message},{deal:'a',state:'blocked',message}]});
  assert.equal(repeated.counts.review,1,'repeated status response cannot duplicate one contract in the summary');
});

test('selected contract status remains specific and successful files do not inherit another scope error',()=>{
  assert.equal(documentSyncStatus({single:true,drive:{deal:'a',state:'blocked',message}}).driveLabel,'Google Диск: нужно сверить этот договор');
  const healthy=documentSyncStatus({single:true,drive:{deal:'b',state:'ready'}});
  assert.equal(healthy.driveState,'saved');assert.equal(healthy.driveLabel,'Договор синхронизирован с Google Диском');assert.deepEqual(healthy.issues,[]);
  const waiting=documentSyncStatus({drive:{deal:'a',state:'waiting',message:'Не заполнены реквизиты'}});
  assert.equal(waiting.driveState,'review');assert.equal(waiting.issues[0].reason,'Не заполнены реквизиты','waiting for manual input is not reported as active synchronization');
});

test('site errors remain independent of successful Drive state and raw server messages stay out of shared detail',()=>{
  const status=documentSyncStatus({site:'offline',error:'Нет сети',drive:{deal:'a',state:'ready',message:'Сохранено'}});
  assert.equal(status.siteState,'offline');assert.equal(status.state,'offline');assert.equal(status.driveState,'saved');assert.equal(status.detail,'Нет сети');
  const local=documentSyncStatus({local:true,drive:{deal:'a',state:'blocked',message}});
  assert.equal(local.siteLabel,'Сохранено в этом браузере');assert.equal(local.driveState,'none');assert.deepEqual(local.issues,[]);
});

test('legacy prefixes are removed while actionable reasons remain specific',()=>{
  assert.equal(contractSyncMessage({state:'blocked',message:'Синхронизация приостановлена. Обновление остановлено. Проверьте привязку оригинала.'}),'Проверьте привязку оригинала.');
  assert.match(contractSyncMessage({state:'blocked',message:'Версия оригинала изменилась во время записи. Проверьте результат на Диске.'}),/изменилась во время отправки/);
  assert.match(contractSyncMessage({state:'pending',message}),/этого договора.*ожидают отправки/);
  assert.match(contractSyncMessage({state:'blocked'}),/этот договор/);
});

test('summary counts use readable Russian contract names',()=>{
  assert.deepEqual([1,2,5,11,21,22].map(contractCount),['1 договор','2 договора','5 договоров','11 договоров','21 договор','22 договора']);
});

test('manual review with differences is distinct from a byte-for-byte sync',()=>{
  const checked={deal:'a',state:'ready',reviewedWithDifferences:true};
  const status=documentSyncStatus({drive:[checked],single:true});
  assert.equal(status.issues.length,0);
  assert.match(status.driveLabel,/Различия сохранены/);
  assert.match(contractSyncMessage(checked),/Различия/);
  assert.equal(documentSyncStatus({drive:[checked,{deal:'b',state:'blocked'}]}).counts.review,1);
});
