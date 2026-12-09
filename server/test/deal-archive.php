<?php
declare(strict_types=1);
// Standalone fake Drive and state store; never contacts Google.
require_once __DIR__.'/../public/api/deal-archive.php';
const JSON_FLAGS=JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES;
class HttpError extends Exception {public function __construct(public int $status,string $message){parent::__construct($message);}}
function fail(int $s,string $m):never{throw new HttpError($s,$m);}
function ok(bool $v,string $m):void{if(!$v)throw new Exception($m);}
function gd_get(string $k):array{return $GLOBALS['db'][$k]??[];}
function gd_put(string $k,array $v):void{$GLOBALS['db'][$k]=$v;}
function gd_token():string{return 'test-token';}
function bs_source(array $l):array{
    if(isset($GLOBALS['remoteContracts'][$l['file']]))return ['version'=>(string)$GLOBALS['remoteContracts'][$l['file']]['version']];
    return ['version'=>(string)$GLOBALS['version']];
}
function gd_http(string $url,string $method,?string $body,array $headers):array{
    if(str_contains($url,'docs.googleapis.com')){
        $file=basename((string)parse_url($url,PHP_URL_PATH));
        if(isset($GLOBALS['remoteContracts'][$file]))return $GLOBALS['remoteContracts'][$file]['doc'];
        return $GLOBALS['doc'];
    }
    $meta=json_decode($body,true);$id='folder-'.count($GLOBALS['folders']);
    $GLOBALS['folders'][$id]=$meta+['id'=>$id,'capabilities'=>['canAddChildren'=>true]];
    return ['id'=>$id];
}
function gd_live_meta(string $id):?array{
    $f=$GLOBALS['folders'][$id]??null;
    return !$f||!empty($f['trashed'])?null:$f+['mimeType'=>'application/vnd.google-apps.folder'];
}
function gd_folder(string $id):array{return $GLOBALS['folders'][$id];}
function gd_api(string $path,array $args):array{
    $found=[];foreach($GLOBALS['folders'] as $f)if(empty($f['trashed'])&&str_contains($args['q'],"'".$f['parents'][0]."' in parents")&&str_contains($args['q'],"name='".$f['name']."'"))$found[]=$f;
    return ['files'=>$found];
}
function bs_docs_api(string $file,array $batch):array{
    if(isset($GLOBALS['remoteContracts'][$file])){
        $remote=&$GLOBALS['remoteContracts'][$file];
        ok($batch['writeControl']['requiredRevisionId']===$remote['doc']['revisionId'],'each contract uses its own atomic revision');
        $GLOBALS['isolationWrites'][]=$file;
        ok($file==='isolation-success','conflicting original must not be written');
        ok(($batch['requests'][1]['insertText']['text']??'')==='2','healthy contract receives its own generated edit');
        $remote['doc']['revisionId']='saved-v2';$remote['version']++;
        $remote['doc']['tabs'][0]['documentTab']['body']['content']=[para('Сумма 200 рублей',1)];
        return ['writeControl'=>['requiredRevisionId'=>'saved-v2']];
    }
    ok($file==='same-original','file identity');
    ok($batch['writeControl']['requiredRevisionId']===$GLOBALS['doc']['revisionId'],'atomic revision control');
    $GLOBALS['batches'][]=$batch;
    if(!empty($GLOBALS['race']))fail(409,'Конфликт');
    $GLOBALS['doc']['revisionId']='next';$GLOBALS['version']++;
    return ['writeControl'=>['requiredRevisionId'=>'next']];
}
function all(string $sql):array{
    $out=[];foreach($GLOBALS['db']??[] as $k=>$link)if(str_starts_with($k,'contract:'))$out[]=['k'=>$k,'data'=>json_encode($link)];return $out;
}
function para(string $text,int $start):array{return ['startIndex'=>$start,'paragraph'=>['elements'=>[['textRun'=>['content'=>$text."\n"]]]]];}
function doc(array $blocks):array{return ['revisionId'=>'v1','tabs'=>[['tabProperties'=>['tabId'=>'tab1'],'documentTab'=>['body'=>['content'=>$blocks]]]]];}
$doc=doc([para('Оплата 📝 100 рублей',1)]);$version=1;$key=dc_key('d');
$link=['deal'=>'d','file'=>'same-original','state'=>'ready','version'=>'1','stamp'=>dc_stamp($doc),'source'=>['Оплата 📝 100 рублей'],'project'=>'p','year'=>'2026','party'=>'e'];
gd_put($key,$link);
$d=(object)['id'=>'d','folderId'=>'p','date'=>'2026-01-01','executorId'=>'e'];
$data=(object)['deals'=>[$d]];
$update=(object)['d'=>(object)['paragraphs'=>['Оплата 📝 200 рублей'],'rows'=>[]]];
ok(dc_stage($data,$data,$update)===[$key],'queued on save');
dc_sync($key);
ok(gd_get($key)['state']==='ready'&&count($batches)===1,'updated same file');
ok($batches[0]['requests'][1]['insertText']['text']==='2','edits changed digits only');
ok($batches[0]['requests'][0]['deleteContentRange']['range']['startIndex']===11,'UTF-16 after emoji');
dc_sync($key);ok(count($batches)===1,'no duplicate work on retry');
gd_put($key,array_merge($link,['pending'=>$update->d->paragraphs,'state'=>'pending']));dc_sync($key);
ok(gd_get($key)['state']==='blocked'&&count($batches)===1,'manual edit stops writes');
$doc['revisionId']='v1';$version=1;$race=true;
gd_put($key,array_merge($link,['pending'=>$update->d->paragraphs,'state'=>'pending']));dc_sync($key);
ok(gd_get($key)['state']==='blocked','concurrent change pauses');
$shape=[[[0],[1],[2],[3],[4],[5]]];$old=['1.1','Материалы','шт','2','100','200'];
$new=array_merge($old,['1.2','Бумага','лист','1','20','20']);
$cells=[];$at=4;
foreach($old as $v){$cells[]=['content'=>[para($v,$at)]];$at+=dc_units($v)+2;}
$table=doc([['startIndex'=>2,'table'=>['tableRows'=>[['startIndex'=>3,'endIndex'=>$at,'tableCells'=>$cells]]]]]);
$ops=dc_operations($old,$new,$table,$shape,array_merge($shape,[[[6],[7],[8],[9],[10],[11]]]));
ok(isset($ops[0]['insertTableRow'])&&count($ops)===7,'inserts and fills specification row atomically');
echo "Contract autosave, stable ID, manual edits, concurrent revisions and table growth passed.\n";

$folders=['annual'=>['id'=>'annual','name'=>'2026','parents'=>['project'],'capabilities'=>['canAddChildren'=>true]]];
ok(dc_child('project','2026')==='annual','reuse existing year');
$npd=(object)['id'=>'person','kind'=>'npd'];
$business=(object)['id'=>'org','kind'=>'org'];
$deal=(object)['id'=>'d1'];
$dest=dc_destination($deal,$npd,'annual',['СЗН','№ 4/СП Тест А. Б.']);
ok($folders[$folders[$dest]['parents'][0]]['name']==='СЗН','self-employed nesting');
ok(dc_destination($deal,$npd,'annual',['СЗН','№ 5/СП Тест А. Б.'])===$dest,'stable folder across number correction');
$deal=(object)['id'=>'d2','archiveFolderName'=>'Поставщик (услуги)'];
$dest=dc_destination($deal,$business,'annual',['Поставщик (услуги)']);
ok($folders[$dest]['parents']===['annual'],'business direct in year');
ok(dc_child('annual','Поставщик (услуги)')===$dest,'existing custom folder reused');
$folders[$dest]['trashed']=true;
$replacement=dc_destination($deal,$business,'annual',['Поставщик (услуги)']);
ok($replacement!==$dest,'trashed folder is replaced');
ok(dc_destination($deal,$business,'annual',['Поставщик (услуги)'])===$replacement,'replacement reused');
echo "Annual folder, organizations and numbered self-employed folders passed.\n";
function bs_key(string $id):string{return 'budget:'.hash('sha256',$id);}
function q(string $sql,array $args):void{
    ok($sql==='DELETE FROM google_drive_state WHERE k=?','delete only local sync metadata');
    unset($GLOBALS['db'][$args[0]]);
}
$remove=(object)['id'=>'one','folderId'=>'p','date'=>'2026-11-01'];$keep=(object)['id'=>'two'];
$before=(object)['deals'=>[$remove,$keep],'estimates'=>[$remove,$keep]];
foreach(['contract:','contract-create:','budget:'] as $prefix)foreach(['one','two'] as $id)gd_put($prefix.hash('sha256',$id),['active'=>true]);
dc_forget_deleted($before,(object)['deals'=>[$keep],'estimates'=>[$keep]]);
foreach(['contract:','contract-create:','budget:'] as $prefix){
    ok(!gd_get($prefix.hash('sha256','one'))&&gd_get($prefix.hash('sha256','two')),'only selected records detached');
}
echo "Passed removal of contract and budget bindings without changing Drive files.\n";

// Two real links in one batch: a changed Drive original must block only itself.
// Exercise the actual shutdown queue, not merely two hand-written dc_sync calls.
$db=[];$race=false;$isolationWrites=[];
$original=doc([para('Сумма 100 рублей',1)]);
$manual=doc([para('Ручная правка на Диске',1)]);$manual['revisionId']='manual-v2';
$remoteContracts=[
    'isolation-conflict'=>['version'=>2,'doc'=>$manual],
    'isolation-success'=>['version'=>1,'doc'=>$original]
];
$conflictId='conflicting-contract';$successId='healthy-contract';$conflictKey=dc_key($conflictId);$successKey=dc_key($successId);
$isolationData=(object)['deals'=>[
    (object)['id'=>$conflictId,'folderId'=>'p','date'=>'2026-12-01','executorId'=>'e'],
    (object)['id'=>$successId,'folderId'=>'p','date'=>'2026-12-01','executorId'=>'e']
]];
$isolationUpdates=(object)[
    $conflictId=>(object)['paragraphs'=>['Сумма 200 рублей'],'rows'=>[]],
    $successId=>(object)['paragraphs'=>['Сумма 200 рублей'],'rows'=>[]]
];
$isolationLink=fn(string $id,string $file)=>[
    'deal'=>$id,'file'=>$file,'state'=>'ready','version'=>'1','stamp'=>dc_stamp($original),
    'source'=>['Сумма 100 рублей'],'project'=>'p','year'=>'2026','party'=>'e'
];
gd_put($conflictKey,$isolationLink($conflictId,'isolation-conflict')+['message'=>'']);
gd_put($successKey,$isolationLink($successId,'isolation-success'));
$blocked=gd_get($conflictKey);$blocked['state']='blocked';$blocked['message']='Сверьте этот оригинал.';gd_put($conflictKey,$blocked);
$onlyHealthy=dc_stage($isolationData,$isolationData,$isolationUpdates);
ok($onlyHealthy===[$successKey],'an already blocked contract does not prevent staging the other contract');
ok(gd_get($conflictKey)['message']==='Сверьте этот оригинал.','staging preserves the specific conflict');
// Start with two pending jobs, so the first conflict is discovered in the queue.
gd_put($conflictKey,$isolationLink($conflictId,'isolation-conflict'));
gd_put($successKey,$isolationLink($successId,'isolation-success'));
$jobs=dc_stage($isolationData,$isolationData,$isolationUpdates);
ok($jobs===[$conflictKey,$successKey],'both edits queued before checking the remote originals');
$siteData=json_encode($isolationData,JSON_FLAGS);
dc_after_save($jobs,null);
ok($isolationWrites===[],'scheduling the shutdown queue does not synchronously write to Google');
register_shutdown_function(static function()use($conflictKey,$successKey,$manual,$siteData,$isolationData){
    ok(gd_get($conflictKey)['state']==='blocked','only changed original is blocked');
    ok(gd_get($successKey)['state']==='ready','the following healthy contract completes in the same shutdown batch');
    ok($GLOBALS['isolationWrites']===['isolation-success'],'no write to the conflicted original');
    ok($GLOBALS['remoteContracts']['isolation-conflict']['doc']===$manual,'remote manual edit is preserved');
    ok(gd_get($successKey)['source']===['Сумма 200 рублей'],'healthy link records its acknowledged source');
    ok(json_encode($isolationData,JSON_FLAGS)===$siteData,'Drive conflict does not change the saved site snapshot');
    echo "PASS isolated contract sync: one conflict, one successful update, preserved remote edit and site snapshot, independent blocked state.\n";
});
