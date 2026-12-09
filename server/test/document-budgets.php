<?php
declare(strict_types=1);
require __DIR__.'/support/isolated-server.php';

$checks=0;
function budget_check(bool $ok,string $label): void {global $checks;$checks++;check($ok,$label);}
function budget_copy(object $value): object {return json_decode(json_encode($value,JSON_FLAGS|JSON_THROW_ON_ERROR));}

// Exercise the real /api/docs route, its revision guard and exact replay on a
// disposable server. Never read or modify the deployed site's database.
$socket=stream_socket_server('tcp://127.0.0.1:0',$errno,$error);if(!$socket)throw new RuntimeException($error);
$address=stream_socket_get_name($socket,false);fclose($socket);$base='http://'.$address;
file_put_contents($testRoot.'/router.php',"<?php require __DIR__.'/api/index.php';");
$command=[PHP_BINARY];if($ini=php_ini_loaded_file())array_push($command,'-c',$ini);array_push($command,'-S',$address,$testRoot.'/router.php');
$process=proc_open($command,[0=>['pipe','r'],1=>['file',$testRoot.'/http.log','a'],2=>['file',$testRoot.'/http.log','a']],$pipes,$testRoot);
if(!is_resource($process))throw new RuntimeException('Cannot start disposable PHP server');fclose($pipes[0]);
register_shutdown_function(static function()use(&$process):void{if(is_resource($process)){proc_terminate($process);proc_close($process);$process=null;}});
function budget_request(string $path,string $method='GET',?array $body=null,string &$cookie=''): array {
    global $base;
    $headers=['Connection: close'];if($cookie!=='')$headers[]='Cookie: '.$cookie;if($body!==null)$headers[]='Content-Type: application/json';
    $context=stream_context_create(['http'=>['method'=>$method,'header'=>implode("\r\n",$headers),'content'=>$body===null?'':json_encode($body,JSON_FLAGS),'ignore_errors'=>true,'timeout'=>10]]);
    $http_response_header=[];$raw=@file_get_contents($base.$path,false,$context);$status=0;
    foreach($http_response_header as $line) {
        if(preg_match('~^HTTP/\S+ (\d+)~',$line,$m))$status=(int)$m[1];
        elseif(str_starts_with(strtolower($line),'set-cookie:'))$cookie=explode(';',trim(substr($line,11)))[0];
    }
    return ['status'=>$status,'json'=>$raw===false?null:json_decode($raw,true)];
}
function budget_body(object $docs,int $revision,string $id,?int $protocol=null): array {
    return ['data'=>$docs,'revision'=>$revision,'mutationId'=>$id,'documentProtocol'=>2,...($protocol===null?[]:['budgetProtocol'=>$protocol])];
}
function budget_post(array $body,string &$cookie): array {return budget_request('/api/docs','POST',$body,$cookie);}
function budget_rejected(array $body,string &$cookie,string $label): void {
    $before=one('SELECT data,revision FROM docs WHERE id=1');$result=budget_post($body,$cookie);
    budget_check($result['status']===409&&str_contains($result['json']['error']??'','Обновлены разделы смет'),$label);
    budget_check(one('SELECT data,revision FROM docs WHERE id=1')===$before,$label.' preserves the stored payload and revision');
}

try {
    $admin='';for($i=0;$i<80;$i++){if(budget_request('/api/me')['status']===200)break;usleep(25000);}
    budget_check(budget_request('/api/me')['status']===200,'isolated HTTP server starts');
    budget_check(budget_request('/api/setup','POST',['email'=>'boss@example.test','name'=>'Boss','password'=>'isolated-budget-password'],$admin)['status']===200,'administrator setup');
    $legacy=(object)['paymentSchemaVersion'=>2,'paymentOrders'=>[],'parties'=>[],'deals'=>[],'folders'=>[],
        'estimates'=>[
            (object)['id'=>'subsidy','format'=>'competition','year'=>'2026','items'=>[(object)['id'=>'line-stable','section'=>5,'name'=>'Культурная программа','description'=>'Согласованное описание','unit'=>'услуга','qty'=>2,'price'=>14125]]],
            (object)['id'=>'grant','format'=>'grant','year'=>'2026','items'=>[(object)['id'=>'grant-line','section'=>10,'name'=>'Грантовая позиция','unit'=>'услуга','qty'=>1,'price'=>5000,'cofinancing'=>1500]]]
        ],'documentTrash'=>[]];
    $first=budget_post(budget_body($legacy,0,'budget-legacy-0001'),$admin);
    budget_check($first['status']===200&&$first['json']['revision']===1,'legacy clients can save legacy subsidy and grant estimates');
    $current=budget_copy($legacy);$current->estimates[0]->sectionSchemaVersion=2;$current->estimates[0]->items[0]->section=12;
    budget_rejected(budget_body($current,1,'budget-introduce-0001'),$admin,'old client cannot introduce the current section schema');
    $wrong=budget_body($current,1,'budget-protocol-type-0001');$wrong['budgetProtocol']='1';
    budget_rejected($wrong,$admin,'the protocol version must be the integer one');
    $request=budget_body($current,1,'budget-current-0001',1);
    $saved=budget_post($request,$admin);$replay=budget_post($request,$admin);
    budget_check($saved['status']===200&&$saved['json']['revision']===2,'current client commits the reviewed section migration');
    budget_check($replay['status']===200&&($replay['json']['replayed']??false)&&$replay['json']['revision']===2,'lost acknowledgement replays the original mutation without another revision');
    budget_check((int)one('SELECT COUNT(*) AS n FROM document_mutations')['n']===2,'replay creates no duplicate mutation');
    $stored=json_decode(one('SELECT data FROM docs WHERE id=1')['data']);
    budget_check($stored==$current,'modern save preserves row identities, exact amounts, text and the unrelated grant');
    budget_check($stored->estimates[0]->items[0]->qty*$stored->estimates[0]->items[0]->price===28250,'section migration keeps the monetary total');
    $noProtocol=$request;unset($noProtocol['budgetProtocol']);
    budget_rejected($noProtocol,$admin,'protocol validation happens before idempotent replay');
    $fresh=budget_request('/api/docs','GET',null,$admin);
    budget_check($fresh['status']===200&&$fresh['json']['revision']===2,'a fresh GET returns the current revision');
    budget_rejected(budget_body($current,2,'budget-fresh-old-0001'),$admin,'a stale client is still rejected after reading a fresh revision');
    budget_rejected(budget_body($legacy,2,'budget-drop-marker-0001'),$admin,'an old client cannot remove the stored schema marker');
    $stale=budget_post(budget_body($current,1,'budget-stale-cas-0001',1),$admin);
    budget_check($stale['status']===409&&!str_contains($stale['json']['error']??'','Обновлены разделы смет'),'modern protocol does not bypass the ordinary revision guard');

    $trashed=budget_copy($current);$record=array_shift($trashed->estimates);
    $trashed->documentTrash=[(object)['id'=>'trash-subsidy','kind'=>'estimate','entityId'=>$record->id,'record'=>$record,'related'=>(object)['estimateLinks'=>[]]]];
    $deleted=budget_post(budget_body($trashed,2,'budget-trash-0001',1),$admin);
    budget_check($deleted['status']===200&&$deleted['json']['revision']===3,'modern client can move the current estimate to trash');
    $withoutTrash=budget_copy($trashed);$withoutTrash->documentTrash=[];
    budget_rejected(budget_body($withoutTrash,3,'budget-drop-trash-0001'),$admin,'an old client cannot discard a current estimate from trash');
    budget_rejected(budget_body($legacy,3,'budget-old-restore-0001'),$admin,'old restore cannot reinterpret the trashed estimate with legacy section indexes');
    $restored=budget_post(budget_body($current,3,'budget-restore-0001',1),$admin);
    budget_check($restored['status']===200&&$restored['json']['revision']===4,'modern restore keeps the original schema and row data');
    $cleared=budget_post(budget_body($legacy,4,'budget-legacy-again-0001',1),$admin);
    budget_check($cleared['status']===200&&$cleared['json']['revision']===5,'the guard does not prescribe categories or prohibit deliberate modern-client changes');
    budget_rejected(budget_body($trashed,5,'budget-introduce-trash-0001'),$admin,'incoming current-schema trash is protected even when the previous registry is legacy');
    $future=budget_copy($legacy);$future->estimates[0]->sectionSchemaVersion=3;
    budget_rejected(budget_body($future,5,'budget-future-schema-0001'),$admin,'higher section schema versions also require the protocol');
    $grantOnly=budget_copy($legacy);$grantOnly->estimates=[$grantOnly->estimates[1]];
    $grantSaved=budget_post(budget_body($grantOnly,5,'budget-grant-only-0001'),$admin);
    budget_check($grantSaved['status']===200&&$grantSaved['json']['revision']===6,'a registry with only legacy grant data remains compatible');
    budget_check(json_decode(one('SELECT data FROM docs WHERE id=1')['data'])->estimates[0]==$legacy->estimates[1],'the grant form, category and cofinancing are unchanged');
    budget_check(!document_budgets_need_protocol(null)&&!document_budgets_need_protocol((object)['estimates'=>[],'documentTrash'=>[]]),'empty and absent registries need no new protocol');
    budget_check(!document_budgets_need_protocol((object)['documentTrash'=>[(object)['kind'=>'deal','record'=>(object)['sectionSchemaVersion'=>2]]]]),'only estimate records in trash determine the budget protocol');
    echo 'PASS document budget protocol: '.$checks." checks; real HTTP legacy compatibility, reviewed current schema, fresh-revision downgrade refusal, exact replay, stable amounts, trash restore and unchanged grants\n";
} finally {
    if(is_resource($process)){proc_terminate($process);proc_close($process);$process=null;}
}
