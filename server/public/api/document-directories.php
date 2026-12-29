<?php
declare(strict_types=1);

// These operations only read metadata from Drive. The selected IDs and display
// names are local to the application. Never call dc_child() from a picker.
function dr_children(string $parent): array {
    $parent=gd_id($parent);
    $args=['q'=>"'$parent' in parents and trashed=false and mimeType='application/vnd.google-apps.folder'",
        'fields'=>'nextPageToken,incompleteSearch,files(id,name,capabilities(canAddChildren))',
        'pageSize'=>500,'orderBy'=>'name_natural','supportsAllDrives'=>'true','includeItemsFromAllDrives'=>'true'];
    $rows=[];
    do {
        $page=gd_api('files',$args);
        if(!empty($page['incompleteSearch']))fail(503,'Google не завершил поиск папок. Повторите проверку.');
        foreach($page['files']??[] as $file)$rows[]=['id'=>$file['id'],'name'=>$file['name'],'writable'=>!empty($file['capabilities']['canAddChildren'])];
        $args['pageToken']=$page['nextPageToken']??'';
        if($args['pageToken']&&count($rows)>=2500)fail(409,'Слишком много папок. Укажите точную ссылку.');
    }while($args['pageToken']);
    return $rows;
}

function dr_category(string $yearFolder,bool $personal): string {
    if(!$personal)return $yearFolder;
    $found=array_values(array_filter(dr_children($yearFolder),fn($f)=>$f['name']==='СЗН'));
    if(count($found)!==1)fail(409,$found?'Найдено несколько папок СЗН. Проверьте папку года.':'В выбранном году нет папки СЗН.');
    return $found[0]['id'];
}

function dr_check_leaf(array $leaf,string $parent,bool $personal): void {
    if(($leaf['mimeType']??'')!=='application/vnd.google-apps.folder'||!empty($leaf['trashed'])||
        !in_array($parent,$leaf['parents']??[],true)||(!$personal&&$leaf['name']==='СЗН'))
        fail(409,'Папка контрагента находится вне выбранного раздела. Проверьте проект и год.');
    if(empty($leaf['capabilities']['canAddChildren']))fail(403,'Нет права сохранять файлы в этой папке.');
}

function dr_browse(object $b): array {
    $folder=gd_inside_root(gd_id((string)($b->parent??GD_ROOT)));
    return ['id'=>$folder['id'],'name'=>$folder['name'],'choices'=>dr_children($folder['id'])];
}

function dr_directory(object $b): array {
    $action=$b->action??'inspect';
    if(!in_array($action,['inspect','list','select'],true))fail(400,'Проверьте действие.');
    $key=gd_binding_key((string)($b->project??''),(string)($b->year??''));
    $binding=gd_get($key);
    if(!$binding||$binding['folder']!==($b->yearFolder??''))fail(409,'Привязка папки года изменилась. Обновите страницу.');
    $year=gd_inside_root($binding['folder']);
    $project=['id'=>$year['id'],'name'=>$year['name']];
    if(($binding['name']??'')!==$year['name'])gd_put($key,array_replace($binding,['name'=>$year['name']]));
    if(empty($b->deal))return ['project'=>$project];
    [$deal,$party]=dc_context($b);
    $personal=($party->kind??'')==='npd';
    $parent=dr_category($year['id'],$personal);
    $key='deal-folder:'.hash('sha256',$year['id'].':'.$deal->id);
    $old=gd_get($key);
    $custom=trim((string)($deal->archiveFolderName??''));
    $link=gd_get(dc_key($deal->id));
    $sameLink=$link&&($link['party']??'')===$party->id&&($link['project']??'')===$deal->folderId
        &&($link['year']??'')===dc_year($deal)&&($link['folder']??'')===$year['id'];
    $sameParty=($old['party']??null)===$party->id;
    $bound=$sameParty&&($old['override']??'')===$custom?($old['folder']??''):'';
    $revision=hash('sha256',json_encode([$old,$link['file']??'', $parent],JSON_FLAGS));
    if($action==='list'){
        return ['previous'=>$revision,'current'=>$bound,'choices'=>array_values(array_filter(dr_children($parent),
            fn($f)=>$personal||$f['name']!=='СЗН'))];
    }
    if($action==='select'&&($b->previous??'')!==$revision)fail(409,'Привязка изменилась. Откройте список еще раз.');
    $folder=$action==='select'?gd_id((string)($b->folder??'')):$bound;
    // Recover a historical binding only from the verified document parent.
    // Do not infer an ID from a name or change a manual destination.
    if(!$folder&&$sameLink&&empty($old)&&!$custom){
        $meta=gd_live_meta($link['file']);
        if($meta&&($meta['parents'][0]??'')!==$year['id']&&($meta['parents'][0]??'')!==$parent)$folder=$meta['parents'][0]??'';
    }
    if(!$folder)return ['project'=>$project,'folder'=>null];
    $leaf=gd_live_meta($folder);
    if(!$leaf)fail(409,'Прежняя папка недоступна. Выберите существующую папку.');
    dr_check_leaf($leaf,$parent,$personal);
    if($action==='select'&&($b->name??null)!==$leaf['name'])fail(409,'Папка переименована. Выберите ее повторно.');
    $next=['folder'=>$folder,'parent'=>$parent,'party'=>$party->id,'override'=>$custom,'name'=>$leaf['name']];
    if($action==='select')$next['selected']=true;
    elseif(!empty($old['selected']))$next['selected']=true;
    $updateName=$sameLink&&($link['archiveName']??'')!==$leaf['name'];
    if($old!=$next||$updateName){
        db()->beginTransaction();
        try {
            gd_put($key,$next);
            if($updateName){$link['archiveName']=$leaf['name'];gd_put(dc_key($deal->id),$link);}
            db()->commit();
        }catch(Throwable $e){db()->rollBack();throw $e;}
    }
    return ['project'=>$project,'folder'=>['id'=>$folder,'name'=>$leaf['name']]];
}
