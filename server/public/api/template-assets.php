<?php
declare(strict_types=1);

// Template bodies are immutable and addressed by their exact SHA-256. A failed
// documents CAS may leave an unused body, but never changes the active template.
// The browser validates the Office package before upload and again when read;
// this store never decompresses, executes or serves its contents as active HTML.
const DTA_MAX_BYTES=4*1024*1024;
const DTA_MIME='application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function dta_valid_id(mixed $id): bool {return is_string($id)&&preg_match('/^[a-f0-9]{64}$/D',$id)===1;}
function dta_reference_entries(?object $docs): array {
    $templates=$docs->templates??null;if($templates===null||$templates===[])return [];
    if(!is_object($templates))fail(422,'Некорректный список шаблонов.');
    $entries=[];
    $visit=static function(mixed $entry,int $depth)use(&$visit,&$entries):void {
        if($entry===null)return;
        if(!is_object($entry)||$depth>16)fail(422,'Некорректная история шаблона.');
        if(property_exists($entry,'asset')) {
            if(!dta_valid_id($entry->asset))fail(422,'Некорректная ссылка на файл шаблона.');
            if(property_exists($entry,'data'))fail(422,'У шаблона одновременно указаны файл и встроенные данные. Повторно загрузите шаблон.');
            if(property_exists($entry,'bytes')&&(!is_int($entry->bytes)||$entry->bytes<1||$entry->bytes>DTA_MAX_BYTES))fail(422,'Некорректный размер файла шаблона.');
            $entries[]=$entry;
        }
        if(property_exists($entry,'previous'))$visit($entry->previous,$depth+1);
    };
    foreach(get_object_vars($templates) as $entry)$visit($entry,0);
    return $entries;
}
function dta_references(?object $docs): array {
    $ids=array_values(array_unique(array_map(static fn($entry)=>$entry->asset,dta_reference_entries($docs))));sort($ids,SORT_STRING);return $ids;
}
function dta_validate_row(array $row,int $status=422): array {
    $columns=['id','payload','bytes','created_at'];
    if(array_diff(array_keys($row),$columns)||array_diff($columns,array_keys($row))||!dta_valid_id($row['id']??null)
        ||!is_string($row['payload']??null)||strlen($row['payload'])>4*(int)ceil(DTA_MAX_BYTES/3)
        ||(!is_int($row['bytes']??null)&&!(is_string($row['bytes']??null)&&ctype_digit($row['bytes'])))
        ||(int)$row['bytes']<1||(int)$row['bytes']>DTA_MAX_BYTES
        ||!is_string($row['created_at']??null)||!preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/D',$row['created_at']))fail($status,'Некорректные данные файла шаблона.');
    $raw=base64_decode($row['payload'],true);
    if($raw===false||strlen($raw)!==(int)$row['bytes']||!hash_equals($row['id'],hash('sha256',$raw)))fail($status,'Файл шаблона поврежден: размер или контрольная сумма не совпадают.');
    return ['id'=>$row['id'],'payload'=>base64_encode($raw),'bytes'=>(int)$row['bytes'],'created_at'=>$row['created_at']];
}
function dta_export(array $ids): array {
    $rows=[];$ids=array_values(array_unique($ids));sort($ids,SORT_STRING);
    foreach($ids as $id) {
        if(!dta_valid_id($id))fail(422,'Некорректная ссылка на файл шаблона.');
        $row=one('SELECT id,payload,bytes,created_at FROM document_template_assets WHERE id=?',[$id]);
        if(!$row)fail(409,'Не найден сохраненный файл шаблона. Повторно загрузите его перед сохранением или созданием копии.');
        $rows[]=dta_validate_row($row,409);
    }
    return $rows;
}
function dta_import(array $rows): void {
    // Validate the entire batch before inserting anything. The caller owns any
    // restore transaction, including its rollback; no DDL is performed here.
    $clean=[];
    foreach($rows as $row) {
        if(!is_array($row))fail(422,'Некорректные данные файла шаблона.');
        $value=dta_validate_row($row);$clean[$value['id']]=$value;
    }
    foreach($clean as $id=>$row) {
        $existing=one('SELECT id,payload,bytes,created_at FROM document_template_assets WHERE id=?',[$id]);
        if($existing&&dta_validate_row($existing,409)['payload']!==$row['payload'])fail(409,'Сохраненный файл шаблона не совпадает с контрольной суммой.');
    }
    foreach($clean as $row) {
        q((is_mysql()?'INSERT IGNORE':'INSERT OR IGNORE').' INTO document_template_assets (id,payload,bytes,created_at) VALUES (?,?,?,?)',array_values($row));
        // A simultaneous identical upload is harmless. Never replace an asset.
        $stored=one('SELECT id,payload,bytes,created_at FROM document_template_assets WHERE id=?'.(is_mysql()?' FOR UPDATE':''),[$row['id']]);
        if(!$stored||dta_validate_row($stored,409)['payload']!==$row['payload'])fail(409,'Не удалось подтвердить сохранение файла шаблона.');
    }
}
function dta_validate_references(?object $docs): void {
    $known=[];
    foreach(dta_reference_entries($docs) as $entry) {
        // Bodies are immutable and verified at upload/import, binary GET and
        // backup. An ordinary autosave only needs existence and size metadata.
        $row=$known[$entry->asset]??=one('SELECT id,bytes FROM document_template_assets WHERE id=?'.(is_mysql()?' FOR UPDATE':''),[$entry->asset]);
        if(!$row)fail(409,'Не найден сохраненный файл шаблона. Повторно загрузите его перед сохранением.');
        if((int)$row['bytes']<1||(int)$row['bytes']>DTA_MAX_BYTES||(isset($entry->bytes)&&$entry->bytes!==(int)$row['bytes']))fail(409,'Размер сохраненного шаблона не совпадает. Повторно загрузите файл.');
    }
}
function dta_upload(string $raw): array {
    $size=strlen($raw);
    if($size<1)fail(422,'Файл шаблона пуст.');
    if($size>DTA_MAX_BYTES)fail(413,'Подготовленный файл шаблона превышает 4 МБ. Уменьшите изображения или встроенные шрифты.');
    $id=hash('sha256',$raw);
    dta_import([['id'=>$id,'payload'=>base64_encode($raw),'bytes'=>$size,'created_at'=>now()]]);
    return ['asset'=>$id,'bytes'=>$size];
}
function dta_routes(string $path,string $method,array $me): never {
    require_admin($me);
    if($path==='/api/docs/template-assets'&&$method==='POST') {
        if(($_SERVER['HTTP_X_HQ_TEMPLATE']??'')!=='1'||strtolower(trim(explode(';',$_SERVER['CONTENT_TYPE']??'')[0]))!==DTA_MIME)fail(415,'Отправьте подготовленный шаблон в формате DOCX.');
        if((int)($_SERVER['CONTENT_LENGTH']??0)>DTA_MAX_BYTES)fail(413,'Подготовленный файл шаблона превышает 4 МБ. Уменьшите изображения или встроенные шрифты.');
        $stream=fopen('php://input','rb');if(!$stream)fail(400,'Не удалось прочитать файл шаблона.');
        try {$raw=stream_get_contents($stream,DTA_MAX_BYTES+1);}finally{fclose($stream);}
        if($raw===false)fail(400,'Не удалось прочитать файл шаблона.');
        if((int)($_SERVER['CONTENT_LENGTH']??0)>0&&strlen($raw)<min((int)$_SERVER['CONTENT_LENGTH'],DTA_MAX_BYTES+1))fail(400,'Файл шаблона загружен не полностью. Повторите загрузку.');
        send_json(dta_upload($raw));
    }
    if(preg_match('~^/api/docs/template-assets/([a-f0-9]{64})$~D',$path,$matches)&&$method==='GET') {
        $row=one('SELECT id,payload,bytes,created_at FROM document_template_assets WHERE id=?',[$matches[1]]);
        if(!$row)fail(404,'Файл шаблона не найден. Повторно загрузите его.');
        $row=dta_validate_row($row,409);$raw=base64_decode($row['payload'],true);
        header('Content-Type: '.DTA_MIME);header('Content-Length: '.strlen($raw));
        header('Content-Disposition: attachment; filename="template-'.$row['id'].'.docx"');
        header('Cache-Control: no-store');header('X-Content-Type-Options: nosniff');echo $raw;exit;
    }
    fail($method==='GET'?404:405,$method==='GET'?'Файл шаблона не найден.':'Метод не поддерживается.');
}
