<?php
declare(strict_types=1);
require_once __DIR__.'/budget-table.php';

const BS_NOTIFY='https://zadachimantckd.ru/api/budget-notify';
function bs_key(string $id): string { return 'budget:'.hash('sha256',$id); }
function bs_docid(string $url): string {
    if (!preg_match('~^https://docs\.google\.com/document/(?:u/\d+/)?d/([A-Za-z0-9_-]{10,160})(?:[/#?].*)?$~D',trim($url),$m)) fail(400,'Вставьте ссылку на Google Документ со сметой.');
    return $m[1];
}
function bs_source(array $link): array {
    $binding=gd_get(gd_binding_key($link['project'],$link['year']));
    if (!$binding || $binding['folder']!==$link['folder'] || $link['account']!==(gd_get('connection')['account']??null)) fail(409,'Проверьте привязку папки и подключённый Google-аккаунт.');
    return bs_file_in_folder($link['file'],$binding['folder']);
}
function bs_file_in_folder(string $id,string $folder): array {
    $file=gd_api('files/'.$id,['fields'=>'id,name,version,parents,mimeType,trashed,capabilities(canEdit)','supportsAllDrives'=>'true']);
    if (($file['mimeType']??'')!=='application/vnd.google-apps.document' || empty($file['capabilities']['canEdit']) || !empty($file['trashed'])) fail(403,'Нужен Google Документ с правами редактора для рабочего аккаунта.');
    $parent=$file['parents'][0]??''; $found=false;
    for ($n=0;$n<50 && $parent!=='';$n++) {
        $f=gd_folder($parent);
        if ($parent===$folder) $found=true;
        if ($parent===GD_ROOT && $found) return $file;
        $parent=$f['parents'][0]??'';
    }
    fail(403,'Документ должен находиться в привязанной папке проекта или в одной из её подпапок.');
}
function bs_docs_api(string $file,?array $batch=null): array {
    $url='https://docs.googleapis.com/v1/documents/'.$file;
    $headers=['Authorization: Bearer '.gd_token(),'Content-Type: application/json'];
    return $batch===null ? gd_http($url,'GET',null,$headers) : gd_http($url.':batchUpdate','POST',json_encode($batch,JSON_FLAGS),$headers);
}
function bs_snapshot(): array {
    $r=one('SELECT data,revision FROM docs WHERE id=1');
    return [json_decode($r['data']??'{}'),(int)$r['revision']];
}
function bs_estimate(object $docs,string $id): ?object {
    foreach ($docs->estimates??[] as $e) if ($e->id===$id) return $e;
    return null;
}
function bs_save(object $docs,int $revision): void {
    $json=json_encode($docs,JSON_FLAGS|JSON_THROW_ON_ERROR);
    if (strlen($json)>5*1024*1024) fail(413,'В реестре документов недостаточно места для сметы.');
    if (q('UPDATE docs SET data=?,revision=revision+1 WHERE id=1 AND revision=?',[$json,$revision])->rowCount()!==1)
        fail(409,'Карточка изменилась во время сверки. Повторите запрос.');
}
function bs_item_name(string $name): string {
    $title=preg_replace('/^\s+|\s+$/u','',$name);
    $clean=preg_replace('/\s*(?<!\.)\.$/u','',$title);
    return $clean===''?$title:$clean;
}
function bs_local(object $est,array $base): array {
    $local=[];
    $position=0;
    foreach ($est->items as $i) {
        $position++;
        $sec=$est->driveSections[$i->section??-1]??null;
        $missing=[];
        if (!$sec) $missing[]='раздел';
        if (trim($i->name??'')==='') $missing[]='наименование';
        if (trim($i->unit??'')==='') $missing[]='единица измерения';
        if (bt_number($i->qty??'')===null || (float)$i->qty<=0) $missing[]='количество';
        if (bt_number($i->price??'')===null) $missing[]='цена';
        if ($missing) fail(422,'Заполните новую или изменённую позицию на сайте. Позиция '.$position.': '.implode(', ',$missing).'. После сохранения обмен продолжится.');
        if (isset($local[$i->id])) fail(422,'В смете повторяется идентификатор позиции.');
        $name=trim($i->name);
        $original=$base[$i->id]['value']['name']??null;
        // Preserve the original spelling on Drive when only the site display drops a period.
        if ($original!==null && bs_item_name($name)===bs_item_name($original)) $name=$original;
        $local[$i->id]=['name'=>$name,'description'=>trim($i->description??''),'unit'=>trim($i->unit),'qty'=>(float)$i->qty,'price'=>(float)$i->price,'section'=>$sec];
    }
    return $local;
}
function bs_apply(object $est,array $next,array $sections): void {
    $old=[]; foreach ($est->items as $i) $old[$i->id]=$i;
    $est->driveSections=$sections; $items=[];
    foreach ($next as $id=>$row) {
        $i=$old[$id]??(object)['id'=>$id]; $v=$row['value'];
        $v['name']=bs_item_name($v['name']);
        foreach ($v as $key=>$value) $i->$key=$key==='section'?array_search($value,$sections,true):$value;
        unset($i->sourceConflict); $items[]=$i;
    }
    $est->items=$items;
}
// Only rows without deal references or site-specific defaults can be replaced
// by a split in the source. Check every deal, including other years and folders.
function bs_unlinked(object $docs,object $est): array {
    $free=[];
    foreach ($est->items as $i) {
        if (empty($i->contractName) && empty($i->paymentName) && empty($i->cofinancing)) $free[$i->id]=true;
    }
    foreach ($docs->deals??[] as $deal) foreach ($deal->items??[] as $line) {
        if (isset($line->estimateItemId)) unset($free[$line->estimateItemId]);
    }
    return $free;
}
function bs_channel(array &$link): void {
    if (($link['expires']??0)>time()+6*3600) return;
    $id=uid(); $token=bin2hex(random_bytes(32));
    $r=gd_http('https://www.googleapis.com/drive/v3/files/'.$link['file'].'/watch?supportsAllDrives=true','POST',
        json_encode(['id'=>$id,'type'=>'web_hook','address'=>BS_NOTIFY,'token'=>$token,'expiration'=>(time()+86000)*1000],JSON_FLAGS),
        ['Authorization: Bearer '.gd_token(),'Content-Type: application/json']);
    if (empty($r['resourceId']) || empty($r['expiration'])) fail(502,'Google не подтвердил подписку на изменения.');
    $link['expires']=(int)floor($r['expiration']/1000);
    gd_put('channel:'.$id,['key'=>bs_key($link['id']),'hash'=>hash('sha256',$token),'resource'=>$r['resourceId'],'expires'=>$link['expires']]);
}
function bs_sync(string $key): void {
    $l=gd_get($key); if (!$l) return;
    if(!empty($l['trashPaused']))fail(409,'Смета находится в корзине. Синхронизация с Google Диском приостановлена.');
    if(!empty($l['restorePaused']))fail(409,'Смета восстановлена из копии. Сверьте оригинал на Google Диске и привяжите его заново.');
    try {
        [$docs,$rev]=bs_snapshot(); $est=bs_estimate($docs,$l['id']);
        if (!$est || ($est->driveFile??'')!==$l['file'] || $est->folderId!==$l['project'] || (string)$est->year!==$l['year']) fail(409,'Карточка или её год изменились. Проверьте привязку.');
        bs_source($l);
        $doc=bs_docs_api($l['file']); $table=bt_parse($doc);
        foreach ($l['base'] as &$b) { $b['value']['qty']=(float)$b['value']['qty']; $b['value']['price']=(float)$b['value']['price']; } unset($b);
        [$next,$ops]=bt_plan($table,$l['base'],bs_local($est,$l['base']),bs_unlinked($docs,$est));
        if (!$next) fail(422,'В связанной смете должна остаться хотя бы одна позиция.');
        $before=json_encode($est,JSON_FLAGS);
        bs_apply($est,$next,array_keys($table['sections']));
        if ($ops) {
            if (empty($doc['revisionId'])) fail(409,'Google не сообщил версию документа.');
            bs_docs_api($l['file'],['writeControl'=>['requiredRevisionId'=>$doc['revisionId']],'requests'=>$ops]);
        }
        db()->beginTransaction();
        if ($before!==json_encode($est,JSON_FLAGS)) bs_save($docs,$rev);
        $l['base']=$next; $l['checked']=now(); $l['error']=''; gd_put($key,$l); db()->commit();
        bs_channel($l); gd_put($key,$l);
    } catch (Throwable $e) {
        if (db()->inTransaction()) db()->rollBack();
        $l=gd_get($key);
        if ($l) { $l['error']=$e instanceof HttpError?$e->getMessage():'Сервер временно недоступен.'; gd_put($key,$l); }
        throw $e;
    }
}
function bs_link(object $b,bool $preview=false): array {
    [$docs,$rev]=bs_snapshot();
    if (($b->revision??-1)!==$rev) fail(409,'Обновите страницу перед привязкой сметы.');
    $project=(string)($b->project??''); $year=(string)($b->year??'');
    $binding=gd_get(gd_binding_key($project,$year));
    if (!$binding) fail(400,'Сначала привяжите папку проекта за этот год.');
    $src=bs_docid((string)($b->url??''));
    foreach (all("SELECT data FROM google_drive_state WHERE k LIKE 'budget:%'") as $r) {
        $other=json_decode($r['data'],true);
        if ($other['file']===$src) fail(409,'Этот оригинал уже связан со сметой. Обновите страницу.');
    }
    $target=(string)($b->estimate??'');
    $est=$target==='' ? (object)['id'=>uid(),'folderId'=>$project,'year'=>$year,'format'=>'subsidy','heading'=>'Смета расходов','items'=>[]] : bs_estimate($docs,$target);
    if (!$est || $est->folderId!==$project || (string)$est->year!==$year || isset($est->driveFile) || gd_get(bs_key($est->id))) fail(409,'Проверьте выбранную смету и год.');
    $l=['id'=>$est->id,'file'=>$src,'project'=>$project,'year'=>$year,'folder'=>$binding['folder'],'account'=>gd_get('connection')['account']??''];
    $file=bs_source($l); $table=bt_parse(bs_docs_api($src)); bt_initial_check($table);
    if ($preview) return ['title'=>$file['name'],'rows'=>count($table['items']),'total'=>bt_totals(array_column($table['items'],'value'))['grand']/100];
    $next=[]; $existing=[];
    foreach ($est->items as $item) {
        $existing[$item->id]=['num'=>'','value'=>[
            'name'=>(string)($item->name??''),'description'=>(string)($item->description??''),
            'section'=>$est->driveSections[$item->section??-1]??'','unit'=>(string)($item->unit??''),
            'qty'=>$item->qty??0,'price'=>$item->price??0,
        ]];
    }
    $matched=bt_named_pairs($existing,$table['items']);
    foreach ($table['items'] as $num=>$r) {
        $id=$matched[$num]??uid();
        $next[$id]=['num'=>$num,'value'=>$r['value']];
    }
    // The first import never writes to Google. Old deals retain all their original lines and amounts.
    $est->driveFile=$src; $est->driveTitle=$file['name']; $est->format='subsidy';
    bs_apply($est,$next,array_keys($table['sections']));
    if (!$target) $docs->estimates[]=$est;
    $l+=['base'=>$next,'checked'=>now(),'error'=>''];
    bs_channel($l);
    db()->beginTransaction();
    try { bs_save($docs,$rev); gd_put(bs_key($est->id),$l); db()->commit(); }
    catch(Throwable $e) {db()->rollBack(); throw $e;}
    return ['id'=>$est->id,'rows'=>count($next),'watching'=>true];
}
// Read-only administrator view; never send document names or errors to GitHub.
function bs_issues(object $docs,array $rows): array {
    $out=[];
    foreach($rows as $row){
        $l=json_decode($row['data'],true);
        if(!is_array($l)||empty($l['id'])||!empty($l['trashPaused']))continue;
        $error=(string)($l['error']??'');
        if($error===''&&!empty($l['restorePaused']))$error='Смета восстановлена. Сверьте оригинал и привязку.';
        if($error==='')continue;
        $est=bs_estimate($docs,(string)$l['id']);
        $out[]=['id'=>(string)$l['id'],'project'=>(string)($l['project']??''),'year'=>(string)($l['year']??''),'title'=>(string)($est->driveTitle??$est->heading??'Смета'),'error'=>$error,'available'=>$est!==null];
    }
    return $out;
}
function bs_routes(string $path,string $method): void {
    if ($path==='/api/google-drive/budget-issues'&&$method==='GET') {
        $row=one('SELECT data FROM docs WHERE id=1');$docs=json_decode($row['data']??'{}')??(object)[];
        send_json(['issues'=>bs_issues($docs,all("SELECT data FROM google_drive_state WHERE k LIKE 'budget:%' ORDER BY k"))]);
    }
    if ($method!=='POST') fail(405,'Используйте POST.');
    $b=read_json();
    if ($path==='/api/google-drive/budget-preview') send_json(bs_link($b,true));
    if ($path==='/api/google-drive/budget-link') send_json(bs_link($b));
    $id=(string)($b->estimate??''); $key=bs_key($id); $l=gd_get($key);
    if (!$l) fail(404,'Привязка сметы не найдена.');
    if ($path==='/api/google-drive/budget-status') send_json(['checked'=>$l['checked'],'error'=>$l['error'],'watching'=>($l['expires']??0)>time(),'revision'=>(int)one('SELECT revision FROM docs WHERE id=1')['revision']]);
    if ($path==='/api/google-drive/budget-sync') { bs_sync($key); send_json(['ok'=>true]); }
    if ($path==='/api/google-drive/budget-unlink') {
        [$docs,$rev]=bs_snapshot(); $est=bs_estimate($docs,$id);
        db()->beginTransaction();
        try { if ($est) {unset($est->driveFile); bs_save($docs,$rev);} q('DELETE FROM google_drive_state WHERE k=?',[$key]); db()->commit(); }
        catch(Throwable $e) {db()->rollBack(); throw $e;}
        send_json(['ok'=>true]);
    }
    fail(404,'Действие не найдено.');
}
// SubjectPublicKeyInfo for the RSA modulus/exponent published in GitHub's HTTPS JWKS.
function bs_rsa_pem(string $n,string $e): string {
    $der=static function(int $tag,string $v): string {
        $length=strlen($v); $bytes=ltrim(pack('N',$length),"\0");
        return chr($tag).($length<128?chr($length):chr(128+strlen($bytes)).$bytes).$v;
    };
    $integer=fn($v)=>$der(2,(ord($v[0])>=128?"\0":'').$v);
    $rsa=$der(48,$integer($n).$integer($e));
    $spki=$der(48,hex2bin('300d06092a864886f70d0101010500').$der(3,"\0".$rsa));
    return "-----BEGIN PUBLIC KEY-----\n".chunk_split(base64_encode($spki),64,"\n")."-----END PUBLIC KEY-----\n";
}
function bs_after_save(object $previous,object $next,$lock): void {
    $keys=[];
    foreach ($next->estimates??[] as $est) {
        if (empty($est->driveFile)) continue;
        $old=bs_estimate($previous,$est->id);
        if (!$old || $old->items!=$est->items) $keys[]=bs_key($est->id);
    }
    if (!$keys) return;
    register_shutdown_function(static function() use ($keys,$lock) {
        ignore_user_abort(true);
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
        foreach ($keys as $key) { try { bs_sync($key); } catch(Throwable $e) { /* Visible in the estimate, retried by the worker. */ } }
    });
}
function bs_check_runner(string $jwt): void {
    $parts=explode('.',$jwt);
    if (count($parts)!==3 || strlen($jwt)>16000) fail(403,'Запрос отклонён.');
    $decode=fn($s)=>base64_decode(strtr($s,'-_','+/'),true);
    $header=json_decode($decode($parts[0])?:'{}',true); $c=json_decode($decode($parts[1])?:'{}',true);
    $repo='Alina65888/living-investigation-board'; $issuer='https://token.actions.githubusercontent.com';
    if (($header['alg']??'')!=='RS256' || !is_string($header['kid']??null) || ($c['iss']??'')!==$issuer ||
        ($c['aud']??'')!=='https://zadachimantckd.ru/api/budget-tick' || ($c['exp']??0)<=time() || ($c['nbf']??0)>time()+15 ||
        ($c['repository']??'')!==$repo || ($c['ref']??'')!=='refs/heads/main' ||
        ($c['workflow_ref']??'')!==$repo.'/.github/workflows/budget-sync.yml@refs/heads/main' ||
        !in_array($c['event_name']??'',['schedule','workflow_dispatch','workflow_run'],true)) fail(403,'Запрос отклонён.');
    $keys=gd_http($issuer.'/.well-known/jwks');
    foreach ($keys['keys']??[] as $key) if ($key['kid']===$header['kid'] && ($key['kty']??'')==='RSA') {
        $pem=bs_rsa_pem($decode($key['n']),$decode($key['e']));
        if (openssl_verify($parts[0].'.'.$parts[1],$decode($parts[2]),$pem,OPENSSL_ALGO_SHA256)===1) return;
    }
    fail(403,'Запрос отклонён.');
}
// Only fixed reason codes and counts may leave the server for the public CI log.
// Detailed errors (including position names) stay in the authenticated estimate.
function bs_tick_reason(Throwable $e): string {
    if (!$e instanceof HttpError) return 'internal';
    $message=$e->getMessage();
    if (str_contains($message,'Подключите Google Диск заново') || str_contains($message,'Сначала подключите Google Диск')) return 'google_connection';
    if (str_contains($message,'Google Docs API')) return 'google_docs_api';
    if (str_contains($message,'закончились') || str_contains($message,'закончилось место')) return 'google_storage';
    if (str_contains($message,'Связь с Google прервалась')) return 'google_network';
    if (preg_match('/Google не выполнил запрос \(HTTP (429|500|502|503|504)\)/u',$message,$m)) return 'google_http_'.$m[1];
    if (str_contains($message,'подписку на изменения')) return 'google_watch';
    if (str_contains($message,'Карточка изменилась во время сверки') || str_contains($message,'Документ изменился во время сохранения')) return 'revision_changed';

    if ($e->status===409 && (str_starts_with($message,'Проверьте привязку') || str_starts_with($message,'Карточка или её год изменились'))) return 'binding_or_access';
    if ($e->status===409 && str_starts_with($message,'Проверьте сумму строки ')) return 'remote_row_amount_mismatch';
    if ($e->status===409 && str_starts_with($message,'Проверьте итог в оригинале. Итог рассчитывается по количеству и цене позиций.')) return 'remote_total_amount_mismatch';
    if ($e->status===409) return 'data_conflict';
    if ($e->status===422) {
        foreach ([
            'Заполните новую или изменённую позицию на сайте'=>'local_incomplete',
            'В смете повторяется идентификатор позиции'=>'local_duplicate_id',
            'В таблице сметы есть вложенный объект'=>'remote_nested_object',
            'В таблице есть объект или предложенная правка'=>'remote_object_or_suggestion',
            'Не удалось определить раздел итоговой строки'=>'remote_total_section',
            'В смете повторяется название раздела'=>'remote_duplicate_section',
            'Проверьте наименование, номер, единицу, количество и цену в строке'=>'remote_invalid_row',
            'В Google Документе дважды указан номер позиции'=>'remote_duplicate_number',
            'Проверьте позиции, итоги разделов и общий итог сметы'=>'remote_missing_totals_or_items',
            'Нужна одна таблица сметы из шести столбцов'=>'remote_table_layout',
            'В выбранном разделе нужна строка-образец'=>'remote_missing_sample',
            'В связанной смете должна остаться хотя бы одна позиция'=>'empty_estimate'
        ] as $prefix=>$reason) if (str_starts_with($message,$prefix)) return $reason;
        return 'invalid_estimate';
    }
    if ($e->status===403 || $e->status===404) return 'binding_or_access';
    if ($e->status>=500) return 'service_error';
    return 'request_error';
}
function bs_tick_budgets(array $rows,callable $sync): array {
    $out=['version'=>1,'checked'=>0,'failed'=>0,'paused'=>0,'reasons'=>[]];
    $failure=static function(string $reason)use(&$out):void {
        $out['failed']++;$out['reasons'][$reason]=($out['reasons'][$reason]??0)+1;
    };
    foreach ($rows as $row) {
        $link=json_decode($row['data'],true);
        if (!is_array($link) || empty($link['id'])) {$failure('invalid_link');continue;}
        // Trash is an intentional pause, not an unsuccessful sync. Never touch its original.
        if (!empty($link['trashPaused'])) {$out['paused']++;continue;}
        // Restored originals still require an explicit review/relink by an administrator.
        if (!empty($link['restorePaused'])) {$failure('restore_review');continue;}
        try {$sync($row['k']);$out['checked']++;}
        catch(Throwable $e) {$failure(bs_tick_reason($e));}
    }
    $out['reasons']=(object)$out['reasons'];
    return $out;
}
function bs_worker(string $path,string $method): void {
    if ($method!=='POST') fail(405,'Используйте POST.');
    if ($path==='/api/budget-tick') bs_check_runner((string)($_SERVER['HTTP_X_BUDGET_RUNNER']??''));
    else {
        $id=$_SERVER['HTTP_X_GOOG_CHANNEL_ID']??'';
        if (!preg_match('/^[a-f0-9-]{36}$/D',$id)) fail(403,'Запрос отклонён.');
        // Google may deliver the registration handshake before files.watch returns. It contains no change.
        if (($_SERVER['HTTP_X_GOOG_RESOURCE_STATE']??'')==='sync') {http_response_code(204); exit;}
        gd_state_table();
        $chan=gd_get('channel:'.$id);
        if (!$chan || $chan['expires']<time() || !hash_equals($chan['resource'],(string)($_SERVER['HTTP_X_GOOG_RESOURCE_ID']??'')) ||
            !hash_equals($chan['hash'],hash('sha256',(string)($_SERVER['HTTP_X_GOOG_CHANNEL_TOKEN']??'')))) fail(403,'Запрос отклонён.');
    }
    if(function_exists('site_backup_snapshot'))site_backup_snapshot('daily');
    gd_state_table();
    $lock=gd_lock();
    try {
        if ($path==='/api/budget-notify') {
            if (gd_get($chan['key'])) {
                try {bs_sync($chan['key']);} catch(HttpError $e) {if ($e->status>=500) throw $e;}
            }
        } else {
            foreach (all("SELECT k,data FROM google_drive_state WHERE k LIKE 'channel:%'") as $r)
                if ((json_decode($r['data'],true)['expires']??0)<time()) q('DELETE FROM google_drive_state WHERE k=?',[$r['k']]);
            foreach(all("SELECT k,data FROM google_drive_state WHERE k LIKE 'contract:%'") as $row){
                if((json_decode($row['data'],true)['state']??'')==='pending')dc_sync($row['k']);
            }
            $summary=bs_tick_budgets(all("SELECT k,data FROM google_drive_state WHERE k LIKE 'budget:%' ORDER BY k"),'bs_sync');
        }
    } finally {flock($lock,LOCK_UN);fclose($lock);}
    if ($path==='/api/budget-tick') {
        header('Cache-Control: no-store');
        send_json($summary,$summary['failed']?503:200);
    }
    http_response_code(204); exit;
}
