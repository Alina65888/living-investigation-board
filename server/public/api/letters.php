<?php
declare(strict_types=1);
// Letter content is kept separate from task and contract data. Templates never run their own scripts.
const LETTER_FIELDS = ['recipient','body','order','orderNumber','orderDate','signerName','signerRole','signature'];
const LETTER_ARTWORK=[
    'mant-v1'=>'mant',
    'forum-certificate-v1'=>'forum-certificate',
    'forum-thank-you-v1'=>'forum-certificate',
    'student-day-certificate-v1'=>'student-day-certificate',
    'student-day-thank-you-v1'=>'student-day-thank-you',
    'golosa-povolzhya-thank-you-v1'=>'golosa-povolzhya-thank-you'
];
function letters_migrate(PDO $pdo, bool $mysql): void {
    $long=$mysql?'LONGTEXT':'TEXT';
    foreach ([
        "letter_templates (id VARCHAR(64) PRIMARY KEY, name VARCHAR(200) NOT NULL, html $long NOT NULL, defaults_json $long NOT NULL, orientation VARCHAR(20) NOT NULL, created_by VARCHAR(191) NOT NULL, created_at VARCHAR(40) NOT NULL)",
        "letters (id VARCHAR(64) PRIMARY KEY, template_id VARCHAR(64) NOT NULL, author VARCHAR(191) NOT NULL, title VARCHAR(200) NOT NULL, status VARCHAR(20) NOT NULL, fields_json $long NOT NULL, revision INT NOT NULL, approval_json $long, note TEXT NOT NULL, created_at VARCHAR(40) NOT NULL, updated_at VARCHAR(40) NOT NULL)",
        "letter_signatures (email VARCHAR(191) PRIMARY KEY, data_json $long NOT NULL)",
        "letter_template_signatures (template_id VARCHAR(64) PRIMARY KEY, data_json $long, revision INT NOT NULL DEFAULT 0)",
        "letter_events (id VARCHAR(64) PRIMARY KEY, letter_id VARCHAR(64) NOT NULL, revision INT NOT NULL, actor VARCHAR(191) NOT NULL, action VARCHAR(30) NOT NULL, note TEXT NOT NULL, created_at VARCHAR(40) NOT NULL)"
    ] as $table) $pdo->exec('CREATE TABLE IF NOT EXISTS '.$table.($mysql?' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4':''));
    foreach ([
        ['mant-v1','Благодарственное письмо МАНТ','mant'],
        ['forum-certificate-v1','Сертификат участника · Дружба народов — богатство Татарстана','forum-certificate'],
        ['forum-thank-you-v1','Благодарственное письмо · Дружба народов — богатство Татарстана','forum-thank-you'],
        ['student-day-certificate-v1','Сертификат участника · День иностранного студента — 2026','student-day-certificate'],
        ['student-day-thank-you-v1','Благодарственное письмо · День иностранного студента — 2026','student-day-thank-you'],
        ['golosa-povolzhya-thank-you-v1','Благодарственное письмо · Голоса Поволжья — 2026','golosa-povolzhya-thank-you']
    ] as [$id,$name,$asset]) {
        $st=$pdo->prepare('SELECT id FROM letter_templates WHERE id=?');$st->execute([$id]);
        if (!$st->fetchColumn()) {
            // Do not duplicate an equivalent previously uploaded custom letter.
            $isNewThankYou=in_array($asset,['student-day-thank-you','golosa-povolzhya-thank-you','forum-thank-you'],true);
            if ($isNewThankYou) {
                $subject=$asset==='forum-thank-you'?'дружба народов':($asset==='student-day-thank-you'?'день иностранного студента':'голоса поволжья');
                $existing=$pdo->query('SELECT name FROM letter_templates')->fetchAll(PDO::FETCH_COLUMN);
                $duplicate=false;
                foreach ($existing as $existingName) {
                    $lower=mb_strtolower((string)$existingName,'UTF-8');
                    if(preg_match('~20(?!26)\d{2}~u',$lower))continue;
                    $matches=str_contains($lower,$subject)||($asset==='student-day-thank-you'&&preg_match('~\bдис\b~u',$lower))||($asset==='forum-thank-you'&&preg_match('~\bднбт\b~u',$lower));
                    if ($matches&&preg_match('~благодар|\bблаг\b|\bбп\b~u',$lower)){$duplicate=true;break;}
                }
                if ($duplicate) continue;
            }
            $st=$pdo->prepare(($mysql?'INSERT IGNORE':'INSERT OR IGNORE').' INTO letter_templates VALUES (?,?,?,?,?,?,?)');
            $st->execute([$id,$name,file_get_contents(__DIR__.'/letter-assets/'.$asset.'.html'),file_get_contents(__DIR__.'/letter-assets/'.$asset.'.json'),'landscape','system',now()]);
        }
    }
    // Refresh built-in layouts without changing recipients or shared signatures.
    foreach([
        ['forum-certificate-v1','forum-certificate','certificate-v4'],
        ['student-day-certificate-v1','student-day-certificate','student-certificate-v3'],
        ['student-day-thank-you-v1','student-day-thank-you','student-day-thank-you-v2'],
        ['golosa-povolzhya-thank-you-v1','golosa-povolzhya-thank-you','volga-letter-v1']
    ] as [$id,$asset,$version]){
        $st=$pdo->prepare("SELECT id FROM letter_templates WHERE id=? AND created_by='system' AND html NOT LIKE ?");
        $st->execute([$id,'%/* '.$version.' */%']);
        if($st->fetchColumn()){
            $st=$pdo->prepare("UPDATE letter_templates SET html=?,defaults_json=? WHERE id=? AND created_by='system'");
            $st->execute([file_get_contents(__DIR__.'/letter-assets/'.$asset.'.html'),file_get_contents(__DIR__.'/letter-assets/'.$asset.'.json'),$id]);
        }
    }
    // Migrate each template once. Prefer the signer of its most recent approval
    // when several administrators had configured the same template.
    $missing=$pdo->query('SELECT t.* FROM letter_templates t LEFT JOIN letter_template_signatures s ON s.template_id=t.id WHERE s.template_id IS NULL')->fetchAll(PDO::FETCH_ASSOC);
    if ($missing) {
        $legacy=[];
        foreach ($pdo->query('SELECT email,data_json FROM letter_signatures ORDER BY email')->fetchAll(PDO::FETCH_ASSOC) as $row) $legacy[$row['email']]=json_decode($row['data_json'],true);
        $recent=[];
        foreach ($pdo->query("SELECT template_id,approval_json FROM letters WHERE status='approved' ORDER BY updated_at DESC,id DESC")->fetchAll(PDO::FETCH_ASSOC) as $row) {
            if (!isset($recent[$row['template_id']])) $recent[$row['template_id']]=json_decode($row['approval_json'],true)['approvedBy']??'';
        }
        foreach ($missing as $template) {
            $signature=null;
            $owners=array_unique(array_merge([$recent[$template['id']]??'', $template['created_by']],array_keys($legacy)));
            foreach ($owners as $owner) {
                $candidate=$legacy[$owner]??null;
                if (!$candidate || !isset($candidate['placements'][$template['id']])) continue;
                $signature=array_intersect_key($candidate,array_flip(['image','signerName','signerRole']));
                $signature['placement']=letter_placement($candidate['placements'][$template['id']],$signature,$template);
                break;
            }
            $st=$pdo->prepare(($mysql?'INSERT IGNORE':'INSERT OR IGNORE').' INTO letter_template_signatures VALUES (?,?,?)');
            $st->execute([$template['id'],$signature?json_encode($signature,JSON_FLAGS):null,$signature?1:0]);
        }
    }
    // The certificates use the same MANT signer's image in its own signature slot.
    $st=$pdo->query("SELECT data_json FROM letter_template_signatures WHERE template_id='mant-v1'");
    $mant=json_decode($st->fetchColumn()?:'null',true);
    if ($mant && preg_replace('/[\s.]+/u','',$mant['signerName'])==='ВВШаталов') {
        $image=getimagesizefromstring(base64_decode(explode(',',$mant['image'],2)[1],true));
        foreach([
            ['forum-certificate-v1','forum-certificate',51.75,81.3,14.2,6.8],
            ['forum-thank-you-v1','forum-thank-you',51.75,81.3,14.2,6.8],
            ['student-day-certificate-v1','student-day-certificate',60,83.5,16,8],
            ['student-day-thank-you-v1','student-day-thank-you',60,85,15,10],
            ['golosa-povolzhya-thank-you-v1','golosa-povolzhya-thank-you',50,80,16,9]
        ] as [$id,$asset,$x,$bottom,$maxWidth,$maxHeight]){
            $defaults=json_decode(file_get_contents(__DIR__.'/letter-assets/'.$asset.'.json'),true);
            $width=min($maxWidth,$maxHeight/((1123/794)*$image[1]/$image[0]));
            if($width<3)continue;
            $height=$width*(1123/794)*$image[1]/$image[0];
            $signature=['image'=>$mant['image'],'signerName'=>$defaults['signerName'],'signerRole'=>$defaults['signerRole'],'placement'=>['x'=>$x,'y'=>max(0,$bottom-$height),'width'=>$width]];
            $st=$pdo->prepare("UPDATE letter_template_signatures SET data_json=?,revision=1 WHERE template_id=? AND data_json IS NULL AND revision=0");
            $st->execute([json_encode($signature,JSON_FLAGS),$id]);
        }
    }
}
function letter_dom(string $html): DOMDocument {
    if (!class_exists('DOMDocument')) fail(503,'Для макетов включите расширение PHP DOM в настройках хостинга.');
    $d=new DOMDocument('1.0','UTF-8');$old=libxml_use_internal_errors(true);
    $d->loadHTML('<?xml encoding="UTF-8">'.$html,LIBXML_NONET|LIBXML_NOERROR|LIBXML_NOWARNING);libxml_clear_errors();libxml_use_internal_errors($old);return $d;
}
function letter_inner(DOMNode $node): string {$s='';foreach($node->childNodes as $n)$s.=$node->ownerDocument->saveHTML($n);return $s;}
function letter_nodes(DOMDocument $d,string $query): array {return iterator_to_array((new DOMXPath($d))->query($query));}
function letter_sanitize(string $html): array {
    if(strlen($html)>2*1024*1024)fail(413,'HTML-макет должен быть не больше 2 МБ.');
    $d=letter_dom($html);
    // Import the supplied standalone editor without evaluating its JavaScript.
    $tpl=letter_nodes($d,'//template[@id="tpl"]')[0]??null;
    if($tpl){
        $styles='';foreach($d->getElementsByTagName('style') as $s)$styles.='<style>'.$s->textContent.'</style>';
        $fragment=letter_inner($tpl);
        if(preg_match('/const\s+LOGO\s*=\s*"(data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+\/=]+)"/',$html,$m)){
            $fragment=preg_replace('/data-logo=""/','data-logo="" src="'.$m[1].'"',$fragment);
        }
        $d=letter_dom('<html><head>'.$styles.'</head><body>'.$fragment.'</body></html>');
    }
    foreach(letter_nodes($d,'//*[contains(concat(" ",normalize-space(@class)," ")," js-name ")]') as $n)$n->setAttribute('data-field','recipient');
    foreach(letter_nodes($d,'//*[contains(concat(" ",normalize-space(@class)," ")," js-order ")]') as $n)$n->setAttribute('data-field','order');
    if($tpl){
        $ps=letter_nodes($d,'//body//p');if(count($ps)===1)$ps[0]->setAttribute('data-field','body');
        foreach(letter_nodes($d,'//div[contains(@style,"grid-template-columns: 1fr 220px 1fr")]') as $row){
            $cols=[];foreach($row->childNodes as $n)if($n instanceof DOMElement)$cols[]=$n;
            if(count($cols)===3){$cols[0]->setAttribute('data-field','signerRole');$cols[1]->setAttribute('data-field','signature');$cols[1]->setAttribute('style','height:55px;border-bottom:1px solid;display:flex;align-items:center;justify-content:center');$cols[2]->setAttribute('data-field','signerName');}
        }
    }
    $tags=explode(' ','html head body title style div span p h1 h2 h3 h4 h5 h6 br hr b strong i em u small sup sub ul ol li table thead tbody tfoot tr td th colgroup col img svg g defs pattern path rect circle ellipse line polyline polygon text tspan use image');
    $attrs=explode(' ','class id style title lang dir role aria-hidden aria-label width height viewbox preserveaspectratio x y x1 y1 x2 y2 cx cy r rx ry d points fill stroke stroke-width opacity transform patternunits patterntransform colspan rowspan align valign data-field');
    foreach(array_reverse(letter_nodes($d,'//*')) as $n){
        if(!in_array(strtolower($n->tagName),$tags,true)){$n->parentNode?->removeChild($n);continue;}
        foreach(iterator_to_array($n->attributes) as $a){$key=strtolower($a->name);$v=trim($a->value);
            $image=($key==='src'&&strtolower($n->tagName)==='img')||in_array($key,['href','xlink:href'],true);
            if($image){if(!preg_match('~^(?:#[a-zA-Z0-9_-]+|data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+)$~D',$v))$n->removeAttribute($a->name);}
            elseif(!in_array($key,$attrs,true)||($key==='data-field'&&!in_array($v,LETTER_FIELDS,true)))$n->removeAttribute($a->name);
        }
    }
    // Plain markers can be used in any new HTML layout; markers in attributes are not evaluated.
    foreach(letter_nodes($d,'//body//text()[not(ancestor::style)]') as $node){
        if(!preg_match('/\{\{('.implode('|',LETTER_FIELDS).')\}\}/',$node->textContent))continue;
        $parts=preg_split('/\{\{('.implode('|',LETTER_FIELDS).')\}\}/',$node->textContent,-1,PREG_SPLIT_DELIM_CAPTURE);
        foreach($parts as $i=>$part){$n=$i%2?$d->createElement('span'):$d->createTextNode($part);if($i%2)$n->setAttribute('data-field',$part);$node->parentNode->insertBefore($n,$node);}$node->parentNode->removeChild($node);
    }
    $fields=[];$defaults=[];foreach(letter_nodes($d,'//*[@data-field]') as $n){$key=$n->getAttribute('data-field');$fields[]=$key;if(in_array($key,['body','signerName','signerRole'],true))$defaults[$key]=trim($n->textContent);if($key==='signature')while($n->firstChild)$n->removeChild($n->firstChild);}
    foreach(['recipient','signature','signerName','signerRole'] as $key)if(!in_array($key,$fields,true))fail(400,'В макете не найдено поле {{'.$key.'}}. Добавьте его в HTML или используйте образец МАНТ.');
    $styles='';foreach($d->getElementsByTagName('style') as $s)$styles.='<style>'.$s->textContent.'</style>';
    $body=$d->getElementsByTagName('body')->item(0);if(!$body)fail(400,'В HTML нет содержимого письма.');
    $clean=$styles.letter_inner($body);if(strlen($clean)>3*1024*1024)fail(413,'После обработки макет слишком большой. Уменьшите встроенные изображения.');
    return ['html'=>$clean,'defaults'=>$defaults,'fields'=>array_values(array_unique($fields))];
}
function letter_project(string $name): string {
    $value=mb_strtolower($name,'UTF-8');
    if (str_contains($value,'день иностранного студента')||preg_match('~\bдис\b~u',$value)) return 'День иностранного студента — 2026';
    if (str_contains($value,'дружба народов')||preg_match('~\bднбт\b~u',$value)) return 'Дружба народов — богатство Татарстана';
    if (str_contains($value,'голоса поволжья')) return 'Голоса Поволжья — 2026';
    if (str_contains($value,'многоликий татарстан')) return 'Многоликий Татарстан';
    if (str_contains($value,'жемчужина мира')) return 'Жемчужина мира';
    return 'Общие макеты';
}
function letter_template(string $id): array {return one('SELECT * FROM letter_templates WHERE id=?',[$id])??fail(404,'Макет не найден');}
function letter_access(array $me,string $id): array {$r=one('SELECT * FROM letters WHERE id=?',[$id])??fail(404,'Письмо не найдено');if($me['role']!=='admin'&&$r['author']!==$me['email'])fail(403,'Письмо доступно автору и администратору');return $r;}
function letter_fields(object $body): array {
    $x=prop($body,'fields');if(!is_object($x))fail(400,'Заполните поля письма');
    $names=prop($x,'recipients',[]);if(!is_array($names)||count($names)>200)fail(400,'В одном комплекте может быть до 200 получателей.');
    foreach($names as $i=>$name)if(!is_string($name)||mb_strlen($name)>200)fail(400,'Проверьте ФИО в строке '.($i+1).': не более 200 символов.');
    $names=array_values(array_filter(array_map('trim',$names),fn($n)=>$n!==''));
    $date=clip(prop($x,'orderDate',''),10);if($date!==''&&(!preg_match('/^\d{4}-\d{2}-\d{2}$/D',$date)||!checkdate((int)substr($date,5,2),(int)substr($date,8,2),(int)substr($date,0,4))))fail(400,'Проверьте дату приказа');
    return ['recipients'=>$names,'body'=>clip(prop($x,'body',''),2200),'orderNumber'=>clip(prop($x,'orderNumber',''),80),'orderDate'=>$date,'showOrder'=>(bool)prop($x,'showOrder',$date!==''||trim((string)prop($x,'orderNumber',''))!=='')];
}
function letter_public(array $r): array {
    $r['fields']=json_decode($r['fields_json'],true);$r['revision']=(int)$r['revision'];$approval=json_decode($r['approval_json']??'null',true);
    $r['approval']=$approval?array_diff_key($approval,['image'=>true]):null;unset($r['fields_json'],$r['approval_json']);return $r;
}
function letter_signature(object $b): array {
    $image=(string)prop($b,'image','');$name=trim(clip(prop($b,'signerName',''),120));$role=trim(clip(prop($b,'signerRole',''),160));
    if(!$name||!$role)fail(400,'Укажите имя и должность подписанта');
    if(strlen($image)>1400000||!preg_match('~^data:image/(png|jpeg);base64,([A-Za-z0-9+/=]+)$~D',$image,$m))fail(400,'Загрузите подпись PNG или JPEG размером до 1 МБ.');
    $bytes=base64_decode($m[2],true);$size=$bytes?@getimagesizefromstring($bytes):false;
    if(!$size||!in_array($size[2],[IMAGETYPE_PNG,IMAGETYPE_JPEG],true)||$size[0]>4000||$size[1]>4000)fail(400,'Не удалось прочитать изображение подписи. Максимальная сторона: 4000 пикселей.');
    return ['image'=>$image,'signerName'=>$name,'signerRole'=>$role];
}
// Placement uses percentages of the A4 sheet, with aspect ratio preserved.
function letter_placement(mixed $value,array $signature,array $template): ?array {
    if($value===null)return null;
    if(!is_object($value)&&!is_array($value))fail(400,'Проверьте положение подписи.');
    $p=(array)$value;$out=[];
    foreach(['x','y','width'] as $key){$n=$p[$key]??null;if(!is_int($n)&&!is_float($n))fail(400,'Проверьте положение подписи.');if(!is_finite((float)$n))fail(400,'Проверьте положение подписи.');$out[$key]=round((float)$n,4);}
    $image=getimagesizefromstring(base64_decode(explode(',',$signature['image'],2)[1],true));
    $pageRatio=$template['orientation']==='landscape'?1123/794:794/1123;
    $height=$out['width']*$pageRatio*$image[1]/$image[0];
    if($out['width']<3||$out['width']>50||$out['x']<0||$out['y']<0||$out['x']+$out['width']>100.01||$out['y']+$height>100.01)fail(400,'Подпись выходит за границы листа. Уменьшите ее или переместите.');
    return $out;
}
// A saved signature belongs to a template. Personal images are only a source
// for a template that has not yet been configured.
function letter_template_signature(array $template,?array $me=null,bool $lock=false): array {
    $row=one('SELECT data_json,revision FROM letter_template_signatures WHERE template_id=?'.($lock&&is_mysql()?' FOR UPDATE':''),[$template['id']]);
    if (!$row) fail(409,'Обновите библиотеку макетов.');
    $signature=$row['data_json']?json_decode($row['data_json'],true):null;
    $source='';
    if (!$signature && $me) {
        $personal=one('SELECT data_json FROM letter_signatures WHERE email=?',[$me['email']]);
        $source=$personal['data_json']??'';
        if (!$source) {
            $shared=one('SELECT data_json FROM letter_template_signatures WHERE data_json IS NOT NULL ORDER BY template_id LIMIT 1');
            $source=$shared['data_json']??'';
        }
        if ($source) {
            $signature=array_intersect_key(json_decode($source,true),array_flip(['image','signerName','signerRole']));
            $defaults=json_decode($template['defaults_json'],true);
            $signature['signerName']=$defaults['signerName']??$signature['signerName'];
            $signature['signerRole']=$defaults['signerRole']??$signature['signerRole'];
            $signature['placement']=null;
        }
    }
    return ['signature'=>$signature,'revision'=>(int)$row['revision'],'version'=>hash('sha256',$template['id'].'|'.$row['revision'].'|'.($row['data_json']??$source))];
}
function letter_store_template_signature(string $id,array $signature,int $revision): void {
    $st=q('UPDATE letter_template_signatures SET data_json=?,revision=revision+1 WHERE template_id=? AND revision=?',[json_encode($signature,JSON_FLAGS),$id,$revision]);
    if ($st->rowCount()!==1) fail(409,'Подпись макета изменена другим пользователем. Откройте настройки заново.');
}
function letter_spacing(string $s): string {
    $s=preg_replace('/\h+/u',' ',trim(str_replace(["\r\n","\r"],"\n",$s)));
    $s=preg_replace('/ *\n */u',"\n",$s);
    $s=preg_replace('/ +([,;:!?»])/u','$1',$s);
    $s=preg_replace('/([,;:!?])(?=[а-яА-ЯёЁ«])/u','$1 ',$s);
    $s=preg_replace('/(?<=\p{L}),(?=\d{4}\b)/u',', ',$s);
    return preg_replace('/(?<=\b[А-ЯЁ])\.(?=[А-ЯЁ])/u','. ',$s);
}
// Delivery runs after commit. No mail is sent by CLI tests or by a failed/stale submission.
function letter_review_mail(array $admins,array $sender,string $title,string $id,?callable $transport=null): int {
    $clean=static fn(string $s):string=>trim(preg_replace('/[\p{C}\s]+/u',' ',$s));
    $body="На согласование поступил документ.\r\n\r\nАвтор: ".$clean($sender['name']??'')."\r\nДокумент: ".$clean($title).
        "\r\n\r\nОткрыть на сайте\r\nhttps://zadachimantckd.ru/letters.html?letter=".rawurlencode($id);
    $subject='=?UTF-8?B?'.base64_encode('Документ на согласовании').'?=';
    $headers="From: noreply@zadachimantckd.ru\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64";
    $send=$transport??static fn($to,$subject,$content,$headers)=>PHP_SAPI!=='cli'&&PHP_SAPI!=='cli-server'&&function_exists('mail')&&@mail($to,$subject,$content,$headers);
    $failed=0;
    foreach(array_unique(array_map('norm_email',$admins)) as $email){
        if($email===norm_email($sender['email']))continue;
        try{
            if(!filter_var($email,FILTER_VALIDATE_EMAIL)||!$send($email,$subject,chunk_split(base64_encode($body)),$headers))$failed++;
        }catch(Throwable $e){$failed++;}
    }
    return $failed;
}
function letter_change(array $me,object $b): array {
    $action=(string)prop($b,'action','');$pdo=db();$pdo->beginTransaction();
    try {
        $r=letter_access($me,(string)prop($b,'id',''));
        if((int)prop($b,'revision',-1)!==(int)$r['revision'])fail(409,'Письмо уже изменилось. Откройте его заново перед действием.');
        $status=$r['status'];$approval=$r['approval_json'];$fields=$r['fields_json'];$note=$r['note'];$title=$r['title'];$recipients=[];
        if($action==='delete'){
            if(!in_array($status,['draft','returned'],true))fail(409,'Удалять можно только черновики и письма, возвращенные на доработку.');
            if(function_exists('site_backup_snapshot'))site_backup_snapshot('before-letter-delete',true,true);
            $st=$pdo->prepare('DELETE FROM letters WHERE id=? AND revision=?');$st->execute([$r['id'],$r['revision']]);
            if($st->rowCount()!==1)fail(409,'Письмо изменилось. Откройте список заново.');
            q('DELETE FROM letter_events WHERE letter_id=?',[$r['id']]);$pdo->commit();return ['ok'=>true,'deletedId'=>$r['id']];
        } elseif($action==='save'){
            if(!in_array($status,['draft','returned'],true))fail(409,'Сначала верните письмо в черновики. Согласованная версия защищена от правок.');
            $fields=json_encode(letter_fields($b),JSON_FLAGS);$title=trim(clip(prop($b,'title',''),200))?:'Благодарственное письмо';$approval=null;
        } elseif($action==='submit'){
            if(!in_array($status,['draft','returned'],true))fail(409,'Письмо уже отправлено');
            $f=json_decode($fields,true);if(!$f['recipients'])fail(400,'Добавьте хотя бы одного получателя');
            $status='pending';$note='';$approval=null;$recipients=admin_emails();
        } elseif($action==='approve'){
            require_admin($me);if($status!=='pending')fail(409,'На согласовании уже другая версия письма');
            $template=letter_template($r['template_id']);
            $state=letter_template_signature($template,null,true);$signature=$state['signature'];
            if (!$signature) fail(400,'Сначала настройте подпись для этого макета в библиотеке.');
            if(!hash_equals($state['version'],(string)prop($b,'signatureVersion','')))fail(409,'Подпись макета изменилась. Проверьте ее и согласуйте документ заново.');
            $placement=letter_placement($signature['placement']??null,$signature,$template);
            if($placement===null)fail(400,'Сначала настройте подпись для этого макета в библиотеке. Это нужно сделать один раз.');
            $snapshot=array_intersect_key($signature,array_flip(['image','signerName','signerRole']))+['placement'=>$placement,'approvedBy'=>$me['email'],'approvedName'=>$me['name'],'approvedAt'=>now(),'signedRevision'=>(int)$r['revision']+1,'printLayout'=>5];
            $approval=json_encode($snapshot,JSON_FLAGS);$status='approved';$note='';$recipients=[$r['author']];
        } elseif($action==='return'){
            require_admin($me);if($status!=='pending')fail(409,'Письмо сейчас не на согласовании');$note=trim(clip(prop($b,'note',''),2000));if(!$note)fail(400,'Напишите, что нужно исправить');$status='returned';$approval=null;$recipients=[$r['author']];
        } elseif($action==='revise'){
            if(!in_array($status,['pending','approved'],true))fail(409,'Письмо уже можно редактировать');$status='draft';$approval=null;$note='';$recipients=admin_emails();
        } else fail(400,'Неизвестное действие');
        $revision=(int)$r['revision']+1;
        $st=$pdo->prepare('UPDATE letters SET title=?,status=?,fields_json=?,approval_json=?,note=?,revision=?,updated_at=? WHERE id=? AND revision=?');
        $st->execute([$title,$status,$fields,$approval,$note,$revision,now(),$r['id'],$r['revision']]);if($st->rowCount()!==1)fail(409,'Письмо изменилось. Откройте его заново.');
        q('INSERT INTO letter_events VALUES (?,?,?,?,?,?,?)',[uid(),$r['id'],$revision,$me['email'],$action,$action==='return'?$note:'',now()]);
        $labels=['submit'=>'На согласовании','approve'=>'Согласовано и подписано','return'=>'Нужны правки','revise'=>'Возвращено в черновики'];
        foreach(array_unique($recipients) as $email)if($email!==$me['email'])flush_notes([[$email,($labels[$action]??'Обновлено').': благодарственное письмо «'.$title.'». Меню → Благодарственные письма.',null]]);
        $pdo->commit();
        $result=letter_public(letter_access($me,$r['id']));
        if($action==='submit'&&letter_review_mail($recipients,$me,$title,$r['id'])>0){
            $result['mailWarning']=true;
            error_log('Letter review notification could not be handed to the mail server');
        }
        return $result;
    }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
}
function letter_order(array $f): string {
    $months=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];$date=$f['orderDate']??'';
    $date=$date?('«'.substr($date,8,2).'» '.$months[(int)substr($date,5,2)-1].' '.substr($date,0,4).' г.'):'«____» ________________ 20___ г.';
    return 'Приказ № '.(($f['orderNumber']??'')?:'_____').' от '.$date;
}
function letter_thumbnail(array $t): string {
    $defaults=json_decode($t['defaults_json'],true);
    $asset=LETTER_ARTWORK[$t['id']]??null;
    if($asset&&$t['created_by']==='system'){
        $file=__DIR__.'/letter-assets/'.$asset.'-small.webp';
        if(is_file($file)){
            $small='data:image/webp;base64,'.base64_encode(file_get_contents($file));
            $t['html']=preg_replace('~data:image/(?:jpeg|png);base64,[a-zA-Z0-9+/=]+~',$small,$t['html'],1);
        }
    }
    $fields=['recipients'=>['Имя Фамилия'],'body'=>$defaults['body']??'','orderNumber'=>'','orderDate'=>''];
    return letter_render($t,$fields,null,false,$t['name'],false,false,true)['html'];
}
function letter_render(array $template,array $fields,?array $approval,bool $print=false,string $title='Благодарственное письмо',bool $signatureEditor=false,bool $draftSignature=false,bool $thumbnail=false): array {
    $oldApproval=isset($approval['signedRevision'])&&!isset($approval['printLayout']);
    $art=LETTER_ARTWORK[$template['id']]??'';
    $thankYou=in_array($art,['student-day-thank-you','golosa-povolzhya-thank-you'],true);
    if($thankYou&&$oldApproval)$template['html']=file_get_contents(__DIR__.'/letter-assets/'.$art.'-signed-v1.html');
    $nonce=base64_encode(random_bytes(18));
    $csp="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'nonce-$nonce'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; sandbox allow-scripts allow-modals";
    $d=letter_dom($template['html']);$css='';foreach(iterator_to_array($d->getElementsByTagName('style')) as $s){$css.=$d->saveHTML($s);$s->parentNode->removeChild($s);}
    if(!$oldApproval){
        // Keep the order clear of the forum's year, and match the two DIS footers.
        $css.='<style>.certificate [data-field="order"]{top:84%;font-weight:400;font-size:14px}.student-certificate [data-field="order"]{top:88.1%;font-size:17px;background:transparent}.letter-paper [data-field="order"]{white-space:nowrap}</style>';
    }
    $body=$d->getElementsByTagName('body')->item(0);$fragment=$body?letter_inner($body):'';
    // Give the order its own line below the existing artwork. Never move a saved signature.
    // Previously approved copies keep the original footer, including those from layout 2.
    if(!isset($approval['signedRevision'])||($approval['printLayout']??0)>=3){
        if($template['id']==='forum-certificate-v1'){
            $css.='<style>
.certificate [data-field="order"]{top:87.9%;min-height:0;height:3%;background:#faf3e7}
.certificate .forum-place{position:absolute;left:35%;width:30%;top:90.9%;background:#faf3e7;text-align:center;font-size:15px;line-height:20px}
</style>';
            $fragment=str_replace('<div class="certificate">','<div class="certificate"><div class="forum-place">Казань, 2026 г.</div>',$fragment);
        }elseif($template['id']==='student-day-certificate-v1'){
            $css.='<style>
.student-certificate [data-field="order"]{top:92.5%;min-height:0;height:20px;line-height:20px}
.student-certificate .place{top:95.35%;line-height:24px;font-size:23px}
</style>';
        }elseif($template['id']==='golosa-povolzhya-thank-you-v1'){
            $css.='<style>
.letter-golosa [data-field="order"]{top:685px;line-height:20px}
.letter-golosa .place{top:713px;line-height:24px}
</style>';
        }
    }
    $placement=$approval['placement']??null;
    $defaults=json_decode($template['defaults_json'],true);if($thankYou&&trim($fields['body'])==='')$fields['body']=$defaults['body']??'';
    // Keep the previously approved printout and ignore disabled details only while rendering.
    $legacyFooter=isset($approval['signedRevision'])&&($approval['printLayout']??1)<4;
    $showOrder=$legacyFooter||($fields['showOrder']??($fields['orderNumber']!==''||$fields['orderDate']!==''));
    if(!$showOrder)$fields['orderNumber']=$fields['orderDate']='';
    $newFooter=!isset($approval['signedRevision'])||($approval['printLayout']??0)>=5;
    $hidePlace=!$legacyFooter&&$showOrder&&($newFooter||$fields['orderDate']!=='')&&isset(LETTER_ARTWORK[$template['id']]);
    if($newFooter){
        $css.='<style>
.letter-paper .letter-draft{top:3px;bottom:auto;font-size:10px}
.sheet .js-order{align-self:flex-start;margin-left:121px;max-width:333px;line-height:16px;text-align:left}
.letter-dis [data-field="order"],.student-certificate [data-field="order"]{top:92.9%;height:26px;line-height:26px}
.letter-dis .place,.student-certificate .place{top:92.9%;font-size:23px;line-height:26px}
.letter-golosa [data-field="signerRole"]{font-size:17px}
.letter-golosa [data-field="order"]{top:703px;line-height:24px}
.forum-thanks [data-field="order"],.certificate [data-field="order"]{top:88.6%;height:4%;font-size:14px;font-weight:400;background:#faf3e7}
.forum-thanks .thanks-place,.certificate .forum-place{top:88.6%;height:4%;line-height:31px}
.forum-thanks [data-field="order"]:empty,.certificate [data-field="order"]:empty{visibility:hidden}
</style>';
        $fields['orderNumber']=preg_replace('/^№\s*/u','',letter_spacing($fields['orderNumber']));
    }
    // The forum backgrounds contain a printed year. Keep their opaque covers even with no text.
    if($hidePlace){
        $footer=letter_dom('<html><body>'.$fragment.'</body></html>');
        foreach(letter_nodes($footer,'//*[@class="place" or @class="forum-place" or @class="thanks-place"]') as $node)$node->textContent='';
        $fragment=letter_inner($footer->getElementsByTagName('body')->item(0));
    }
    $names=$fields['recipients']?:['Иван Иванов'];if(!$print)$names=array_slice($names,0,1);
    $pages='';foreach($names as $index=>$name){
        $page=letter_dom('<html><body>'.$fragment.'</body></html>');
        $values=['recipient'=>$name,'body'=>$fields['body'],'order'=>$showOrder?letter_order($fields):'','orderNumber'=>$fields['orderNumber'],'orderDate'=>$fields['orderDate'],'signerName'=>$approval['signerName']??$defaults['signerName']??'','signerRole'=>$approval['signerRole']??$defaults['signerRole']??''];
        if($newFooter){
            $values=array_map('letter_spacing',$values);
            if(!$showOrder&&$template['id']==='mant-v1')$values['order']='Казань, 2026 г.';
        }
        foreach(letter_nodes($page,'//*[@data-field]') as $n){$key=$n->getAttribute('data-field');while($n->firstChild)$n->removeChild($n->firstChild);
            if($key==='signature'){if($approval){$im=$page->createElement('img');$im->setAttribute('data-letter-signature','');$im->setAttribute('alt','Подпись');$im->setAttribute('style','max-width:100%;max-height:70px;object-fit:contain');$n->appendChild($im);}}
            else $n->appendChild($page->createTextNode($values[$key]??''));
        }
        $pageContent=letter_inner($page->getElementsByTagName('body')->item(0));
        if (!letter_nodes($page,'//*[@data-field="order" or @data-field="orderNumber" or @data-field="orderDate"]') && (($fields['orderNumber']??'')!==''||($fields['orderDate']??'')!=='')) {
            $pageContent.='<div class="letter-auto-order">'.htmlspecialchars(letter_order($fields),ENT_QUOTES,'UTF-8').'</div>';
        }
        $pages.='<div class="letter-wrap"><div class="letter-paper">'.$pageContent.($thumbnail?'':(($signatureEditor||$draftSignature)?'<div class="letter-draft">Предпросмотр подписи · не согласовано</div>':(!$approval?'<div class="letter-draft">Черновик · без подписи</div>':''))).'</div></div>';
        if(strlen($pages)>24*1024*1024)fail(413,'Комплект слишком большой. Разделите получателей на несколько писем.');
    }
    $land=$template['orientation']==='landscape';$w=$land?1123:794;$h=$land?794:1123;$pageSize=$land?'297mm 210mm':'210mm 297mm';$pageW=$land?'297mm':'210mm';$pageH=$land?'210mm':'297mm';
    $metaCsp=str_replace('; sandbox allow-scripts allow-modals','',$csp);
    $head='<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'.htmlspecialchars($metaCsp,ENT_QUOTES).'">';
    $html=$head.'<title>'.htmlspecialchars($title).'</title>'.$css.'<style>html,body{margin:0;background:#e9e6df} .letter-wrap{position:relative;margin:16px auto;overflow:hidden;background:white} .letter-paper{position:absolute;left:0;top:0;width:'.$w.'px;height:'.$h.'px;transform-origin:0 0;overflow:hidden} .letter-auto-order{position:absolute;left:5%;top:89%;width:48%;box-sizing:border-box;padding:4px 8px;border-radius:4px;background:#ffffffdd;color:#252525;font:16px/1.2 Arial,sans-serif;z-index:10} .letter-draft{position:absolute;bottom:6px;left:0;right:0;text-align:center;font:12px Arial;color:#6c6257;z-index:2147483647} [data-field="recipient"]{max-width:94%;white-space:nowrap} [data-field="body"]{white-space:pre-line} [data-field="signature"] img{max-width:100%;max-height:70px} #letter-tools{padding:14px;font:15px/1.5 Arial;background:#fff;position:sticky;top:0;z-index:2147483647} #letter-tools button{font:inherit;padding:10px 16px;cursor:pointer} @page{size:'.$pageSize.';margin:0} @media print{html,body{background:white}#letter-tools{display:none!important}.letter-wrap{width:'.$pageW.'!important;height:'.$pageH.'!important;margin:0;break-after:page;page-break-after:always}.letter-wrap:last-child{break-after:auto;page-break-after:auto}.letter-paper{transform:none!important}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body>'.($print?'<div id="letter-tools"><button id="letter-print">Печать / сохранить в PDF</button> А4 · '.($land?'альбомная':'книжная').' · поля «Нет» · масштаб 100% · фоновая графика включена<span id="letter-overflow" role="alert"></span></div>':'').$pages;
    if($thumbnail)$html=str_replace('</head>','<style>html,body{overflow:hidden;background:transparent}.letter-wrap{margin:0 auto}</style></head>',$html);
    $js='const checkClearance='.($newFooter&&!$signatureEditor?'true':'false').';const thumbnail='.($thumbnail?'true':'false').';const w='.$w.',h='.$h.';const signatureImage='.json_encode($approval['image']??null,JSON_FLAGS|JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT).';document.querySelectorAll("img[data-letter-signature]").forEach(i=>i.src=signatureImage);'.<<<'JS'
let fits=true,ready=false;
function signatureTouchesText(p){
 const image=p.querySelector('img[data-letter-signature]');
 if(!image||image.parentElement!==p)return false;
 const a=image.getBoundingClientRect(),gap=2*p.getBoundingClientRect().width/w;
 const walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT),range=document.createRange();
 for(let node;node=walker.nextNode();){
  if(!node.nodeValue.trim()||node.parentElement.closest('svg,.letter-draft'))continue;
  range.selectNodeContents(node);
  for(const b of range.getClientRects())if(b.width&&b.height&&b.right+gap>a.left&&b.left-gap<a.right&&b.bottom+gap>a.top&&b.top-gap<a.bottom)return true;
 }
 return false;
}
function fit(){
 document.querySelectorAll('[data-field=recipient]').forEach(n=>{let size=parseFloat(getComputedStyle(n).fontSize);while(n.scrollWidth>Math.min(w-100,n.clientWidth)&&size>15)n.style.fontSize=(--size)+'px';if(n.scrollWidth>Math.min(w-100,n.clientWidth)){n.style.whiteSpace='normal';n.style.overflowWrap='anywhere'}});
 document.querySelectorAll('[data-field=order]').forEach(n=>{if(!n.clientWidth)return;let size=parseFloat(getComputedStyle(n).fontSize);while(n.scrollWidth>n.clientWidth&&size>10)n.style.fontSize=(--size)+'px'});
 document.querySelectorAll('.letter-wrap').forEach(n=>{const k=thumbnail?Math.min(innerWidth/w,innerHeight/h):Math.min(1,Math.max(.08,(innerWidth-24)/w));n.style.width=w*k+'px';n.style.height=h*k+'px';n.firstElementChild.style.transform='scale('+k+')'});
 fits=[...document.querySelectorAll('.letter-paper')].every(p=>{const r=p.getBoundingClientRect();return [...p.querySelectorAll('[data-field]')].every(n=>{const b=n.getBoundingClientRect();if(n.matches('[data-field=order],.letter-golosa [data-field=body],.letter-dis [data-field=body]')&&n.clientWidth&&(n.scrollWidth>n.clientWidth+1||n.scrollHeight>n.clientHeight+1))return false;return b.bottom<=r.bottom+2&&b.top>=r.top-2&&b.right<=r.right+2&&b.left>=r.left-2})});
 const collision=checkClearance&&[...document.querySelectorAll('.letter-paper')].some(signatureTouchesText);
 if(collision)fits=false;
 const note=document.getElementById('letter-overflow'),btn=document.getElementById('letter-print');if(note)note.textContent=collision?' Подпись пересекает текст. Проверьте макет перед печатью.':fits?'':' Текст не помещается на лист. Вернитесь к письму, сократите текст и согласуйте правки.';if(btn)btn.disabled=!fits;
 if(parent!==window)parent.postMessage({type:'letter-layout',fits,ready,collision},'*');
}
window.addEventListener('resize',fit);Promise.all([document.fonts.ready,...[...document.images].map(i=>i.decode().catch(()=>{}))]).then(()=>{ready=true;fit()});fit();
document.getElementById('letter-print')?.addEventListener('click',async()=>{await signatureLayoutReady;await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));fit();if(fits)window.print()});
JS;
    $layoutScript='const signatureEditor='.($signatureEditor?'true':'false').';const initialPlacement='.json_encode($placement,JSON_FLAGS).';'.file_get_contents(__DIR__.'/letter-assets/signature-layout.js');
    $html.='<script nonce="'.$nonce.'">'.$js.$layoutScript.'</script></body></html>';return ['html'=>$html,'csp'=>$csp];
}
function handle_letters(string $path,string $method,array $me): void {
    if(!str_starts_with($path,'/api/letter'))return;
    if(($me['must_change']??$me['mustChange']??false))fail(403,'Сначала измените временный пароль');
    letters_migrate(db(),is_mysql());
    if($path==='/api/letter-templates'){
        if($method==='GET'){
            $out=[];foreach(all('SELECT id,name,defaults_json,orientation,created_at,created_by FROM letter_templates ORDER BY created_at DESC') as $t){$t['defaults']=json_decode($t['defaults_json'],true);unset($t['defaults_json']);$t['project']=trim((string)($t['defaults']['_project']??''))?:letter_project($t['name']);if(!array_intersect(['order','orderDate','orderNumber'],$t['defaults']['_fields']??[]))$t['defaults']['_fields'][]='order';
                $state=letter_template_signature($t);$t['signatureReady']=isset($state['signature']['placement']);$t['signatureVersion']=$state['version'];$out[]=$t;}send_json($out);
        }
        if($method==='POST'){require_admin($me);$b=read_json();$name=trim(clip(prop($b,'name'),200));if(!$name)fail(400,'Назовите макет');$clean=letter_sanitize((string)prop($b,'html',''));$project=trim(clip(prop($b,'project',''),120));$id=uid();$orientation=prop($b,'orientation')==='portrait'?'portrait':'landscape';q('INSERT INTO letter_templates VALUES (?,?,?,?,?,?,?)',[$id,$name,$clean['html'],json_encode($clean['defaults']+['_fields'=>$clean['fields'],'_project'=>$project],JSON_FLAGS),$orientation,$me['email'],now()]);
            // Reuse the previously configured signature for these two known layouts.
            // New letters still require their normal approval.
            $isDis=str_contains($clean['html'],'class="letter-dis"');
            $isGolosa=str_contains($clean['html'],'class="letter-golosa"');
            if(($isDis||$isGolosa)&&preg_replace('/[\\s.]+/u','',$clean['defaults']['signerName']??'')==='ВВШаталов'){
                $source=one("SELECT data_json FROM letter_template_signatures WHERE template_id='mant-v1'");
                $oldSignature=json_decode($source['data_json']??'null',true);
                if(!empty($oldSignature['image'])&&str_starts_with($oldSignature['image'],'data:image/')){
                    $sig=['image'=>$oldSignature['image'],'signerName'=>$clean['defaults']['signerName'],'signerRole'=>$clean['defaults']['signerRole']];
                    $sig['placement']=letter_placement($isDis?['x'=>60.0,'y'=>75.0,'width'=>15.0]:['x'=>50.0,'y'=>71.0,'width'=>16.0],$sig,['orientation'=>$orientation]);
                    q('INSERT INTO letter_template_signatures VALUES (?,?,?)',[$id,json_encode($sig,JSON_FLAGS),1]);
                }
            }
            send_json(['id'=>$id]);}
    }
    if($path==='/api/letter-signature'){
        require_admin($me);
        if ($method==='GET' && isset($_GET['templateId'])) {
            $state=letter_template_signature(letter_template((string)$_GET['templateId']),$me);
            send_json(($state['signature']??[])+['version'=>$state['version']]);
        }
        if ($method==='POST') {
            $b=read_json();
            if (prop($b,'templateId')) {
                $template=letter_template((string)$b->templateId);$signature=letter_signature($b);
                $pdo=db();$pdo->beginTransaction();
                try {
                    $state=letter_template_signature($template,$me,true);
                    if (!hash_equals($state['version'],(string)prop($b,'signatureVersion',''))) fail(409,'Подпись макета изменилась. Откройте настройки заново.');
                    $signature['placement']=($state['signature']['image']??'')===$signature['image']?($state['signature']['placement']??null):null;
                    letter_store_template_signature($template['id'],$signature,$state['revision']);
                    $pdo->commit();
                } catch (Throwable $e) {if($pdo->inTransaction())$pdo->rollBack();throw $e;}
                send_json(['ok'=>true]);
            }
        }
        if($method==='GET'){$s=one('SELECT data_json FROM letter_signatures WHERE email=?',[$me['email']]);send_json($s?(json_decode($s['data_json'],true)+['version'=>hash('sha256',$s['data_json'])]):null);}
        if($method==='POST'){$sig=letter_signature($b);$old=one('SELECT data_json FROM letter_signatures WHERE email=?',[$me['email']]);$previous=$old?json_decode($old['data_json'],true):[];if(($previous['image']??'')===$sig['image']&&isset($previous['placements']))$sig['placements']=$previous['placements'];$pdo=db();$pdo->beginTransaction();try{q('DELETE FROM letter_signatures WHERE email=?',[$me['email']]);q('INSERT INTO letter_signatures VALUES (?,?)',[$me['email'],json_encode($sig,JSON_FLAGS)]);$pdo->commit();}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}send_json(['ok'=>true,'version'=>hash('sha256',json_encode($sig,JSON_FLAGS))]);}
    }
    if($path==='/api/letters'){
        if($method==='GET'){
            $id=(string)($_GET['id']??'');if($id){$r=letter_access($me,$id);$out=letter_public($r);$out['history']=all('SELECT actor,action,note,created_at,revision FROM letter_events WHERE letter_id=? ORDER BY revision DESC',[$id]);send_json($out);}
            $rows=all('SELECT id,template_id,author,title,status,fields_json,revision,note,created_at,updated_at FROM letters'.($me['role']==='admin'?'':' WHERE author=?').' ORDER BY updated_at DESC',$me['role']==='admin'?[]:[$me['email']]);send_json(array_map('letter_public',$rows));
        }
        if($method==='POST'){$b=read_json();$action=prop($b,'action');if($action==='create'){
            $t=letter_template((string)prop($b,'templateId'));$id=uid();$defaults=json_decode($t['defaults_json'],true);$fields=['recipients'=>[],'body'=>$defaults['body']??'','orderNumber'=>'','orderDate'=>'','showOrder'=>true];
            q('INSERT INTO letters VALUES (?,?,?,?,?,?,?,?,?,?,?)',[$id,$t['id'],$me['email'],$t['name'],'draft',json_encode($fields,JSON_FLAGS),1,null,'',now(),now()]);
            send_json(letter_public(letter_access($me,$id)));
        }send_json(letter_change($me,$b));}
    }
    if($path==='/api/letter-signature-preview'&&$method==='POST'){
        require_admin($me);$b=read_json();$template=letter_template((string)prop($b,'templateId'));
        $state=letter_template_signature($template,$me);$sig=$state['signature'];if(!$sig)fail(400,'Сначала загрузите подпись.');
        $sig['placement']=letter_placement($sig['placement']??null,$sig,$template);
        $defaults=json_decode($template['defaults_json'],true);
        $fields=['recipients'=>['Иван Иванов'],'body'=>$defaults['body']??'','orderNumber'=>'1','orderDate'=>'2026-01-01'];
        $out=letter_render($template,$fields,$sig,false,$template['name'],true);
        send_json(['html'=>$out['html'],'signatureVersion'=>$state['version'],'orientation'=>$template['orientation']]);
    }
    if($path==='/api/letter-signature-layout'&&$method==='POST'){
        require_admin($me);$b=read_json();$template=letter_template((string)prop($b,'templateId'));
        $pdo=db();$pdo->beginTransaction();
        try{
            $state=letter_template_signature($template,$me,true);$sig=$state['signature'];if(!$sig)fail(400,'Сначала загрузите подпись.');
            if(!hash_equals($state['version'],(string)prop($b,'signatureVersion','')))fail(409,'Подпись или ее положение изменились. Откройте настройки макета заново.');
            $placement=letter_placement(prop($b,'placement'),$sig,$template);
            if($placement===null)fail(400,'Укажите положение подписи на макете.');
            $sig['placement']=$placement;
            letter_store_template_signature($template['id'],$sig,$state['revision']);
            $pdo->commit();
        }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
        send_json(['ok'=>true,'version'=>letter_template_signature($template)['version'],'placement'=>$placement]);
    }
    if($path==='/api/letter-preview'&&$method==='POST'){
        $b=read_json();$t=letter_template((string)prop($b,'templateId'));if(($b->thumbnail??false)===true)send_json(['html'=>letter_thumbnail($t)]);
        $f=letter_fields($b);$signature=letter_template_signature($t)['signature'];$out=letter_render($t,$f,$signature,false,$t['name'],false,$signature!==null);send_json(['html'=>$out['html']]);
    }
    if($path==='/api/letter-render'&&$method==='GET'){
        $r=letter_access($me,(string)($_GET['id']??''));if((int)($_GET['revision']??-1)!==(int)$r['revision'])fail(409,'Версия письма изменилась. Откройте письмо заново.');
        $print=($_GET['mode']??'')==='print';if($print&&$r['status']!=='approved')fail(403,'Печать с подписью доступна после согласования администратором');
        $template=letter_template($r['template_id']);
        $a=$r['status']==='approved'?json_decode($r['approval_json'],true):letter_template_signature($template)['signature'];
        $out=letter_render($template,json_decode($r['fields_json'],true),$a,$print,$r['title'],false,$r['status']!=='approved'&&$a!==null);
        header('Content-Type: text/html; charset=utf-8');header('Cache-Control: private, no-store');header('Content-Security-Policy: '.$out['csp']);header('X-Content-Type-Options: nosniff');header('Referrer-Policy: no-referrer');echo $out['html'];exit;
    }
    fail(405,'Действие не поддерживается');
}
