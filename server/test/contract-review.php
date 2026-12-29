<?php
declare(strict_types=1);
// Offline doubles: there is deliberately no Drive write endpoint in this test.
require __DIR__.'/../public/api/deal-archive.php';
require __DIR__.'/../public/api/drive-generated.php';
const JSON_FLAGS=JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES;
class HttpError extends Exception {public function __construct(public int $status,string $text){parent::__construct($text);}}
function fail(int $s,string $m): never {throw new HttpError($s,$m);}
function check(bool $v,string $m): void {if(!$v)throw new RuntimeException($m);}
function now():string{return '2026-01-02T00:00:00Z';}
function gd_token():string{return 'fake';}
function gd_get(string $k):array{return $GLOBALS['state'][$k]??[];}
function gd_put(string $k,array $v):void{$GLOBALS['state'][$k]=$v;}
function all(string $query):array{
    $out=[];foreach($GLOBALS['state'] as $key=>$link)if(str_starts_with($key,'contract:'))$out[]=['data'=>json_encode($link)];
    return $out;
}
function one(string $query):array{return ['data'=>json_encode($GLOBALS['docs']),'revision'=>14];}
function gd_project_binding_key(string $folder,string $year,array $folders):string{return $folder.':'.$year;}
function bs_source(array $link):array{return ['id'=>$link['file'],'version'=>$GLOBALS['version']];}
function gd_http(string $url,string $method,?string $payload,array $headers):array{
    check($method==='GET'&&$payload===null&&str_contains($url,'/documents/file-one?'),'review never writes to Drive');
    return $GLOBALS['remote'];
}
function gd_api(string $path,array $args):array{
    check($path==='files/file-one','only the selected Drive file is read');
    return ['version'=>$GLOBALS['secondRead']??$GLOBALS['version']];
}
function reject(object $body):void{
    $before=$GLOBALS['state'];
    try{dc_review($body,$GLOBALS['me'],true);throw new Exception('unexpected confirmation');}
    catch(HttpError $e){check(in_array($e->status,[409,422],true),'expected guarded failure');}
    check($before===$GLOBALS['state'],'failure must not change links');
}
$me=['email'=>'reviewer@example.test'];
$docs=['deals'=>[['id'=>'d','folderId'=>'p','date'=>'2026-01-02','executorId'=>'party']],'parties'=>[['id'=>'party']]];
$key=dc_key('d');$version='4';
$remote=['documentId'=>'file-one','revisionId'=>'one','tabs'=>[['documentTab'=>['body'=>['content'=>[
    ['paragraph'=>['elements'=>[['textRun'=>['content'=>"Оплата 200 рублей\n"]]]]]
]]]]]];
$blocked=['deal'=>'d','project'=>'p','year'=>'2026','party'=>'party','folder'=>'folder','file'=>'file-one',
    'state'=>'blocked','source'=>['Старый текст'],'stamp'=>'old','version'=>'3','pending'=>['Новая редакция'],'pendingRows'=>[[]]];
$state=['p:2026'=>['folder'=>'folder'],$key=>$blocked,dc_key('other')=>['deal'=>'other','state'=>'blocked','file'=>'file-two']];
$body=(object)['deal'=>'d','file'=>'file-one','project'=>'p','year'=>'2026','revision'=>14,'paragraphs'=>['Оплата 200 рублей'],'rows'=>[]];
$before=$state;
$preview=dc_review($body,$me,false);
check($preview['sameText']&&$before===$state,'preview is read-only');
$body->snapshot=$preview['snapshot'];
$version='5';reject($body);$version='4';
$secondRead='6';reject($body);unset($secondRead);
foreach(['revision'=>15,'file'=>'file-two','project'=>'other','year'=>'2025','paragraphs'=>['Другая сумма'],'rows'=>[[[2]]]] as $field=>$value){
    $copy=clone $body;$copy->{$field}=$value;reject($copy);
}
$state[$key]['trashPaused']=true;reject($body);$state[$key]=$blocked;
$state[$key]['party']='changed';reject($body);$state[$key]=$blocked;
$remote=array_reverse($remote,true);$remote['revisionId']='regenerated';
$result=dc_review($body,$me,true);
check($state[$key]['state']==='ready'&&!isset($state[$key]['pending'])&&!isset($state[$key]['pendingRows']),'confirmed baseline without stale queue');
check($state[$key]['version']==='4'&&$state[$key]['source']===$body->paragraphs&&dc_stamp_matches($state[$key]['stamp'],$remote),'exact selected contract acknowledged');
check($state[dc_key('other')]===$before[dc_key('other')]&&count($result['contractLinks'])===2,'other link stays blocked');
check(dc_stamp_matches(dc_stamp($remote,true),$remote),'old stamps remain readable');
$act=$remote;unset($act['revisionId']);
check(gd_native_stamp(['kind'=>'act'],['id'=>'file-one'])===hash('sha256',json_encode($act,JSON_FLAGS)),'contract format change must not invalidate existing acts');
reject($body);
$state[$key]=$blocked;
$body->paragraphs=['Оплата 300 рублей'];
$preview=dc_review($body,$me,false);
check(!$preview['sameText']&&$preview['driveText']==='Оплата 200 рублей','surface different terms');
$body->snapshot=$preview['snapshot'];reject($body);
$body->keepDifferences=true;
dc_review($body,$me,true);
check($state[$key]['reviewedWithDifferences']&&$state[$key]['reviewedBy']===$me['email'],'record explicit manual review');
echo "PASS contract review: single document, no write, stale versions, manual edits, identity, duplicate clicks\n";
