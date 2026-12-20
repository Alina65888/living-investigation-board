<?php
declare(strict_types=1);
// Synthetic Drive / Docs provider. No credentials, real files or user data.
const JSON_FLAGS=JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES;
const DC_NATIVE='application/vnd.google-apps.document';
require_once __DIR__.'/../public/api/drive-upload.php';
require_once __DIR__.'/../public/api/drive-generated.php';
class Problem extends Exception {}
class Reply extends Exception {public function __construct(public array $body,public int $status){parent::__construct('reply');}}
function fail(int $code,string $message):never{throw new Problem($message,$code);}
function send_json(mixed $body,int $status=200):never{throw new Reply($body,$status);}
function ok(bool $value,string $message):void{if(!$value)throw new RuntimeException($message);}
function gd_token():string{return 'synthetic';}
function gd_get(string $key):array{return $GLOBALS['state'][$key]??[];}
function gd_put(string $key,array $value):void{$GLOBALS['state'][$key]=$value;}
function gd_encrypt(string $v):string{return base64_encode($v);}
function gd_decrypt(string $v):string{return base64_decode($v);}
function gd_id(string $v):string{if(!preg_match('/^[a-zA-Z0-9_-]{10,200}$/',$v))fail(400,'file ID');return $v;}
function gd_response(string $url,int $status,string $body):array{if($status<200||$status>=300)fail(502,'Google HTTP '.$status);return json_decode($body,true)?:[];}
function dc_document(string $id):array{
    $file=$GLOBALS['remote'][$id];
    ok($file['mimeType']===DC_NATIVE,'Sheets must not use the Docs API');
    return ['documentId'=>$id,'body'=>['content'=>[['paragraph'=>['elements'=>[['textRun'=>['content'=>$file['docContent']]]]]]]]];
}
function dc_stamp(array $doc):string{return hash('sha256',json_encode($doc,JSON_FLAGS));}
function gd_api(string $path,array $query=[]):array{
    if($path!=='files')return ['files'=>[]];
    $q=$query['q']??'';$result=[];
    foreach($GLOBALS['remote'] as $file){
        if(!empty($file['trashed']))continue;
        if(!str_contains($q,"'".$file['parents'][0]."' in parents"))continue;
        if(preg_match("/name='([^']+)'/u",$q,$m)&&$file['name']!==$m[1])continue;
        $result[]=['id'=>$file['id']];
    }
    return ['files'=>$result];
}
function extractMultipart(string $body):array{
    if(!preg_match('~\r\n\r\n(\{.*?\})\r\n--([^\r]+)\r\nContent-Type: ([^\r]+)\r\n\r\n(.*)\r\n--\2--\r\n$~s',$body,$matches))throw new RuntimeException('Invalid multipart');
    return [json_decode($matches[1],true),$matches[4]];
}
function gd_request(string $url,string $method,?string $body,array $headers):array {
    if($method==='GET'&&preg_match('~/files/([^/?]+)~',$url,$m)&&!str_contains($url,'/upload/')){
        $f=$GLOBALS['remote'][$m[1]]??null;
        return $f?[200,['etag'=>'"etag-'.$f['version'].'"'],json_encode($f,JSON_FLAGS)]:[404,[],'{}'];
    }
    if($method==='POST'&&str_contains($url,'uploadType=resumable')){
        $GLOBALS['resumable']=json_decode($body,true);
        return [200,['location'=>'https://www.googleapis.com/upload/drive/v3/files?upload_id=synthetic-session'],'{}'];
    }
    if($method==='PUT'&&str_contains($url,'upload_id=synthetic-session')){
        $id='native-act-file-'.(++$GLOBALS['sequence']);
        $meta=$GLOBALS['resumable'];
        $GLOBALS['remote'][$id]=[
            'id'=>$id,'name'=>$meta['name'],'parents'=>$meta['parents'],
            'appProperties'=>$meta['appProperties'],'mimeType'=>$meta['mimeType'],
            'capabilities'=>['canEdit'=>true],'version'=>'1','docContent'=>$body
        ];
        ++$GLOBALS['nativeWrites'];
        return [200,[],json_encode(['id'=>$id],JSON_FLAGS)];
    }
    if($method==='PATCH'&&str_contains($url,'uploadType=multipart')&&preg_match('~/files/([^/?]+)~',$url,$m)){
        $id=$m[1];$previous=$GLOBALS['remote'][$id];
        ok(in_array('If-Match: "etag-'.$previous['version'].'"',$headers,true),'conditional native update');
        [$meta,$bytes]=extractMultipart($body);
        $GLOBALS['remote'][$id]=array_merge($previous,$meta,['docContent'=>$bytes,'version'=>(string)((int)$previous['version']+1)]);
        ++$GLOBALS['nativeWrites'];
        return [200,[],json_encode(['id'=>$id],JSON_FLAGS)];
    }
    throw new RuntimeException("Unexpected provider operation: $method $url");
}
$state=['connection'=>['account'=>'synthetic@example.test']];$remote=[];$sequence=0;$nativeWrites=0;
$context=['kind'=>'act','documentId'=>'deal-1','deal'=>'deal-1','party'=>'party-1','project'=>'mant-1','year'=>'2026'];
$target='linked-folder-2026';$name='2026.11.20 Акт № 3.docx';
$mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
$identity=hash('sha256',json_encode([$context,$target],JSON_FLAGS));$key='generated:'.$identity;
$oldId='existing-word-act-01';$remote[$oldId]=[
    'id'=>$oldId,'name'=>$name,'parents'=>[$target],'mimeType'=>$mime,
    'appProperties'=>['hqDocument'=>$identity],'version'=>'1',
    'md5Checksum'=>md5('old'),'capabilities'=>['canEdit'=>true],'docContent'=>'old'
];
$state[$key]=$context+['file'=>$oldId,'version'=>'1','checksum'=>md5('old'),'account'=>'synthetic@example.test'];
$save=fn(string $bytes,object $req=new stdClass())=>gd_upload_native($context,$target,$name,$bytes,$mime,$req);
$first=$save('initial act');
$id=$first['id'];
ok($id!==$oldId&&$remote[$oldId]['docContent']==='old','previous Word act kept');
ok($remote[$id]['mimeType']===DC_NATIVE&&$remote[$id]['name']==='2026.11.20 Акт № 3','act is editable native Google Doc');
ok(in_array($oldId,$state[$key]['previousFiles'],true),'Word file remembered');
$again=$save('initial act');
ok($again['id']===$id&&$again['unchanged']&&$nativeWrites===1,'same act does not create duplicates');
$updated=$save('new act terms');
ok($updated['id']===$id&&$updated['updated']&&$remote[$id]['docContent']==='new act terms'&&$nativeWrites===2,'next site edit updates same native act');
$remote[$id]['docContent']='manual Google Docs edit';$remote[$id]['version']='3';
try{$save('newer site version');throw new Exception('Expected manual edit protection');}
catch(Reply $error){ok($error->status===409&&$error->body['conflict']['canReplace']===false,'manual edits require copy');$review=$error->body['conflict'];}
$copy=$save('newer site version',(object)['resolveConflict'=>(object)($review+['action'=>'copy'])]);
ok($copy['id']!==$id&&$remote[$id]['docContent']==='manual Google Docs edit','conflict leaves manually edited Google Docs untouched');
ok($remote[$copy['id']]['mimeType']===DC_NATIVE,'separate copy is also a native Google Doc');
echo "PASS native act: Word coexistence, native import, idempotency, same-link update, protected manual edits and copy.\n";

$context['kind']='payment';$context['documentId']='payment-1';
$name='ПП № 001/26.xls';$mime='application/vnd.ms-excel';
$key='generated:'.hash('sha256',json_encode([$context,$target],JSON_FLAGS));
$old='existing-payment-01';
$remote[$old]=['id'=>$old,'name'=>$name,'parents'=>[$target],'mimeType'=>$mime,'version'=>'1','docContent'=>'old XLS'];
$state[$key]=$context+['file'=>$old,'version'=>'1','account'=>'synthetic@example.test'];
$pay=fn(string $bytes,object $req=new stdClass())=>gd_upload_native($context,$target,$name,$bytes,$mime,$req);
$first=$pay('payment data');$id=$first['id'];
ok($remote[$old]['docContent']==='old XLS'&&in_array($old,$state[$key]['previousFiles'],true),'legacy XLS preserved');
ok($remote[$id]['mimeType']==='application/vnd.google-apps.spreadsheet'&&$remote[$id]['name']==='ПП № 001/26','native Sheets import');
ok($first['webViewLink']==="https://docs.google.com/spreadsheets/d/$id/edit",'Sheets link');
$writes=$nativeWrites;
ok($pay('payment data')['unchanged']&&$writes===$nativeWrites,'same payment skipped');
$second=$pay('changed payment');
ok($second['id']===$id&&$second['updated']&&$remote[$id]['docContent']==='changed payment','update same sheet');
$remote[$id]['version']='3';$remote[$id]['docContent']='manual';
try{$pay('third');throw new Exception('expected conflict');}
catch(Reply $error){$review=$error->body['conflict'];ok($error->status===409&&!$review['canReplace'],'protect manual edits');}
$copy=$pay('third',(object)['resolveConflict'=>(object)($review+['action'=>'copy'])]);
ok($remote[$id]['docContent']==='manual'&&$copy['id']!==$id&&$remote[$copy['id']]['mimeType']===GD_PAYMENT_SHEET,'copy as Sheets');
echo "PASS native payment orders\n";
