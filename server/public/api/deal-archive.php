<?php
declare(strict_types=1);

const DC_NATIVE='application/vnd.google-apps.document';
function dc_key(string $deal): string {return 'contract:'.hash('sha256',$deal);}
function dc_links(): array {
    $out=[];
    foreach(all("SELECT data FROM google_drive_state WHERE k LIKE 'contract:%'") as $row){
        $l=json_decode($row['data'],true);
        $out[]=['deal'=>$l['deal'],'party'=>$l['party']??'','file'=>$l['file'],'state'=>$l['state'],'archiveName'=>$l['archiveName']??'','message'=>$l['message']??'',
            'canReview'=>dc_reviewable($l),'reviewedWithDifferences'=>!empty($l['reviewedWithDifferences'])];
    }
    return $out;
}
function dc_find($rows,string $id): ?object {
    foreach($rows??[] as $row)if(($row->id??'')===$id)return $row;
    return null;
}
function dc_year(object $deal): string {
    return !empty($deal->projectBinding->folderId)&&$deal->projectBinding->folderId===($deal->folderId??'')
        ? (string)$deal->projectBinding->year : substr((string)($deal->date??''),0,4);
}
function dc_context(object $b): array {
    $row=one('SELECT data,revision FROM docs WHERE id=1');
    if(($b->revision??null)!==(int)$row['revision'])fail(409,'Карточка изменилась. Обновите страницу перед привязкой или сохранением.');
    $docs=json_decode($row['data']);
    $d=dc_find($docs->deals??[],(string)($b->deal??''));
    if(!$d||empty($d->folderId)||$d->folderId!==($b->project??'')||dc_year($d)!==($b->year??''))fail(409,'Проверьте проект и год этой сделки.');
    $key=gd_project_binding_key($d->folderId,$b->year,$docs->folders??[]);
    $binding=gd_get($key);
    if(!$binding)fail(409,'Привяжите папку года в карточке проекта.');
    $party=dc_find($docs->parties??[],(string)($d->executorId??''));
    if(!$party)fail(400,'Выберите контрагента.');
    return [$d,$party,$binding];
}
function dc_child(string $parent,string $name): string {
    $name=trim($name);
    if($name===''||strlen($name)>650||preg_match('/[\x00-\x1f]/',$name))fail(400,'Проверьте название папки контрагента.');
    $escaped=str_replace(["\\","'"],["\\\\","\\'"],$name);
    $q="'$parent' in parents and trashed=false and mimeType='application/vnd.google-apps.folder' and name='$escaped'";
    $found=gd_api('files',['q'=>$q,'fields'=>'nextPageToken,incompleteSearch,files(id,capabilities(canAddChildren))','pageSize'=>2,'supportsAllDrives'=>'true','includeItemsFromAllDrives'=>'true']);
    if(!empty($found['incompleteSearch']))fail(503,'Google ещё не завершил поиск папки. Повторите сохранение.');
    if(count($found['files']??[])>1||!empty($found['nextPageToken']))fail(409,'На Диске несколько папок «'.$name.'» в одном месте. Дайте нужной папке уникальное название.');
    if($f=$found['files'][0]??null){
        if(empty($f['capabilities']['canAddChildren']))fail(403,'Нет права добавлять документы в папку «'.$name.'».');
        return $f['id'];
    }
    $f=gd_http('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id','POST',
        json_encode(['name'=>$name,'mimeType'=>'application/vnd.google-apps.folder','parents'=>[$parent]],JSON_FLAGS),
        ['Authorization: Bearer '.gd_token(),'Content-Type: application/json']);
    if(empty($f['id']))fail(502,'Google не подтвердил создание папки.');
    return $f['id'];
}
function dc_destination(object $deal,object $party,string $yearFolder,array $path): string {
    $personal=($party->kind??'')==='npd';
    if(count($path)!==($personal?2:1)||($personal&&$path[0]!=='СЗН')||!is_string(end($path)))fail(400,'Проверьте папку контрагента.');
    $key='deal-folder:'.hash('sha256',$yearFolder.':'.$deal->id);
    $bound=gd_get($key);
    $override=trim((string)($deal->archiveFolderName??''));
    $leaf=end($path);
    if($override!==''&&$override!==$leaf)fail(409,'Название папки изменилось. Обновите страницу.');
    if(($bound['party']??'')===$party->id&&($bound['override']??'')===$override){
        // A renamed destination is still the same directory. Validate the
        // parent chain before any creation, including the СЗН category.
        $existing=gd_live_meta($bound['folder']);
        if($existing){
            $parent=$yearFolder;
            if($personal){
                $category=gd_live_meta($bound['parent']);
                if(!$category||$category['name']!=='СЗН'||!in_array($yearFolder,$category['parents']??[],true))
                    fail(409,'Папка СЗН перемещена или переименована. Проверьте путь.');
                $parent=$category['id'];
            }
            if($bound['parent']!==$parent||($existing['mimeType']??'')!=='application/vnd.google-apps.folder'||
                !in_array($parent,$existing['parents']??[],true)||empty($existing['capabilities']['canAddChildren'])||
                (!$personal&&$existing['name']==='СЗН'))fail(409,'Папка комплекта перемещена или недоступна. Проверьте ее на Диске.');
            return $existing['id'];
        }
        if(!empty($bound['selected'])||!empty($bound['name'])||!empty(gd_get(dc_key($deal->id))['file']))
            fail(409,'Привязанная папка недоступна. Выберите существующую папку.');
    }
    if(!$bound&&$override===''){
        $contract=gd_get(dc_key($deal->id));
        if(($contract['folder']??'')===$yearFolder&&($contract['party']??'')===$party->id&&!empty($contract['archiveName']))
            fail(409,'Проверьте папку связанного договора или выберите ее по ссылке перед выгрузкой.');
    }
    if(!$personal&&$leaf==='СЗН')fail(409,'Папка СЗН предназначена для самозанятых.');
    $parent=$personal?dc_child($yearFolder,'СЗН'):$yearFolder;
    $folder=dc_child($parent,$leaf);
    gd_put($key,['folder'=>$folder,'parent'=>$parent,'party'=>$party->id,'override'=>$override]);
    return $folder;
}
function dc_paragraphs($p): array {
    if(!is_array($p)||!$p||count($p)>5500||strlen(json_encode($p,JSON_FLAGS))>1250000)fail(422,'Не удалось подготовить текст договора.');
    foreach($p as $s)if(!is_string($s))fail(422,'Некорректный текст договора.');
    return $p;
}
// Google may serialize the same named fields in a different order. The order
// of lists (paragraphs, runs, table cells etc.) is always significant.
function dc_order_fields(array &$value): void {
    if(!array_is_list($value))ksort($value,SORT_STRING);
    foreach($value as &$child)if(is_array($child))dc_order_fields($child);
}
function dc_stamp(array $doc,bool $legacy=false): string {
    unset($doc['revisionId']);
    // Google periodically issues new URLs for unchanged inline images.
    array_walk_recursive($doc,static function(&$v,$k){if($k==='contentUri'||$k==='thumbnailUri')$v='';});
    if(!$legacy)dc_order_fields($doc);
    return ($legacy?'':'v2:').hash('sha256',json_encode($doc,JSON_FLAGS));
}
function dc_stamp_matches(string $stamp,array $doc): bool {
    return hash_equals($stamp,dc_stamp($doc,!str_starts_with($stamp,'v2:')));
}
function dc_document(string $file): array {
    $doc=gd_http('https://docs.googleapis.com/v1/documents/'.$file.'?includeTabsContent=true','GET',null,['Authorization: Bearer '.gd_token()]);
    if(empty($doc['revisionId'])||count($doc['tabs']??[])!==1||!empty($doc['tabs'][0]['childTabs']))fail(409,'Для синхронизации нужен договор с одной вкладкой Google Документа.');
    return $doc;
}
function dc_bind(object $deal,array $binding,string $file,array $source,array $rows): array {
    $key=dc_key($deal->id);$current=gd_get($key);
    if($current&&$current['file']!==$file)fail(409,'К этой сделке уже привязан другой договор.');
    if($current)return $current;
    foreach(dc_links() as $other)if($other['file']===$file)fail(409,'Этот оригинал уже связан с другой сделкой.');
    foreach(all("SELECT data FROM google_drive_state WHERE k LIKE 'budget:%'") as $row)
        if((json_decode($row['data'],true)['file']??'')===$file)fail(409,'Этот файл уже связан со сметой.');
    $meta=bs_file_in_folder($file,$binding['folder']);
    $doc=dc_document($file);
    $link=['deal'=>$deal->id,'party'=>$deal->executorId,'project'=>$deal->folderId,'year'=>dc_year($deal),'folder'=>$binding['folder'],
        'file'=>$file,'account'=>gd_get('connection')['account']??'','source'=>$source,'rows'=>$rows,'version'=>$meta['version']??'','stamp'=>dc_stamp($doc),'state'=>'ready'];
    $parent=$meta['parents'][0]??'';
    if($parent!==''&&$parent!==$binding['folder']){
        $leaf=gd_folder($parent);$base=$leaf['parents'][0]??'';
        $snapshot=json_decode(one('SELECT data FROM docs WHERE id=1')['data']);
        $person=dc_find($snapshot->parties??[],$deal->executorId);
        $matches=$base===$binding['folder']&&($person->kind??'')!=='npd';
        if(!$matches&&($person->kind??'')==='npd'&&$base!==''&&$base!==$binding['folder']){
            $category=gd_folder($base);
            $matches=$category['name']==='СЗН'&&in_array($binding['folder'],$category['parents']??[],true);
        }
        if($matches){
            $link['archiveName']=$leaf['name'];
            gd_put('deal-folder:'.hash('sha256',$binding['folder'].':'.$deal->id),
                ['folder'=>$parent,'parent'=>$base,'party'=>$deal->executorId,'override'=>trim($deal->archiveFolderName??'')]);
        }
    }
    gd_put($key,$link);
    q('DELETE FROM google_drive_state WHERE k=?',['contract-create:'.hash('sha256',$deal->id)]);
    return $link;
}
function dc_reviewable(array $link): bool {
    return ($link['state']??'')==='blocked'&&!empty($link['file'])&&empty($link['trashPaused']);
}

// Both phases run under the existing admin-only Drive lock. The preview is
// read-only. Confirmation acknowledges precisely the two versions displayed.
function dc_review(object $b,array $me,bool $confirm): array {
    [$deal,$party,$binding]=dc_context($b);
    $key=dc_key($deal->id);$link=gd_get($key);
    if(!$link||!dc_reviewable($link)||$link['deal']!==$deal->id||$link['file']!==($b->file??'')
        ||$link['party']!==$party->id||$link['project']!==$deal->folderId||$link['year']!==dc_year($deal)
        ||$link['folder']!==$binding['folder'])fail(409,'Статус или привязка договора изменились. Откройте карточку заново.');
    $source=dc_paragraphs($b->paragraphs??null);
    $rows=$b->rows??null;
    if(!is_array($rows)||!array_is_list($rows))fail(422,'Проверьте спецификацию договора.');
    foreach($rows as $row){
        if(!is_array($row)||!array_is_list($row))fail(422,'Проверьте строки спецификации.');
        foreach($row as $cell){
            if(!is_array($cell)||!array_is_list($cell))fail(422,'Проверьте ячейки спецификации.');
            foreach($cell as $i)if(!is_int($i)||!isset($source[$i]))fail(422,'Проверьте текст спецификации.');
        }
    }
    $meta=bs_source($link);
    $doc=dc_document($link['file']);
    $version=$meta['version']??'';
    if($version===''||($doc['documentId']??'')!==$link['file']||($meta['id']??'')!==$link['file']
        ||$version!==(gd_api('files/'.$link['file'],['fields'=>'version','supportsAllDrives'=>'true'])['version']??''))
        fail(409,'Файл изменился во время сверки. Проверьте его заново.');
    $remote=[];dc_remote_paragraphs($doc['tabs'][0]['documentTab']['body']['content']??[],$remote);
    $localText=dc_normal(implode(' ',$source));$driveText=dc_normal(implode(' ',array_column($remote,'text')));
    if($driveText===''||$localText==='')fail(409,'Не удалось прочитать текст обеих версий. Сверка остановлена.');
    $matches=$localText===$driveText;
    $stamp=dc_stamp($doc);
    $snapshot=hash('sha256',json_encode([$b->revision,$link,$source,$rows,$version,$stamp,$me['email']],JSON_FLAGS));
    if(!$confirm)return ['snapshot'=>$snapshot,'sameText'=>$matches,'siteText'=>$matches?'':$localText,'driveText'=>$matches?'':$driveText];
    if(!is_string($b->snapshot??null)||!hash_equals($snapshot,$b->snapshot))
        fail(409,'После открытия сверки договор изменился. Сравните версии еще раз.');
    if(!$matches&&($b->keepDifferences??null)!==true)fail(409,'Тексты различаются. Проверьте ручные правки перед подтверждением.');
    // Preserve all Drive edits. Future edits still go through dc_operations
    // and the normal version guard. Never replay the stale pending changes.
    $link['source']=$source;$link['rows']=$rows;$link['version']=$version;$link['stamp']=$stamp;
    $link['reviewedAt']=now();$link['reviewedBy']=$me['email'];$link['reviewedWithDifferences']=!$matches;
    $link['state']='ready';unset($link['pending'],$link['pendingRows'],$link['message']);
    gd_put($key,$link);
    return ['contractLinks'=>dc_links()];
}
function dc_routes(string $path): void {
    $b=read_json();
    if($path==='/api/google-drive/contract-unlink'){
        $key=dc_key((string)($b->deal??''));$link=gd_get($key);
        if(!$link||$link['file']!==($b->file??''))fail(409,'Привязка уже изменилась.');
        q('DELETE FROM google_drive_state WHERE k=?',[$key]);
    }else{
        [$deal,,$binding]=dc_context($b);
        if(!preg_match('~^https://docs\.google\.com/document/(?:u/\d+/)?d/([A-Za-z0-9_-]{10,160})(?:[/#?].*)?$~D',trim((string)($b->url??'')),$m))fail(400,'Вставьте ссылку на Google Документ договора.');
        dc_bind($deal,$binding,$m[1],dc_paragraphs($b->paragraphs??null),$b->rows??[]);
    }
    send_json(['contractLinks'=>dc_links()]);
}

// A save commits its generated text and the deal in the same DB transaction.
function dc_inputs(?object $docs,string $id): array {
    $d=dc_find($docs->deals??[],$id);
    if(!$d)return [];
    return [$d,dc_find($docs->folders??[],(string)($d->folderId??'')),dc_find($docs->parties??[],(string)($d->customerId??'')),dc_find($docs->parties??[],(string)($d->executorId??'')),$docs->templates??null];
}
// A soft-deleted document keeps the identity of its Drive originals and any
// in-flight native creation reservation. Only a legacy hard deletion detaches it.
function dc_in_trash(?object $docs,string $kind,string $id): bool {
    foreach($docs->documentTrash??[] as $entry)if(is_object($entry)&&($entry->kind??'')===$kind&&($entry->entityId??'')===$id)return true;
    return false;
}
function dc_pause_for_trash(string $key,bool $restored=false): void {
    $link=gd_get($key);if(!$link)return;
    if(str_starts_with($key,'contract:')) {
        $link['state']='blocked';unset($link['pending'],$link['pendingRows']);
        $link['message']=$restored?'Договор восстановлен из корзины. Сверьте оригинал на Google Диске и привяжите его заново.':'Договор находится в корзине. Синхронизация с Google Диском приостановлена.';
    } else {
        $link['restorePaused']=true;
        $link['error']=$restored?'Смета восстановлена из корзины. Сверьте оригинал на Google Диске и привяжите его заново.':'Смета находится в корзине. Синхронизация с Google Диском приостановлена.';
    }
    if($restored)unset($link['trashPaused']);else $link['trashPaused']=true;
    gd_put($key,$link);
}
// Runs in the same documents CAS transaction under the shared Drive lock.
function dc_forget_deleted(?object $before,object $next): void {
    $keys=[];
    $deals=array_column($next->deals??[],null,'id');
    foreach($before->deals??[] as $d)if(is_array($next->deals??null)&&!isset($deals[$d->id])){
        if(dc_in_trash($next,'deal',$d->id)){dc_pause_for_trash(dc_key($d->id));continue;}
        $keys[]=dc_key($d->id);
        $keys[]='contract-create:'.hash('sha256',$d->id);
        $folder=gd_get('binding:'.hash('sha256',($d->folderId??'').':'.dc_year($d)))['folder']??'';
        if($folder!=='')$keys[]='deal-folder:'.hash('sha256',$folder.':'.$d->id);
    }
    $estimates=array_column($next->estimates??[],null,'id');
    foreach($before->estimates??[] as $e)if(is_array($next->estimates??null)&&!isset($estimates[$e->id])){
        if(dc_in_trash($next,'estimate',$e->id)){dc_pause_for_trash(bs_key($e->id));continue;}
        $keys[]=bs_key($e->id);
    }
    // Restoring records does not resume a pending write from before deletion.
    // Keep the original file/folder IDs until the user checks and rebinds them.
    foreach($before->documentTrash??[] as $entry) {
        if(!is_object($entry)||!is_string($entry->entityId??null))continue;
        $id=$entry->entityId;
        if(($entry->kind??'')==='deal'&&isset($deals[$id])&&!dc_in_trash($next,'deal',$id))dc_pause_for_trash(dc_key($id),true);
        if(($entry->kind??'')==='estimate'&&isset($estimates[$id])&&!dc_in_trash($next,'estimate',$id))dc_pause_for_trash(bs_key($id),true);
    }
    foreach($keys as $key)q('DELETE FROM google_drive_state WHERE k=?',[$key]);
}
function dc_stage(?object $before,object $next,?object $updates): array {
    $jobs=[];
    foreach(all("SELECT k,data FROM google_drive_state WHERE k LIKE 'contract:%'") as $r){
        $l=json_decode($r['data'],true);$id=$l['deal'];$entry=$updates->{$id}??null;$d=dc_find($next->deals??[],$id);
        if(dc_in_trash($next,'deal',$id)){dc_pause_for_trash($r['k']);continue;}
        if(!empty($l['trashPaused'])&&$d){dc_pause_for_trash($r['k'],true);continue;}
        if(!$d||($d->folderId??'')!==$l['project']||dc_year($d)!==$l['year']||($d->executorId??'')!==$l['party']){
            $l['state']='blocked';$l['message']='Изменился проект, год или контрагент. Проверьте привязку оригинала.';unset($l['pending']);
        }elseif($l['state']==='blocked'){continue;}
        elseif(!$entry&&dc_inputs($before,$id)==dc_inputs($next,$id)){continue;}
        elseif(!$entry||!empty($entry->error)){
            unset($l['pending']);$l['state']='waiting';$l['message']=$entry->error??'Для подготовки договора откройте обновлённую версию сайта.';
        }else{
            $source=dc_paragraphs($entry->paragraphs??null);
            if($source===$l['source']){unset($l['pending'],$l['message']);$l['state']='ready';}
            else{$l['pending']=$source;$l['pendingRows']=$entry->rows??[];$l['state']='pending';$l['message']='Изменения сохранены на сайте и ожидают отправки в Google Документ.';$jobs[]=$r['k'];}
        }
        gd_put($r['k'],$l);
    }
    return $jobs;
}
function dc_remote_paragraphs(array $content,array &$result): void {
    foreach($content as $el){
        if(isset($el['paragraph'])){
            $text='';$simple=true;
            foreach($el['paragraph']['elements']??[] as $run){
                if(!isset($run['textRun']['content'])){$simple=false;break;}
                $text.=$run['textRun']['content'];
            }
            if($simple)$result[]=['text'=>preg_replace('/\n$/D','',$text),'at'=>$el['startIndex']??0];
        }
        foreach($el['table']['tableRows']??[] as $row)foreach($row['tableCells'] as $cell)dc_remote_paragraphs($cell['content'],$result);
    }
}
function dc_units(string $s): int {
    return strlen(iconv('UTF-8','UTF-16LE',$s))/2;
}
function dc_normal(string $s): string {return trim(preg_replace('/[\s\x{00a0}]+/u',' ',$s));}
// Recognize the numbered specification rows from the site's actual Word template.
// Require an unambiguous table, including every existing cell, before changing its shape.
function dc_plan_rows(array &$old,array &$next,array $oldRows,array $newRows,array $tab,array &$remote): array {
    if(count($oldRows)===count($newRows))return [];
    if(!$oldRows||!$newRows)fail(409,'Для изменения спецификации нужна хотя бы одна строка-образец.');
    $matches=[];
    foreach($tab['documentTab']['body']['content'] as $table){
        $rows=$table['table']['tableRows']??[];
        foreach($rows as $start=>$row){
            $fits=true;
            foreach($oldRows as $n=>$shape){
                $cells=$rows[$start+$n]['tableCells']??[];
                if(count($cells)!==count($shape)){$fits=false;break;}
                foreach($cells as $c=>$cell){
                    $parts=[];dc_remote_paragraphs($cell['content'],$parts);
                    $want=implode(' ',array_map(fn($idx)=>$old[$idx],$shape[$c]));
                    if(dc_normal(implode(' ',array_column($parts,'text')))!==dc_normal($want)){$fits=false;break 2;}
                }
            }
            if($fits)$matches[]=[$table,$start];
        }
    }
    if(count($matches)!==1)fail(409,'Таблица в оригинале отличается от спецификации на сайте. Проверьте её перед обновлением.');
    [$table,$start]=$matches[0];$rows=$table['table']['tableRows'];$groups=[];
    $tabId=$tab['tabProperties']['tabId'];$location=fn($n)=>['tableStartLocation'=>['index'=>$table['startIndex'],'tabId'=>$tabId],'rowIndex'=>$start+$n,'columnIndex'=>0];
    if(count($oldRows)>count($newRows)){
        for($n=count($newRows);$n<count($oldRows);$n++){
            $row=$rows[$start+$n];$groups[]=[$row['startIndex'],[['deleteTableRow'=>['tableCellLocation'=>$location($n)]]]];
            foreach($oldRows[$n] as $cell)foreach($cell as $i)unset($old[$i]);
            $remote=array_filter($remote,fn($p)=>$p['at']<$row['startIndex']||$p['at']>=$row['endIndex']);
        }
    }else{
        $n=count($oldRows)-1;$anchor=$rows[$start+$n]['endIndex'];
        // Insert after the same anchor in reverse so the resulting rows keep the site's order.
        for($r=count($newRows)-1;$r>$n;$r--){
            if(count($newRows[$r])!==count($oldRows[$n]))fail(409,'Изменилось число столбцов спецификации.');
            $ops=[['insertTableRow'=>['tableCellLocation'=>$location($n),'insertBelow'=>true]]];
            for($c=count($newRows[$r])-1;$c>=0;$c--){
                $indices=$newRows[$r][$c];$text=implode("\n",array_map(fn($i)=>$next[$i],$indices));
                if($text!=='')$ops[]=['insertText'=>['location'=>['index'=>$anchor+2+2*$c,'tabId'=>$tabId],'text'=>$text]];
                foreach($indices as $i)unset($next[$i]);
            }
            $groups[]=[$anchor,$ops];
        }
    }
    $old=array_values($old);$next=array_values($next);
    return $groups;
}
function dc_operations(array $old,array $next,array $doc,array $oldRows=[],array $newRows=[]): array {
    $tab=$doc['tabs'][0];$tabId=$tab['tabProperties']['tabId'];$remote=[];
    dc_remote_paragraphs($tab['documentTab']['body']['content'],$remote);
    $groups=dc_plan_rows($old,$next,$oldRows,$newRows,$tab,$remote);
    if(count($old)!==count($next))fail(409,'Изменилась структура шаблона договора. Сверьте его с оригиналом.');
    $sources=[];$targets=[];$edits=[];
    foreach($old as $i=>$p)$sources[dc_normal($p)][]=$i;
    $remote=array_values($remote);
    foreach($remote as $r=>$p)$targets[dc_normal($p['text'])][]=$r;
    foreach($old as $i=>$before){
        if($before===$next[$i])continue;
        $text=dc_normal($before);$matching=$targets[$text]??[];
        $r=null;
        if($text!==''&&count($matching)===1&&count($sources[$text])===1)$r=$matching[0];
        else{
            // Use adjacent nonempty paragraphs to distinguish repeated numbers or empty cells.
            $scores=[];
            foreach($matching as $candidate){
                $score=0;
                foreach([-2,-1,1,2] as $step){
                    $neighbour=dc_normal($old[$i+$step]??'');
                    if($neighbour!==''&&isset($remote[$candidate+$step])&&dc_normal($remote[$candidate+$step]['text'])===$neighbour)$score+=3-abs($step);
                }
                if($score)$scores[$candidate]=$score;
            }
            if($scores){$best=array_keys($scores,max($scores),true);if(count($best)===1)$r=$best[0];}
            if($r===null&&$text!==''&&count($matching)===count($sources[$text])&&
               count(array_unique(array_map(fn($position)=>$next[$position],$sources[$text])))===1)
                $r=$matching[array_search($i,$sources[$text],true)];
        }
        if($r===null)fail(409,'Формулировка в оригинале отличается от шаблона. Сверьте договор на сайте и на Диске.');
        $p=$remote[$r];
        // Edit only changed characters so neighbouring styled runs and table cells survive.
        $was=preg_split('//u',$p['text'],-1,PREG_SPLIT_NO_EMPTY);
        $now=preg_split('//u',$next[$i],-1,PREG_SPLIT_NO_EMPTY);
        $start=0;$limit=min(count($was),count($now));
        while($start<$limit&&$was[$start]===$now[$start])$start++;
        $end=0;while($end<$limit-$start&&$was[count($was)-1-$end]===$now[count($now)-1-$end])$end++;
        $at=$p['at']+dc_units(implode('',array_slice($was,0,$start)));
        $del=dc_units(implode('',array_slice($was,$start,count($was)-$start-$end)));
        $insert=implode('',array_slice($now,$start,count($now)-$start-$end));
        if($del||$insert!=='')$edits[]=[$at,$del,$insert];
    }
    foreach($edits as [$at,$del,$insert]){
        $requests=[];
        if($del)$requests[]=['deleteContentRange'=>['range'=>['startIndex'=>$at,'endIndex'=>$at+$del,'tabId'=>$tabId]]];
        if($insert!=='')$requests[]=['insertText'=>['location'=>['index'=>$at,'tabId'=>$tabId],'text'=>$insert]];
        $groups[]=[$at,$requests];
    }
    usort($groups,fn($a,$b)=>$b[0]<=>$a[0]);
    $requests=[];foreach($groups as [, $ops])array_push($requests,...$ops);
    return $requests;
}
function dc_sync(string $key): void {
    $l=gd_get($key);if(($l['state']??'')!=='pending')return;
    try{
        $meta=bs_source($l);
        $doc=dc_document($l['file']);
        if((!empty($l['version'])&&$l['version']!==($meta['version']??''))||!dc_stamp_matches($l['stamp'],$doc))fail(409,'Обновление остановлено. Договор изменили на Google Диске. Сверьте обе версии.');
        $ops=dc_operations($l['source'],$l['pending'],$doc,$l['rows']??[],$l['pendingRows']??[]);
        if($ops){
            $res=bs_docs_api($l['file'],['writeControl'=>['requiredRevisionId'=>$doc['revisionId']],'requests'=>$ops]);
            $meta=bs_source($l);$after=dc_document($l['file']);
            if(empty($res['writeControl']['requiredRevisionId'])||$after['revisionId']!==$res['writeControl']['requiredRevisionId'])
                fail(409,'Версия оригинала изменилась во время записи. Проверьте результат на Диске.');
            $l['stamp']=dc_stamp($after);$l['version']=$meta['version']??'';
        }
        $l['source']=$l['pending'];$l['rows']=$l['pendingRows']??[];unset($l['pending'],$l['pendingRows']);$l['state']='ready';$l['message']='Последние изменения сохранены в связанном Google Документе.';
    }catch(Throwable $e){
        $permanent=$e instanceof HttpError&&$e->status<500;
        $l['state']=$permanent?'blocked':'pending';
        $l['message']=($permanent?'Синхронизация приостановлена. ':'Изменения на сайте сохранены. Отправка будет повторена. ').$e->getMessage();
    }
    gd_put($key,$l);
}
function dc_after_save(array $jobs,$lock): void {
    if(!$jobs)return;
    register_shutdown_function(static function()use($jobs,$lock){
        ignore_user_abort(true);
        if(function_exists('fastcgi_finish_request'))fastcgi_finish_request();
        foreach($jobs as $key)dc_sync($key);
    });
}
