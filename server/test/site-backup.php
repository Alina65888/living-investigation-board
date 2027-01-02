<?php
declare(strict_types=1);
require __DIR__.'/support/isolated-server.php';
function backup_with_digest(array $backup): array {unset($backup['digest']);$backup['digest']=hash('sha256',json_encode($backup,JSON_FLAGS));return $backup;}
function template_asset_fixture(string $name): array {
    $raw=file_get_contents(__DIR__.'/../../docs/templates/'.$name.'.docx');
    return ['id'=>hash('sha256',$raw),'payload'=>base64_encode($raw),'bytes'=>strlen($raw),'created_at'=>'2026-12-01T10:00:00.000Z'];
}
$admin=['email'=>'boss@example.test','name'=>'Boss','role'=>'admin'];
gd_state_table();letters_migrate(db(),false);
q('CREATE TABLE festival_diploma_drafts (email VARCHAR(191) PRIMARY KEY,data TEXT,revision INT NOT NULL DEFAULT 0)');
q('INSERT INTO users (email,name,role,active,pw_hash,must_change,created_at) VALUES (?,?,?,1,?,0,?)',[$admin['email'],'Boss','admin','never-export-password-hash',now()]);
q('UPDATE workspace SET data=?,revision=7 WHERE id=1',[json_encode(['projects'=>[['id'=>'p1','name'=>'Original']],'tasks'=>[['id'=>'t1','title'=>'Task','projectId'=>'p1']]],JSON_FLAGS)]);
$sampleDocs=[
    'folders'=>[['id'=>'folder-1','name'=>'Тестовый проект','workspaceProjectId'=>'p1']],
    'deals'=>[['id'=>'d1','number'=>'1','folderId'=>'folder-1','estimateId'=>'e1','executorId'=>'party-1']],
    'parties'=>[['id'=>'party-1','name'=>'Тестовый контрагент']],
    'estimates'=>[['id'=>'e1','folderId'=>'folder-1','year'=>'2026','items'=>[['id'=>'i1','sum'=>1500]]]],
    'paymentOrders'=>[['id'=>'pp1','dealId'=>'d1','amount'=>900],['id'=>'pp2','dealId'=>'d1','amount'=>600]],
    'templates'=>['custom'=>['data'=>'example']],
    'trash'=>[['id'=>'trash1']],
    'history'=>[['id'=>'log1']],
];
$sampleJson=json_encode($sampleDocs,JSON_FLAGS);
q('UPDATE docs SET data=?,revision=11 WHERE id=1',[$sampleJson]);
q('INSERT INTO files VALUES (?,?,?,?,?,?,?)',['file-1','t1','вложение.txt','text/plain',11,$admin['email'],now()]);file_put_contents(data_dir().'/files/file-1','hello world');
q('INSERT INTO thread (id,task_id,author,body,created_at) VALUES (?,?,?,?,?)',['thread-1','t1',$admin['email'],'Comment',now()]);
q('INSERT INTO festival_diploma_drafts VALUES (?,?,?)',[$admin['email'],'{"title":"Draft"}',1]);
gd_put('connection',['token'=>'never-export-oauth-token','account'=>'user@example.test']);gd_put('oauth:transient',['verifier'=>'never-export-verifier']);
gd_put('binding:'.hash('sha256','p1'),['project'=>'p1','year'=>'2026','folder'=>'drivefolder']);
gd_put('contract:'.hash('sha256','d1'),['deal'=>'d1','file'=>'file-contract','state'=>'pending','pending'=>['changed']]);
gd_put('budget:'.hash('sha256','e1'),['id'=>'e1','file'=>'file-budget']);
gd_put('generated:'.hash('sha256','pp1'),['kind'=>'payment','documentId'=>'pp1','file'=>'file-payment']);
$backup=site_backup_capture();$encoded=json_encode($backup,JSON_FLAGS);
check($backup['version']===2&&$backup['sections']['documents']['templateAssets']===[],'version 2 includes an empty template bundle for inline documents');
check(count($backup['sections'])===7,'all site data sections present');check(count($backup['assets'])===1,'attachment bytes included');
check(!str_contains($encoded,'never-export-'),'no passwords, OAuth tokens or transient verifiers exported');
check(count($backup['sections']['drive']['tables']['google_drive_state'])===4,'safe Drive mappings include generated documents');
check(site_backup_validate(json_decode($encoded))['digest']===$backup['digest'],'export validates after JSON round trip');
$attachmentPath=data_dir().'/files/file-1';
file_put_contents($attachmentPath,'partial');
expect_http(409,fn()=>site_backup_capture(),'truncated attachment cannot become a complete safety copy');
expect_http(409,fn()=>site_backup_snapshot('mandatory',true),'mandatory safety copy rejects attachment size mismatch');
check(file_get_contents($attachmentPath)==='partial','failed safety copy never changes the attachment');
file_put_contents($attachmentPath,'hello world');
$bad=$backup;$bad['sections']['documents']['tables']['docs'][0]['data']='{}';expect_http(422,fn()=>site_backup_validate($bad),'tampered checksum rejected');
$bad=$backup;$bad['assets'][0]['id']='../../config.php';unset($bad['digest']);$bad['digest']=hash('sha256',json_encode($bad,JSON_FLAGS));expect_http(422,fn()=>site_backup_validate($bad),'traversal rejected even with recomputed checksum');
$preview=site_backup_fingerprint(site_backup_capture());q('UPDATE workspace SET revision=8 WHERE id=1');
expect_http(409,fn()=>site_backup_restore($backup,['documents'],$preview,$admin),'changes after preview invalidate restore');
check((int)one('SELECT revision FROM docs WHERE id=1')['revision']===11,'failed preview does not touch documents');
q('UPDATE docs SET data=?,revision=12 WHERE id=1',['{"deals":[{"id":"changed"}]}']);
$fingerprint=site_backup_fingerprint(site_backup_capture());$result=site_backup_restore($backup,['documents'],$fingerprint,$admin);
check($result['ok']===true,'selected restore succeeds');
$restored=one('SELECT data,revision FROM docs WHERE id=1');check(json_decode($restored['data'])->deals[0]->id==='d1'&&(int)$restored['revision']===13,'document payload restored with new revision');
check(hash('sha256',$restored['data'])===hash('sha256',$sampleJson),'folder, task, estimate, deal and payment identifiers and amounts survive byte for byte');
check(array_sum(array_column(json_decode($restored['data'],true)['paymentOrders'],'amount'))===1500,'two independent payment records retain their total');
check((int)one('SELECT revision FROM workspace WHERE id=1')['revision']===8,'unselected workspace left intact');
check(gd_get('connection')['token']==='never-export-oauth-token','live credentials preserved');
check(gd_get('contract:'.hash('sha256','d1'))['state']==='blocked','restored document content cannot auto-overwrite Drive');
check(gd_get('budget:'.hash('sha256','e1'))['restorePaused']===true,'restored budget must be rechecked before sync');
check(is_file(site_backup_dir().'/'.$result['snapshotId'].'.json.gz'),'pre-restore full snapshot exists');
$saved=json_decode(gzdecode(file_get_contents(site_backup_dir().'/'.$result['snapshotId'].'.json.gz')),true);
check(json_decode($saved['backup']['sections']['documents']['tables']['docs'][0]['data'])->deals[0]->id==='changed','snapshot contains data before restore');
// Restore attachments with the complete discussions table as a single section.
q('DELETE FROM files');q('DELETE FROM thread');unlink(data_dir().'/files/file-1');
$fingerprint=site_backup_fingerprint(site_backup_capture());site_backup_restore($backup,['discussions'],$fingerprint,$admin);
check(file_get_contents(data_dir().'/files/file-1')==='hello world'&&count(all('SELECT * FROM thread'))===1,'attachment and comments restored together');
check(hash_file('sha256',$attachmentPath)===$backup['assets'][0]['sha256'],'restored attachment has its original digest');

// Inject a local filesystem failure after the first attachment is replaced.
$secondPath=data_dir().'/files/file-2';
q('INSERT INTO files VALUES (?,?,?,?,?,?,?)',['file-2','t1','second.txt','text/plain',6,$admin['email'],now()]);
file_put_contents($secondPath,'second');
$twoAttachments=site_backup_capture();
q('DELETE FROM files WHERE id=?',['file-2']);
unlink($secondPath);
mkdir($secondPath);
file_put_contents($attachmentPath,'first draft');
$beforeFailure=site_backup_fingerprint(site_backup_capture());
$stageBefore=glob(site_backup_dir().'/restore-*');
expect_http(503,fn()=>site_backup_restore($twoAttachments,['discussions'],$beforeFailure,$admin),'attachment failure aborts restore');
check(site_backup_fingerprint(site_backup_capture())===$beforeFailure,'failed restore rolls back metadata and exact attachment bytes');
check(file_get_contents($attachmentPath)==='first draft'&&count(all('SELECT id FROM files'))===1,'failed restore preserves the original file and metadata');
check(glob(site_backup_dir().'/restore-*')===$stageBefore,'successful rollback clears staging');

// If the filesystem refuses rollback, the held file remains recoverable.
$held=site_backup_dir().'/file-2.previous';
file_put_contents($held,'previous bytes');
check(!site_backup_rollback_attachments(['file-2'=>$held]),'rollback reports a blocked destination');
check(file_get_contents($held)==='previous bytes','blocked rollback preserves the previous bytes');
rmdir($secondPath);
unlink($held);

// A full restore covers custom templates/signatures, new account profiles and drafts.
$fingerprint=site_backup_fingerprint(site_backup_capture());site_backup_restore($backup,array_keys(SITE_BACKUP_SECTIONS),$fingerprint,$admin);
check(one('SELECT pw_hash FROM users WHERE email=?',[$admin['email']])['pw_hash']==='never-export-password-hash','full restore preserves administrator credentials');
check(one('SELECT data FROM festival_diploma_drafts')['data']==='{"title":"Draft"}','drafts restored');
check(count(all('SELECT * FROM letter_templates'))===6,'letter templates restore');
// Old portable copies retain their inline bytes and do not require new fields.
$legacy=$backup;$legacy['version']=1;unset($legacy['sections']['documents']['templateAssets']);$legacy=backup_with_digest($legacy);
check(site_backup_validate(json_decode(json_encode($legacy,JSON_FLAGS)))===$legacy,'version 1 inline backup remains readable');

// Use the shipped DOCX files: two referenced versions and a separate staged upload.
$active=template_asset_fixture('services');$previous=template_asset_fixture('act-npd');$staged=template_asset_fixture('supply-ip');
dta_import([$active,$previous]);
$assetDocs=json_decode($backup['sections']['documents']['tables']['docs'][0]['data']);
$assetDocs->templates=(object)[
    'services'=>(object)['name'=>'current.docx','asset'=>$active['id'],'bytes'=>$active['bytes'],'updatedAt'=>$active['created_at'],'previous'=>(object)['name'=>'previous.docx','asset'=>$previous['id'],'bytes'=>$previous['bytes'],'updatedAt'=>$previous['created_at']]],
    'services-business'=>(object)['name'=>'shared.docx','asset'=>$active['id'],'bytes'=>$active['bytes'],'updatedAt'=>$active['created_at']],
];
q('UPDATE docs SET data=?,revision=revision+1 WHERE id=1',[json_encode($assetDocs,JSON_FLAGS)]);
$assetBackup=site_backup_capture();$assetFingerprint=site_backup_fingerprint($assetBackup);
check(count($assetBackup['sections']['documents']['templateAssets'])===2,'active and previous versions exported once even when shared');
check(site_backup_validate(json_decode(json_encode($assetBackup,JSON_FLAGS)))['digest']===$assetBackup['digest'],'referenced DOCX bytes survive the portable JSON round trip');
dta_import([$staged]);
check(site_backup_fingerprint(site_backup_capture())===$assetFingerprint,'unapplied upload does not invalidate a backup preview');
check(count(site_backup_capture()['sections']['documents']['templateAssets'])===2,'unreferenced uploads excluded from export');

q('DELETE FROM document_template_assets WHERE id=?',[$previous['id']]);
expect_http(409,fn()=>site_backup_capture(),'missing previous asset prevents an incomplete export');
dta_import([$previous]);
q('UPDATE document_template_assets SET payload=? WHERE id=?',[base64_encode('corrupt template'),$previous['id']]);
expect_http(409,fn()=>site_backup_capture(),'corrupt stored template prevents export');
q('UPDATE document_template_assets SET payload=? WHERE id=?',[$previous['payload'],$previous['id']]);
$bad=$assetBackup;array_pop($bad['sections']['documents']['templateAssets']);$bad=backup_with_digest($bad);
expect_http(422,fn()=>site_backup_validate($bad),'missing referenced version rejected even with a recomputed checksum');
$bad=$assetBackup;$bad['sections']['documents']['templateAssets'][]=$staged;$bad=backup_with_digest($bad);
expect_http(422,fn()=>site_backup_validate($bad),'unreferenced template bytes rejected');
$bad=$assetBackup;$bad['sections']['documents']['templateAssets'][]=$bad['sections']['documents']['templateAssets'][0];$bad=backup_with_digest($bad);
expect_http(422,fn()=>site_backup_validate($bad),'duplicate template hash rejected');
foreach(['payload'=>base64_encode('changed bytes'),'bytes'=>1,'id'=>str_repeat('f',64)] as $field=>$value) {
    $bad=$assetBackup;$bad['sections']['documents']['templateAssets'][0][$field]=$value;$bad=backup_with_digest($bad);
    expect_http(422,fn()=>site_backup_validate($bad),'template '.$field.' corruption rejected');
}
$bad=$assetBackup;$badDocs=json_decode($bad['sections']['documents']['tables']['docs'][0]['data']);$badDocs->templates->services->previous->bytes++;
$bad['sections']['documents']['tables']['docs'][0]['data']=json_encode($badDocs,JSON_FLAGS);$bad=backup_with_digest($bad);
expect_http(422,fn()=>site_backup_validate($bad),'preview rejects a previous-version reference whose size disagrees with intact bundled bytes');
$bad=$assetBackup;$bad['version']=1;unset($bad['sections']['documents']['templateAssets']);$bad=backup_with_digest($bad);
expect_http(422,fn()=>site_backup_validate($bad),'version 1 cannot disguise external references without their bytes');

// A portable copy can restore into a database that has never seen its asset.
$incoming=template_asset_fixture('invoice-ip');$incomingBackup=$assetBackup;
$incomingDocs=clone $assetDocs;$incomingDocs->templates=(object)['invoice-ip'=>(object)['name'=>'imported.docx','asset'=>$incoming['id'],'bytes'=>$incoming['bytes'],'updatedAt'=>$incoming['created_at']]];
$incomingBackup['sections']['documents']['tables']['docs'][0]['data']=json_encode($incomingDocs,JSON_FLAGS);
$incomingBackup['sections']['documents']['templateAssets']=[$incoming];$incomingBackup=site_backup_validate(backup_with_digest($incomingBackup));
$docsBefore=one('SELECT data,revision FROM docs WHERE id=1');
site_backup_restore($incomingBackup,['workspace'],site_backup_fingerprint(site_backup_capture()),$admin);
check(one('SELECT data,revision FROM docs WHERE id=1')===$docsBefore,'workspace-only restore preserves document references');
check(one('SELECT id FROM document_template_assets WHERE id=?',[$incoming['id']])===null,'unselected documents do not import template assets');
$workspaceBefore=one('SELECT data,revision FROM workspace WHERE id=1');
$mutation=document_mutation((object)['mutationId'=>'before-template-restore','data'=>$assetDocs],$admin);document_mutation_store($mutation,(int)$docsBefore['revision']);
$fingerprint=site_backup_fingerprint(site_backup_capture());$result=site_backup_restore($incomingBackup,['documents'],$fingerprint,$admin);
$after=one('SELECT data,revision FROM docs WHERE id=1');
check($after['data']===json_encode($incomingDocs,JSON_FLAGS)&&(int)$after['revision']===(int)$docsBefore['revision']+1,'template assets and document references restored with a fresh revision');
check(dta_export([$incoming['id']])[0]===$incoming,'new template bytes restored without changing metadata');
check(count(all('SELECT id FROM document_template_assets'))===4,'restore retains preexisting active, previous and staged assets');
check(one('SELECT data,revision FROM workspace WHERE id=1')===$workspaceBefore,'document-only restore leaves workspace intact');
check(document_mutation_replay($mutation,(int)$after['revision'])===null,'restore clears old mutation replay records');
$snapshot=json_decode(gzdecode(file_get_contents(site_backup_dir().'/'.$result['snapshotId'].'.json.gz')),true)['backup'];
check($snapshot['sections']['documents']['tables']['docs'][0]['data']===$docsBefore['data']&&count($snapshot['sections']['documents']['templateAssets'])===2,'safety snapshot contains previous document references and both DOCX versions');
check(site_backup_validate($snapshot)['digest']===$snapshot['digest'],'safety snapshot is independently restorable');
expect_http(409,fn()=>site_backup_restore($incomingBackup,['documents'],$fingerprint,$admin),'repeated restore cannot replay an obsolete preview');
site_backup_restore($incomingBackup,['documents'],site_backup_fingerprint(site_backup_capture()),$admin);
check(dta_export([$incoming['id']])[0]===$incoming,'restoring an existing immutable asset is idempotent');

// Abort after asset insertion: neither the new blob nor docs may escape rollback.
$rollbackAsset=template_asset_fixture('invoice-org');$failing=$incomingBackup;
$failingDocs=clone $incomingDocs;$failingDocs->templates=(object)['invoice-org'=>(object)['name'=>'rollback.docx','asset'=>$rollbackAsset['id'],'bytes'=>$rollbackAsset['bytes'],'updatedAt'=>$rollbackAsset['created_at']]];
$failing['sections']['documents']['tables']['docs'][0]['data']=json_encode($failingDocs,JSON_FLAGS);$failing['sections']['documents']['templateAssets']=[$rollbackAsset];$failing=site_backup_validate(backup_with_digest($failing));
$before=one('SELECT data,revision FROM docs WHERE id=1');$snapshotsBefore=glob(site_backup_dir().'/*.json.gz');$fingerprint=site_backup_fingerprint(site_backup_capture());
q("CREATE TRIGGER reject_template_restore AFTER UPDATE OF data ON docs BEGIN SELECT RAISE(ABORT,'forced template restore failure'); END");
try {site_backup_restore($failing,['documents'],$fingerprint,$admin);throw new RuntimeException('restore did not exercise injected database failure');}
catch(PDOException $e) {check(str_contains($e->getMessage(),'forced template restore failure'),'expected injected restore failure');}
finally {q('DROP TRIGGER reject_template_restore');}
check(one('SELECT data,revision FROM docs WHERE id=1')===$before,'failed restore rolls document update back');
check(one('SELECT id FROM document_template_assets WHERE id=?',[$rollbackAsset['id']])===null,'failed restore rolls newly inserted template bytes back');
$recovery=array_values(array_diff(glob(site_backup_dir().'/*.json.gz'),$snapshotsBefore));check(count($recovery)===1,'failed restore keeps a complete safety snapshot');
$recoveryBackup=json_decode(gzdecode(file_get_contents($recovery[0])),true)['backup'];
check(site_backup_validate($recoveryBackup)['digest']===$recoveryBackup['digest']&&$recoveryBackup['sections']['documents']['templateAssets']==[$incoming],'failed restore snapshot retains the previously active template');
site_backup_restore($legacy,['documents'],site_backup_fingerprint(site_backup_capture()),$admin);
check(one('SELECT data FROM docs WHERE id=1')['data']===$legacy['sections']['documents']['tables']['docs'][0]['data'],'version 1 restores inline documents verbatim');
check(count(all('SELECT id FROM document_template_assets'))===4,'legacy restore does not prune assets needed by other versions or drafts');

for($i=0;$i<23;$i++)site_backup_store($backup,'retention-test');
check(count(glob(site_backup_dir().'/*.json.gz'))===20,'server snapshot retention is bounded');
$backupDir=site_backup_dir();rename($backupDir,$backupDir.'-held');file_put_contents($backupDir,'path temporarily blocked by a regular file');
check(site_backup_snapshot('daily')===null,'unavailable optional backup directory does not block normal saves');
expect_http(503,fn()=>site_backup_snapshot('mandatory',true),'unavailable mandatory backup still blocks destructive action');
unlink($backupDir);rename($backupDir.'-held',$backupDir);
unlink(data_dir().'/files/file-1');expect_http(409,fn()=>site_backup_capture(),'missing attachment fails export instead of silently omitting');
echo "PASS site backups: portable template versions, immutable atomic restore and rollback, version 1 compatibility, staged-upload isolation, full data and assets, secret exclusions, checksums, traversal guards, preview CAS, selective/full restore, paused Drive sync, safety snapshots, 20-file retention\n";
