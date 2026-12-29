<?php
declare(strict_types=1);

// Noncontract files have one stable identity per document and destination. Native
// contracts continue to use their existing paragraph-aware synchronization.
function gd_payment_context(object $b): array {
    if(empty($b->documentId))fail(409,'Открыта прежняя версия сайта. Обновите страницу, чтобы сохранить выбранное платежное поручение.');
    $row=one('SELECT data,revision FROM docs WHERE id=1');
    if(($b->revision??null)!==(int)$row['revision'])fail(409,'Карточка изменилась. Обновите страницу перед сохранением.');
    $docs=json_decode($row['data']);
    $payment=dc_find($docs->paymentOrders??[],(string)($b->documentId??''));
    $current=dc_find($docs->deals??[],(string)($b->deal??''));
    if(!$payment||!$current||($payment->dealId??'')!==$current->id)fail(409,'Это платежное поручение больше не относится к выбранному договору.');
    $deal=clone ($payment->source->deal??$current);$deal->id=$current->id;
    // Folder routing is live metadata, never a change to the saved payment.
    if(($deal->executorId??'')===($current->executorId??'')&&($deal->folderId??'')===($current->folderId??'')&&dc_year($deal)===dc_year($current)){
        $deal->archiveFolderName=$current->archiveFolderName??'';
    }
    // A snapshot with no recipient is intentionally incomplete. Only a legacy
    // record with no source snapshot may read the current counterparty card.
    $source=$payment->source??null;
    $party=$source!==null?(is_object($source)?($source->executor??null):null):dc_find($docs->parties??[],(string)($deal->executorId??''));
    if(!is_object($party)||empty($party->id))fail(400,'В платежном поручении не сохранен получатель.');
    if(($deal->folderId??'')!==($b->project??'')||dc_year($deal)!==($b->year??''))fail(409,'Проверьте проект и год сохраненного платежного поручения.');
    $binding=gd_get(gd_project_binding_key((string)$deal->folderId,(string)$b->year,$docs->folders??[]));
    if(!$binding)fail(409,'Привяжите папку года в карточке проекта.');
    return [$deal,$party,$binding];
}

function gd_generated_context(object $b,?object $deal=null,?object $party=null): array {
    $kind=(string)($b->kind??'');$id=(string)($b->documentId??($deal->id??''));
    if(!in_array($kind,['invoice','act','upd','payment','estimate','register'],true)||$id===''||strlen($id)>200)fail(400,'Не удалось определить документ для сохранения. Обновите страницу.');
    if($deal){
        if(!in_array($kind,['invoice','act','upd','payment'],true)||($kind!=='payment'&&$id!==$deal->id))fail(400,'Проверьте вид документа и договор.');
    }else{
        if(!in_array($kind,['estimate','register'],true))fail(400,'Для этого документа нужен договор.');
        $row=one('SELECT data,revision FROM docs WHERE id=1');
        if(($b->revision??null)!==(int)$row['revision'])fail(409,'Карточка изменилась. Обновите страницу перед сохранением.');
        $docs=json_decode($row['data']);$estimate=dc_find($docs->estimates??[],$id);
        if(!$estimate||($estimate->folderId??'')!==($b->project??'')||(string)($estimate->year??'')!==($b->year??''))fail(409,'Проверьте проект и год этой сметы.');
    }
    return ['kind'=>$kind,'documentId'=>$id,'deal'=>$deal->id??'','party'=>$party->id??'',
        'project'=>(string)$b->project,'year'=>(string)$b->year];
}

function gd_generated_links(): array {
    $out=[];
    foreach(all("SELECT data FROM google_drive_state WHERE k LIKE 'generated:%'") as $row){
        $state=json_decode($row['data'],true);
        if(!empty($state['file']))$out[]=array_intersect_key($state,array_flip(['kind','documentId','deal','party','project','year','file','name','savedAt']));
    }
    return $out;
}

function gd_generated_meta(string $id,bool $includeTrashed=false): ?array {
    $id=gd_id($id);
    $url='https://www.googleapis.com/drive/v3/files/'.$id.'?'.http_build_query(['fields'=>'id,name,version,mimeType,parents,trashed,capabilities(canEdit),md5Checksum,headRevisionId,appProperties,webViewLink','supportsAllDrives'=>'true']);
    [$status,$headers,$body]=gd_request($url,'GET',null,['Authorization: Bearer '.gd_token()]);
    if($status===404)return null;
    $file=gd_response($url,$status,$body);
    if(!empty($file['trashed'])&&!$includeTrashed)return null;
    if(!empty($headers['etag']))$file['_etag']=$headers['etag'];
    return $file;
}

function gd_generated_stamp(array $file): string {
    return hash('sha256',json_encode([$file['id']??'',$file['version']??'',$file['md5Checksum']??'',$file['name']??'',$file['parents']??[]],JSON_FLAGS));
}

function gd_generated_conflict(array $file,string $message,bool $allowReplace=true): never {
    send_json(['error'=>$message,'code'=>'drive_file_changed','conflict'=>[
        'file'=>$file['id'],'version'=>gd_generated_stamp($file),'name'=>$file['name']??'',
        'url'=>'https://drive.google.com/file/d/'.$file['id'].'/view',
        'canReplace'=>$allowReplace&&!empty($file['capabilities']['canEdit'])&&!str_starts_with($file['mimeType']??'','application/vnd.google-apps.')
    ]],409);
}

function gd_generated_check(array $file,string $target): void {
    if(!in_array($target,$file['parents']??[],true))fail(409,'Файл перемещен в другую папку. Проверьте его на Google Диске и верните в папку комплекта перед сохранением.');
}

function gd_generated_remember(string $key,array $state,array $file,string $sourceName,string $digest): array {
    if(empty($file['id'])||empty($file['version'])||empty($file['md5Checksum']))fail(502,'Google еще обрабатывает документ. Повторите сохранение для проверки результата.');
    unset($state['pending']);
    $state=array_merge($state,['file'=>$file['id'],'name'=>$file['name'],'sourceName'=>$sourceName,
        'version'=>(string)$file['version'],'checksum'=>$file['md5Checksum'],'digest'=>$digest,'savedAt'=>gmdate('c')]);
    gd_put($key,$state);
    return $state;
}

function gd_generated_result(array $state,bool $updated=false,bool $unchanged=false): array {
    return array_intersect_key($state,array_flip(['kind','documentId','deal','party','project','year','file','name','savedAt']))+
        ['id'=>$state['file'],'webViewLink'=>'https://drive.google.com/file/d/'.$state['file'].'/view','updated'=>$updated,'unchanged'=>$unchanged];
}

function gd_generated_name(string $name,array $state): string {
    if(empty($state['copySuffix']))return $name;
    $dot=strrpos($name,'.');
    return substr($name,0,$dot).$state['copySuffix'].substr($name,$dot);
}

// Keep the probe and real replacement on exactly the same transport path.
// An ETag header alone does not establish that a multipart route enforces it.
function gd_generated_patch(string $id,array $meta,string $type,string $raw,string $etag): array {
    $boundary='hq'.bin2hex(random_bytes(16));
    $url='https://www.googleapis.com/upload/drive/v3/files/'.gd_id($id).'?uploadType=multipart&supportsAllDrives=true&fields=id,name,version,md5Checksum,webViewLink';
    return gd_request($url,'PATCH',gd_multipart($boundary,$meta,$type,$raw),[
        'Authorization: Bearer '.gd_token(),'Content-Type: multipart/related; boundary='.$boundary,'If-Match: '.$etag
    ]);
}

function gd_generated_probe_bytes(string $id,string $expected): bool {
    [$status,,$bytes]=gd_request('https://www.googleapis.com/drive/v3/files/'.gd_id($id).'?alt=media&supportsAllDrives=true','GET',null,['Authorization: Bearer '.gd_token()]);
    return $status===200&&hash_equals($expected,$bytes);
}

function gd_generated_probe_payload(array $probe): array {
    return [['id'=>$probe['file'],'name'=>'Временная проверка обновления сайта '.$probe['owner'].'.tmp',
        'parents'=>[gd_id($probe['target'])],'mimeType'=>$probe['type'],'appProperties'=>['hqUploadProbe'=>$probe['owner']]],
        'HQ conditional upload probe '.$probe['owner'].' stage 1'];
}

function gd_generated_probe_create(array $probe): array {
    [$meta,$raw]=gd_generated_probe_payload($probe);$boundary='hq'.bin2hex(random_bytes(16));
    return gd_request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,version,md5Checksum,webViewLink','POST',gd_multipart($boundary,$meta,$probe['type'],$raw),['Authorization: Bearer '.gd_token(),'Content-Type: multipart/related; boundary='.$boundary]);
}

// The reserved ID and private marker make cleanup specific to this temporary
// app-created file. A failed cleanup stays queued for the next explicit save.
function gd_generated_probe_cleanup(array &$probe): bool {
    $file=gd_generated_meta((string)$probe['file'],true);
    if(!$file){
        if(!empty($probe['createConfirmed']))return true;
        // A lost creation reply followed by GET 404 can still have a request in
        // flight. Replay only this reserved ID; Drive cannot create it twice.
        // Never discard its cleanup reference on an unconfirmed 404 alone.
        if(empty($probe['target'])||empty($probe['type'])||empty($probe['owner']))return false;
        [$status]=gd_generated_probe_create($probe);
        if(($status<200||$status>=300)&&$status!==409)return false;
        $file=gd_generated_meta((string)$probe['file'],true);
        if(!$file)return false;
    }
    if(($file['appProperties']['hqUploadProbe']??'')!==($probe['owner']??'')||empty($probe['owner']))return false;
    $probe['createConfirmed']=true;
    if(!empty($file['trashed']))return true;
    [$status,,$body]=gd_request('https://www.googleapis.com/drive/v3/files/'.gd_id($probe['file']).'?supportsAllDrives=true&fields=id,trashed','PATCH',json_encode(['trashed'=>true]),['Authorization: Bearer '.gd_token(),'Content-Type: application/json']);
    if($status===404)return true;
    if($status<200||$status>=300)return false;
    $result=json_decode($body,true);
    if(($result['id']??'')!==$probe['file']||empty($result['trashed']))return false;
    $remaining=gd_generated_meta($probe['file'],true);
    return !$remaining||!empty($remaining['trashed'])&&($remaining['appProperties']['hqUploadProbe']??'')===$probe['owner'];
}

function gd_generated_probe_reason(string $code): string {
    $reason=match($code){
        'cleanup'=>'Не удалось убрать временный служебный файл проверки. Обновление оригинала остановлено.',
        'missing_etag'=>'Google не сообщил версию служебного файла для условного обновления.',
        'positive'=>'Google не подтвердил контрольное обновление со свежей версией.',
        'stale'=>'Google не подтвердил отклонение устаревшей версии при проверке на отдельном служебном файле.',
        default=>'Проверка условного обновления Google Диска сейчас недоступна.'
    };
    return $reason.' Оригинал сохранен; можно скачать документ или сохранить отдельную копию.';
}

// A short-lived empirical capability check, not a provider-wide guarantee.
// Only an explicit save of changed existing bytes reaches this function. The
// probe never contains user data and never addresses the working file's ID.
function gd_generated_update_capability(string $target,string $type): array {
    $account=(string)(gd_get('connection')['account']??'');
    if($account==='')return ['supported'=>false,'reason'=>gd_generated_probe_reason('unavailable')];
    $route='drive/v3/files:multipart:PATCH:probe-v1';
    $key='upload-probe:'.hash('sha256',json_encode([$account,$route,$type,$target],JSON_FLAGS));
    $state=gd_get($key);$now=time();
    if(!empty($state['probe'])){
        try{$clean=gd_generated_probe_cleanup($state['probe']);}catch(Throwable){$clean=false;}
        if(!$clean){gd_put($key,$state);return ['supported'=>false,'reason'=>gd_generated_probe_reason('cleanup')];}
        unset($state['probe']);gd_put($key,$state);
    }
    if(!empty($state['supported'])&&($state['expiresAt']??0)>$now&&($state['verifiedAt']??0)<=$now)return ['supported'=>true];
    $probe=null;$supported=false;$reason='unavailable';
    try{
        $ids=gd_api('files/generateIds',['count'=>1,'space'=>'drive','type'=>'files']);
        $probe=['file'=>gd_id((string)($ids['ids'][0]??'')),'owner'=>bin2hex(random_bytes(18)),'target'=>$target,'type'=>$type,'createConfirmed'=>false];
        $state=['probe'=>$probe,'verifiedAt'=>$now,'supported'=>false];
        gd_put($key,$state); // Persist the cleanup reference before creation.
        [$meta,$raw]=gd_generated_probe_payload($probe);$name=$meta['name'];
        [$created]=gd_generated_probe_create($probe);
        if($created<200||$created>=300)throw new RuntimeException('probe create');
        $first=gd_generated_meta($probe['file']);
        if(!$first||($first['appProperties']['hqUploadProbe']??'')!==$probe['owner']||($first['mimeType']??'')!==$type||($first['md5Checksum']??'')!==md5($raw)||empty($first['version'])||!gd_generated_probe_bytes($probe['file'],$raw))throw new RuntimeException('probe content');
        $probe['createConfirmed']=true;$state['probe']=$probe;gd_put($key,$state);
        $reason='missing_etag';
        if(empty($first['_etag']))throw new RuntimeException('probe etag');
        $reason='positive';$positiveBytes=$raw.' positive';
        [$positive]=gd_generated_patch($probe['file'],['name'=>$name,'appProperties'=>['hqUploadProbe'=>$probe['owner']]],$type,$positiveBytes,$first['_etag']);
        if($positive<200||$positive>=300)throw new RuntimeException('probe positive status');
        $second=gd_generated_meta($probe['file']);
        if(!$second||empty($second['_etag'])||$second['_etag']===$first['_etag']||($second['version']??'')===$first['version']||($second['appProperties']['hqUploadProbe']??'')!==$probe['owner']||($second['md5Checksum']??'')!==md5($positiveBytes)||!gd_generated_probe_bytes($probe['file'],$positiveBytes))throw new RuntimeException('probe positive result');
        $reason='stale';
        [$stale]=gd_generated_patch($probe['file'],['name'=>$name,'appProperties'=>['hqUploadProbe'=>$probe['owner']]],$type,$raw.' stale',$first['_etag']);
        $last=gd_generated_meta($probe['file']);
        $same=$last&&($last['version']??'')===($second['version']??'')&&($last['md5Checksum']??'')===($second['md5Checksum']??'')&&($last['headRevisionId']??'')===($second['headRevisionId']??'')&&gd_generated_probe_bytes($probe['file'],$positiveBytes);
        if($stale!==412||!$same)throw new RuntimeException('probe stale result');
        $supported=true;
    }catch(Throwable){
        $supported=false;
    }finally{
        if($probe){
            try{$clean=gd_generated_probe_cleanup($probe);}catch(Throwable){$clean=false;}
            if($clean)unset($state['probe']);else{$state['probe']=$probe;$supported=false;$reason='cleanup';}
        }
        $state['supported']=$supported;$state['verifiedAt']=time();
        $state['expiresAt']=$supported?$state['verifiedAt']+300:0;
        $state['reason']=$supported?'verified':$reason;
        gd_put($key,$state);
    }
    return $supported?['supported'=>true]:['supported'=>false,'reason'=>gd_generated_probe_reason($reason)];
}

function gd_upload_generated(array $context,string $target,string $name,string $raw,string $type,object $request): array {
    $identity=hash('sha256',json_encode([$context,$target],JSON_FLAGS));$key='generated:'.$identity;
    $account=gd_get('connection')['account']??'';$state=gd_get($key);
    if($state&&($state['account']??'')!==$account)fail(409,'Файл сохранялся из другого Google-аккаунта. Подключите прежний рабочий аккаунт перед обновлением.');
    $state=$state+$context+['parent'=>$target,'account'=>$account];
    $checksum=md5($raw);$digest=hash('sha256',$raw);$file=null;$adopted=false;
    if(!empty($state['pending']['file'])){
        $file=gd_generated_meta($state['pending']['file']);
        if($file){
            gd_generated_check($file,$target);
            foreach($state['pending']['variants']??[] as $variant){
                if(($file['appProperties']['hqDocument']??'')===$identity&&($file['md5Checksum']??'')===$variant['checksum']&&($file['name']??'')===$variant['name']){
                    $state=gd_generated_remember($key,$state,$file,$variant['sourceName'],$variant['digest']);$adopted=true;break;
                }
            }
        }
    }elseif(!empty($state['file'])){
        $file=gd_generated_meta($state['file']);
        if(!$file){$state['previousFiles']=array_values(array_unique([...($state['previousFiles']??[]),$state['file']]));unset($state['file'],$state['version'],$state['checksum'],$state['digest']);gd_put($key,$state);}
    }
    if(!$file&&empty($state['pending'])){
        $hits=gd_upload_matches("'$target' in parents and trashed=false and appProperties has { key='hqDocument' and value='$identity' }");
        $hits=array_values(array_filter($hits,static fn($hit)=>!in_array($hit['id'],$state['previousFiles']??[],true)));
        if(count($hits)>1)fail(409,'В папке несколько связанных редакций этого документа. Привязка требует сверки; файлы не изменены.');
        if($hits)$file=gd_generated_meta($hits[0]['id']);
        if(!$file){
            $legacy=hash('sha256',$raw.$name.$target);
            $hits=gd_upload_matches("'$target' in parents and trashed=false and appProperties has { key='hqDigest' and value='$legacy' }");
            $hits=array_values(array_filter($hits,static fn($hit)=>!in_array($hit['id'],$state['previousFiles']??[],true)));
            $legacyFiles=[];
            foreach($hits as $hit){
                $candidate=gd_generated_meta($hit['id']);$owner=$candidate['appProperties']['hqDocument']??'';
                if($candidate&&($owner===''||$owner===$identity))$legacyFiles[]=$candidate;
            }
            if(count($legacyFiles)>1)fail(409,'В папке несколько одинаковых прежних файлов. Уточните их названия на Диске перед сохранением.');
            if($legacyFiles){$file=$legacyFiles[0];$adopted=($file['md5Checksum']??'')===$checksum&&($file['name']??'')===$name;}
        }
        if(!$file){
            $escaped=str_replace(["\\","'"],["\\\\","\\'"],gd_generated_name($name,$state));
            $hits=gd_upload_matches("'$target' in parents and trashed=false and name='$escaped'");
            $candidates=[];
            foreach($hits as $hit){
                $candidate=gd_generated_meta($hit['id']);
                if(!$candidate)continue;
                // Distinct saved PP/deals may legitimately have the same number
                // and title. Their explicit identities keep the files separate.
                $owner=$candidate['appProperties']['hqDocument']??'';
                if($owner!==''&&$owner!==$identity)continue;
                $candidates[]=$candidate;
            }
            if(count($candidates)>1)fail(409,'В папке несколько файлов с этим названием. Уточните названия на Диске перед сохранением.');
            if($candidates)$file=$candidates[0];
        }
    }
    if($file){
        gd_generated_check($file,$target);
        $known=($state['file']??'')===$file['id']&&($state['version']??'')===(string)($file['version']??'')&&($state['checksum']??'')===($file['md5Checksum']??'');
        // A lost upload response can be recovered from its exact original bytes.
        if(!$known&&!$adopted&&($file['appProperties']['hqDocument']??'')===$identity&&($file['md5Checksum']??'')===$checksum&&($file['name']??'')===gd_generated_name($name,$state))$adopted=true;
        $resolution=$request->resolveConflict??null;
        $approved=is_object($resolution)&&($resolution->file??'')===$file['id']&&hash_equals(gd_generated_stamp($file),(string)($resolution->version??''));
        $replaceable=!empty($file['capabilities']['canEdit'])&&!str_starts_with($file['mimeType']??'','application/vnd.google-apps.');
        if(!$replaceable){
            if(!$approved||($resolution->action??'')!=='copy')gd_generated_conflict($file,'Этот файл нельзя автоматически обновить. Существующий файл сохранен; можно создать отдельную копию.');
            $known=$adopted=false;
        }
        if($approved&&($resolution->action??'')==='copy'){
            $state['copySuffix']=' (редакция сайта '.(new DateTimeImmutable('now',new DateTimeZone('Europe/Moscow')))->format('Y.m.d H.i.s').')';
            $state['previousFiles']=array_values(array_unique([...($state['previousFiles']??[]),$file['id']]));
            unset($state['file'],$state['version'],$state['checksum'],$state['digest'],$state['pending']);$file=null;
        }elseif(!$known&&!$adopted){
            if(!$approved)gd_generated_conflict($file,'Файл на Google Диске изменен или еще не связан с этой карточкой. Сверьте существующий файл перед сохранением.');
            if(($resolution->action??'')!=='replace')gd_generated_conflict($file,'Выберите действие с измененным файлом.');
        }
        if($file){
            $effectiveName=gd_generated_name($name,$state);
            if(($file['md5Checksum']??'')===$checksum&&($file['name']??'')===$effectiveName){
                $state=gd_generated_remember($key,$state,$file,$name,$digest);
                return gd_generated_result($state,false,true);
            }
            if(empty($file['_etag']))gd_generated_conflict($file,'Google не сообщил версию файла для условного обновления. Оригинал сохранен; можно скачать документ или сохранить отдельную копию.',false);
            $capability=gd_generated_update_capability($target,$type);
            if(!$capability['supported'])gd_generated_conflict($file,$capability['reason'],false);
            // Pin the observed binary revision before replacement so even an
            // explicitly approved remote edit remains recoverable in Drive.
            $revision=(string)($file['headRevisionId']??'');
            if($revision==='')gd_generated_conflict($file,'Google не сообщил исходную редакцию файла. Оригинал сохранен; можно сохранить отдельную копию.',false);
            try{gd_http('https://www.googleapis.com/drive/v3/files/'.$file['id'].'/revisions/'.rawurlencode($revision),'PATCH',json_encode(['keepForever'=>true]),['Authorization: Bearer '.gd_token(),'Content-Type: application/json']);}
            catch(Throwable){gd_generated_conflict($file,'Google не подтвердил сохранение предыдущей редакции в истории версий. Оригинал сохранен; можно сохранить отдельную копию.',false);}
            $fresh=gd_generated_meta($file['id']);
            $content=static fn($f)=>array_map(static fn($k)=>$f[$k]??null,['id','name','md5Checksum','headRevisionId','parents']);
            if(!$fresh||$content($fresh)!==$content($file)){
                if(!$fresh)fail(409,'Файл удален во время сохранения. Повторите запрос.');
                gd_generated_conflict($fresh,'Файл изменился во время проверки. Сверьте новую редакцию.');
            }
            if(empty($fresh['_etag']))gd_generated_conflict($fresh,'Google не подтвердил защиту от одновременных изменений. Оригинал сохранен; можно сохранить отдельную копию.',false);
            $meta=['name'=>$effectiveName,'appProperties'=>['hqDocument'=>$identity,'hqDigest'=>hash('sha256',$raw.$effectiveName.$target)]];
            [$status,,$body]=gd_generated_patch($file['id'],$meta,$type,$raw,$fresh['_etag']);
            if($status===412){$changed=gd_generated_meta($file['id'])??$file;gd_generated_conflict($changed,'Файл изменился во время сохранения. Ручная редакция сохранена.');}
            $saved=gd_response('https://www.googleapis.com/upload/drive/v3/files/'.$file['id'],$status,$body);
            if(($saved['id']??'')!==$file['id'])fail(502,'Google не подтвердил обновление исходного файла.');
            if(($saved['md5Checksum']??'')!==$checksum)fail(502,'Google еще обрабатывает новую редакцию. Повторите сохранение для проверки.');
            $state=gd_generated_remember($key,$state,$saved,$name,$digest);
            return gd_generated_result($state,true);
        }
    }
    if(empty($state['pending']['file'])){
        $ids=gd_api('files/generateIds',['count'=>1,'space'=>'drive','type'=>'files']);
        $id=gd_id((string)($ids['ids'][0]??''));
        $state['pending']=['file'=>$id,'variants'=>[]];
    }
    $id=$state['pending']['file'];$effectiveName=gd_generated_name($name,$state);
    $state['pending']['variants'][]=['checksum'=>$checksum,'digest'=>$digest,'name'=>$effectiveName,'sourceName'=>$name];
    $state['pending']['variants']=array_slice($state['pending']['variants'],-8);
    gd_put($key,$state); // Reserve the ID before any file bytes leave the server.
    $meta=['id'=>$id,'name'=>$effectiveName,'parents'=>[$target],'appProperties'=>['hqDocument'=>$identity,'hqDigest'=>hash('sha256',$raw.$effectiveName.$target)]];
    $boundary='hq'.bin2hex(random_bytes(16));$url='https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,version,md5Checksum,webViewLink';
    [$status,,$body]=gd_request($url,'POST',gd_multipart($boundary,$meta,$type,$raw),['Authorization: Bearer '.gd_token(),'Content-Type: multipart/related; boundary='.$boundary]);
    if($status===409){
        // Drive rejects a second create with the same reserved ID. A retry then
        // checks the actual bytes instead of creating another file.
        $existing=gd_generated_meta($id);
        if(!$existing)fail(503,'Google еще завершает предыдущее сохранение. Повторите запрос.');
        gd_generated_check($existing,$target);
        if(($existing['appProperties']['hqDocument']??'')!==$identity||($existing['md5Checksum']??'')!==$checksum||($existing['name']??'')!==$effectiveName)gd_generated_conflict($existing,'Найдена другая редакция прерванной загрузки. Сверьте ее перед продолжением.');
        $saved=$existing;
    }else $saved=gd_response($url,$status,$body);
    if(($saved['id']??'')!==$id||($saved['md5Checksum']??'')!==$checksum)fail(502,'Google еще не подтвердил содержимое документа. Повторите сохранение для проверки.');
    $state=gd_generated_remember($key,$state,$saved,$name,$digest);
    return gd_generated_result($state);
}


// Drive versions cover edits to Sheets. For Docs also check the document body.
const GD_PAYMENT_SHEET='application/vnd.google-apps.spreadsheet';
function gd_native_type(array $context):string {
    return $context['kind']==='payment'?GD_PAYMENT_SHEET:DC_NATIVE;
}
function gd_native_stamp(array $state,array $file):string {
    // Act identities predate the versioned contract baseline. Keep their
    // original format so this update doesn't invalidate saved act links.
    return $state['kind']==='payment'?gd_generated_stamp($file):dc_stamp(dc_document($file['id']),true);
}
function gd_native_remember(string $key,array $state,array $file,string $name,string $digest): array {
    if(($file['mimeType']??'')!==gd_native_type($state)||empty($file['version'])||empty($file['id']))fail(502,'Google не подтвердил создание редактируемого документа.');
    $stamp=gd_native_stamp($state,$file);
    unset($state['pending'],$state['checksum']);
    $state=array_merge($state,[
        'file'=>$file['id'],'name'=>$file['name'],'sourceName'=>$name,
        'version'=>(string)$file['version'],'digest'=>$digest,'stamp'=>$stamp,
        ($state['kind']==='payment'?'nativePayment':'nativeAct')=>true,'savedAt'=>gmdate('c')
    ]);
    gd_put($key,$state);
    return $state;
}
function gd_native_result(array $state,bool $updated=false,bool $unchanged=false):array {
    $out=gd_generated_result($state,$updated,$unchanged);
    $out['webViewLink']='https://docs.google.com/'.($state['kind']==='payment'?'spreadsheets':'document').'/d/'.$state['file'].'/edit';
    return $out;
}
function gd_upload_native(array $context,string $target,string $name,string $raw,string $type,object $request):array {
    $payment=$context['kind']==='payment';
    $extension=$payment?'.xls':'.docx';
    if(!in_array($context['kind'],['act','payment'],true)||!str_ends_with(strtolower($name),$extension)||$type!==gd_upload_type($name))
        fail(400,'Проверьте формат исходного документа.');
    $identity=hash('sha256',json_encode([$context,$target],JSON_FLAGS));
    $key='generated:'.$identity;$account=gd_get('connection')['account']??'';
    $state=gd_get($key);
    if($state&&($state['account']??'')!==$account)fail(409,'Документ сохранялся из другого Google-аккаунта. Подключите прежний рабочий аккаунт.');
    $state=$state+$context+['parent'=>$target,'account'=>$account];
    $digest=hash('sha256',$raw);$file=null;
    if(!empty($state['file'])){
        $file=gd_generated_meta($state['file']);
        if(!$file){
            $state['previousFiles']=array_values(array_unique([...($state['previousFiles']??[]),$state['file']]));
            unset($state['file'],$state['version'],$state['digest'],$state['stamp'],$state['checksum']);
        }elseif(($file['mimeType']??'')!==gd_native_type($state)){
            // Preserve an Office file uploaded before native conversion became available.
            gd_generated_check($file,$target);
            $state['previousFiles']=array_values(array_unique([...($state['previousFiles']??[]),$file['id']]));
            unset($state['file'],$state['version'],$state['digest'],$state['stamp'],$state['checksum'],$state['pending']);
            $file=null;
        }
    }
    $nativeName=substr(gd_generated_name($name,$state),0,-strlen($extension));
    if($file){
        gd_generated_check($file,$target);
        $resolution=$request->resolveConflict??null;
        $approved=is_object($resolution)&&($resolution->file??'')===$file['id']&&hash_equals(gd_generated_stamp($file),(string)($resolution->version??''));
        // Drive version plus the Google Docs content signature protect hand edits.
        $sameVersion=($state['version']??'')===(string)($file['version']??'');
        $sameStamp=$sameVersion&&!empty($state['stamp'])&&hash_equals($state['stamp'],gd_native_stamp($state,$file));
        if(!$sameStamp){
            if(!$approved||($resolution->action??'')!=='copy')gd_generated_conflict($file,'Документ изменился на Google Диске. Ручная редакция сохранена. Можно создать отдельную Google-копию.',false);
        }
        if($approved&&($resolution->action??'')==='copy'){
            $state['previousFiles']=array_values(array_unique([...($state['previousFiles']??[]),$file['id']]));
            $state['copySuffix']=' (редакция сайта '.(new DateTimeImmutable('now',new DateTimeZone('Europe/Moscow')))->format('Y.m.d H.i.s').')';
            unset($state['file'],$state['version'],$state['digest'],$state['stamp'],$state['pending']);
            $file=null;
            $nativeName=substr(gd_generated_name($name,$state),0,-strlen($extension));
        }elseif($sameStamp){
            if(($state['digest']??'')===$digest&&($file['name']??'')===$nativeName){
                $state=gd_native_remember($key,$state,$file,$name,$digest);
                return gd_native_result($state,false,true);
            }
            if(empty($file['capabilities']['canEdit'])||empty($file['_etag']))
                gd_generated_conflict($file,'Google не подтвердил безопасное обновление документа. Оригинал сохранен; можно создать отдельную копию.',false);
            $fresh=gd_generated_meta($file['id']);
            if(!$fresh||($fresh['version']??'')!==($file['version']??'')||($fresh['name']??'')!==($file['name']??'')||
                ($fresh['parents']??[])!==($file['parents']??[])||empty($fresh['_etag'])||
                !hash_equals($state['stamp'],gd_native_stamp($state,$fresh)))
                gd_generated_conflict($fresh??$file,'Документ изменился во время проверки. Оригинал сохранен.',false);
            $meta=['name'=>$nativeName,'mimeType'=>gd_native_type($state),'appProperties'=>['hqDocument'=>$identity]];
            [$status,,$body]=gd_generated_patch($file['id'],$meta,$type,$raw,$fresh['_etag']);
            if($status===412)gd_generated_conflict(gd_generated_meta($file['id'])??$file,'Документ изменился во время сохранения.',false);
            $saved=gd_response('https://www.googleapis.com/upload/drive/v3/files/'.$file['id'],$status,$body);
            if(($saved['id']??'')!==$file['id'])fail(502,'Google не подтвердил обновление документа.');
            $confirmed=gd_generated_meta($file['id']);
            if(!$confirmed)fail(502,'Google обрабатывает документ. Повторите сохранение для проверки.');
            $state=gd_native_remember($key,$state,$confirmed,$name,$digest);
            return gd_native_result($state,true);
        }
    }
    // Copies need independent upload reservations; never reuse an old native
    // document ID after a user explicitly chose to preserve that original.
    $createKey=($payment?'native-payment-create:':'native-act-create:').hash('sha256',$identity.'|'.($state['copySuffix']??''));
    $pending=gd_get($createKey);$created=null;
    if($payment&&$pending&&($pending['account']??'')!==$account)fail(409,'Изменился аккаунт загрузки ПП.');
    if(!empty($pending['file'])){
        $created=gd_generated_meta($pending['file']);
        if(!$created){$pending=[];gd_put($createKey,[]);}
    }
    if(!$created){
        $meta=['name'=>$nativeName,'mimeType'=>gd_native_type($state),'parents'=>[$target],'appProperties'=>['hqDocument'=>$identity]];
        // Check the native title only, so an earlier Office file can coexist.
        $made=gd_upload_contract($createKey,$pending,$meta,$raw,$type,$payment?['digest'=>$digest,'name'=>$name]:[],[],$name,true);
        $created=gd_generated_meta($made['id']);
    }
    if(!$created)fail(503,'Google еще обрабатывает документ. Повторите сохранение.');
    gd_generated_check($created,$target);
    if(($created['appProperties']['hqDocument']??'')!==$identity)
        gd_generated_conflict($created,'Найден посторонний файл вместо документа. Исходные документы не изменены.',false);
    if(($created['mimeType']??'')!==gd_native_type($state))fail(502,'Google сохранил документ без преобразования. Проверьте права и настройки Google Drive API.');
    // A resumed import can contain the previous draft. Never mark a newer one saved.
    $source=$payment?(gd_get($createKey)['source']??[]):[];
    $state=gd_native_remember($key,$state,$created,$source['name']??$name,$source['digest']??$digest);
    if($state['digest']!==$digest||$state['sourceName']!==$name)
        fail(409,'Завершена предыдущая загрузка ПП. Повторите сохранение для обновления таблицы.');
    return gd_native_result($state);
}
