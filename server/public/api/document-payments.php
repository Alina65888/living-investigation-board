<?php
declare(strict_types=1);
// A payment number belongs to the payer (including duplicate party cards) and calendar year.
function document_payment_key(object $deal,array $parties): ?string {
    $number=trim((string)($deal->paymentNumber??''));$date=(string)($deal->paymentDate??'');$customer=(string)($deal->customerId??'');
    if(!preg_match('/^[0-9]{1,6}$/D',$number)||(int)$number<1||!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D',$date,$m)||!checkdate((int)$m[2],(int)$m[3],(int)$m[1])||!$customer)return null;
    $inn=preg_replace('/\s+/u','',(string)($parties[$customer]->inn??''));
    $payer=preg_match('/^(?:\d{10}|\d{12})$/D',$inn)?'inn:'.$inn:'id:'.$customer;
    return $payer.'|'.$m[1].'|'.(int)$number;
}
function document_payment_keys(object $data): array {
    $parties=[];foreach($data->parties??[] as $party)if(is_object($party)&&isset($party->id))$parties[(string)$party->id]=$party;
    $keys=[];foreach($data->deals??[] as $deal)if(is_object($deal)&&isset($deal->id))$keys[(string)$deal->id]=document_payment_key($deal,$parties);
    return $keys;
}
function document_payment_collision(array $keys,string $id): bool {
    $key=$keys[$id]??null;if($key===null)return false;
    foreach($keys as $other=>$value)if((string)$other!==$id&&$value===$key)return true;
    return false;
}
function validate_document_payments(object $data,?object $previous=null,?string $exportId=null): void {
    $keys=document_payment_keys($data);
    if($exportId!==null){
        if(!array_key_exists($exportId,$keys))fail(404,'Сделка не найдена. Обновите страницу.');
        if($keys[$exportId]===null)fail(422,'Укажите организацию, корректные номер и дату ПП.');
        if(document_payment_collision($keys,$exportId))fail(422,'Номер ПП уже используется этой организацией в том же году. Выберите свободный номер.');
        return;
    }
    $old=$previous?document_payment_keys($previous):[];
    foreach($keys as $id=>$key){
        // Existing duplicates remain editable so the user can fix them. They can never be exported.
        if($key!==null&&($old[$id]??null)!==$key&&document_payment_collision($keys,(string)$id))fail(422,'Номер ПП уже используется этой организацией в том же году. Выберите свободный номер.');
    }
}

// Contract sequences belong to a project and calendar year, regardless of payee.
function document_contract_keys(object $data): array {
    $keys=[];
    foreach($data->deals??[] as $d){
        if(!is_object($d)||!isset($d->id))continue;
        $number=trim((string)($d->number??''));$folder=(string)($d->folderId??'');$date=(string)($d->date??'');
        if(!$folder||!$number||preg_match('/^(?:б[\/\s-]?н|без номера)$/iu',$number)||!preg_match('/^(\d{4})-/',$date,$m)){$keys[(string)$d->id]=null;continue;}
        $number=preg_replace('/^№\s*/u','',$number);$number=mb_strtoupper(preg_replace('/\s+/u','',$number),'UTF-8');$number=preg_replace('/^0+(?=\d)/','',$number);
        $keys[(string)$d->id]=$folder.'|'.$m[1].'|'.$number;
    }
    return $keys;
}
function validate_document_contracts(object $data,?object $previous=null): void {
    $keys=document_contract_keys($data);$old=$previous?document_contract_keys($previous):[];
    foreach($keys as $id=>$key)if($key!==null&&($old[$id]??null)!==$key&&document_payment_collision($keys,(string)$id))fail(422,'Номер договора уже используется в этом проекте за выбранный год. Выберите свободный номер.');
}
