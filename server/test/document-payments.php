<?php
declare(strict_types=1);
require __DIR__.'/../public/api/lib.php';
function check(bool $ok,string $message):void{if(!$ok)throw new RuntimeException($message);}
function blocked(callable $fn,int $status):void{try{$fn();throw new RuntimeException('Expected rejection');}catch(HttpError $e){check($e->status===$status,'status');}}
$payer=(object)['id'=>'a','inn'=>'7707083893'];$alias=(object)['id'=>'b','inn'=>'7707 083893'];
$first=(object)['id'=>'one','customerId'=>'a','paymentNumber'=>'28','paymentDate'=>'2026-11-29'];
$second=(object)['id'=>'two','customerId'=>'b','paymentNumber'=>'000028','paymentDate'=>'2026-01-01'];
$valid=(object)['parties'=>[$payer,$alias],'deals'=>[$first]];
validate_document_payments($valid);validate_document_payments($valid,null,'one');
$duplicate=(object)['parties'=>[$payer,$alias],'deals'=>[$first,$second]];
blocked(fn()=>validate_document_payments($duplicate,$valid),422);
blocked(fn()=>validate_document_payments($duplicate,null,'one'),422);
blocked(fn()=>validate_document_payments($duplicate,null,'two'),422);
validate_document_payments($duplicate,$duplicate); // Repairing old data remains possible.
$repaired=unserialize(serialize($duplicate));$repaired->deals[1]->paymentNumber='29';validate_document_payments($repaired,$duplicate);validate_document_payments($repaired,null,'one');
$otherYear=unserialize(serialize($duplicate));$otherYear->deals[1]->paymentDate='2027-01-01';validate_document_payments($otherYear,$valid);
$otherOrg=unserialize(serialize($duplicate));$otherOrg->parties[1]->inn='1653001805';validate_document_payments($otherOrg,$valid);
blocked(fn()=>validate_document_payments($duplicate,$otherOrg),422); // Editing a party cannot create a collision.
$draft=unserialize(serialize($duplicate));$draft->deals[1]->paymentDate='';validate_document_payments($draft,$valid);blocked(fn()=>validate_document_payments($draft,null,'two'),422);
blocked(fn()=>validate_document_payments($valid,null,'missing'),404);
echo "PASS payment numbers: payer INN, duplicate cards, leading zeroes, years, legacy repair and export guards\n";
$a=(object)['id'=>'a','folderId'=>'na','date'=>'2026-11-29','number'=>'01-26/НА'];
$b=(object)['id'=>'b','folderId'=>'na','date'=>'2026-09-01','number'=>'1-26/на'];
$c=(object)['deals'=>[$a,$b]];
blocked(fn()=>validate_document_contracts($c),422);
validate_document_contracts($c,$c);
$b->number='02-26/НА';validate_document_contracts($c);
$b->number='01-26/НА';$b->folderId='voices';validate_document_contracts($c);
$b->folderId='na';$b->date='2027-01-01';validate_document_contracts($c);
echo "PASS contract numbers: project/year, case and zero normalization, existing data repair\n";
