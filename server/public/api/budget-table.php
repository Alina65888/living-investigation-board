<?php
declare(strict_types=1);

// A native Google Docs expense table. All offsets are UTF-16 offsets supplied by Docs.
function bt_key(string $s): string {
    return preg_replace('/[^\pL\pN]+/u', '', str_replace('ё','е',mb_strtolower($s)));
}
function bt_number(mixed $s): ?float {
    $s = str_replace(',', '.', preg_replace('/[\s\x{a0}\x{202f}]+/u','',trim((string)$s)));
    return preg_match('/^\d+(?:\.\d+)?$/D',$s) && is_finite((float)$s) ? (float)$s : null;
}
function bt_cell(array $cell): array {
    $text = '';
    foreach ($cell['content'] as $block) {
        if (!isset($block['paragraph'])) fail(422,'В таблице сметы есть вложенный объект. Проверьте ячейки.');
        foreach ($block['paragraph']['elements'] as $el) {
            if (!isset($el['textRun']) || !empty($el['textRun']['suggestedInsertionIds']) || !empty($el['textRun']['suggestedDeletionIds']))
                fail(422,'В таблице есть объект или предложенная правка. Завершите редактирование в Google Документах.');
            $text .= $el['textRun']['content'];
        }
    }
    return ['text'=>preg_replace('/\n$/D','',$text),'start'=>$cell['startIndex']+1,'end'=>$cell['endIndex']-1];
}
function bt_parse(array $doc): array {
    $tables = [];
    foreach ($doc['body']['content'] ?? [] as $block) {
        $rows = $block['table']['tableRows'] ?? [];
        if (!$rows || count($rows[0]['tableCells'])!==6) continue;
        $head = array_map(fn($c)=>bt_key(bt_cell($c)['text']),$rows[0]['tableCells']);
        if (!str_contains($head[1],'наименован') || !str_contains($head[2],'ед') ||
            !preg_match('/колво|количество|^кол$/u',$head[3]) || !preg_match('/цен|стоимость/u',$head[4]) || !str_contains($head[5],'сумм')) continue;
        $table=['start'=>$block['startIndex'],'sections'=>[],'items'=>[],'totals'=>[],'numbers'=>[]];
        $section=null;
        foreach (array_slice($rows,1,null,true) as $r=>$row) {
            $c=array_map('bt_cell',$row['tableCells']);
            $v=array_map(fn($x)=>trim($x['text']),$c);
            if (!array_filter($v,fn($s)=>$s!=='')) continue;
            $label=bt_key(implode(' ',array_slice($v,0,-1)));
            if (preg_match('/^(общийитог|итоговсего|всегопосмете)/u',$label)) { $table['totals']['grand']=end($c); continue; }
            if (preg_match('/^(всего|итого)/u',$label)) {
                if ($section===null || isset($table['totals'][$section])) {
                    if ($label==='итого' && !isset($table['totals']['grand'])) { $table['totals']['grand']=end($c); continue; }
                    fail(422,'Не удалось определить раздел итоговой строки.');
                }
                $table['totals'][$section]=end($c); continue;
            }
            // A merged section row can contain "2. Section" in one cell instead of
            // separate number and title cells. Accept both official table layouts.
            $sectionNumber=null; $sectionName=null;
            if (count($v)>=2 && preg_match('/^(\d+)[.]?$/D',$v[0],$sectionMatch) &&
                $v[1]!=='' && !array_filter(array_slice($v,2),fn($s)=>$s!=='')) {
                $sectionNumber=$sectionMatch[1]; $sectionName=$v[1];
            } else {
                $nonempty=array_values(array_filter($v,fn($s)=>$s!==''));
                if ($nonempty && count(array_unique($nonempty))===1 &&
                    preg_match('/^([1-9]\d*)\.\s+(.+)$/us',$nonempty[0],$sectionMatch)) {
                    $sectionNumber=$sectionMatch[1]; $sectionName=trim($sectionMatch[2]);
                }
            }
            if ($sectionNumber!==null) {
                $section=$sectionName;
                if (isset($table['sections'][$section])) fail(422,'В смете повторяется название раздела.');
                $table['sections'][$section]=['prefix'=>$sectionNumber,'anchor'=>null]; continue;
            }
            if ($section===null || count($v)!==6 || !preg_match('/^\d+\.\d+[.]?$/D',$v[0]) || $v[1]==='' || $v[2]==='' || bt_number($v[3])===null || bt_number($v[4])===null || bt_number($v[3])<=0)
                fail(422,'Проверьте наименование, номер, единицу, количество и цену в строке '.($r+1).' Google Документа.');
            $num=rtrim($v[0],'.');
            if (isset($table['items'][$num])) fail(422,'В Google Документе дважды указан номер позиции '.$num.'. Пересмотрите нумерацию позиций и итоги сметы. Автоматический обмен этой сметы приостановлен.');
            $lines=preg_split('/\R|\x0b/u',$v[1],2);
            $table['items'][$num]=['value'=>['name'=>trim($lines[0]),'description'=>trim(str_replace("\v","\n",$lines[1]??'')),'unit'=>$v[2],'qty'=>bt_number($v[3]),'price'=>bt_number($v[4]),'section'=>$section],
                'cells'=>$c,'row'=>$r,'at'=>$row['startIndex']];
            $table['sections'][$section]['anchor']=['row'=>$r,'after'=>$row['endIndex']];
        }
        if (!$table['items'] || count($table['items'])>500 || !isset($table['totals']['grand']) || array_diff_key($table['sections'],$table['totals']))
            fail(422,'Проверьте позиции, итоги разделов и общий итог сметы.');
        $tables[]=$table;
    }
    if (count($tables)!==1) fail(422,'Нужна одна таблица сметы из шести столбцов с разделами и итогами.');
    return $tables[0];
}
function bt_amount(array $v): int { return (int)round($v['qty']*$v['price']*100); }
function bt_money(int $cents): string { return number_format($cents/100,2,',',' '); }
function bt_totals(array $rows): array {
    $sums=['grand'=>0];
    foreach ($rows as $v) { $n=bt_amount($v); $sums[$v['section']]=($sums[$v['section']]??0)+$n; $sums['grand']+=$n; }
    return $sums;
}
function bt_initial_check(array $table): void {
    $sums=bt_totals(array_column($table['items'],'value'));
    foreach ($table['items'] as $num=>$row) if (bt_number($row['cells'][5]['text'])===null || (int)round(bt_number($row['cells'][5]['text'])*100)!==bt_amount($row['value']))
        fail(422,'В позиции '.$num.' сумма расходится с количеством и ценой. Уточните сумму в оригинале.');
    foreach ($table['totals'] as $key=>$cell) if (bt_number($cell['text'])===null || (int)round(bt_number($cell['text'])*100)!==($sums[$key]??0))
        fail(422,'Итог в Google Документе расходится с суммой позиций. Проверьте итог перед привязкой.');
}
// Keep text styles on the unchanged prefix/suffix (also preserves the paragraph break separating a title and description).
function bt_replace(array $cell,string $next): array {
    $old=$cell['text']; if ($old===$next) return [];
    $a=mb_str_split($old); $b=mb_str_split($next); $p=0; $s=0; $m=min(count($a),count($b));
    while ($p<$m && $a[$p]===$b[$p]) $p++;
    while ($s<$m-$p && $a[count($a)-1-$s]===$b[count($b)-1-$s]) $s++;
    $offset=fn($chars)=>intdiv(strlen(mb_convert_encoding(implode('',$chars),'UTF-16LE','UTF-8')),2);
    $start=$cell['start']+$offset(array_slice($a,0,$p));
    $end=$cell['end']-$offset($s?array_slice($a,-$s):[]);
    $text=implode('',array_slice($b,$p,count($b)-$p-$s)); $ops=[];
    if ($end>$start) $ops[]=['deleteContentRange'=>['range'=>['startIndex'=>$start,'endIndex'=>$end]]];
    if ($text!=='') $ops[]=['insertText'=>['location'=>['index'=>$start],'text'=>$text]];
    return $ops;
}
function bt_print_row(array $v): array {
    return [$v['name'].($v['description']===''?'':"\n".$v['description']),$v['unit'],str_replace('.',',',(string)$v['qty']),bt_money((int)round($v['price']*100)),bt_money(bt_amount($v))];
}
// Match existing names before using row numbers so inserting or reordering rows retains contract references.
function bt_identify(array $table,array $base,array $local): array {
    $ids=[]; $used=[];
    foreach ($table['items'] as $n=>$r) {
        $matches=[];
        foreach ($base as $id=>$b) if (bt_key($b['value']['name'])===bt_key($r['value']['name'])) $matches[]=$id;
        if (count($matches)===1 && !isset($used[$matches[0]])) { $ids[$n]=$matches[0]; $used[$matches[0]]=true; }
        elseif (count($matches)>1) {
            foreach ($matches as $id) if ($base[$id]['num']===$n) { $ids[$n]=$id; $used[$id]=true; break; }
            if (!isset($ids[$n])) fail(409,'Есть одноимённые позиции с изменившейся нумерацией. Уточните названия в документе.');
        }
    }
    foreach ($table['items'] as $n=>$r) if (!isset($ids[$n])) {
        $matches=[];
        foreach ($base as $id=>$b) if (!isset($used[$id]) && $b['num']===$n && $b['value']['section']===$r['value']['section']) {
            $sameDetails=$b['value']['description']===$r['value']['description'];
            $sameNumbers=$b['value']['unit']===$r['value']['unit'] && $b['value']['qty']==$r['value']['qty'] && $b['value']['price']==$r['value']['price'];
            if (!$sameDetails && !$sameNumbers) fail(409,'У позиции '.$n.' изменились и название, и характеристики. Уточните её номер в оригинале.');
            $matches[]=$id;
        }
        if (!$matches) foreach ($local as $id=>$v) if (!isset($base[$id]) && !isset($used[$id]) && $v==$r['value']) $matches[]=$id;
        if (count($matches)>1) fail(409,'Не удалось однозначно сопоставить строки.');
        $id=$matches[0]??uid(); $ids[$n]=$id; $used[$id]=true;
    }
    return $ids;
}
function bt_merge(?array $base,?array $local,?array $remote,string $label): ?array {
    if ($local==$remote) return $remote;
    if ($base==$local) return $remote;
    if ($base==$remote) return $local;
    if ($base && $local && $remote) {
        $out=$local;
        foreach ($base as $k=>$v) {
            if ($remote[$k]===$local[$k] || $remote[$k]===$v) continue;
            if ($local[$k]!==$v) fail(409,'Одно поле позиции «'.$label.'» изменено с двух сторон. Сверьте версии и укажите одинаковое значение.');
            $out[$k]=$remote[$k];
        }
        return $out;
    }
    fail(409,'Позицию «'.$label.'» одновременно изменили и удалили. Сверьте версии.');
}
function bt_plan(array $table,array $base,array $local): array {
    $ids=bt_identify($table,$base,$local); $remote=[]; $merged=[]; $numbers=[]; $groups=[];
    $location=fn($row)=>['tableStartLocation'=>['index'=>$table['start']],'rowIndex'=>$row,'columnIndex'=>0];
    foreach ($ids as $n=>$id) { $remote[$id]=$table['items'][$n]['value']; $numbers[$id]=$n; }
    foreach (array_unique(array_merge(array_keys($remote),array_keys($local),array_keys($base))) as $id) {
        $v=bt_merge($base[$id]['value']??null,$local[$id]??null,$remote[$id]??null,($remote[$id]??$local[$id]??$base[$id]['value'])['name']);
        if ($v!==null) $merged[$id]=$v;
    }
    foreach ($remote as $id=>$before) {
        $n=$numbers[$id]; $row=$table['items'][$n]; $after=$merged[$id]??null;
        if (!$after || $before['section']!==$after['section']) {
            $groups[]=['at'=>$row['at'],'ops'=>[['deleteTableRow'=>['tableCellLocation'=>$location($row['row'])]]]];
            unset($numbers[$id]); continue;
        }
        $printed=bt_print_row($after);
        foreach ($printed as $j=>$formatted) {
            $cell=$row['cells'][$j+1];
            if ($j===0 && $before['name']===$after['name'] && $before['description']===$after['description']) continue;
            if ($j===1 && $before['unit']===$after['unit']) continue;
            if ($j===2 && $before['qty']===$after['qty'] || $j===3 && $before['price']===$after['price']) continue;
            if ($j===4) {
                $actual=bt_number($cell['text']); $cents=$actual===null?null:(int)round($actual*100);
                if ($cents===bt_amount($after)) continue;
                if (isset($base[$id]) && $cents!==bt_amount($base[$id]['value']) && $cents!==bt_amount($before))
                    fail(409,'Проверьте сумму строки '.$n.' в оригинале. Для пересчёта измените количество или цену.');
            }
            $groups[]=['at'=>$cell['start'],'ops'=>bt_replace($cell,$formatted)];
        }
    }
    $reserved=array_keys($table['items']); $added=[];
    foreach ($merged as $id=>$v) if (!isset($numbers[$id])) {
        $sec=$table['sections'][$v['section']]??null; $anchor=$sec['anchor']??null;
        if (!$anchor) fail(422,'В выбранном разделе нужна строка-образец на Диске.');
        $seq=0; foreach ($reserved as $n) { [$a,$b]=explode('.',$n); if ($a===$sec['prefix']) $seq=max($seq,(int)$b); }
        $n=$sec['prefix'].'.'.($seq+1); $reserved[]=$n; $numbers[$id]=$n;
        $ops=[['insertTableRow'=>['tableCellLocation'=>$location($anchor['row']),'insertBelow'=>true]]];
        $cells=array_merge([$n],bt_print_row($v));
        for ($i=5;$i>=0;$i--) $ops[]=['insertText'=>['location'=>['index'=>$anchor['after']+2+2*$i],'text'=>$cells[$i]]];
        $added[$v['section']][]=['at'=>$anchor['after'],'ops'=>$ops];
    }
    foreach ($added as $entries) foreach(array_reverse($entries) as $entry) $groups[]=$entry;
    $sums=bt_totals($merged);
    $oldSums=bt_totals(array_column($base,'value')); $docSums=bt_totals($remote);
    foreach ($table['totals'] as $key=>$cell) {
        $amount=$sums[$key]??0; $actual=bt_number($cell['text']); $cents=$actual===null?null:(int)round($actual*100);
        if ($cents===$amount) continue;
        if ($cents!==($oldSums[$key]??0) && $cents!==($docSums[$key]??0)) fail(409,'Проверьте итог в оригинале. Итог рассчитывается по количеству и цене позиций.');
        $groups[]=['at'=>$cell['start'],'ops'=>bt_replace($cell,bt_money($amount))];
    }
    usort($groups,fn($a,$b)=>$b['at']<=>$a['at']);
    $ops=[]; foreach ($groups as $g) array_push($ops,...$g['ops']);
    $next=[]; foreach ($merged as $id=>$v) $next[$id]=['num'=>$numbers[$id],'value'=>$v];
    return [$next,$ops];
}
