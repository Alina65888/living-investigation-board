<?php
declare(strict_types=1);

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
