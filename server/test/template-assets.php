<?php
declare(strict_types=1);
require __DIR__.'/support/isolated-server.php';

$checks=0;
function ta_check(bool $ok,string $label): void {global $checks;$checks++;check($ok,$label);}
function ta_error(int $status,callable $fn,string $label): void {global $checks;$checks++;expect_http($status,$fn,$label);}
function ta_zip(string $text,int $exactSize=0): string {
    $files=['[Content_Types].xml'=>'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>','word/document.xml'=>'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'.$text.'</w:t></w:r></w:p></w:body></w:document>'];
    $pack=static function(array $files):string {
        $local='';$central='';
        foreach($files as $name=>$body) {
            $offset=strlen($local);$crc=crc32($body);$size=strlen($body);$len=strlen($name);
            $local.=pack('VvvvvvVVVvv',0x04034b50,20,0x800,0,0,0,$crc,$size,$size,$len,0).$name.$body;
            $central.=pack('VvvvvvvVVVvvvvvVV',0x02014b50,20,20,0x800,0,0,0,$crc,$size,$size,$len,0,0,0,0,0,$offset).$name;
        }
        return $local.$central.pack('VvvvvVVv',0x06054b50,0,0,count($files),count($files),strlen($central),strlen($local),0);
    };
    if($exactSize) {$files['word/media/padding.bin']='';$files['word/media/padding.bin']=str_repeat('x',$exactSize-strlen($pack($files)));}
    return $pack($files);
}
function ta_row(string $raw): array {return ['id'=>hash('sha256',$raw),'payload'=>base64_encode($raw),'bytes'=>strlen($raw),'created_at'=>'2026-12-09T08:30:00.000Z'];}
function ta_count(): int {return (int)one('SELECT COUNT(*) AS n FROM document_template_assets')['n'];}

// Test the real HTTP entry point on a disposable PHP server and database.
$socket=stream_socket_server('tcp://127.0.0.1:0',$errno,$error);if(!$socket)throw new RuntimeException($error);
$address=stream_socket_get_name($socket,false);fclose($socket);$base='http://'.$address;
file_put_contents($testRoot.'/router.php',"<?php require __DIR__.'/api/index.php';");
$command=[PHP_BINARY];if($ini=php_ini_loaded_file())array_push($command,'-c',$ini);array_push($command,'-S',$address,$testRoot.'/router.php');
$process=proc_open($command,[0=>['pipe','r'],1=>['file',$testRoot.'/http.log','a'],2=>['file',$testRoot.'/http.log','a']],$pipes,$testRoot);
if(!is_resource($process))throw new RuntimeException('Cannot start disposable PHP server');fclose($pipes[0]);
register_shutdown_function(static function()use(&$process):void{if(is_resource($process)){proc_terminate($process);proc_close($process);$process=null;}});
function ta_request(string $path,string $method='GET',?string $body=null,array $headers=[],string &$cookie=''): array {
    global $base;
    $headers[]='Connection: close';if($cookie!=='')$headers[]='Cookie: '.$cookie;
    $context=stream_context_create(['http'=>['method'=>$method,'header'=>implode("\r\n",$headers),'content'=>$body??'','ignore_errors'=>true,'timeout'=>10]]);
    $http_response_header=[];$raw=@file_get_contents($base.$path,false,$context);$status=0;$out=[];
    foreach($http_response_header as $line) {
        if(preg_match('~^HTTP/\S+ (\d+)~',$line,$m))$status=(int)$m[1];
        elseif(str_contains($line,':')) {[$key,$value]=explode(':',$line,2);$key=strtolower(trim($key));$out[$key]=trim($value);if($key==='set-cookie')$cookie=explode(';',trim($value))[0];}
    }
    return ['status'=>$status,'raw'=>$raw===false?'':$raw,'json'=>$raw===false?null:json_decode($raw,true),'headers'=>$out];
}
function ta_json(string $path,array|object $body,string &$cookie): array {return ta_request($path,'POST',json_encode($body,JSON_FLAGS),['Content-Type: application/json'],$cookie);}
function ta_post(string $raw,string &$cookie,array $extra=[]): array {return ta_request('/api/docs/template-assets','POST',$raw,['Content-Type: '.DTA_MIME,'X-HQ-Template: 1',...$extra],$cookie);}

try {
    $admin='';$member='';$anonymous='';
    for($i=0;$i<80;$i++){if(ta_request('/api/me')['status']===200)break;usleep(25000);}
    ta_check(ta_request('/api/me')['status']===200,'isolated HTTP server starts');
    ta_check(ta_json('/api/setup',['email'=>'boss@example.test','name'=>'Boss','password'=>'isolated-assets-password'],$admin)['status']===200,'administrator setup');
    $newMember=ta_json('/api/team',['email'=>'member@example.test','name'=>'Member','role'=>'member','active'=>true],$admin);
    ta_check($newMember['status']===200,'member fixture');
    ta_check(ta_json('/api/login',['email'=>'member@example.test','password'=>$newMember['json']['tempPassword']],$member)['status']===200,'member login');
    ta_check(ta_json('/api/password',['next'=>'isolated-member-password'],$member)['status']===200,'member has completed password setup');
    $a=ta_zip('Первая редакция');$b=ta_zip('Вторая редакция');$initial=one('SELECT data,revision FROM docs WHERE id=1');
    ta_check(ta_post($a,$anonymous)['status']===401,'anonymous upload denied');
    ta_check(ta_post($a,$member)['status']===403,'member upload denied');
    ta_check(ta_count()===0,'rejected uploads do not add assets');
    $first=ta_post($a,$admin);$again=ta_post($a,$admin);$id=$first['json']['asset'];
    ta_check($first['status']===200&&$first['json']===['asset'=>hash('sha256',$a),'bytes'=>strlen($a)],'upload reports exact content hash and binary byte count');
    ta_check($again['status']===200&&$again['json']===$first['json']&&ta_count()===1,'retry after lost upload response is idempotent');
    ta_check(one('SELECT data,revision FROM docs WHERE id=1')===$initial,'upload does not apply the template or change documents');
    $path='/api/docs/template-assets/'.$id;$rowsBefore=all('SELECT * FROM document_template_assets');
    $get=ta_request($path,'GET',null,[],$admin);
    ta_check($get['status']===200&&$get['raw']===$a,'authorized binary GET returns the original DOCX bytes');
    ta_check(($get['headers']['content-type']??'')===DTA_MIME&&($get['headers']['x-content-type-options']??'')==='nosniff','download MIME and nosniff are explicit');
    ta_check(($get['headers']['cache-control']??'')==='no-store'&&str_starts_with($get['headers']['content-disposition']??'','attachment;'),'private binary response is an uncached attachment');
    ta_check(all('SELECT * FROM document_template_assets')===$rowsBefore&&one('SELECT data,revision FROM docs WHERE id=1')===$initial,'GET does not write assets or documents');
    ta_check(ta_request($path,'GET',null,[],$anonymous)['status']===401&&ta_request($path,'GET',null,[],$member)['status']===403,'template contents remain administrator-only');
    ta_check(ta_request('/api/docs/template-assets/'.str_repeat('0',64),'GET',null,[],$admin)['status']===404,'unknown hash is not a blank successful download');
    ta_check(ta_request('/api/docs/template-assets/..%2fconfig.php','GET',null,[],$admin)['status']===404,'resource path cannot be used to read another file');
    ta_check(ta_request('/api/docs/template-assets','POST',$a,['Content-Type: application/json','X-HQ-Template: 1'],$admin)['status']===415,'wrong request encoding rejected');
    ta_check(ta_request('/api/docs/template-assets','POST',$a,['Content-Type: '.DTA_MIME],$admin)['status']===415,'explicit template upload marker required');
    ta_check(ta_post($a,$admin,['Origin: https://unrelated.example.test'])['status']===403,'cross-site mutation denied');
    ta_check(ta_post('',$admin)['status']===422,'empty template rejected');
    ta_check(ta_post(str_repeat('x',DTA_MAX_BYTES+1),$admin)['status']===413,'oversized raw request rejected');
    ta_check(ta_count()===1,'malformed requests do not create resources');
    $second=ta_post($b,$admin);$previousId=$second['json']['asset'];
    ta_check($second['status']===200&&$previousId!==$id&&ta_count()===2,'different bytes have a different immutable identity');

    $docs=(object)['paymentSchemaVersion'=>2,'paymentOrders'=>[],'parties'=>[],'deals'=>[],'templates'=>(object)['services'=>(object)['name'=>'Договор.docx','asset'=>$id,'bytes'=>strlen($a),'updatedAt'=>now(),'previous'=>(object)['name'=>'Предыдущий.docx','asset'=>$previousId,'bytes'=>strlen($b),'updatedAt'=>now()]]]];
    $request=['data'=>$docs,'revision'=>0,'documentProtocol'=>2,'templateProtocol'=>1,'mutationId'=>'assets-docs-save-0001'];
    $old=$request;unset($old['templateProtocol']);$result=ta_json('/api/docs',$old,$admin);
    ta_check($result['status']===409&&str_contains($result['json']['error'],'Обновлено хранение шаблонов'),'old client cannot introduce asset references without refresh');
    $missing=json_decode(json_encode($docs,JSON_FLAGS));$missing->templates->services->previous->asset=str_repeat('0',64);
    ta_check(ta_json('/api/docs',[...$request,'data'=>$missing,'mutationId'=>'assets-missing-0001'],$admin)['status']===409,'missing previous-version reference rejects the save');
    $badBytes=json_decode(json_encode($docs,JSON_FLAGS));$badBytes->templates->services->bytes++;
    ta_check(ta_json('/api/docs',[...$request,'data'=>$badBytes,'mutationId'=>'assets-size-0001'],$admin)['status']===409,'declared template size must match existing immutable body');
    $ambiguous=json_decode(json_encode($docs,JSON_FLAGS));$ambiguous->templates->services->data=base64_encode($a);
    ta_check(ta_json('/api/docs',[...$request,'data'=>$ambiguous,'mutationId'=>'assets-ambiguous-0001'],$admin)['status']===422,'asset plus inline data is rejected as ambiguous');
    $badBytes->templates->services->bytes=(string)strlen($a);
    ta_check(ta_json('/api/docs',[...$request,'data'=>$badBytes,'mutationId'=>'assets-size-0002'],$admin)['status']===422,'optional bytes metadata must be a positive integer');
    ta_check(one('SELECT data,revision FROM docs WHERE id=1')===$initial,'every rejected manifest leaves the old document payload and revision');
    $saved=ta_json('/api/docs',$request,$admin);$replayed=ta_json('/api/docs',$request,$admin);
    ta_check($saved['status']===200&&$saved['json']['revision']===1,'short asset manifest commits normally: '.json_encode($saved['json'],JSON_FLAGS));
    ta_check($replayed['status']===200&&($replayed['json']['replayed']??false)&&$replayed['json']['revision']===1,'lost docs response replays without another revision');
    ta_check((int)one('SELECT COUNT(*) AS n FROM document_mutations')['n']===1,'exact retry does not duplicate mutation records');
    $changed=json_decode(json_encode($docs,JSON_FLAGS));$changed->templates->services->name='Изменено.docx';
    ta_check(ta_json('/api/docs',[...$request,'data'=>$changed],$admin)['status']===409,'mutation ID cannot be reused for a different manifest');
    ta_check(ta_json('/api/docs',[...$request,'data'=>$changed,'mutationId'=>'assets-stale-save-0001'],$admin)['status']===409,'stale CAS cannot overwrite the selected template');
    $inline=(object)['paymentSchemaVersion'=>2,'paymentOrders'=>[],'deals'=>[],'templates'=>(object)['services'=>(object)['name'=>'Старая вкладка.docx','data'=>base64_encode($a)]]];
    $old=['data'=>$inline,'revision'=>1,'documentProtocol'=>2,'mutationId'=>'assets-old-inline-0001'];
    ta_check(ta_json('/api/docs',$old,$admin)['status']===409,'old cached client cannot drop stored asset references by restoring its inline snapshot');
    $storedBefore=one('SELECT data,revision FROM docs WHERE id=1');
    $orphan=ta_post(ta_zip('Ещё не применено'),$admin);
    ta_check($orphan['status']===200&&one('SELECT data,revision FROM docs WHERE id=1')===$storedBefore,'unapplied upload cannot mutate live documents');
    $restored=json_decode(json_encode($docs,JSON_FLAGS));$restored->templates->services->asset=$previousId;$restored->templates->services->bytes=strlen($b);$restored->templates->services->previous->asset=$id;$restored->templates->services->previous->bytes=strlen($a);
    ta_check(ta_json('/api/docs',[...$request,'data'=>$restored,'revision'=>1,'mutationId'=>'assets-restore-version-0001'],$admin)['status']===200,'explicit previous-version restore uses the same CAS');
    ta_check(ta_request($path,'GET',null,[],$admin)['raw']===$a,'switching templates never deletes the older body');
    $limit=ta_zip('Размер ровно 4 МиБ',DTA_MAX_BYTES);
    ta_check(strlen($limit)===DTA_MAX_BYTES&&ta_post($limit,$admin)['status']===200,'binary size limit is inclusive at exactly 4 MiB');

    $row=dta_export([$id])[0];$duplicate=$row;$duplicate['created_at']='2026-01-01T00:00:00Z';dta_import([$duplicate]);
    ta_check(dta_export([$id])[0]===$row,'idempotent import does not rewrite existing immutable metadata');
    $bad=$row;$bad['payload']=base64_encode('changed');ta_error(422,fn()=>dta_validate_row($bad),'changed payload checksum rejected');
    $bad=$row;$bad['bytes']++;ta_error(422,fn()=>dta_validate_row($bad),'incorrect backup byte count rejected');
    $bad=$row;$bad['payload']='not base64!';ta_error(422,fn()=>dta_validate_row($bad),'invalid base64 rejected');
    $new=ta_row(ta_zip('Транзакционный импорт'));$count=ta_count();
    ta_error(422,fn()=>dta_import([$new,$bad]),'all import rows validate before insertion');ta_check(ta_count()===$count,'invalid batch does not partially import');
    db()->beginTransaction();dta_import([$new]);ta_check(ta_count()===$count+1,'asset participates in caller transaction');db()->rollBack();ta_check(ta_count()===$count,'restore rollback removes imported asset without implicit DDL commit');
    $refs=(object)['templates'=>(object)['a'=>(object)['asset'=>$id,'previous'=>(object)['asset'=>$previousId,'previous'=>(object)['asset'=>$id]]],'b'=>(object)['data'=>'legacy']]];
    $ids=[$id,$previousId];sort($ids,SORT_STRING);ta_check(dta_references($refs)===$ids,'collector includes history recursively and deduplicates shared bodies');
    ta_error(422,fn()=>dta_references((object)['templates'=>(object)['x'=>(object)['asset'=>'../config.php']]]),'non-hash asset references rejected');
    ta_error(409,fn()=>dta_validate_references((object)['templates'=>(object)['x'=>(object)['asset'=>str_repeat('f',64)]]]),'nonexistent body cannot be referenced');
    q('UPDATE document_template_assets SET payload=?,bytes=? WHERE id=?',[base64_encode('broken'),6,$id]);
    ta_error(409,fn()=>dta_export([$id]),'backup export detects stored corruption');
    ta_error(409,fn()=>dta_upload($a),'upload cannot silently overwrite a corrupted existing identity');
    ta_check(ta_request($path,'GET',null,[],$admin)['status']===409,'binary GET refuses corrupted bytes');
    q('UPDATE document_template_assets SET payload=?,bytes=? WHERE id=?',[$row['payload'],$row['bytes'],$id]);
    ta_check(ta_request($path,'GET',null,[],$admin)['raw']===$a,'test-only repair restores the original immutable fixture');
    echo 'PASS template assets: '.$checks." checks; real HTTP admin access, bounded binary bodies, immutable retries, lazy GET, short docs CAS/protocol, history references, checksum and rollback\n";
} finally {
    if(is_resource($process)){proc_terminate($process);proc_close($process);$process=null;}
}
