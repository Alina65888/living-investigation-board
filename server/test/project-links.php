<?php
declare(strict_types=1);
require __DIR__.'/support/isolated-server.php';
gd_state_table();
$admin=['email'=>'boss@example.test','role'=>'admin'];
$workspace=(object)['projects'=>[(object)['id'=>'p','name'=>'Форум']],'tasks'=>[]];
$data=json_decode('{
    "folders":[{"id":"active","organization":"МАНТ","name":"Форум","code":"Ф"},
               {"id":"old","organization":"МАНТ","name":"Старый"}],
    "deals":[{"id":"working","folderId":"active","date":"2026-01-02","number":"02","items":[]},
             {"id":"legacy","folderId":"old","date":"2026-01-01","projectId":"p","number":"01"},
             {"id":"otherYear","folderId":"old","date":"0202-01-01","number":"03"}],
    "estimates":[{"id":"current-budget","folderId":"active","year":"2026"},
                 {"id":"retired-budget","folderId":"old","year":"2026"}],
    "paymentSchemaVersion":2,
    "paymentOrders":[{"id":"order","dealId":"working","paymentNumber":"41","paymentAmount":"18.75","source":{"deal":{"folderId":"active","id":"working"}}}]
}');
q('UPDATE workspace SET data=?,revision=1 WHERE id=1',[json_encode($workspace,JSON_FLAGS)]);
q('UPDATE docs SET data=?,revision=1 WHERE id=1',[json_encode($data,JSON_FLAGS)]);
gd_put(dc_key('legacy'),['file'=>'manual-document','pending'=>['test']]);
gd_put(dc_key('working'),['file'=>'current-document','state'=>'blocked']);
gd_put(bs_key('retired-budget'),['file'=>'manual-budget']);
gd_put(gd_binding_key('active','2026'),['folder'=>'existing-year']);
$b=(object)['board'=>'p','year'=>'2026','project'=>'active','duplicate'=>'old','revision'=>1];
expect_http(403,fn()=>pl_request($b,['role'=>'member']),'admin only');
$preview=pl_request($b,$admin);
check($preview['summary']['oldDeals']===2&&$preview['summary']['oldEstimates']===1&&$preview['summary']['amount']===18.75,'all years and exact amount');
check((int)one('SELECT revision FROM docs WHERE id=1')['revision']===1,'preview read only');
$data->paymentOrders[0]->source->deal->folderId='old';
expect_http(409,fn()=>pl_plan($data,$workspace,$b),'snapshot in use');
$data->paymentOrders[0]->source->deal->folderId='active';
$data->paymentOrders[0]->source->deal->estimateId='retired-budget';
expect_http(409,fn()=>pl_plan($data,$workspace,$b),'budget in payment snapshot');
unset($data->paymentOrders[0]->source->deal->estimateId);
$data->paymentOrders[0]->dealId='legacy';
expect_http(409,fn()=>pl_plan($data,$workspace,$b),'old payment in use');
$data->paymentOrders[0]->dealId='working';
$data->deals[0]->items[]=(object)['estimateId'=>'retired-budget'];
expect_http(409,fn()=>pl_plan($data,$workspace,$b),'surviving estimate link');
$data->deals[0]->items=[];
$b->apply=true;$b->token=$preview['token'];
expect_http(409,fn()=>pl_request($b,$admin),'typed confirmation');
$b->confirmName='Старый';
$saved=pl_request($b,$admin);
check($saved['revision']===2,'single revision');
expect_http(409,fn()=>pl_request($b,$admin),'stale replay');
$next=json_decode(one('SELECT data FROM docs WHERE id=1')['data']);
check(count($next->folders)===1&&$next->folders[0]->workspaceProjectId==='p'&&count($next->deals)===1&&$next->deals[0]->projectId==='p','linked board and deals');
check(count($next->documentTrash)===4&&dc_in_trash($next,'folder','old')&&dc_in_trash($next,'deal','otherYear')&&dc_in_trash($next,'estimate','retired-budget'),'recoverable all years');
check($next->paymentOrders==$data->paymentOrders&&$next->estimates==[$data->estimates[0]]&&load_workspace()[0]==$workspace,'payments, budget and board unchanged');
check(gd_get(dc_key('legacy'))['trashPaused']&&gd_get(bs_key('retired-budget'))['trashPaused'],'retire pending jobs');
check(gd_get(dc_key('working'))===['file'=>'current-document','state'=>'blocked'],'preserve manual Drive review');
$leaf=['mimeType'=>'application/vnd.google-apps.folder','parents'=>['annual'],'capabilities'=>['canAddChildren'=>true],'name'=>'Компания'];
dr_check_leaf($leaf,'annual',false);
expect_http(409,fn()=>dr_check_leaf($leaf,'personal',true),'reject wrong category');
$leaf['name']='СЗН';
expect_http(409,fn()=>dr_check_leaf($leaf,'annual',false),'protect category');
echo "PASS project links: guarded retirement, payments, trash, folders, Drive state\n";
