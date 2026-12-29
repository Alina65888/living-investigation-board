<?php
declare(strict_types=1);

// Document folders span all years. Board projects and Drive directories are
// independent. Reject a hard delete or any save that would orphan documents.
function validate_document_folders(object $next,?object $before): void {
    $active=array_column($next->folders??[],null,'id');
    $trash=[];
    foreach($next->documentTrash??[] as $item)if(($item->kind??'')==='folder'){
        $id=$item->entityId??'';
        if($id===''||isset($trash[$id])||isset($active[$id])||($item->record->id??'')!==$id)
            fail(409,'Карточка проекта уже изменилась. Обновите страницу.');
        $trash[$id]=$item->record;
    }
    foreach($before->folders??[] as $folder){
        $id=$folder->id??'';
        if($id!==''&&!isset($active[$id])&&(!isset($trash[$id])||$trash[$id]!=$folder))
            fail(409,'Карточку проекта можно только переместить в корзину с сохранением данных.');
    }
    if(!$trash)return;
    foreach([$before,$next] as $data){
        foreach(['deals','estimates','paymentOrders'] as $group)foreach($data->{$group}??[] as $entry){
            if(isset($trash[$entry->folderId??''])||isset($trash[$entry->source->deal->folderId??'']))
                fail(409,'В папке есть договор, смета или платежное поручение. Удаление невозможно.');
        }
    }
}

// Request IDs survive a lost HTTP response. The row is committed atomically with
// the documents; a retry cannot reapply the edit or schedule duplicate Drive jobs.
function document_mutation(object $body,array $me): ?array {
    if(!isset($body->mutationId))return null;
    if(!is_string($body->mutationId)||!preg_match('/^[A-Za-z0-9_-]{8,128}$/D',$body->mutationId))fail(422,'Некорректный идентификатор сохранения.');
    $digest=hash('sha256',json_encode([$body->data??null,$body->driveBinding??null,$body->contractUpdates??null],JSON_FLAGS));
    return ['key'=>hash('sha256',$me['email'].'|'.$body->mutationId),'digest'=>$digest];
}
function document_mutation_replay(?array $mutation,int $current): ?array {
    if($mutation===null)return null;
    $row=one('SELECT digest,revision FROM document_mutations WHERE k=?',[$mutation['key']]);
    if(!$row)return null;
    if(!hash_equals($row['digest'],$mutation['digest']))fail(409,'Идентификатор сохранения уже использован для других данных. Повторите сохранение новой версии.');
    if((int)$row['revision']!==$current)fail(409,'Предыдущее сохранение выполнено, но после него документы изменили. Ваши правки остались в этой вкладке. Обновите общую базу перед следующей правкой.');
    return ['revision'=>(int)$row['revision'],'replayed'=>true,'currentRevision'=>$current];
}
function document_mutation_store(?array $mutation,int $revision): void {
    if($mutation===null)return;
    q('INSERT INTO document_mutations (k,digest,revision,created_at) VALUES (?,?,?,?)',[$mutation['key'],$mutation['digest'],$revision,now()]);
    // Keep dedupe records longer than a day; a missed response may be retried
    // after the browser wakes. Older IDs still fail the ordinary revision guard.
    q('DELETE FROM document_mutations WHERE created_at < ?',[gmdate('Y-m-d\TH:i:s.000\Z',time()-7*86400)]);
}
