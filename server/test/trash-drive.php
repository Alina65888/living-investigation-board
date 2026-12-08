<?php
declare(strict_types=1);
require __DIR__.'/support/isolated-server.php';
gd_state_table();
$deal=(object)['id'=>'deal-trash','folderId'=>'project','date'=>'2026-12-01','executorId'=>'party'];
$estimate=(object)['id'=>'estimate-trash','folderId'=>'project','year'=>'2026','driveFile'=>'same-budget-file','items'=>[]];
$before=(object)['deals'=>[$deal],'estimates'=>[$estimate],'documentTrash'=>[]];
$trash=(object)['deals'=>[],'estimates'=>[],'documentTrash'=>[
    (object)['id'=>'trash-deal','kind'=>'deal','entityId'=>$deal->id,'record'=>$deal],
    (object)['id'=>'trash-estimate','kind'=>'estimate','entityId'=>$estimate->id,'record'=>$estimate]
]];
$contractKey=dc_key($deal->id);$budgetKey=bs_key($estimate->id);
$folderKey='deal-folder:'.hash('sha256','same-year-folder:'.$deal->id);
$pendingKey='contract-create:'.hash('sha256',$deal->id);
$native=['deal'=>$deal->id,'file'=>'same-contract-file','project'=>'project','year'=>'2026','party'=>'party','state'=>'pending','source'=>['Before'],'pending'=>['Queued edit'],'pendingRows'=>[],'stamp'=>'unchanged','version'=>'1'];
$budget=['id'=>$estimate->id,'file'=>'same-budget-file','project'=>'project','year'=>'2026','base'=>[],'error'=>'','checked'=>now()];
$reservation=['file'=>'reserved-native-file','marker'=>'existing-native-marker','session'=>'opaque-test-reservation','offset'=>12];
$folder=['folder'=>'same-counterparty-folder','parent'=>'same-year-folder','party'=>'party','override'=>''];
gd_put('binding:'.hash('sha256','project:2026'),['folder'=>'same-year-folder','project'=>'project','year'=>'2026']);
gd_put($contractKey,$native);gd_put($budgetKey,$budget);gd_put($pendingKey,$reservation);gd_put($folderKey,$folder);
q('UPDATE docs SET data=?,revision=1 WHERE id=1',[json_encode($before,JSON_FLAGS)]);
// Pauses and the document mutation belong to the same transaction. An aborted
// mutation must not leave the live links in a different state.
db()->beginTransaction();dc_forget_deleted($before,$trash);q('UPDATE docs SET data=? WHERE id=1',[json_encode($trash,JSON_FLAGS)]);db()->rollBack();
check(gd_get($contractKey)===$native&&gd_get($budgetKey)===$budget,'failed deletion rolls back both link states');
check(count(json_decode(one('SELECT data FROM docs WHERE id=1')['data'])->deals)===1,'failed deletion leaves active record');
db()->beginTransaction();dc_forget_deleted($before,$trash);$jobs=dc_stage($before,$trash,(object)[$deal->id=>(object)['paragraphs'=>['Must not be sent']]]);q('UPDATE docs SET data=?,revision=2 WHERE id=1',[json_encode($trash,JSON_FLAGS)]);db()->commit();
check($jobs===[],'soft deletion cannot schedule a native document update');
$link=gd_get($contractKey);
check($link['file']==='same-contract-file'&&$link['state']==='blocked'&&$link['trashPaused']===true,'native file identity retained while in trash');
check(!isset($link['pending'])&&!isset($link['pendingRows'])&&str_contains($link['message'],'корзине'),'old pending native update removed with clear trash status');
check(gd_get($pendingKey)===$reservation,'lost-response creation reservation retained exactly');
check(gd_get($folderKey)===$folder,'counterparty folder binding retained exactly');
check(gd_get($budgetKey)['file']==='same-budget-file'&&gd_get($budgetKey)['trashPaused']===true,'budget original retained');
dc_sync($contractKey);check(gd_get($contractKey)['state']==='blocked','native worker stays paused without any Google request');
try {bs_sync($budgetKey);throw new RuntimeException('budget worker did not pause');}catch(HttpError $e){check($e->status===409&&str_contains($e->getMessage(),'корзине'),'budget worker pauses before Google access');}
check(dc_stage($trash,$trash,null)===[]&&str_contains(gd_get($contractKey)['message'],'корзине'),'unrelated saves keep precise trash status');
// Restore the same IDs without resuming the old queued updates.
db()->beginTransaction();dc_forget_deleted($trash,$before);$jobs=dc_stage($trash,$before,(object)[$deal->id=>(object)['paragraphs'=>['Restored content']]]);q('UPDATE docs SET data=?,revision=3 WHERE id=1',[json_encode($before,JSON_FLAGS)]);db()->commit();
$link=gd_get($contractKey);$restoredBudget=gd_get($budgetKey);
check($jobs===[]&&$link['file']==='same-contract-file'&&$link['state']==='blocked'&&!isset($link['trashPaused']),'restore retains native identity and requires review');
check(str_contains($link['message'],'восстановлен из корзины')&&!str_contains($link['message'],'находится в корзине'),'restored contract clears obsolete trash message');
check($restoredBudget['restorePaused']===true&&!isset($restoredBudget['trashPaused'])&&str_contains($restoredBudget['error'],'восстановлена из корзины'),'restored budget waits for original verification');
check(gd_get($pendingKey)===$reservation&&gd_get($folderKey)===$folder,'restoring retains creation and folder identity');
expect_http(409,fn()=>bs_sync($budgetKey),'restored budget cannot sync automatically');
dc_sync($contractKey);check(gd_get($contractKey)['state']==='blocked','restored native document cannot sync automatically');
// Legacy hard deletion still detaches the same local metadata without remote IO.
dc_forget_deleted($before,(object)['deals'=>[],'estimates'=>[]]);
foreach([$contractKey,$budgetKey,$pendingKey,$folderKey] as $key)check(gd_get($key)===[],'legacy hard deletion still forgets '.$key);
$pendingDeal=(object)['id'=>'pending-only','folderId'=>'project','date'=>'2026-12-01'];$pendingOnly='contract-create:'.hash('sha256',$pendingDeal->id);
gd_put($pendingOnly,$reservation);
dc_forget_deleted((object)['deals'=>[$pendingDeal]],(object)['deals'=>[],'documentTrash'=>[(object)['kind'=>'deal','entityId'=>$pendingDeal->id,'record'=>$pendingDeal]]]);
check(gd_get($pendingOnly)===$reservation,'a reserved native creation without a finished contract link also survives trash');
echo "PASS trash Drive identity: atomic rollback, original/file/folder/reservation retention, paused workers, cautious restore, legacy hard deletion\n";
