<?php
declare(strict_types=1);

const SITE_BACKUP_FORMAT='proektnaya-site-backup';
const SITE_BACKUP_MAX=100*1024*1024;
const SITE_BACKUP_SECTIONS=[
    'workspace'=>['label'=>'Проекты, задачи и календарь','tables'=>['workspace'=>['id','data','revision']]],
    'documents'=>['label'=>'Договоры, ПП, сметы, контрагенты и шаблоны','tables'=>['docs'=>['id','data','revision']]],
    'letters'=>['label'=>'Письма, макеты, подписи и история согласования','tables'=>[
        'letter_templates'=>['id','name','html','defaults_json','orientation','created_by','created_at'],
        'letters'=>['id','template_id','author','title','status','fields_json','revision','approval_json','note','created_at','updated_at'],
        'letter_signatures'=>['email','data_json'],
        'letter_template_signatures'=>['template_id','data_json','revision'],
        'letter_events'=>['id','letter_id','revision','actor','action','note','created_at']]],
    'drive'=>['label'=>'Привязки папок и документов Google Диска','tables'=>['google_drive_state'=>['k','data']]],
    'team'=>['label'=>'Профили участников','tables'=>['users'=>['email','name','role','active','created_at']]],
    'discussions'=>['label'=>'Комментарии, вопросы, уведомления и вложения','tables'=>[
        'problems'=>['id','title','detail','task_id','author','status','response','created_at','updated_at'],
        'problem_requests'=>['problem_id','reason','proposed_date','original_due','decision'],
        'problem_reads'=>['problem_id','email','response_version'],
        'notifications'=>['id','email','message','task_id','created_at','read_at'],
        'thread'=>['id','task_id','author','body','request_id','created_at'],
        'files'=>['id','task_id','name','type','size','author','created_at']]],
    'diplomas'=>['label'=>'Черновики дипломов','tables'=>['festival_diploma_drafts'=>['email','data','revision']]],
];
function site_backup_tables(): array {
    return is_mysql()?array_map(fn($row)=>array_values($row)[0],all('SHOW TABLES')):array_column(all("SELECT name FROM sqlite_master WHERE type='table'"),'name');
}
function site_backup_drive_key(string $key): bool {return preg_match('/^(binding|deal-folder|contract|budget|generated):[a-f0-9]{64}$/D',$key)===1;}
function site_backup_asset_id(string $id): bool {return preg_match('/^[a-zA-Z0-9_-]{1,128}$/D',$id)===1;}
function site_backup_template_references(array $rows): array {
    $ids=[];
    foreach($rows as $row) {
        $docs=$row['data']===null?null:json_decode($row['data']);
        if($row['data']!==null&&!is_object($docs))fail(422,'Не удалось прочитать документы для резервной копии.');
        foreach(dta_references($docs) as $id)$ids[$id]=true;
    }
    $ids=array_keys($ids);sort($ids,SORT_STRING);return $ids;
}
function site_backup_capture(): array {
    $known=site_backup_tables();$sections=[];$assets=[];$bytes=0;
    foreach(SITE_BACKUP_SECTIONS as $name=>$spec) {
        $tables=[];
        foreach($spec['tables'] as $table=>$columns) {
            $rows=in_array($table,$known,true)?all('SELECT '.implode(',',$columns).' FROM '.$table):[];
            if($table==='google_drive_state')$rows=array_values(array_filter($rows,fn($row)=>site_backup_drive_key($row['k'])));
            // Stable sorting also makes the preview fingerprint independent of DB order.
            usort($rows,fn($a,$b)=>strcmp(json_encode($a,JSON_FLAGS),json_encode($b,JSON_FLAGS)));
            $tables[$table]=$rows;$bytes+=strlen(json_encode($rows,JSON_FLAGS));
            if($table==='files')foreach($rows as $row) {
                if(!site_backup_asset_id($row['id']))fail(422,'У вложения недопустимый идентификатор.');
                $path=data_dir().'/files/'.$row['id'];
                if(!is_file($path)||is_link($path))fail(409,'Не найдено вложение «'.$row['name'].'». Копия не создана, чтобы не потерять файл при восстановлении.');
                $raw=@file_get_contents($path,false,null,0,MAX_FILE+1);
                if($raw===false||strlen($raw)>MAX_FILE||strlen($raw)!==(int)$row['size'])
                    fail(409,'Не удалось подтвердить размер вложения «'.$row['name'].'». Сверьте файл на сервере перед созданием копии.');
                $bytes+=strlen($raw)*1.34;
                if($bytes>SITE_BACKUP_MAX)fail(413,'Копия больше 100 МБ. Для полного переноса используйте копию базы и папки данных у хостинга.');
                $assets[]=['id'=>$row['id'],'size'=>strlen($raw),'sha256'=>hash('sha256',$raw),'data'=>base64_encode($raw)];
            }
        }
        $sections[$name]=['tables'=>$tables];
        if($name==='documents') {
            // Staged uploads are not part of the site until docs references them.
            // Keep the active and previous template bytes beside their references,
            // without adding the immutable store to generic table replacement.
            $rows=dta_export(site_backup_template_references($tables['docs']));
            usort($rows,fn($a,$b)=>strcmp($a['id'],$b['id']));
            $sections[$name]['templateAssets']=$rows;
        }
    }
    $backup=['format'=>SITE_BACKUP_FORMAT,'version'=>2,'createdAt'=>now(),'sections'=>$sections,'assets'=>$assets];
    $raw=json_encode($backup,JSON_FLAGS);
    if(strlen($raw)>SITE_BACKUP_MAX)fail(413,'Копия больше 100 МБ. Для полного переноса используйте копию базы и папки данных у хостинга.');
    $backup['digest']=hash('sha256',$raw);return $backup;
}
function site_backup_fingerprint(array $backup): string {return hash('sha256',json_encode([$backup['sections'],$backup['assets']],JSON_FLAGS));}
function site_backup_dir(): string {
    $dir=data_dir().'/backups';
    if(!is_dir($dir)&&!@mkdir($dir,0700,true)&&!is_dir($dir))fail(503,'Не удалось создать защищенную папку резервных копий.');
    if(!is_file($dir.'/.htaccess'))file_put_contents($dir.'/.htaccess',"Require all denied\nDeny from all\n");
    return $dir;
}
function site_backup_store(array $backup,string $reason): string {
    $dir=site_backup_dir();$clock=explode(' ',microtime());$id=gmdate('Ymd-His',(int)$clock[1]).'-'.substr($clock[0],2,6).bin2hex(random_bytes(2));
    $envelope=['reason'=>$reason,'backup'=>$backup];$raw=gzencode(json_encode($envelope,JSON_FLAGS),6);
    if($raw===false||file_put_contents($dir.'/'.$id.'.json.gz.tmp',$raw,LOCK_EX)!==strlen($raw)||!rename($dir.'/'.$id.'.json.gz.tmp',$dir.'/'.$id.'.json.gz')) {if(is_file($dir.'/'.$id.'.json.gz.tmp'))unlink($dir.'/'.$id.'.json.gz.tmp');fail(503,'Не удалось сохранить страховочную копию. Изменение не выполнено.');}
    chmod($dir.'/'.$id.'.json.gz',0600);
    $files=glob($dir.'/*.json.gz')?:[];rsort($files);
    // Keep the 20 most recent complete snapshots. No runtime database/config is deleted.
    foreach(array_slice($files,20) as $old)unlink($old);
    return $id;
}
function site_backup_snapshot(string $reason='daily',bool $force=false,bool $transactionOpen=false): ?string {
    $dir=null;$lock=null;
    try {
        $dir=site_backup_dir();$marker=$dir.'/daily-'.gmdate('Y-m-d');
        if(!$force&&is_file($marker))return null;
        $lock=@fopen($dir.'/snapshot.lock','c');
        if(!$lock)fail(503,'Не удалось открыть папку резервных копий. Проверьте права на запись.');
        if(!flock($lock,LOCK_EX|LOCK_NB)) {if($force)fail(503,'Резервная копия сейчас создается. Повторите действие.');return null;}
        if(!$force&&is_file($marker))return null;
        $pdo=db();$own=!$transactionOpen&&!$pdo->inTransaction();
        if($own)$pdo->beginTransaction();
        try {$backup=site_backup_capture();if($own)$pdo->commit();}catch(Throwable $e){if($own&&$pdo->inTransaction())$pdo->rollBack();throw $e;}
        $id=site_backup_store($backup,$reason);
        file_put_contents($marker,$id,LOCK_EX);
        foreach(glob($dir.'/daily-*')?:[] as $old)if($old!==$marker)unlink($old);
        if(is_file($dir.'/last-error.json'))unlink($dir.'/last-error.json');
        return $id;
    } catch(Throwable $e) {
        if($force)throw $e;
        error_log('Site backup: '.$e->getMessage());
        // Reporting an optional backup failure must not throw another error and
        // turn an otherwise valid document/workspace save into a failed request.
        try {
            if(is_string($dir)&&is_dir($dir))@file_put_contents($dir.'/last-error.json',json_encode(['at'=>now(),'message'=>$e instanceof HttpError?$e->getMessage():'Не удалось создать автоматическую копию. Проверьте место и доступ к папке данных.'],JSON_FLAGS),LOCK_EX);
        } catch(Throwable) {}
        return null;
    } finally {if(is_resource($lock)){flock($lock,LOCK_UN);fclose($lock);}}
}
function site_backup_has_removals(?object $before,object $after,array $collections): bool {
    foreach($collections as $key) {
        $ids=[];foreach($after->$key??[] as $row)if(is_object($row)&&isset($row->id))$ids[(string)$row->id]=true;
        foreach($before->$key??[] as $row)if(is_object($row)&&isset($row->id)&&!isset($ids[(string)$row->id]))return true;
    }
    return false;
}
function site_backup_validate(mixed $value): array {
    $backup=is_object($value)?json_decode(json_encode($value,JSON_FLAGS),true):$value;
    if(!is_array($backup)||($backup['format']??'')!==SITE_BACKUP_FORMAT||!in_array($backup['version']??0,[1,2],true))fail(422,'Нужна полная резервная копия «Проектной» версии 1 или 2.');
    $digest=$backup['digest']??'';unset($backup['digest']);
    if(!is_string($digest)||!hash_equals(hash('sha256',json_encode($backup,JSON_FLAGS)),$digest))fail(422,'Контрольная сумма копии не совпадает. Файл поврежден или был изменен.');
    if(strlen(json_encode($backup,JSON_FLAGS))>SITE_BACKUP_MAX)fail(413,'Резервная копия больше 100 МБ.');
    if(!is_array($backup['sections']??null)||array_diff(array_keys($backup['sections']),array_keys(SITE_BACKUP_SECTIONS))||!is_array($backup['assets']??null))fail(422,'Некорректный состав резервной копии.');
    foreach($backup['sections'] as $section=>$content) {
        $allowed=SITE_BACKUP_SECTIONS[$section]['tables'];$tables=$content['tables']??null;
        if(!is_array($tables)||array_diff(array_keys($tables),array_keys($allowed))||array_diff(array_keys($allowed),array_keys($tables)))fail(422,'В разделе копии не хватает таблиц.');
        foreach($tables as $table=>$rows) {
            if(!is_array($rows)||!array_is_list($rows))fail(422,'Некорректная таблица в копии.');
            $seen=[];
            foreach($rows as $row) {
                if(!is_array($row)||array_diff(array_keys($row),$allowed[$table])||array_diff($allowed[$table],array_keys($row)))fail(422,'Некорректные поля таблицы '.$table.'.');
                foreach($row as $key=>$v)if($v!==null&&!is_scalar($v))fail(422,'Некорректное значение в таблице '.$table.'.');
                $id=(string)$row[$allowed[$table][0]].($table==='problem_reads'?'|'.$row['email']:'');
                if($id===''||isset($seen[$id]))fail(422,'В копии повторяются идентификаторы записей.');$seen[$id]=true;
                if($table==='google_drive_state'&&!site_backup_drive_key((string)$row['k']))fail(422,'Копия содержит служебные ключи подключения.');
                foreach($row as $key=>$v)if(($key==='data'||str_ends_with($key,'_json'))&&$v!==null&&json_decode((string)$v)===null&&trim((string)$v)!=='null')fail(422,'Некорректные данные JSON в копии.');
                if(in_array($table,['workspace','docs'],true)&&((int)$row['id']!==1||($row['data']!==null&&!is_object(json_decode($row['data'])))))fail(422,'Некорректная основная запись базы.');
                if($table==='users'&&(!filter_var($row['email'],FILTER_VALIDATE_EMAIL)||!in_array($row['role'],['admin','member'],true)||!in_array((int)$row['active'],[0,1],true)))fail(422,'Некорректный профиль участника.');
                if($table==='files'&&(!site_backup_asset_id((string)$row['id'])||(int)$row['size']<0))fail(422,'Некорректное вложение в копии.');
            }
        }
        if($section==='documents') {
            $references=site_backup_template_references($tables['docs']);
            if($backup['version']===1) {
                if($references||array_key_exists('templateAssets',$content))fail(422,'Копия версии 1 должна содержать шаблоны внутри документов, без ссылок на отдельные файлы.');
            } else {
                $rows=$content['templateAssets']??null;
                if(!is_array($rows)||!array_is_list($rows))fail(422,'В копии не хватает файлов шаблонов документов.');
                $seen=[];
                foreach($rows as $row) {
                    if(!is_array($row))fail(422,'Некорректный файл шаблона в копии.');
                    $checked=dta_validate_row($row);
                    if(isset($seen[$checked['id']]))fail(422,'В копии повторяются файлы шаблонов.');
                    $seen[$checked['id']]=$checked['bytes'];
                }
                $present=array_keys($seen);sort($present,SORT_STRING);
                if($references!==$present)fail(422,'Состав файлов шаблонов не соответствует документам. Восстановление отменено.');
                foreach($tables['docs'] as $row)foreach(dta_reference_entries($row['data']===null?null:json_decode($row['data'])) as $entry) {
                    if(isset($entry->bytes)&&$entry->bytes!==$seen[$entry->asset])fail(422,'Размер шаблона в документах не совпадает с файлом в копии. Восстановление отменено.');
                }
            }
        }
    }
    $assets=[];$bytes=0;
    foreach($backup['assets'] as $asset) {
        if(!is_array($asset)||!site_backup_asset_id((string)($asset['id']??''))||isset($assets[$asset['id']])||!is_string($asset['data']??null))fail(422,'Некорректное вложение резервной копии.');
        $raw=base64_decode($asset['data'],true);
        if($raw===false||strlen($raw)!==($asset['size']??-1)||strlen($raw)>MAX_FILE||!hash_equals(hash('sha256',$raw),(string)($asset['sha256']??'')))fail(422,'Вложение повреждено. Восстановление отменено.');
        $bytes+=strlen($raw);if($bytes>SITE_BACKUP_MAX)fail(413,'Вложения копии слишком большие.');$assets[$asset['id']]=$asset;
    }
    $files=$backup['sections']['discussions']['tables']['files']??[];
    foreach($files as $row)if(!isset($assets[$row['id']])||(int)$row['size']!==$assets[$row['id']]['size'])fail(422,'В копии не хватает вложений или не совпадает их размер.');
    if(count($files)!==count($assets))fail(422,'В копии есть вложения без описания.');
    $backup['digest']=$digest;return $backup;
}
function site_backup_summary(array $backup): array {
    $sections=[];
    foreach($backup['sections'] as $key=>$section) {
        $counts=[];foreach($section['tables'] as $name=>$rows)$counts[$name]=count($rows);
        if($key==='workspace') {$d=json_decode($section['tables']['workspace'][0]['data']??'null');$counts=['projects'=>count($d->projects??[]),'tasks'=>count($d->tasks??[]),'events'=>count($d->events??[])];}
        if($key==='documents') {$d=json_decode($section['tables']['docs'][0]['data']??'null');$counts=['deals'=>count($d->deals??[]),'parties'=>count($d->parties??[]),'estimates'=>count($d->estimates??[]),'paymentOrders'=>count($d->paymentOrders??[]),'templates'=>count((array)($d->templates??[]))];if(!empty($section['templateAssets']))$counts['templateAssets']=count($section['templateAssets']);}
        $sections[]=['id'=>$key,'label'=>SITE_BACKUP_SECTIONS[$key]['label'],'counts'=>$counts];
    }
    return ['createdAt'=>$backup['createdAt'],'sections'=>$sections,'backupDigest'=>$backup['digest'],'attachments'=>count($backup['assets'])];
}
function site_backup_pause_drive(): void {
    foreach(all("SELECT k,data FROM google_drive_state WHERE k LIKE 'contract:%' OR k LIKE 'budget:%'") as $row) {
        $link=json_decode($row['data'],true);if(!is_array($link))continue;
        if(str_starts_with($row['k'],'contract:')) {$link['state']='blocked';$link['message']='Данные восстановлены из копии. Сверьте оригинал на Google Диске и привяжите его заново.';unset($link['pending'],$link['pendingRows']);}
        else {$link['restorePaused']=true;$link['error']='Данные восстановлены из копии. Сверьте смету на Диске и привяжите оригинал заново.';unset($link['channel']);}
        gd_put($row['k'],$link);
    }
}
function site_backup_rollback_attachments(array $replaced): bool {
    $ok=true;
    foreach($replaced as $id=>$old) {
        $target=data_dir().'/files/'.$id;
        // Keep the previous bytes in staging if the filesystem won't restore
        // them. Renaming over the new file avoids a window with neither version.
        if($old!==null) {
            if(!@rename($old,$target))$ok=false;
        } elseif(is_file($target)&&!@unlink($target)) {
            $ok=false;
        }
    }
    return $ok;
}
function site_backup_restore(array $backup,array $sections,string $fingerprint,array $me): array {
    if(!$sections||count(array_filter($sections,'is_string'))!==count($sections)||array_diff($sections,array_keys($backup['sections'])))fail(422,'Выберите разделы из загруженной копии.');
    $sections=array_values(array_unique($sections));
    // Create optional tables before starting the transaction (MySQL DDL commits).
    gd_state_table();letters_migrate(db(),is_mysql());
    $long=is_mysql()?'LONGTEXT':'TEXT';q("CREATE TABLE IF NOT EXISTS festival_diploma_drafts (email VARCHAR(191) PRIMARY KEY,data $long,revision INT NOT NULL DEFAULT 0)");
    $lock=gd_lock();$pdo=db();$staged=[];$replaced=[];$restoreId=uid();$stageDir=site_backup_dir().'/restore-'.$restoreId;
    $transactionOpen=false;$keepStage=false;
    try {
        if(is_mysql())$pdo->beginTransaction();else $pdo->exec('BEGIN IMMEDIATE');
        $transactionOpen=true;
        if(is_mysql()) {
            $tables=[];foreach(SITE_BACKUP_SECTIONS as $spec)foreach($spec['tables'] as $table=>$columns)$tables[$table]=$columns[0];ksort($tables);
            foreach($tables as $table=>$primary)q('SELECT '.$primary.' FROM '.$table.' FOR UPDATE');
        }
        $current=site_backup_capture();
        if(!hash_equals(site_backup_fingerprint($current),$fingerprint))fail(409,'После проверки копии данные на сайте изменились. Проверьте копию еще раз перед восстановлением.');
        $snapshotId=site_backup_store($current,'before-restore');
        // Assets and their docs references commit together. Existing immutable
        // assets, including those outside this backup, are never removed.
        if(in_array('documents',$sections,true))dta_import($backup['sections']['documents']['templateAssets']??[]);
        if(in_array('discussions',$sections,true)) {
            if(!mkdir($stageDir,0700,true)&&!is_dir($stageDir))fail(503,'Не удалось подготовить восстановление вложений.');
            foreach($backup['assets'] as $asset) {
                $raw=base64_decode($asset['data'],true);$path=$stageDir.'/'.$asset['id'];
                if(file_put_contents($path,$raw,LOCK_EX)!==strlen($raw))fail(503,'Не удалось подготовить вложение. Восстановление отменено.');
                chmod($path,0600);$staged[$asset['id']]=$path;
            }
        }
        foreach($sections as $section)foreach($backup['sections'][$section]['tables'] as $table=>$rows) {
            $columns=SITE_BACKUP_SECTIONS[$section]['tables'][$table];
            if($table==='users') {
                // Passwords, sessions and the current administrator's access never
                // come from an imported file. New profiles need a password reset.
                foreach($rows as $row) {
                    if($row['email']===$me['email'])continue;
                    $existing=one('SELECT email FROM users WHERE email=?',[$row['email']]);
                    if($existing)q('UPDATE users SET name=?,role=?,active=? WHERE email=?',[$row['name'],$row['role'],$row['active'],$row['email']]);
                    else q('INSERT INTO users (email,name,role,active,must_change,created_at) VALUES (?,?,?,0,1,?)',[$row['email'],$row['name'],$row['role'],$row['created_at']]);
                }
                continue;
            }
            if(in_array($table,['workspace','docs'],true)) {
                $old=one('SELECT revision FROM '.$table.' WHERE id=1');$revision=(int)$old['revision']+1;$row=$rows[0]??['data'=>null];
                if($table==='docs')dta_validate_references($row['data']===null?null:json_decode($row['data']));
                q('UPDATE '.$table.' SET data=?,revision=? WHERE id=1',[$row['data'],$revision]);
                if($table==='workspace') {q('DELETE FROM workspace_revisions');ws_record_revision($revision,$row['data']);}
                if($table==='docs')q('DELETE FROM document_mutations');
                continue;
            }
            if($table==='google_drive_state') {
                foreach(all('SELECT k FROM google_drive_state') as $old)if(site_backup_drive_key($old['k']))q('DELETE FROM google_drive_state WHERE k=?',[$old['k']]);
            } else q('DELETE FROM '.$table);
            foreach($rows as $row) {
                if($table==='letter_templates') {$clean=letter_sanitize($row['html']);$row['html']=$clean['html'];}
                q('INSERT INTO '.$table.' ('.implode(',',$columns).') VALUES ('.implode(',',array_fill(0,count($columns),'?')).')',array_map(fn($column)=>$row[$column],$columns));
            }
        }
        if(in_array('drive',$sections,true)||in_array('documents',$sections,true))site_backup_pause_drive();
        foreach($staged as $id=>$path) {
            $target=data_dir().'/files/'.$id;$old=$stageDir.'/'.$id.'.previous';
            if(is_file($target)) {
                if(!@rename($target,$old))fail(503,'Не удалось сохранить прежнее вложение.');
                $replaced[$id]=$old;
            }
            if(!@rename($path,$target))fail(503,'Не удалось восстановить вложение.');
            if(!array_key_exists($id,$replaced))$replaced[$id]=null;
        }
        is_mysql()?$pdo->commit():$pdo->exec('COMMIT');
        return ['ok'=>true,'sections'=>$sections,'snapshotId'=>$snapshotId,'reconnectDrive'=>in_array('drive',$sections,true)||in_array('documents',$sections,true)];
    } catch(Throwable $e) {
        $rolledBack=true;
        try {
            if($transactionOpen) {
                if(is_mysql()) {
                    if($pdo->inTransaction())$rolledBack=$pdo->rollBack();
                } else {
                    $rolledBack=$pdo->exec('ROLLBACK')!==false;
                }
            }
        } catch(Throwable) {
            $rolledBack=false;
        }
        if(!$rolledBack||!site_backup_rollback_attachments($replaced)) {
            $keepStage=true;
            error_log('Site backup: incomplete restore rollback '.$restoreId.', snapshot '.($snapshotId??'unavailable').', original error code '.$e->getCode());
            fail(503,'Не удалось завершить откат восстановления. Обратитесь к администратору сервера и сообщите номер операции '.$restoreId.'.');
        }
        throw $e;
    } finally {
        if(!$keepStage) {
            foreach(glob($stageDir.'/*')?:[] as $file)if(is_file($file))unlink($file);
            if(is_dir($stageDir))rmdir($stageDir);
        }
        flock($lock,LOCK_UN);fclose($lock);
    }
}
function site_backup_routes(string $path,string $method,array $me): void {
    require_admin($me);
    gd_state_table();letters_migrate(db(),is_mysql());
    $long=is_mysql()?'LONGTEXT':'TEXT';q("CREATE TABLE IF NOT EXISTS festival_diploma_drafts (email VARCHAR(191) PRIMARY KEY,data $long,revision INT NOT NULL DEFAULT 0)");
    if($path==='/api/backup'&&$method==='GET') {
        $pdo=db();$pdo->beginTransaction();
        try {$backup=site_backup_capture();$pdo->commit();}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
        header('Content-Disposition: attachment; filename="Proektnaya-'.gmdate('Y-m-d').'.json"');send_json($backup);
    }
    if($path==='/api/backup/snapshots'&&$method==='GET') {
        $rows=[];foreach(glob(site_backup_dir().'/*.json.gz')?:[] as $file)$rows[]=['id'=>basename($file,'.json.gz'),'bytes'=>filesize($file),'createdAt'=>gmdate('c',filemtime($file))];
        usort($rows,fn($a,$b)=>strcmp($b['id'],$a['id']));$error=is_file(site_backup_dir().'/last-error.json')?json_decode(file_get_contents(site_backup_dir().'/last-error.json'),true):null;send_json(['snapshots'=>$rows,'lastError'=>$error]);
    }
    if($path==='/api/backup/snapshot'&&$method==='GET') {
        $id=(string)($_GET['id']??'');if(!preg_match('/^\d{8}-\d{6}-[a-f0-9]{10}$/D',$id))fail(400,'Некорректный номер копии.');
        $file=site_backup_dir().'/'.$id.'.json.gz';if(!is_file($file))fail(404,'Копия не найдена.');
        $raw=gzdecode(file_get_contents($file));$envelope=$raw===false?null:json_decode($raw,true);
        if(!isset($envelope['backup']))fail(500,'Не удалось прочитать копию.');send_json($envelope['backup']);
    }
    if($method!=='POST')fail(405,'Используйте POST.');
    if((int)($_SERVER['CONTENT_LENGTH']??0)>SITE_BACKUP_MAX+1024*1024)fail(413,'Копия больше 100 МБ.');
    $limit=trim((string)ini_get('post_max_size'));$postLimit=(int)$limit;if(preg_match('/([KMG])$/i',$limit,$m))$postLimit*=1024**(['K'=>1,'M'=>2,'G'=>3][strtoupper($m[1])]);
    if($postLimit>0&&(int)($_SERVER['CONTENT_LENGTH']??0)>$postLimit)fail(413,'На хостинге установлен предел загрузки '.round($postLimit/1024/1024,1).' МБ. Увеличьте post_max_size в настройках PHP для этой копии.');
    $body=read_json(SITE_BACKUP_MAX+1024*1024);$backup=site_backup_validate($body->backup??null);
    if($path==='/api/backup/preview') {
        $pdo=db();$pdo->beginTransaction();
        try {$fingerprint=site_backup_fingerprint(site_backup_capture());$pdo->commit();}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
        send_json(site_backup_summary($backup)+['currentFingerprint'=>$fingerprint]);
    }
    if($path==='/api/backup/restore') {
        if(($body->confirm??false)!==true||($body->backupDigest??'')!==$backup['digest']||!is_string($body->currentFingerprint??null)||!is_array($body->sections??null))fail(422,'Сначала проверьте копию и подтвердите выбранные разделы.');
        send_json(site_backup_restore($backup,$body->sections,$body->currentFingerprint,$me));
    }
    fail(404,'Не найдено');
}
