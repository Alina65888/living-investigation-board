<?php
// Synthetic geometry only. Do not fetch production documents or signatures.
if(PHP_SAPI!=='cli')exit;
require __DIR__.'/../public/api/lib.php';
$p=new PDO('sqlite::memory:');
letters_migrate($p,false);
$boxes=['mant-v1'=>[42.78,77.96,14.4],'forum-certificate-v1'=>[51.71,71.72,13],
'forum-thank-you-v1'=>[51.83,71.5,13],'golosa-povolzhya-thank-you-v1'=>[40.81,68.31,15],
'student-day-certificate-v1'=>[60.51,72.59,16.2],'student-day-thank-you-v1'=>[61.2,73.93,14.4]];
foreach($p->query('SELECT * FROM letter_templates') as $t){
    $id=$t['id'];[$x,$y,$width]=$boxes[$id];
    $sign=['signedRevision'=>3,'printLayout'=>5,'placement'=>compact('x','y','width'),'image'=>'data:image/png;base64,MARKER'];
    $d=json_decode($t['defaults_json'],true);
    foreach(['on','off','blank'] as $mode){
        $filled=$mode!=='blank';
        $fields=['recipients'=>['Иван   Иванов','Александра  Александровна   Константинопольская'],'body'=>$d['body']??'','orderNumber'=>$filled?' №  15/Д ':'','orderDate'=>$filled?'2026-11-25':'','showOrder'=>$mode!=='off'];
        file_put_contents($argv[1]."/$id-$mode.html",letter_render($t,$fields,$sign,true)['html']);
    }
}
file_put_contents($argv[1].'/diploma.html',festival_editor_html());
