<?php
declare(strict_types=1);
// Every test owns a disposable copy of the server and an independent SQLite DB.
// No config or database under server/public is read or changed.
$testRoot=sys_get_temp_dir().'/hq-safety-'.bin2hex(random_bytes(6));
mkdir($testRoot.'/api',0700,true);
function test_copy_tree(string $source,string $target): void {
    if(is_dir($source)) {if(!is_dir($target))mkdir($target,0700,true);foreach(scandir($source) as $name)if($name!=='.'&&$name!=='..'&&!in_array($name,['config.php','config.deploy.php','google-drive.local.php'],true))test_copy_tree($source.'/'.$name,$target.'/'.$name);}
    else copy($source,$target);
}
function test_remove_tree(string $path): void {if(is_dir($path)){foreach(scandir($path) as $name)if($name!=='.'&&$name!=='..')test_remove_tree($path.'/'.$name);rmdir($path);}elseif(is_file($path))unlink($path);}
test_copy_tree(__DIR__.'/../../public/api',$testRoot.'/api');
file_put_contents($testRoot.'/api/config.php','<?php return '.var_export(['admin_email'=>'boss@example.test','db'=>['driver'=>'sqlite','path'=>$testRoot.'/hq.sqlite'],'data_dir'=>$testRoot.'/private'],true).';');
register_shutdown_function(static function()use($testRoot){test_remove_tree($testRoot);});
require $testRoot.'/api/lib.php';
function check(bool $ok,string $label): void {if(!$ok)throw new RuntimeException($label);}
function expect_http(int $status,callable $fn,string $label): void {try{$fn();}catch(HttpError $e){check($e->status===$status,$label.' expected '.$status.', got '.$e->status);return;}throw new RuntimeException($label.' did not reject');}
