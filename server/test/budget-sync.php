<?php
declare(strict_types=1);
require __DIR__.'/../public/api/lib.php';
function expect_sync(bool $ok,string $why): void { if (!$ok) throw new RuntimeException($why); }
function conflict(callable $fn): void {
    try {$fn();} catch(HttpError $e) {expect_sync(in_array($e->status,[409,422],true),'wrong error');return;}
    throw new RuntimeException('Missing conflict');
}
function fixture(array $lines): array {
    $at=5; $rows=[];
    foreach($lines as $line) {
        $start=$at++; $cells=[];
        foreach($line as $s) {
            $cell=$at++; $text=$at; $at+=intdiv(strlen(mb_convert_encoding($s."\n",'UTF-16LE','UTF-8')),2);
            $cells[]=['startIndex'=>$cell,'endIndex'=>$at,'content'=>[['paragraph'=>['elements'=>[['textRun'=>['content'=>$s."\n"]]]]]]];
        }
        $rows[]=['startIndex'=>$start,'endIndex'=>$at,'tableCells'=>$cells];
    }
    return ['body'=>['content'=>[['startIndex'=>4,'table'=>['tableRows'=>$rows]],['paragraph'=>['elements'=>[]]]]]];
}
$lines=[['№','Наименование','Ед. изм.','Кол-во','Цена','Сумма'],['1','Материалы','','','',''],
    ['1.1',"Печать\nОписание",'шт.','2','10,25','20,50'],['','Всего:','','','','20,50'],['Общий ИТОГ:','','','','','20,50']];
$t=bt_parse(fixture($lines)); bt_initial_check($t);
// Production subsidy templates can abbreviate quantity as "Кол." and place
// the full section title in a merged cell after conversion from Word to Docs.
foreach ([
    'full title with empty merged placeholders'=>['2. Оплата труда привлеченных специалистов','','','','',''],
    'single merged cell'=>['2. Оплата труда привлеченных специалистов'],
    'full title repeated in merged cells'=>array_fill(0,6,'2. Оплата труда привлеченных специалистов'),
] as $variant=>$heading) {
    $word=$lines; $word[0][3]='Кол.'; $word[1]=$heading; $word[2][0]='2.1';
    $parsed=bt_parse(fixture($word));
    bt_initial_check($parsed);
    expect_sync(isset($parsed['items']['2.1']) &&
        ($parsed['sections']['Оплата труда привлеченных специалистов']['prefix']??'')==='2',
        'Word-to-Docs six-column table import: '.$variant);
}
$v=$t['items']['1.1']['value']; $base=['id-one'=>['num'=>'1.1','value'=>$v]];
[$next,$ops]=bt_plan($t,$base,['id-one'=>$v]);
expect_sync($next==$base && !$ops,'idempotent poll');
$local=$v; $local['price']=12.25;
[$next,$ops]=bt_plan($t,$base,['id-one'=>$local]);
expect_sync($next['id-one']['value']==$local && count($ops)>3,'price, line, subtotal, grand total updates');
$lines[2][1]="Печать\nДругое описание"; $remote=bt_parse(fixture($lines));
[$next,$ops]=bt_plan($remote,$base,['id-one'=>$local]);
expect_sync($next['id-one']['value']['description']==='Другое описание' && $next['id-one']['value']['price']===12.25,'independent edits merge');
$lines[2][4]='15'; $remote=bt_parse(fixture($lines));
conflict(fn()=>bt_plan($remote,$base,['id-one'=>$local]));
[$next,$ops]=bt_plan($remote,$base,['id-one'=>$v]);
expect_sync($next['id-one']['value']['price']===15.0 && count($ops)>0,'Google price imported with stable id and totals repaired');
$added=$v; $added['name']='Бумага';
[$next,$ops]=bt_plan($t,$base,['id-one'=>$v,'id-two'=>$added]);
$ix=array_search('insertTableRow',array_map('array_key_first',$ops),true);expect_sync($ix!==false,'new row');
$start=$t['sections']['Материалы']['anchor']['after'];
for($j=0;$j<6;$j++) expect_sync($ops[$ix+1+$j]['insertText']['location']['index']===$start+2+2*(5-$j),'blank Docs cell offsets');
$bad=$lines;$bad[2][5]='99';conflict(fn()=>bt_initial_check(bt_parse(fixture($bad))));
expect_sync(bs_docid('https://docs.google.com/document/d/TEST_DOCUMENT_ID_123/edit')==='TEST_DOCUMENT_ID_123','native Docs URL');
// Public half of a synthetic signing fixture.
$n=base64_decode('2V41FF1APBUA/nmuI05mJ9MnInx9yYMnlS79iL4PwIVDtvQSKHjoj2nJ/jkOmI1dKA2Fv2kp8ZdzbH8WPmMqB1+pusr+p2Gl9LPU1xsLOQHqQQ2f4qYQeeiRaz/tSrqLfB7l2ziOUaCiKTSM1UZ9htV7/otUonms3qnEQ+etaAqUeVMEWXPxXy+ofHlN+0ZDeqe+thP5Hxx+tFh28s6NWPqnNQQhZDr/IHpH3/pizzBX3NWfOaw+3sRPDBUX532MwM7f+HDW+O/sT3JEZ2njy32fm+O8vzq29AUD16pKtQ0cETmOnWxJ1E4qjF41Ht+HrvmuIrb/RNp5IphPpRMq2w=='); $sig=base64_decode('2Nrm95uZw76MhM6CgKZVfDc+frQ0lOZsJT/1O3As4kC8eiW/OfCo9yOhtz4ru/iolZch1Q5e1CiT20Q46eo2I43F244hoZjyq7tyxBpskXZgTh8CPWxBFohQw6hfPb4WDrHWDydgtdPd4V/VrxcOFkSTHX5iTXp5RzSikir1IWY7ml4pyoTkk4DNVEqsJEZlYuGCHpRuC8pWU1BMEvNhbgSztmNo8cLlShzkhJW+JyHiGox+a2xK5a2fUs0EcP5yj8qM7SOYfhHCI5L7PocGyNOgLUNWdSOhu0Nm2hAGdaikH0idlHSdHCDiq3aXtz4H42S2OR5h5nMHZtwLLd4QKg==');
expect_sync(openssl_verify('fixture',$sig,bs_rsa_pem($n,hex2bin('010001')),OPENSSL_ALGO_SHA256)===1,'GitHub JWKS public key');

$dotted=$lines;
$dotted[2][1]="Подарочный фонд (Книги).\nОписание. Версия 2.1.";
$dotted[2][4]='10,25';
$t=bt_parse(fixture($dotted));
$base=['linked'=>['num'=>'1.1','value'=>$t['items']['1.1']['value']]];
$est=(object)['items'=>[]];
bs_apply($est,$base,['Материалы']);
expect_sync($est->items[0]->name==='Подарочный фонд (Книги)' && $est->items[0]->description==='Описание. Версия 2.1.','clean imported title independently of description');
[$next,$ops]=bt_plan($t,$base,bs_local($est,$base));
expect_sync($next===$base && !$ops,'reading a dotted title must not edit the source document');
$est->items[0]->description='Новое описание.';
[$next,$ops]=bt_plan($t,$base,bs_local($est,$base));
expect_sync($ops && $next['linked']['value']['name']===$base['linked']['value']['name'],'editing description preserves original punctuation');
$est->items[0]->name='Набор 2.1';
[$next,$ops]=bt_plan($t,$base,bs_local($est,$base));
expect_sync($ops && $next['linked']['value']['name']==='Набор 2.1','actual rename is synced');
echo "PASS linked budgets: initial checks, UTF-16 cells, both directions, conflicts, totals, stable IDs and scheduled runner key.\n";

// A scheduled pass must not touch trashed originals, hide active conflicts,
// or leak a position name into the public workflow log.
$rows=[];foreach(['trash'=>['trashPaused'=>true,'restorePaused'=>true],'restore'=>['restorePaused'=>true],'ok'=>[],'conflict'=>[],'network'=>[],'invalid'=>[],'last'=>[]] as $key=>$flags)
    $rows[]=['k'=>$key,'data'=>json_encode(['id'=>$key]+$flags)];
$rows[]=['k'=>'broken','data'=>'not json'];
$visited=[];
$summary=bs_tick_budgets($rows,static function($key)use(&$visited){
    $visited[]=$key;
    if($key==='conflict')fail(409,'Одно поле позиции «PRIVATE_TEST_VALUE» изменено с двух сторон.');
    if($key==='network')fail(502,'Google не выполнил запрос (HTTP 503). Повторите позже.');
    if($key==='invalid')fail(422,'Проверьте позиции и итоги сметы.');
});
expect_sync($visited===['ok','conflict','network','invalid','last'],'skip paused originals and continue after failures');
expect_sync($summary['checked']===2&&$summary['failed']===5&&$summary['paused']===1,'accurate scheduled counts');
expect_sync((array)$summary['reasons']===['restore_review'=>1,'data_conflict'=>1,'google_http_503'=>1,'invalid_estimate'=>1,'invalid_link'=>1],'safe reason codes');
expect_sync(!str_contains(json_encode($summary),'PRIVATE_TEST_VALUE'),'no private data in CI');
$onlyTrash=bs_tick_budgets([$rows[0]],static function(){throw new RuntimeException('must not sync trash');});
expect_sync($onlyTrash['failed']===0&&$onlyTrash['paused']===1&&json_encode($onlyTrash['reasons'])==='{}','intentional pause is not a failure');
expect_sync(bs_tick_reason(new HttpError(409,'Доступ Google истёк. Подключите Google Диск заново.'))==='google_connection','expired connection classified');
expect_sync(bs_tick_reason(new RuntimeException('private internal error'))==='internal','internal error classified');
echo "PASS scheduled budget diagnostics, intentional pauses and failure visibility.\n";

expect_sync(bs_tick_reason(new HttpError(422,'Проверьте наименование, номер, единицу, количество и цену в строке 17 Google Документа.'))==='remote_invalid_row','remote row diagnostic');
expect_sync(bs_tick_reason(new HttpError(422,'Заполните новую или изменённую позицию на сайте. Позиция 2: цена.'))==='local_incomplete','local validation diagnostic');
$issueDocs=(object)['estimates'=>[(object)['id'=>'ok','driveTitle'=>'Private estimate']]];
$issueRows=[['data'=>json_encode(['id'=>'ok','project'=>'p','year'=>'2026','error'=>'Private message'])],['data'=>json_encode(['id'=>'trash','trashPaused'=>true,'error'=>'Paused'])],['data'=>json_encode(['id'=>'ready','error'=>''])]];
$issues=bs_issues($issueDocs,$issueRows);
expect_sync(count($issues)===1&&$issues[0]['title']==='Private estimate'&&$issues[0]['error']==='Private message'&&$issues[0]['available'],'admin-only issue list preserves exact message and skips trash');
echo "PASS precise budget diagnostics and administrator issue list.\n";

// Reviewable amounts are known pre-write validation errors, not every HTTP 409/422.
foreach ([
    [409,'Проверьте сумму строки 1.1 в оригинале. Для пересчёта измените количество или цену.','remote_row_amount_mismatch'],
    [409,'Проверьте итог в оригинале. Итог рассчитывается по количеству и цене позиций.','remote_total_amount_mismatch'],
    [409,'Google не сообщил версию документа.','data_conflict'],
    [409,'Неизвестная ошибка проверки.','data_conflict'],
    [422,'Неизвестная ошибка проверки.','invalid_estimate'],
    [422,'Проверьте сумму строки 1.1 в оригинале.','invalid_estimate'],
    [422,'Проверьте итог в оригинале. Итог рассчитывается по количеству и цене позиций.','invalid_estimate'],
    [503,'Проверьте сумму строки 1.1 в оригинале.','service_error'],
] as [$status,$message,$reason]) {
    expect_sync(bs_tick_reason(new HttpError($status,$message))===$reason,'amount review classification: '.$status.' / '.$reason);
}

$reviewLines=[['№','Наименование','Ед. изм.','Кол-во','Цена','Сумма'],['1','Материалы','','','',''],
    ['1.1','PRIVATE_REVIEW_ITEM','шт.','2','10,25','20,50'],['','Всего:','','','','20,50'],['Общий ИТОГ:','','','','','20,50']];
$reviewTable=bt_parse(fixture($reviewLines));
$reviewValue=$reviewTable['items']['1.1']['value'];
$reviewBase=['review-item'=>['num'=>'1.1','value'=>$reviewValue]];
$reviewLocal=['review-item'=>$reviewValue];
$duplicate=$reviewLines;
array_splice($duplicate,3,0,[['1.1.','PRIVATE_DUPLICATE_ITEM','шт.','1','5','5']]);
$rowAmount=$reviewLines; $rowAmount[2][5]='99';
$sectionAmount=$reviewLines; $sectionAmount[3][5]='99';
$grandAmount=$reviewLines; $grandAmount[4][5]='99';
$reviewDocuments=[];
foreach (['duplicate'=>$duplicate,'row'=>$rowAmount,'section'=>$sectionAmount,'grand'=>$grandAmount,'ok'=>$reviewLines] as $key=>$source)
    $reviewDocuments[$key]=fixture($source);
$beforeReview=serialize([$reviewDocuments,$reviewBase,$reviewLocal]);
$reviewRows=[];foreach(array_keys($reviewDocuments) as $key)$reviewRows[]=['k'=>$key,'data'=>json_encode(['id'=>$key])];
$readyPlans=[];
$reviewSummary=bs_tick_budgets($reviewRows,static function($key)use($reviewDocuments,$reviewBase,$reviewLocal,&$readyPlans){
    // bs_sync cannot send a batch or save financial positions before this plan returns.
    $plan=bt_plan(bt_parse($reviewDocuments[$key]),$reviewBase,$reviewLocal);
    $readyPlans[$key]=$plan;
});
expect_sync(array_keys($readyPlans)===['ok'] && $readyPlans['ok']===[$reviewBase,[]],'review issues stop before a write plan is returned; the valid estimate continues');
expect_sync(serialize([$reviewDocuments,$reviewBase,$reviewLocal])===$beforeReview,'review checks preserve source fixtures, base and financial positions');
expect_sync($reviewSummary['version']===1 && $reviewSummary['checked']===1 && $reviewSummary['failed']===4 && $reviewSummary['paused']===0,'review reporting preserves the v1 API counts');
expect_sync((array)$reviewSummary['reasons']===['remote_duplicate_number'=>1,'remote_row_amount_mismatch'=>1,'remote_total_amount_mismatch'=>2],'actual duplicate and amount checks yield precise safe reason codes');
expect_sync(!str_contains(json_encode($reviewSummary),'PRIVATE_'),'review summary does not expose position names');
try {bt_parse($reviewDocuments['duplicate']);throw new RuntimeException('Duplicate position was accepted');}
catch(HttpError $e){
    expect_sync($e->status===422 && str_starts_with($e->getMessage(),'В Google Документе дважды указан номер позиции 1.1.'),'duplicate diagnostic keeps its existing prefix');
    expect_sync(str_contains($e->getMessage(),'Пересмотрите нумерацию позиций и итоги сметы. Автоматический обмен этой сметы приостановлен.'),'duplicate diagnostic explains the required review');
}
echo "PASS reviewable budget diagnostics preserve positions and reject unknown failures.\n";
