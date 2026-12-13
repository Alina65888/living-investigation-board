<?php
declare(strict_types=1);
require __DIR__.'/../public/api/lib.php';
function expect(bool $ok,string $message): void {if(!$ok)throw new RuntimeException($message);}
function rejects(callable $fn,int $status): void {try{$fn();throw new RuntimeException('Expected rejection');}catch(HttpError $e){expect($e->status===$status,'HTTP status');}}
$p=new PDO('sqlite::memory:');$p->setAttribute(PDO::ATTR_ERRMODE,PDO::ERRMODE_EXCEPTION);letters_migrate($p,false);letters_migrate($p,false);
expect((int)$p->query('SELECT COUNT(*) FROM letter_templates')->fetchColumn()===6,'built-ins are installed once');
$thanks=$p->query("SELECT * FROM letter_templates WHERE id='student-day-thank-you-v1'")->fetch(PDO::FETCH_ASSOC);
$golosa=$p->query("SELECT * FROM letter_templates WHERE id='golosa-povolzhya-thank-you-v1'")->fetch(PDO::FETCH_ASSOC);
expect(str_contains($thanks['html'],'class="letter-dis"'),'student-day thanks imported from PDF');
expect(str_contains($golosa['html'],'class="letter-golosa"'),'Golosa thanks imported from PDF');
expect(str_contains($thanks['html'],'Казань, 2026 г.')&&str_contains($golosa['html'],'Казань, 2026 г.'),'unified footers on new letters');
expect(str_contains($thanks['html'],'data-field="order"')&&str_contains($golosa['html'],'data-field="order"'),'visible order fields on new letters');
$template=$p->query('SELECT * FROM letter_templates WHERE id="mant-v1"')->fetch(PDO::FETCH_ASSOC);
$fields=letter_fields((object)['fields'=>(object)['recipients'=>['Иванову Ивану Ивановичу','Петровой Анне Сергеевне'],'body'=>'За участие <b>в проекте</b>','orderNumber'=>'15','orderDate'=>'2026-03-02']]);
expect(letter_order($fields)==='Приказ № 15 от «02» марта 2026 г.','padded Russian date');
$preview=letter_render($template,$fields,null);
expect(str_contains($preview['html'],'&lt;b&gt;в проекте&lt;/b&gt;'),'text must never become markup');
expect(!str_contains($preview['html'],'alt="Подпись"'),'draft without signature');
expect(str_contains($preview['csp'],'sandbox allow-scripts allow-modals'),'opaque sandbox');
expect(!str_contains($preview['csp'],'allow-same-origin'),'no access to parent origin');
expect(str_contains($preview['csp'],"default-src 'none'"),'no external requests');
expect(str_contains($preview['html'],'data:font/woff2'),'embedded fonts retained');
expect(str_contains($preview['html'],'--letter-logo'),'built-in logo retained');
$png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1cAAAAASUVORK5CYII=';
$sig=letter_signature((object)['image'=>$png,'signerName'=>'Тест','signerRole'=>'Председатель']);
expect(letter_placement((object)['x'=>40,'y'=>60,'width'=>20],$sig,$template)===['x'=>40.0,'y'=>60.0,'width'=>20.0],'placement is normalized');
rejects(fn()=>letter_placement((object)['x'=>90,'y'=>90,'width'=>50],$sig,$template),400);
rejects(fn()=>letter_placement((object)['x'=>'10','y'=>10,'width'=>20],$sig,$template),400);
$editor=letter_render($template,$fields,$sig,false,'Test',true);
expect(str_contains($editor['html'],'Предпросмотр подписи · не согласовано'),'signature editor is not an approved letter');
$print=letter_render($template,$fields,$sig,true);
expect(substr_count($print['html'],'class="letter-wrap"')===2,'one page per recipient');
expect(substr_count($print['html'],'alt="Подпись"')===2,'signature on each approved page');
expect(str_contains($print['html'],'width:297mm!important;height:210mm!important'),'exact A4 print size');
expect(substr_count($print['html'],$png)===1,'signature data is shared by the whole batch');
$batchFields=$fields;$batchFields['recipients']=array_fill(0,200,'Иванову Ивану Ивановичу');
expect(count(letter_fields((object)['fields'=>(object)$batchFields])['recipients'])===200,'200 recipients accepted');
$batch=letter_render($template,$batchFields,$sig,true);
expect(substr_count($batch['html'],'class="letter-wrap"')===200,'all 200 recipients rendered');
expect(substr_count($batch['html'],$png)===1,'large batch embeds signature only once');
rejects(fn()=>letter_fields((object)['fields'=>(object)['recipients'=>[str_repeat('а',201)]]]),400);
$untrusted='<style>p{color:red}</style><script>alert(1)</script><iframe src="/api/me"></iframe><meta http-equiv="refresh" content="0;url=/api/me"><img onerror="alert(1)" src="https://example.test/a"><p>{{recipient}}</p><p>{{body}}</p><p>{{signerRole}}</p><span>{{signature}}</span><p>{{signerName}}</p>';
$clean=letter_sanitize($untrusted);
foreach(['<script','<iframe','onerror','http-equiv','https://example.test/a'] as $bad)expect(!str_contains($clean['html'],$bad),'remove active content '.$bad);
expect(str_contains($clean['html'],'color:red'),'layout style retained');
expect(str_contains($clean['html'],'data-field="recipient"'),'marker converted');
rejects(fn()=>letter_sanitize('<h1>Без полей</h1>'),400);
rejects(fn()=>letter_fields((object)['fields'=>(object)['recipients'=>array_fill(0,201,'Тест')]]),400);
rejects(fn()=>letter_fields((object)['fields'=>(object)['orderDate'=>'2026-02-31']]),400);
rejects(fn()=>letter_signature((object)['image'=>'data:image/svg+xml;base64,xxx','signerName'=>'x','signerRole'=>'y']),400);
echo "PASS letters: migration, embedded layout, field escaping, dates, page count, signature rules, HTML sanitization and CSP\n";

// Existing per-user placements become shared once and survive later migrations.
$p->exec('DELETE FROM letter_template_signatures');
$legacy=$sig+['placements'=>['mant-v1'=>['x'=>40,'y'=>60,'width'=>20]]];
$st=$p->prepare('INSERT INTO letter_signatures VALUES (?,?)');$st->execute(['admin@example.test',json_encode($legacy)]);
letters_migrate($p,false);
$shared=json_decode($p->query("SELECT data_json FROM letter_template_signatures WHERE template_id='mant-v1'")->fetchColumn(),true);
expect($shared['placement']['width']===20,'legacy placement migrates');
$p->exec('DELETE FROM letter_signatures');letters_migrate($p,false);
expect(json_decode($p->query("SELECT data_json FROM letter_template_signatures WHERE template_id='mant-v1'")->fetchColumn(),true)===$shared,'shared migration is idempotent');
$certificate=$p->query("SELECT * FROM letter_templates WHERE id='forum-certificate-v1'")->fetch(PDO::FETCH_ASSOC);
$render=letter_render($certificate,$fields,$sig,true);
expect(substr_count($render['html'],'class="letter-wrap"')===2,'certificate batch');
expect(str_contains($render['html'],'data:image/png;base64,'),'original certificate art retained');
expect(str_contains($render['html'],'Иванову Ивану Ивановичу'),'certificate recipient');
echo "PASS shared legacy migration and certificate rendering\n";

$shared['signerName']='В. В. Шаталов';$st=$p->prepare("UPDATE letter_template_signatures SET data_json=? WHERE template_id='mant-v1'");$st->execute([json_encode($shared)]);letters_migrate($p,false);
$seed=json_decode($p->query("SELECT data_json FROM letter_template_signatures WHERE template_id='forum-certificate-v1'")->fetchColumn(),true);
expect($seed['signerName']==='В. В. Шаталов','certificate reuses MANT signer');
expect(letter_placement($seed['placement'],$seed,$certificate)!==null,'seed placement fits certificate');

$oldCertificate=str_replace('/* certificate-v4 */','',$certificate['html']);
$st=$p->prepare("UPDATE letter_templates SET html=? WHERE id='forum-certificate-v1'");$st->execute([$oldCertificate]);
letters_migrate($p,false);
expect(str_contains($p->query("SELECT html FROM letter_templates WHERE id='forum-certificate-v1'")->fetchColumn(),'/* certificate-v4 */'),'installed certificate receives the layout update');
expect(json_decode($p->query("SELECT data_json FROM letter_template_signatures WHERE template_id='forum-certificate-v1'")->fetchColumn(),true)===$seed,'layout migration preserves the shared signature');

$student=$p->query("SELECT * FROM letter_templates WHERE id='student-day-certificate-v1'")->fetch(PDO::FETCH_ASSOC);
$studentSignature=json_decode($p->query("SELECT data_json FROM letter_template_signatures WHERE template_id='student-day-certificate-v1'")->fetchColumn(),true);
expect($studentSignature['signerName']==='В. В. Шаталов','student certificate reuses shared MANT signature');
expect(letter_placement($studentSignature['placement'],$studentSignature,$student)!==null,'student signature fits');
$studentPrint=letter_render($student,$fields,$studentSignature+['signedRevision'=>1,'printLayout'=>3],true);
expect(substr_count($studentPrint['html'],'class="letter-wrap"')===2,'student certificate batch');
expect(str_contains($studentPrint['html'],'Казань, 2026 г.'),'student certificate footer matches diplomas');
expect(str_contains($studentPrint['html'],'Иванову Ивану Ивановичу'),'student certificate recipient');

$oldStudent=str_replace('/* student-certificate-v3 */','',$student['html']);
$st=$p->prepare("UPDATE letter_templates SET html=? WHERE id='student-day-certificate-v1'");$st->execute([$oldStudent]);
letters_migrate($p,false);
expect(str_contains($p->query("SELECT html FROM letter_templates WHERE id='student-day-certificate-v1'")->fetchColumn(),'/* student-certificate-v3 */'),'installed student certificate receives typography fixes');
expect(json_decode($p->query("SELECT data_json FROM letter_template_signatures WHERE template_id='student-day-certificate-v1'")->fetchColumn(),true)===$studentSignature,'student layout update preserves signature');

foreach (LETTER_ARTWORK as $id=>$asset){
    $st=$p->prepare('SELECT * FROM letter_templates WHERE id=?');$st->execute([$id]);$t=$st->fetch(PDO::FETCH_ASSOC);
    $fields['body']=json_decode($t['defaults_json'],true)['body']??'';
    $output=letter_render($t,$fields,$sig+['signedRevision'=>1,'printLayout'=>3],true)['html'];
    expect(substr_count($output,'Приказ № 15 от «02» марта 2026 г.')===2,'one order footer per recipient for '.$id);
    expect(substr_count($output,'class="letter-wrap"')===2,'two pages for '.$id);
    $thumb=letter_thumbnail($t);
    expect(str_contains($thumb,'data:image/webp;base64,')&&str_contains($thumb,'Имя Фамилия'),'preview uses the actual template with its small artwork '.$id);
    expect(!str_contains($thumb,'alt="Подпись"')&&!str_contains($thumb,'Иванову Ивану'),'thumbnail does not use a real name or signature');
    if($id==='student-day-thank-you-v1'||$id==='golosa-povolzhya-thank-you-v1'){
        $sharedSig=json_decode($p->query("SELECT data_json FROM letter_template_signatures WHERE template_id='$id'")->fetchColumn(),true);
        expect($sharedSig['signerName']==='В. В. Шаталов'&&letter_placement($sharedSig['placement'],$sharedSig,$t)!==null,'shared signer for '.$id);
        expect(substr_count($output,'Казань, 2026 г.')===2,'correct year for '.$id);
    }
}

$oldSigned=letter_render($thanks,$fields,$sig+['signedRevision'=>3],true);
expect(str_contains($oldSigned['html'],'data:image/webp;base64,'),'existing signed letters still use original artwork');
expect(letter_project('Благодарность ДИС')==='День иностранного студента — 2026','DIS alias');
foreach($p->query('SELECT * FROM letter_templates')->fetchAll(PDO::FETCH_ASSOC) as $t){
    foreach([true,false] as $show){
        $raw=$fields;$raw['showOrder']=$show;
        $checked=letter_fields((object)['fields'=>(object)$raw]);
        expect($checked['showOrder']===$show&&$checked['orderNumber']==='15','retain order details when toggled');
        foreach([false,true] as $print){
            $out=letter_render($t,$checked,$print?$sig+['signedRevision'=>5,'printLayout'=>4]:null,$print)['html'];
            expect(str_contains($out,'Приказ №')===$show,'order toggle '.$t['id']);
            if($t['id']!=='mant-v1')expect(str_contains($out,'Казань, 2026 г.')!==$show,'city and year '.$t['id']);
        }
    }
}
echo "PASS optional order in preview and print\n";

$p->exec("UPDATE letter_templates SET id='manual-dis',created_by='user',name='Благодарность ДИС' WHERE id='student-day-thank-you-v1'");
letters_migrate($p,false);
expect((int)$p->query("SELECT count(*) FROM letter_templates WHERE id='student-day-thank-you-v1'")->fetchColumn()===0,'do not duplicate preexisting manually uploaded project letter');
echo "PASS template previews, orders, project mapping and duplicate checking\n";


foreach([[$certificate,'top:87.9%'],[$student,'top:92.5%'],[$golosa,'top:685px']] as [$template,$orderLine]){
    $newPrint=letter_render($template,$fields,$sig+['signedRevision'=>3,'printLayout'=>3],true)['html'];
    $previousPrint=letter_render($template,$fields,$sig+['signedRevision'=>3,'printLayout'=>2],true)['html'];
    expect(str_contains($newPrint,$orderLine)&&!str_contains($previousPrint,$orderLine),'updated order position is only used for new documents');
    expect(substr_count($newPrint,'Казань, 2026 г.')===2,'one city and year per page');
    expect(substr_count($newPrint,'Приказ № 15 от «02» марта 2026 г.')===2,'one independent order per page');
}
echo "PASS separate footer lines and preservation of approved documents\n";

$sent=[];
$count=letter_review_mail(['a@example.org','B@example.org','b@example.org','c@example.org'],['name'=>'Тест','email'=>'a@example.org'],'Комплект','check-id',function($to,$subject,$body,$headers)use(&$sent){
    $sent[]=$to;
    expect(str_contains(base64_decode($body),'letters.html?letter=check-id'),'link to review');
    return $to!=='b@example.org';
});
expect($sent===['b@example.org','c@example.org']&&$count===1,'skip submitter, deduplicate, continue on mail failure');
expect(letter_spacing(" В.В.Шаталов,  Казань,2026 г. ")==='В. В. Шаталов, Казань, 2026 г.','initials and spacing');
foreach([$thanks,$student,$golosa,$certificate] as $t){
    $blank=['recipients'=>['Иван   Иванов'],'orderNumber'=>'','orderDate'=>'','body'=>'','showOrder'=>true];
    $on=letter_render($t,$blank,null)['html'];
    expect(!str_contains($on,'Казань, 2026 г.')&&str_contains($on,'Приказ № _____')&&str_contains($on,'Иван Иванов'),'toggle without date');
}
echo "PASS review email recipients, blank order and spaces\n";
