<?php
declare(strict_types=1);

function gd_upload_type(string $name): string {
    $ext=strtolower(pathinfo($name,PATHINFO_EXTENSION));
    $types=['docx'=>'application/vnd.openxmlformats-officedocument.wordprocessingml.document','xlsx'=>'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','xls'=>'application/vnd.ms-excel'];
    // This is a Drive metadata title, never a local filesystem path. A literal
    // slash in a contract number is valid here and must survive the upload.
    if(!isset($types[$ext])||strlen($name)>600||preg_match('/[\x00-\x1f\x7f\\\\]/',$name))fail(400,'Недопустимое имя документа.');
    return $types[$ext];
}

function gd_multipart(string $boundary,array $meta,string $type,string $bytes): string {
    return implode("\r\n",['--'.$boundary,'Content-Type: application/json; charset=UTF-8','',json_encode($meta,JSON_FLAGS),
        '--'.$boundary,'Content-Type: '.$type,'',$bytes,'--'.$boundary.'--','']);
}
function gd_upload_matches(string $query): array {
    $result=gd_api('files',['q'=>$query,'fields'=>'nextPageToken,incompleteSearch,files(id,webViewLink)','pageSize'=>100,'supportsAllDrives'=>'true','includeItemsFromAllDrives'=>'true']);
    if(!empty($result['incompleteSearch'])||!empty($result['nextPageToken']))fail(503,'Google ещё не завершил поиск файла. Повторите сохранение.');
    return $result['files']??[];
}
function gd_session_url(string $url): string {
    $u=parse_url($url);
    if(($u['scheme']??'')!=='https'||!in_array($u['host']??'',['www.googleapis.com','content.googleapis.com'],true)
        ||isset($u['user'])||isset($u['pass'])||isset($u['port'])||!str_starts_with($u['path']??'','/upload/drive/'))
        fail(502,'Google не вернул адрес для продолжения загрузки.');
    return $url;
}
function gd_uploaded_file(string $key,array $state,string $body): array {
    $file=json_decode($body,true);
    if(!is_string($file['id']??null)||!preg_match('/^[A-Za-z0-9_-]{10,200}$/D',$file['id']))fail(502,'Google обрабатывает файл. Повторите сохранение, чтобы проверить результат.');
    $state['file']=$file['id'];unset($state['session'],$state['bytes']);
    gd_put($key,$state);
    return $file;
}
function gd_upload_contract(string $key,array $state,array $meta,string $raw,string $type,array $source,array $rows,string $name,bool $nativeTitleOnly=false): array {
    $auth='Authorization: Bearer '.gd_token();
    $account=gd_get('connection')['account']??'';
    $target=$meta['parents'][0];
    if(isset($state['session'])){
        if($state['parent']!==$target||$state['account']!==$account)fail(409,'Во время загрузки изменилась папка или учётная запись. Проверьте прежнюю папку и привяжите готовый договор по ссылке.');
        $url=gd_session_url(gd_decrypt($state['session']));
        $length=(int)$state['size'];
        [$status,$headers,$body]=gd_request($url,'PUT','',[$auth,'Content-Length: 0','Content-Range: bytes */'.$length]);
        if($status===200||$status===201)return gd_uploaded_file($key,$state,$body);
        if($status===308){
            $first=0;
            if(isset($headers['range'])){
                if(!preg_match('/^bytes=0-(\d+)$/Di',$headers['range'],$m)||($first=(int)$m[1]+1)>=$length)fail(503,'Google завершает загрузку. Повторите сохранение, чтобы проверить файл.');
            }
            $raw=gd_decrypt($state['bytes']);
            if(strlen($raw)!==$length)fail(500,'Не удалось прочитать сохранённую версию договора.');
        }elseif($status===404||$status===410){
            // The caller has just searched for the permanent contract marker under the Drive lock.
            unset($url);
        }else{gd_response($url,$status,$body);fail(502,'Не удалось проверить состояние загрузки.');}
    }
    if(!isset($url)){
        // This also recovers reservations from the old malformed multipart uploader.
        $names=$nativeTitleOnly?[$meta['name']]:array_unique([$name,substr($name,0,-5),$meta['name']]);
        $parts=array_map(static fn($v)=>"name='".str_replace(["\\","'"],["\\\\","\\'"],$v)."'", $names);
        if(gd_upload_matches("'$target' in parents and trashed=false and (".implode(' or ',$parts).")"))
            fail(409,'В папке уже есть файл с таким названием. Для готового Google Документа выберите «Привязать существующий Google Документ».');
        $url='https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,webViewLink';
        $length=strlen($raw);$first=0;
        [$status,$headers,$body]=gd_request($url,'POST',json_encode($meta,JSON_FLAGS),[$auth,'Content-Type: application/json; charset=UTF-8',
            'X-Upload-Content-Type: '.$type,'X-Upload-Content-Length: '.$length]);
        gd_response($url,$status,$body);
        $url=gd_session_url($headers['location']??'');
        // Save before sending bytes. A retry can finish even if the site draft has since changed.
        $state=['parent'=>$target,'account'=>$account,'session'=>gd_encrypt($url),'bytes'=>gd_encrypt($raw),'size'=>$length,'source'=>$source,'rows'=>$rows];
        gd_put($key,$state);
    }
    [$status,,$body]=gd_request($url,'PUT',substr($raw,$first),[$auth,'Content-Type: '.$type,'Content-Length: '.($length-$first),
        'Content-Range: bytes '.$first.'-'.($length-1).'/'.$length]);
    if($status===200||$status===201)return gd_uploaded_file($key,$state,$body);
    if($status===308)fail(503,'Google принял часть файла. Повторное сохранение продолжит загрузку с этого места.');
    gd_response($url,$status,$body);
    fail(502,'Google не подтвердил сохранение документа.');
}
