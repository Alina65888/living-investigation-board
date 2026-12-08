<?php
declare(strict_types=1);

// Three-way merge against the actual revision read by this browser. Metadata is
// server-owned; equal revisions are not a substitute for an edit baseline.
function ws_content(mixed $value): mixed {
    if (is_object($value)) {
        $out=new stdClass();
        foreach(get_object_vars($value) as $key=>$v) {
            if(in_array($key,['_rev','_createdRev','_deletedTasks','updatedAt','updatedBy'],true))continue;
            $out->$key=ws_content($v);
        }
        $fields=get_object_vars($out);ksort($fields);
        return (object)$fields;
    }
    return is_array($value)?array_map('ws_content',$value):$value;
}
function ws_equal(mixed $a,mixed $b): bool {return json_encode(ws_content($a),JSON_FLAGS)===json_encode(ws_content($b),JSON_FLAGS);}
function ws_merge_conflict(string $path): never {
    $section=explode('.',$path)[0];
    $label=['projects'=>'проекты','tasks'=>'задачи','stages'=>'этапы','milestones'=>'контрольные точки','organizations'=>'организации','events'=>'события','archive'=>'архив','relations'=>'связи'][$section]??'рабочее пространство';
    fail(409,'Другой участник изменил те же данные ('.$label.'). Ваши правки сохранены в этой вкладке. Обновите общую базу и повторите изменение.');
}
function ws_merge_value(mixed $base,mixed $incoming,mixed $server,string $path=''): mixed {
    if(ws_equal($incoming,$base))return $server;
    if(ws_equal($server,$base)||ws_equal($incoming,$server))return $incoming;
    if(is_object($base)&&is_object($incoming)&&is_object($server)) {
        $out=new stdClass();
        foreach(array_unique(array_merge(array_keys(get_object_vars($base)),array_keys(get_object_vars($server)),array_keys(get_object_vars($incoming)))) as $key) {
            if(in_array($key,['_rev','_createdRev','_deletedTasks','updatedAt','updatedBy'],true)) {if(property_exists($server,$key))$out->$key=$server->$key;continue;}
            $b=property_exists($base,$key);$i=property_exists($incoming,$key);$s=property_exists($server,$key);$next=$path===''?$key:$path.'.'.$key;
            if(!$b) {
                if($i&&$s&&!ws_equal($incoming->$key,$server->$key))ws_merge_conflict($next);
                if($i||$s)$out->$key=$i?$incoming->$key:$server->$key;
            } elseif(!$i||!$s) {
                if(!$i&&$s&&!ws_equal($server->$key,$base->$key)||!$s&&$i&&!ws_equal($incoming->$key,$base->$key))ws_merge_conflict($next);
            } else $out->$key=ws_merge_value($base->$key,$incoming->$key,$server->$key,$next);
        }
        return $out;
    }
    if(is_array($base)&&is_array($incoming)&&is_array($server)&&in_array($path,['projects','tasks','stages','milestones','organizations','events','archive','relations'],true)) {
        $indexed=[];
        foreach([$base,$incoming,$server] as $list) {
            $map=[];
            foreach($list as $row) {
                if(!is_object($row)||!is_string($row->id??null)||$row->id===''||isset($map[$row->id]))fail(422,'У записей рабочего пространства должны быть уникальные идентификаторы.');
                $map[$row->id]=$row;
            }
            $indexed[]=$map;
        }
        [$bm,$im,$sm]=$indexed;$out=[];
        // Incoming order is kept for the rows the browser knew. Concurrent new
        // rows are appended, never inferred to have been deleted by that tab.
        foreach(array_unique(array_merge(array_keys($im),array_keys($sm),array_keys($bm))) as $id) {
            $b=isset($bm[$id]);$i=isset($im[$id]);$s=isset($sm[$id]);$next=$path.'.'.$id;
            if(!$b) {
                if($i&&$s&&!ws_equal($im[$id],$sm[$id]))ws_merge_conflict($next);
                if($i||$s)$out[]=$i?$im[$id]:$sm[$id];
            } elseif(!$i||!$s) {
                if(!$i&&$s&&!ws_equal($sm[$id],$bm[$id])||!$s&&$i&&!ws_equal($im[$id],$bm[$id]))ws_merge_conflict($next);
            } else $out[]=ws_merge_value($bm[$id],$im[$id],$sm[$id],$next);
        }
        return $out;
    }
    ws_merge_conflict($path);
}
function ws_record_revision(int $revision,?string $json): void {
    q((is_mysql()?'INSERT IGNORE':'INSERT OR IGNORE').' INTO workspace_revisions (revision,data,created_at) VALUES (?,?,?)',[$revision,$json,now()]);
    q('DELETE FROM workspace_revisions WHERE revision < ?', [max(0,$revision-64)]);
}
function ws_revision(int $revision,int $current): mixed {
    if($revision<0||$revision>$current)fail(409,'Версия рабочей базы изменилась. Обновите страницу.');
    $r=one('SELECT data FROM workspace_revisions WHERE revision=?',[$revision]);
    if(!$r)fail(409,'Эта вкладка давно не обновлялась. Сначала сохраните свои правки и обновите общую базу.');
    return $r['data']===null?null:json_decode($r['data']);
}
