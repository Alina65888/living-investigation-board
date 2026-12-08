<?php
declare(strict_types=1);
require_once __DIR__.'/../public/api/drive-upload.php';
const JSON_FLAGS=JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES;
class Problem extends Exception {}
function fail(int $code,string $message): never {throw new Problem($message,$code);}
function check($ok,string $message): void {if(!$ok)throw new Exception($message);}
function gd_token(): string{return 'test';}
function gd_get($k): array{return $GLOBALS['state'][$k]??[];}
function gd_put($k,$v):void{$GLOBALS['state'][$k]=$v;}
function gd_encrypt($v):string{return base64_encode($v);}
function gd_decrypt($v):string{return base64_decode($v);}
function gd_api($path,$params):array{return ['files'=>$GLOBALS['matches']??[]];}
function gd_response($url,$status,$body):array{if($status<200||$status>=300)fail(502,'remote failure');return [];}
function gd_request($url,$method,$body,$headers):array{
    $GLOBALS['calls'][]=[$method,$body,$headers];
    $step=array_shift($GLOBALS['steps']);
    if(is_int($step))fail($step,'connection interrupted');
    return $step;
}
$name='Договор 4/СП.docx';$mime='application/word';$bytes="PK\x03\x04\r\n\x00binary";
foreach(['docx','xlsx','xls'] as $ext)check(str_starts_with(gd_upload_type('2026.09.20 Документ № 01-26/МТ ИП Иванов (МТ).'.$ext),'application/'),'Drive accepts a literal slash in every document type');
foreach(["bad\x00.docx","bad\n.docx",'bad\\name.docx','file.exe',str_repeat('a',601).'.docx'] as $bad){
    try{gd_upload_type($bad);throw new Exception('expected invalid upload filename');}catch(Problem $e){check($e->getCode()===400,'filename validation');}
}
$meta=['name'=>'Договор 4/СП','parents'=>['annual'],'mimeType'=>'application/vnd.google-apps.document'];
$session='https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=test';
$file=['id'=>'confirmed-file-001'];
$init=[200,['location'=>$session],''];$done=[200,[],json_encode($file)];
$body=gd_multipart('xyz',$meta,$mime,$bytes);
check(str_starts_with($body,"--xyz\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"),'MIME headers require real CRLF');
check(str_ends_with($body,"\r\n\r\n".$bytes."\r\n--xyz--\r\n"),'MIME boundaries preserve original file bytes');
$upload=fn($bytes)=>gd_upload_contract('lock',gd_get('lock'),$meta,$bytes,$mime,['draft'],[],$name);
$state=['lock'=>['time'=>1,'parent'=>'annual']];$calls=[];$steps=[$init,502];
try{$upload($bytes);throw new Exception('expected interruption');}catch(Problem $e){check($e->getCode()===502,'network');}
check(count($calls)===2&&isset(gd_get('lock')['session']),'legacy lock is upgraded before upload');
$steps=[[308,['range'=>'bytes=0-3'],''],$done];
check($upload('new draft')===$file,'resume same session');
check($calls[3][1]===substr($bytes,4),'sends remaining original bytes');
check(gd_get('lock')['file']===$file['id']&&!isset(gd_get('lock')['bytes']),'file id saved before linking');
$state=[];$calls=[];$steps=[$init,502,$done];
try{$upload($bytes);}catch(Problem $e){}
check($upload($bytes)===$file&&count($calls)===3&&$calls[2][1]==='','lost final reply reuses completed file');
$state=[];$calls=[];$steps=[$init,502,[404,[],''],$init,$done];
try{$upload($bytes);}catch(Problem $e){}
check($upload($bytes)===$file&&count($calls)===5,'expired session restarts after checking for original');
$state=['lock'=>['time'=>1,'parent'=>'annual']];$calls=[];$matches=[$file];
try{$upload($bytes);throw new Exception('expected collision');}catch(Problem $e){check($e->getCode()===409&&!$calls,'existing named file is preserved');}
echo "Passed multipart framing, old reservations, partial transfers, lost replies, expired sessions and duplicate protection.\n";
