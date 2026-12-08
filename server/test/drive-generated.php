<?php
declare(strict_types=1);
// A deterministic Drive transport and state store: no account, network or live DB.
require_once __DIR__.'/../public/api/drive-upload.php';
require_once __DIR__.'/../public/api/drive-generated.php';
const JSON_FLAGS=JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES;
class Problem extends Exception {}
class Reply extends Exception {public function __construct(public array $body,public int $status){parent::__construct($body['error']??'reply');}}
function fail(int $code,string $message): never{throw new Problem($message,$code);}
function send_json(mixed $body,int $status=200):never{throw new Reply($body,$status);}
function check($ok,string $message):void{if(!$ok)throw new Exception($message);}
function rejects(callable $fn,int $code):void{try{$fn();}catch(Problem $e){check($e->getCode()===$code,'status '.$code);return;}throw new Exception('Expected rejection');}
function conflict(callable $fn):array{try{$fn();}catch(Reply $r){check($r->status===409&&$r->body['code']==='drive_file_changed','reviewable conflict');return $r->body['conflict'];}throw new Exception('Expected conflict');}
function gd_get(string $key):array{return $GLOBALS['state'][$key]??[];}
function gd_put(string $key,array $value):void{$GLOBALS['state'][$key]=$value;}
function gd_token():string{return 'synthetic';}
function gd_id(string $id):string{if(!preg_match('/^[A-Za-z0-9_-]{10,200}$/D',$id))fail(400,'file id');return $id;}
function gd_response(string $url,int $status,string $body):array{if($status<200||$status>=300)fail(502,'remote '.$status);return json_decode($body,true)?:[];}
function gd_http(string $url,string $method='GET',?string $body=null,array $headers=[]):array{[$status,,$out]=gd_request($url,$method,$body,$headers);return gd_response($url,$status,$out);}
function gd_api(string $path,array $params=[]):array{
    if($path==='files/generateIds')return ['ids'=>['synthetic-file-'.++$GLOBALS['sequence']]];
    $files=[];$query=$params['q'];
    foreach($GLOBALS['remote'] as $f){
        if(!empty($f['trashed']))continue;
        if(!str_contains($query,"'".$f['parents'][0]."' in parents"))continue;
        if(preg_match("/appProperties has \\{ key='([^']+)' and value='([^']+)' \\}/",$query,$m)&&($f['appProperties'][$m[1]]??'')!==$m[2])continue;
        if(preg_match("/name='([^']+)'/u",$query,$m)&&$f['name']!==$m[1])continue;
        $files[]=['id'=>$f['id']];
    }
    return ['files'=>$files];
}
function parts(string $body):array{
    if(!preg_match('~\r\n\r\n(\{.*?\})\r\n--([^\r]+)\r\nContent-Type: ([^\r]+)\r\n\r\n(.*)\r\n--\2--\r\n$~s',$body,$m))throw new Exception('bad multipart');
    return [json_decode($m[1],true),$m[4],$m[3]];
}
function mutate(string $id,string $bytes):void{
    $f=&$GLOBALS['remote'][$id];$f['md5Checksum']=md5($bytes);$f['_bytes']=$bytes;$f['version']=(string)((int)$f['version']+1);$f['headRevisionId']='revision-'.$f['version'];
}
function gd_request(string $url,string $method,?string $body,array $headers):array{
    $GLOBALS['calls'][]=[$method,$url,$headers,$body];
    if(preg_match('~/files/([^/?]+)/revisions/([^/?]+)~',$url,$m)){
        check($method==='PATCH'&&json_decode($body,true)['keepForever']===true,'preserve observed previous revision');
        if(!empty($GLOBALS['failPin']))return [403,[],'{}'];
        $GLOBALS['pinned'][]=$m[1].':'.$m[2];
        if(!empty($GLOBALS['raceAfterPin'])){$GLOBALS['raceAfterPin']=false;mutate($m[1],'another editor');}
        if(!empty($GLOBALS['omitEtagAfterPin']))$GLOBALS['omitEtag']=true;
        return [200,[],'{}'];
    }
    if(!str_contains($url,'/upload/')&&preg_match('~/files/([^/?]+)~',$url,$m)){
        $id=$m[1];$f=$GLOBALS['remote'][$id]??null;
        if(!$f)return [404,[],'{}'];
        $isProbe=!empty($f['appProperties']['hqUploadProbe']);
        if($method==='PATCH'){
            check($isProbe&&json_decode($body,true)===['trashed'=>true],'cleanup only addresses a marked probe');
            $GLOBALS['cleanups'][]=$id;
            if(!empty($GLOBALS['failProbeCleanup']))return [503,[],'{}'];
            $GLOBALS['remote'][$id]['trashed']=true;
            return [200,[],json_encode(['id'=>$id,'trashed'=>true])];
        }
        if(str_contains($url,'alt=media'))return [200,[],$f['_bytes']];
        $omit=!empty($GLOBALS['omitEtag'])||$isProbe&&!empty($GLOBALS['omitProbeEtag']);
        return [200,$omit?[]:['etag'=>'"etag-'.$f['version'].'"'],json_encode($f,JSON_FLAGS)];
    }
    [$meta,$bytes,$type]=parts($body);$updating=$method==='PATCH';
    if($updating){preg_match('~/files/([^/?]+)~',$url,$m);$id=$m[1];}
    else $id=$meta['id'];
    $isProbe=!empty($meta['appProperties']['hqUploadProbe']);$false412=false;
    if(!$updating&&$isProbe){
        if(!empty($GLOBALS['deferProbeCreate'])){
            $GLOBALS['deferProbeCreate']=false;$GLOBALS['deferredProbe']=[$meta,$bytes,$type];fail(502,'create still in flight');
        }
        if(!empty($GLOBALS['dropProbeCreate'])){$GLOBALS['dropProbeCreate']=false;fail(502,'create never reached provider');}
        if(!empty($GLOBALS['blockProbeReplay']))return [503,[],'{}'];
        if(!empty($GLOBALS['deferredProbe'])&&$GLOBALS['deferredProbe'][0]['id']===$id){
            [$waiting,$waitingBytes,$waitingType]=$GLOBALS['deferredProbe'];$GLOBALS['deferredProbe']=null;
            $GLOBALS['remote'][$id]=$waiting+['version'=>'0','mimeType'=>$waitingType,'capabilities'=>['canEdit'=>true]];mutate($id,$waitingBytes);
        }
    }
    if(!$updating&&isset($GLOBALS['remote'][$id]))return [409,[],'{}'];
    if($updating){
        if(!$isProbe&&!empty($GLOBALS['raceOnPatch'])){$GLOBALS['raceOnPatch']=false;mutate($id,'changed at last instant');}
        check((bool)array_filter($headers,fn($h)=>str_starts_with($h,'If-Match: ')),'conditional replacement');
        if($isProbe&&!empty($GLOBALS['failProbePositive'])&&$GLOBALS['remote'][$id]['version']==='1')return [412,[],'{}'];
        if(!in_array('If-Match: "etag-'.$GLOBALS['remote'][$id]['version'].'"',$headers,true)){
            if($isProbe&&!empty($GLOBALS['falseProbe412']))$false412=true;
            elseif(!$isProbe||empty($GLOBALS['ignoreProbeIfMatch']))return [412,[],'{}'];
        }
    }
    $before=$GLOBALS['remote'][$id]??['id'=>$id,'version'=>'0','mimeType'=>$type,'capabilities'=>['canEdit'=>true]];
    $GLOBALS['remote'][$id]=array_merge($before,$meta);mutate($id,$bytes);$saved=$GLOBALS['remote'][$id];
    if(!$isProbe&&!empty($GLOBALS['loseResponse'])){$GLOBALS['loseResponse']=false;fail(502,'lost final reply');}
    if($isProbe&&!empty($GLOBALS['loseProbeResponse'])){$GLOBALS['loseProbeResponse']=false;fail(502,'lost probe reply');}
    if($false412)return [412,[],'{}'];
    return [200,[],json_encode($saved,JSON_FLAGS)];
}
function resetDrive():void{
    $GLOBALS['state']=['connection'=>['account'=>'synthetic@example.test']];$GLOBALS['remote']=[];$GLOBALS['calls']=[];$GLOBALS['pinned']=[];$GLOBALS['cleanups']=[];$GLOBALS['sequence']=0;
    $GLOBALS['loseResponse']=$GLOBALS['raceAfterPin']=$GLOBALS['raceOnPatch']=$GLOBALS['omitEtag']=$GLOBALS['omitEtagAfterPin']=false;
    $GLOBALS['omitProbeEtag']=$GLOBALS['ignoreProbeIfMatch']=$GLOBALS['failProbePositive']=$GLOBALS['failProbeCleanup']=$GLOBALS['falseProbe412']=$GLOBALS['loseProbeResponse']=false;
    $GLOBALS['failPin']=false;
    $GLOBALS['deferProbeCreate']=$GLOBALS['dropProbeCreate']=$GLOBALS['blockProbeReplay']=false;$GLOBALS['deferredProbe']=null;
}
function writes(bool $probe=false):int{return count(array_filter($GLOBALS['calls'],static function($c)use($probe){if(!str_contains($c[1],'/upload/'))return false;[$meta]=parts($c[3]);return !empty($meta['appProperties']['hqUploadProbe'])===$probe;}));}
function workingFiles():int{return count(array_filter($GLOBALS['remote'],static fn($f)=>empty($f['appProperties']['hqUploadProbe'])));}
function probeStates():array{return array_filter($GLOBALS['state'],static fn($key)=>str_starts_with($key,'upload-probe:'),ARRAY_FILTER_USE_KEY);}
$context=['kind'=>'invoice','documentId'=>'deal-1','deal'=>'deal-1','party'=>'party-1','project'=>'mant-mt','year'=>'2026'];
$target='annual-folder-1';$name='2026.09.20 Счет № 1/МТ Иванов (МТ).docx';$type='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
$save=fn(string $bytes,object $request=new stdClass(),?array $ctx=null)=>gd_upload_generated($ctx??$context,$target,$name,$bytes,$type,$request);
resetDrive();
$first=$save('version one');check(writes()===1&&workingFiles()===1,'first save creates one file');$id=$first['id'];
$again=$save('version one');check($again['id']===$id&&$again['unchanged']&&writes()===1,'unchanged save sends no file');
$changed=$save('version two');check($changed['id']===$id&&$changed['updated']&&workingFiles()===1,'changed generated contents replace the same file');
check($remote[$id]['name']===$name&&str_contains($remote[$id]['name'],'1/МТ'),'Drive slash survives replacement');
check(count($pinned)===1,'previous revision retained');
mutate($id,'manual correction');$before=$remote[$id];$count=writes();
$review=conflict(fn()=>$save('version three'));check($remote[$id]===$before&&writes()===$count,'external change is never silently overwritten');
$stale=(object)['resolveConflict'=>(object)['file'=>$review['file'],'version'=>$review['version'],'action'=>'replace']];
mutate($id,'newer manual correction');conflict(fn()=>$save('version three',$stale));check($remote[$id]['_bytes']==='newer manual correction','stale confirmation cannot overwrite later edit');
$review=conflict(fn()=>$save('version three'));$approved=(object)['resolveConflict'=>(object)($review+['action'=>'replace'])];
$replaced=$save('version three',$approved);check($replaced['id']===$id&&$remote[$id]['_bytes']==='version three'&&count($pinned)===2,'explicit replacement preserves prior revision and ID');
$raceAfterPin=true;conflict(fn()=>$save('next'));check($remote[$id]['_bytes']==='another editor','race while pinning stops upload');
$review=conflict(fn()=>$save('next'));$approved=(object)['resolveConflict'=>(object)($review+['action'=>'replace'])];
$raceOnPatch=true;conflict(fn()=>$save('next',$approved));check($remote[$id]['_bytes']==='changed at last instant','conditional media replacement stops last-moment change');

resetDrive();$loseResponse=true;rejects(fn()=>$save('first content'),502);check(workingFiles()===1,'Google stored bytes before response interruption');
$recovered=$save('first content');check(workingFiles()===1&&writes()===1&&$recovered['unchanged'],'retry reuses reserved ID and verifies original bytes');
$next=$save('changed after reconnect');check($next['id']===$recovered['id']&&workingFiles()===1,'subsequent edit stays in the recovered file');

resetDrive();$first=$save('original');$id=$first['id'];mutate($id,'manual file');$review=conflict(fn()=>$save('site revision'));
$copy=$save('site revision',(object)['resolveConflict'=>(object)($review+['action'=>'copy'])]);
check($copy['id']!==$id&&workingFiles()===2&&$remote[$id]['_bytes']==='manual file','copy preserves original manual file');
check(str_contains($copy['name'],'редакция сайта'),'separate copy is clearly named');
$copyNext=$save('site revision two');check($copyNext['id']===$copy['id']&&workingFiles()===2,'further saves update the selected copy without extra files');
$remote[$copy['id']]['trashed']=true;$rebuilt=$save('restored on request');check($rebuilt['id']!==$copy['id'],'deleted original is recreated instead of modifying trash');
$remote[$rebuilt['id']]['parents']=['moved-elsewhere'];$count=workingFiles();rejects(fn()=>$save('new'),409);check(workingFiles()===$count,'moved file does not create surprise duplicate');

resetDrive();$first=$save('legacy bytes');$id=$first['id'];$remote[$id]['appProperties']=['hqDigest'=>hash('sha256','legacy bytes'.$name.$target)];
$state=['connection'=>['account'=>'synthetic@example.test']];$count=writes();$adopt=$save('legacy bytes');check($adopt['id']===$id&&writes()===$count,'matching legacy bytes can be adopted without duplication');
$state=['connection'=>['account'=>'synthetic@example.test']];$review=conflict(fn()=>$save('changed legacy bytes'));check(writes()===$count,'changed legacy file with same name requires review');

resetDrive();$pp1=$context;$pp1['kind']='payment';$pp1['documentId']='payment-1';$pp2=$pp1;$pp2['documentId']='payment-2';
$one=$save('first independent payment',new stdClass(),$pp1);
// Duplicate numbers are allowed: an explicit different identity creates a
// separate file, while further saves update only that payment's file.
$two=$save('second independent payment',new stdClass(),$pp2);
check($one['id']!==$two['id'],'independent PP identities never overwrite each other');
$again=$save('second updated payment',new stdClass(),$pp2);check($again['id']===$two['id'],'each PP retains its own file');
resetDrive();
$one=$save('identical repeated payment',new stdClass(),$pp1);$two=$save('identical repeated payment',new stdClass(),$pp2);
check($one['id']!==$two['id']&&workingFiles()===2,'identical amounts, numbers, dates and bytes still belong to separate PP records');

resetDrive();$one=$save('original');$id=$one['id'];$remote[$id]['mimeType']='application/vnd.google-apps.document';unset($remote[$id]['md5Checksum']);
$review=conflict(fn()=>$save('new generated file'));check(!$review['canReplace'],'native manually converted file cannot be overwritten');
$copy=$save('new generated file',(object)['resolveConflict'=>(object)($review+['action'=>'copy'])]);
check($copy['id']!==$id&&$remote[$id]['mimeType']==='application/vnd.google-apps.document','native original remains unchanged and binary copy succeeds');
$state['connection']['account']='different@example.test';rejects(fn()=>$save('another account'),409);

resetDrive();$loseResponse=true;rejects(fn()=>$save('saved before interruption'),502);$id=array_key_first($remote);mutate($id,'manual edit after interruption');
$review=conflict(fn()=>$save('new draft'));$copy=$save('new draft',(object)['resolveConflict'=>(object)($review+['action'=>'copy'])]);
check($copy['id']!==$id&&$remote[$id]['_bytes']==='manual edit after interruption','interrupted upload with later manual change can be resolved safely');

resetDrive();$one=$save('protected original');$id=$one['id'];$omitEtag=true;$count=writes();
$review=conflict(fn()=>$save('new contents'));check(!$review['canReplace']&&writes()===$count&&!$pinned,'missing atomic precondition never falls back to unconditional overwrite');
$copy=$save('new contents',(object)['resolveConflict'=>(object)($review+['action'=>'copy'])]);
check($copy['id']!==$id&&$remote[$id]['_bytes']==='protected original','copy is available when replacement has no atomic guard');
resetDrive();$one=$save('protected original');$id=$one['id'];$omitEtagAfterPin=true;$count=writes();
$review=conflict(fn()=>$save('new contents'));check(!$review['canReplace']&&writes()===$count&&$remote[$id]['_bytes']==='protected original','lost precondition after recheck also stops before PATCH');

// The provider capability is tested only on synthetic bytes in a reserved
// temporary file, on the very same MIME and multipart PATCH transport route.
resetDrive();$one=$save('initial');$id=$one['id'];$save('initial');
check(writes(true)===0&&!probeStates(),'first upload and an unchanged save never run a capability probe');
$save('second');$probes=probeStates();$proof=reset($probes);
check(writes(true)===3&&count($cleanups)===1&&$proof['supported']&&$proof['expiresAt']-$proof['verifiedAt']===300,'fresh positive control and stale negative control establish a short-lived capability');
foreach($remote as $file)if(!empty($file['appProperties']['hqUploadProbe'])){
    check($file['trashed']===true&&$file['mimeType']===$type&&str_starts_with($file['_bytes'],'HQ conditional upload probe '),'probe is synthetic, uses requested MIME and is trashed');
    check(!str_contains($file['_bytes'],'initial')&&!str_contains($file['_bytes'],'second'),'probe never includes working-document content');
}
$save('third');check(writes(true)===3&&$remote[$id]['_bytes']==='third','successful capability is reused within its short TTL');
foreach(array_keys(probeStates()) as $key)$state[$key]['expiresAt']=time()-1;
$save('fourth');check(writes(true)===6&&count($cleanups)===2,'expired capability is verified again before a working-file update');
$newType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';$other=$context;$other['kind']='register';$other['documentId']='estimate-2';
gd_upload_generated($other,$target,'Реестр.xlsx','sheet one',$newType,new stdClass());
gd_upload_generated($other,$target,'Реестр.xlsx','sheet two',$newType,new stdClass());
check(count(probeStates())===2&&writes(true)===9,'MIME types never share a capability result');
$other['documentId']='estimate-3';gd_upload_generated($other,'other-folder-123','Реестр.xlsx','one',$newType,new stdClass());
gd_upload_generated($other,'other-folder-123','Реестр.xlsx','two',$newType,new stdClass());
check(count(probeStates())===3&&writes(true)===12,'destination scopes do not reuse another folder capability');
$state['connection']['account']='next@example.test';$other['documentId']='estimate-4';
gd_upload_generated($other,$target,'Реестр.xlsx','one',$newType,new stdClass());
gd_upload_generated($other,$target,'Реестр.xlsx','two',$newType,new stdClass());
check(count(probeStates())===4&&writes(true)===15,'capability is specific to the connected account');

resetDrive();$one=$save('valuable original');$id=$one['id'];$before=$remote[$id];$ignoreProbeIfMatch=true;
$review=conflict(fn()=>$save('new contents'));
check(!$review['canReplace']&&$remote[$id]===$before&&writes()===1&&!$pinned,'a provider ignoring If-Match never receives a PATCH or revision pin for the working file');
check(writes(true)===3&&count($cleanups)===1,'ignored condition is discovered only on a temporary probe that is cleaned up');
$copies=$save('new contents',(object)['resolveConflict'=>(object)($review+['action'=>'copy'])]);
check($copies['id']!==$id&&$remote[$id]===$before&&writes(true)===3,'unsupported conditional updates still permit an explicit separate copy');

resetDrive();$one=$save('valuable original');$id=$one['id'];$before=$remote[$id];$failProbePositive=true;
$review=conflict(fn()=>$save('new contents'));
check(!$review['canReplace']&&$remote[$id]===$before&&writes()===1&&!$pinned&&writes(true)===2&&count($cleanups)===1,'rejected fresh provider ETag fails the positive control and preserves the working file');

resetDrive();$one=$save('valuable original');$id=$one['id'];$before=$remote[$id];$falseProbe412=true;
$review=conflict(fn()=>$save('new contents'));
check(!$review['canReplace']&&$remote[$id]===$before&&writes()===1&&!$pinned,'a 412 response that still changes bytes/version does not establish a capability');

resetDrive();$one=$save('valuable original');$id=$one['id'];$before=$remote[$id];$omitProbeEtag=true;
$review=conflict(fn()=>$save('new contents'));
check(!$review['canReplace']&&$remote[$id]===$before&&writes(true)===1&&count($cleanups)===1&&!$pinned,'missing ETag on the probe cannot be replaced with a locally fabricated version');

resetDrive();$one=$save('valuable original');$id=$one['id'];$before=$remote[$id];$failProbeCleanup=true;
$review=conflict(fn()=>$save('new contents'));$pendingStates=probeStates();$pending=reset($pendingStates);$pendingId=$pending['probe']['file'];
check(!$review['canReplace']&&!$pending['supported']&&empty($remote[$pendingId]['trashed'])&&$remote[$id]===$before&&!$pinned,'cleanup failure preserves a retry reference and blocks working-file replacement');
conflict(fn()=>$save('new contents'));check(writes(true)===3,'an uncleared temporary file is retried before creating another probe');
$failProbeCleanup=false;$save('new contents');$cleanStates=probeStates();$clean=reset($cleanStates);
check($remote[$pendingId]['trashed']===true&&!isset($clean['probe'])&&$clean['supported']&&$remote[$id]['_bytes']==='new contents','next explicit save clears the old probe, rechecks capability and updates the intended original');

resetDrive();$one=$save('valuable original');$id=$one['id'];$before=$remote[$id];$loseProbeResponse=true;
$review=conflict(fn()=>$save('new contents'));
check(!$review['canReplace']&&$remote[$id]===$before&&count($cleanups)===1&&!$pinned,'lost probe creation reply still cleans the pre-reserved ID without changing user data');
$unrelated=['file'=>$id,'owner'=>'wrong-owner'];check(!gd_generated_probe_cleanup($unrelated)&&$remote[$id]===$before,'cleanup cannot trash an unmarked working file');

foreach(['deferProbeCreate','dropProbeCreate'] as $fault){
    resetDrive();$one=$save('valuable original');$id=$one['id'];$before=$remote[$id];$GLOBALS[$fault]=true;
    $review=conflict(fn()=>$save('new contents'));
    $postIds=[];foreach($calls as $call)if($call[0]==='POST'&&str_contains($call[1],'/upload/')){[$sent]=parts($call[3]);if(isset($sent['appProperties']['hqUploadProbe']))$postIds[]=$sent['id'];}
    $probeState=probeStates();$proof=reset($probeState);
    check(!$review['canReplace']&&$remote[$id]===$before&&count($postIds)===2&&count(array_unique($postIds))===1,'uncertain 404 replays the same reserved ID instead of forgetting or duplicating the probe');
    check(!isset($proof['probe'])&&$remote[$postIds[0]]['trashed']===true,'idempotent cleanup handles both a delayed original create and a request that never reached Drive');
}
resetDrive();$one=$save('valuable original');$id=$one['id'];$before=$remote[$id];$deferProbeCreate=$blockProbeReplay=true;
conflict(fn()=>$save('new contents'));$pendingStates=probeStates();$pending=reset($pendingStates);$pendingId=$pending['probe']['file'];
check(isset($pending['probe'])&&!$pending['probe']['createConfirmed']&&!isset($remote[$pendingId])&&$deferredProbe,'an unresolved 404 retains the exact reserved cleanup reference');
conflict(fn()=>$save('new contents'));$sameStates=probeStates();$same=reset($sameStates);
check($same['probe']['file']===$pendingId&&$sequence===2&&$remote[$id]===$before,'failed cleanup replay does not allocate another ID or modify working content');
$blockProbeReplay=false;$save('new contents');
check($remote[$pendingId]['trashed']===true&&$remote[$id]['_bytes']==='new contents','later explicit save cleans the delayed create before running a new capability check');

resetDrive();$one=$save('valuable original');$id=$one['id'];$before=$remote[$id];$failPin=true;
$review=conflict(fn()=>$save('new contents'));
check(!$review['canReplace']&&$remote[$id]===$before&&writes()===1,'a Drive revision-retention limit or failure offers a copy without deleting earlier revisions');
$copy=$save('new contents',(object)['resolveConflict'=>(object)($review+['action'=>'copy'])]);
check($copy['id']!==$id&&$remote[$id]===$before,'copy remains usable after previous-revision retention fails');

function one(string $sql,array $args=[]):array{return ['revision'=>7,'data'=>json_encode($GLOBALS['docs'],JSON_FLAGS)];}
function dc_find(array $rows,string $id):?object{foreach($rows as $row)if(($row->id??'')===$id)return $row;return null;}
function dc_year(object $d):string{return (string)($d->projectBinding->year??substr($d->date??'',0,4));}
function gd_project_binding_key(string $p,string $y,array $f):string{return 'binding:'.$p.':'.$y;}
$docs=(object)['deals'=>[(object)['id'=>'parent','folderId'=>'new-project','date'=>'2027-01-02','executorId'=>'new-party']],
    'paymentOrders'=>[(object)['id'=>'old-payment','dealId'=>'parent','source'=>(object)['deal'=>(object)['folderId'=>'old-project','date'=>'2026-03-01','executorId'=>'old-party'],'executor'=>(object)['id'=>'old-party','kind'=>'ip']]]],
    'folders'=>[],'estimates'=>[(object)['id'=>'estimate','folderId'=>'old-project','year'=>2026]]];
$state['binding:old-project:2026']=['folder'=>'original-annual-folder'];
$request=(object)['revision'=>7,'documentId'=>'old-payment','deal'=>'parent','project'=>'old-project','year'=>'2026','kind'=>'payment'];
[$deal,$party,$binding]=gd_payment_context($request);
check($deal->id==='parent'&&$deal->executorId==='old-party'&&$party->id==='old-party','historical PP uses its frozen executor and original project');
$docs->parties=[(object)['id'=>'old-party','kind'=>'ip','name'=>'Changed current recipient'],(object)['id'=>'new-party','kind'=>'ip']];
$savedSource=clone $docs->paymentOrders[0]->source;
$docs->paymentOrders[0]->source->executor=null;
rejects(fn()=>gd_payment_context($request),400);
unset($docs->paymentOrders[0]->source->executor);
rejects(fn()=>gd_payment_context($request),400);
// Current-card fallback remains only for legacy records without a source.
unset($docs->paymentOrders[0]->source);
$legacyRequest=clone $request;$legacyRequest->project='new-project';$legacyRequest->year='2027';
$state['binding:new-project:2027']=['folder'=>'legacy-current-folder'];
[$legacyDeal,$legacyParty]=gd_payment_context($legacyRequest);
check($legacyParty->id==='new-party'&&$legacyDeal->folderId==='new-project','legacy record without a snapshot may use current parties');
$docs->paymentOrders[0]->source=$savedSource;
$wrong=clone $request;$wrong->deal='another';rejects(fn()=>gd_payment_context($wrong),409);
$wrong=clone $request;$wrong->revision=6;rejects(fn()=>gd_payment_context($wrong),409);
$wrong=clone $request;unset($wrong->documentId);rejects(fn()=>gd_payment_context($wrong),409);
$estimate=(object)['revision'=>7,'documentId'=>'estimate','project'=>'old-project','year'=>'2026','kind'=>'estimate'];
check(gd_generated_context($estimate)['documentId']==='estimate','estimate identity belongs to chosen project/year');
$estimate->year='2027';rejects(fn()=>gd_generated_context($estimate),409);
echo "Generated file identity, replacement, manual edits, revision races, copies, lost replies, legacy adoption, deleted/moved files, independent PP contexts and isolated conditional-upload capability probes passed.\n";
