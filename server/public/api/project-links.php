<?php
declare(strict_types=1);

// Site-only administration. The client supplies IDs, not a rewritten copy of the
// database. Use the same admin checks, Drive lock, revision, snapshot and trash
// format as /api/docs. No generator or Google write jobs run on this route.
function pl_plan(object $data,object $workspace,object $b): array {
    $folder=dc_find($data->folders??[],(string)($b->project??''));
    $board=dc_find($workspace->projects??[],(string)($b->board??''));
    $year=(string)($b->year??'');
    if(!$folder||!$board||!preg_match('/^\d{4}$/D',$year))fail(409,'Выберите карточку, год и действующий проект задач.');
    $oldId=(string)($b->duplicate??'');
    $old=$oldId!==''?dc_find($data->folders,$oldId):null;
    if($oldId!==''&&(!$old||$oldId===$folder->id||$old->organization!==$folder->organization))
        fail(409,'Для сравнения нужна другая карточка той же организации.');
    if($old&&dc_find($workspace->projects??[],$oldId)&&$oldId!==$board->id)
        fail(409,'Устаревшая карточка относится к другому проекту задач.');
    foreach($data->folders as $f){
        if($f->id===$folder->id||$f->id===$oldId){
            if(!empty($f->workspaceProjectId)&&$f->workspaceProjectId!==$board->id)
                fail(409,'Карточка уже связана с другим проектом задач.');
        }elseif(($f->workspaceProjectId??'')===$board->id||$f->id===$board->id)
            fail(409,'У проекта задач уже есть другая карточка документов. Проверьте ее перед привязкой.');
    }
    $working=[];$obsolete=[];$budgets=[];$payments=[];$years=[];$linked=false;
    foreach($data->deals??[] as $d){
        $retiring=$old&&($d->folderId??'')===$oldId;
        if(!$retiring&&(($d->folderId??'')!==$folder->id||dc_year($d)!==$year))continue;
        if(!empty($d->projectId)&&$d->projectId!==$board->id)
            fail(409,'Договор № '.($d->number??'').' связан с другим проектом задач.');
        if(!empty($d->taskId)&&(dc_find($workspace->tasks??[],$d->taskId)->projectId??null)!==$board->id)
            fail(409,'Проверьте связь договора № '.($d->number??'').' с отдельной задачей.');
        if($retiring){
            $linked=$linked||($d->projectId??'')===$board->id;
            $obsolete[$d->id]=$d;
            $years[]=dc_year($d);
            if(!empty($d->paymentNumber)&&empty($d->paymentRemoved))fail(409,'У старого договора есть реквизиты ПП.');
        }else $working[$d->id]=$d;
    }
    foreach($data->paymentOrders??[] as $p){
        if($old&&(isset($obsolete[$p->dealId??''])||($p->folderId??'')===$oldId||
            ($p->source->deal->folderId??'')===$oldId||isset($obsolete[$p->source->deal->id??''])))
            fail(409,'В выбранном дубликате есть ПП. Его документы защищены.');
        if(isset($working[$p->dealId??'']))$payments[]=$p;
    }
    if($old){
        if((int)($data->paymentSchemaVersion??0)<2||!$working||!$payments||(!$linked&&($old->workspaceProjectId??'')!==$board->id))
            fail(409,'Для переноса нужна рабочая карточка с ПП и дубликат, связанный с этим проектом задач.');
        foreach($data->estimates??[] as $e)if(($e->folderId??'')===$oldId){$budgets[$e->id]=$e;$years[]=(string)($e->year??'');}
        foreach($data->paymentOrders??[] as $p){
            $snapshot=$p->source->deal??null;
            if($snapshot)foreach(array_merge([$snapshot],$snapshot->items??[]) as $line)
                if(isset($budgets[$line->estimateId??'']))fail(409,'Старая смета указана в платежном поручении.');
        }
        foreach($data->deals??[] as $d)if(!isset($obsolete[$d->id])){
            foreach(array_merge([$d],$d->items??[]) as $line)
                if(isset($budgets[$line->estimateId??'']))fail(409,'Старая смета используется в другой карточке.');
        }
    }
    $binding=$folder->organization==='МАНТ'?gd_get(gd_project_binding_key($folder->id,$year,$data->folders)):[];
    $summary=['name'=>$folder->name,'code'=>$folder->code??'','board'=>$board->name,'year'=>$year,
        'drive'=>$binding['folder']??'','deals'=>count($working),'payments'=>count($payments),
        'orders'=>array_map(fn($p)=>$p->paymentNumber??'б/н',$payments),
        'amount'=>array_sum(array_map(fn($p)=>(int)round((float)str_replace(',','.',str_replace(' ','',(string)($p->paymentAmount??0)))*100),$payments))/100,
        'duplicate'=>$old->name??'','oldDeals'=>count($obsolete),'oldEstimates'=>count($budgets),
        'oldYears'=>array_values(array_unique($years)),'oldNumbers'=>array_values(array_map(fn($d)=>$d->number??'б/н',$obsolete))];
    return compact('summary','folder','board','working','old','obsolete','budgets');
}

function pl_apply(object $data,array $plan,string $actor): void {
    ['folder'=>$folder,'board'=>$board,'working'=>$working,'old'=>$old,'obsolete'=>$obsolete,'budgets'=>$budgets]=$plan;
    $at=now();$data->documentHistory??=[];$data->documentTrash??=[];
    $record=function($kind,$entry,$label,$trash=false)use($data,$actor,$at,$old,$board){
        $year=$kind==='deal'?dc_year($entry):(string)($entry->year??'');
        $event=['id'=>uid(),'actor'=>$actor,'at'=>$at,'kind'=>$kind,'entityId'=>$entry->id,'label'=>$label,
            'folderId'=>$entry->folderId??$entry->id,'year'=>$year,'action'=>$trash?'trashed':'updated','fields'=>[]];
        if($trash){
            if(dc_in_trash($data,$kind,$entry->id))fail(409,'В корзине уже есть запись с таким номером. Обновите страницу.');
            $related=$kind==='deal'?['paymentOrders'=>[]]:($kind==='estimate'?['estimateLinks'=>[]]:[]);
            array_unshift($data->documentTrash,(object)['id'=>uid(),'deletedAt'=>$at,'deletedBy'=>$actor,'kind'=>$kind,
                'entityId'=>$entry->id,'project'=>$old->name,'label'=>$label,'record'=>$entry,'related'=>(object)$related]);
        }else{
            $event['fields'][]=['field'=>$kind==='folder'?'workspaceProjectId':'projectId','label'=>'Проект задач','before'=>'Без проекта','after'=>$board->name];
        }
        $data->documentHistory[]=(object)$event;
    };
    if(($folder->workspaceProjectId??'')!==$board->id){
        $record('folder',$folder,$folder->name);$folder->workspaceProjectId=$board->id;
    }
    foreach($working as $deal)if(($deal->projectId??'')!==$board->id){
        $record('deal',$deal,'Договор № '.($deal->number??'б/н'));$deal->projectId=$board->id;
    }
    if($old){
        // First archive whole deals. Their original budget references stay
        // inside the recoverable records. No surviving deal uses those budgets.
        foreach($obsolete as $entry)$record('deal',$entry,'Договор № '.($entry->number??'б/н').' · '.dc_year($entry),true);
        foreach($budgets as $entry)$record('estimate',$entry,'Смета '.($entry->year??'').' · '.$old->name,true);
        $data->deals=array_values(array_filter($data->deals,fn($d)=>!isset($obsolete[$d->id])));
        $data->estimates=array_values(array_filter($data->estimates,fn($e)=>!isset($budgets[$e->id])));
        $empty=clone $data;
        $record('folder',$old,$old->name,true);
        $data->folders=array_values(array_filter($data->folders,fn($f)=>$f->id!==$old->id));
        // The standard empty-only constraint still applies to the parent.
        validate_document_folders($data,$empty);
    }
    $data->documentHistory=array_slice($data->documentHistory,-500);
    while(strlen(json_encode($data->documentHistory,JSON_FLAGS))>500000)array_shift($data->documentHistory);
}

function pl_request(object $b,array $me): array {
    require_admin($me);
    $row=one('SELECT data,revision FROM docs WHERE id=1');
    $revision=(int)$row['revision'];
    if(($b->revision??null)!==$revision||!$row['data'])fail(409,'Данные изменились. Обновите страницу и проверьте связи.');
    [$workspace]=load_workspace();
    if(!$workspace)fail(409,'Проект задач недоступен.');
    $data=json_decode($row['data']);
    $plan=pl_plan($data,$workspace,$b);
    $summary=$plan['summary'];
    $token=hash('sha256',json_encode([$revision,$b->project,$b->board,$b->duplicate??'',$summary],JSON_FLAGS));
    if(empty($b->apply))return ['summary'=>$summary,'token'=>$token];
    if(($b->token??null)!==$token||($plan['old']&&($b->confirmName??null)!==$plan['old']->name))fail(409,'Сначала сверьте карточки и подтвердите название дубликата.');
    $before=json_decode($row['data']);
    pl_apply($data,$plan,$me['name']??$me['email']);
    validate_document_payments($data,$before);
    validate_document_contracts($data,$before);
    if(!$plan['old'])validate_document_folders($data,$before);
    $json=json_encode($data,JSON_FLAGS);
    if(strlen($json)>5*1024*1024)fail(413,'Недостаточно места для истории и корзины. Изменения отменены.');
    site_backup_snapshot('before-project-links',true);
    db()->beginTransaction();
    try {
        $st=q('UPDATE docs SET data = ?, revision = revision + 1 WHERE id = 1 AND revision = ?',[$json,$revision]);
        if($st->rowCount()!==1)fail(409,'Данные изменились. Обновите страницу.');
        dc_forget_deleted($before,$data);
        db()->commit();
    }catch(Throwable $e){db()->rollBack();throw $e;}
    return ['saved'=>true,'revision'=>$revision+1,'summary'=>$summary];
}
