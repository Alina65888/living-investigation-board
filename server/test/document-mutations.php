<?php
declare(strict_types=1);
require __DIR__.'/support/isolated-server.php';
$admin=['email'=>'boss@example.test','role'=>'admin'];
$body=(object)['data'=>(object)['deals'=>[]],'mutationId'=>'retry-test-0001','revision'=>0];
$mutation=document_mutation($body,$admin);
check(document_mutation_replay($mutation,0)===null,'first request not replay');
db()->beginTransaction();q('UPDATE docs SET data=?,revision=1 WHERE id=1',['{"deals":[]}']);document_mutation_store($mutation,1);db()->commit();
$again=document_mutation_replay($mutation,1);
check($again['revision']===1&&$again['replayed']===true,'lost-response retry returns prior success without another save');
expect_http(409,fn()=>document_mutation_replay($mutation,2),'retry cannot adopt unrelated newer revision');
$other=clone $body;$other->data=(object)['deals'=>[(object)['id'=>'different']]];
expect_http(409,fn()=>document_mutation_replay(document_mutation($other,$admin),1),'same mutation ID cannot carry changed data');
$actor=['email'=>'another@example.test'];check(document_mutation_replay(document_mutation($body,$actor),1)===null,'request IDs scoped to actor');
$failed=(object)['mutationId'=>'rolled-back-001','data'=>(object)[]];$m=document_mutation($failed,$admin);
db()->beginTransaction();document_mutation_store($m,2);db()->rollBack();check(document_mutation_replay($m,1)===null,'failed transaction does not claim successful request');
check(document_mutation((object)['data'=>(object)[]],$admin)===null,'older clients remain compatible');
echo "PASS document retries: lost response, payload mismatch, newer revision, actor scoping, transactional rollback\n";

$folder=(object)['id'=>'f','name'=>'Проект','profiles'=>(object)['2025'=>(object)['officialName'=>'Проект']]];
$old=(object)['folders'=>[$folder]];
$empty=(object)['folders'=>[]];
expect_http(409,fn()=>validate_document_folders($empty,$old),'hard deletion blocked');
$deleted=(object)['folders'=>[],'documentTrash'=>[(object)['kind'=>'folder','entityId'=>'f','record'=>clone $folder]]];
validate_document_folders($deleted,$old);
validate_document_folders($old,$deleted);
foreach(['deals','estimates','paymentOrders'] as $group){
    $new=clone $old;
    $child=(object)['folderId'=>'f','year'=>'2025'];
    $new->{$group}=[$group==='paymentOrders'?(object)['source'=>(object)['deal'=>$child]]:$child];
    expect_http(409,fn()=>validate_document_folders($deleted,$new),'no cascade deletion');
    $orphan=clone $deleted;$orphan->{$group}=$new->{$group};
    expect_http(409,fn()=>validate_document_folders($orphan,$deleted),'no restores under trashed parent');
}
echo "PASS document folders: recoverable empty only, all years, payment snapshots\n";
