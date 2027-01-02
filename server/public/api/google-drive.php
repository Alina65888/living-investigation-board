<?php
declare(strict_types=1);
require_once __DIR__.'/budget-sync.php';
require_once __DIR__.'/deal-archive.php';
require_once __DIR__.'/document-directories.php';
require_once __DIR__.'/project-links.php';
require_once __DIR__.'/drive-upload.php';
require_once __DIR__.'/drive-generated.php';
// Google credentials stay on the server.
const GD_ROOT = '1e_2DfFV0jgWdwM0SIlghmu3w0IorX2qB';
const GD_REDIRECT = 'https://zadachimantckd.ru/api/google-drive-callback.php';
const GD_SCOPE = 'https://www.googleapis.com/auth/drive';
function gd_config(): array {
    $file = __DIR__ . '/google-drive.local.php';
    $local = is_file($file) ? require $file : [];
    return $local + ['client_id' => '940986091705-uh25df9fk207s8hrq0gqe6ve1gm366vt.apps.googleusercontent.com', 'client_secret' => getenv('GOOGLE_DRIVE_CLIENT_SECRET') ?: ''];
}
function gd_ready(): bool { return gd_config()['client_secret'] !== '' && extension_loaded('curl') && extension_loaded('openssl'); }
function gd_encrypt(string $plain): string {
    $iv = random_bytes(12); $tag = '';
    $cipher = openssl_encrypt($plain, 'aes-256-gcm', hash('sha256', gd_config()['client_secret'], true), OPENSSL_RAW_DATA, $iv, $tag);
    if ($cipher === false) fail(500, 'Не удалось защитить подключение Google.');
    return base64_encode($iv . $tag . $cipher);
}
function gd_decrypt(string $value): string {
    $raw = base64_decode($value, true);
    if ($raw === false || strlen($raw) < 29) fail(503, 'Подключите Google Диск заново.');
    $plain = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', hash('sha256', gd_config()['client_secret'], true), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
    if ($plain === false) fail(503, 'Ключ подключения изменился. Подключите Google Диск заново.');
    return $plain;
}
function gd_get(string $key): array {
    $row = one('SELECT data FROM google_drive_state WHERE k = ?', [$key]);
    return $row ? (json_decode($row['data'], true) ?: []) : [];
}
function gd_put(string $key, array $data): void {
    q((is_mysql() ? 'INSERT INTO google_drive_state (k,data) VALUES (?,?) ON DUPLICATE KEY UPDATE data=VALUES(data)' : 'INSERT INTO google_drive_state (k,data) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data'), [$key, json_encode($data, JSON_FLAGS)]);
}
function gd_request(string $url,string $method,?string $body,array $headers): array {
    $responseHeaders=[];
    $ch=curl_init($url);
    curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_CUSTOMREQUEST=>$method,CURLOPT_CONNECTTIMEOUT=>10,CURLOPT_TIMEOUT=>45,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_HTTPHEADER=>$headers,
        CURLOPT_HEADERFUNCTION=>static function($ch,$line)use(&$responseHeaders){
            if(str_starts_with($line,'HTTP/'))$responseHeaders=[];
            if(str_contains($line,':')){[$k,$v]=explode(':',$line,2);$responseHeaders[strtolower($k)]=trim($v);}
            return strlen($line);
        }]);
    if($body!==null)curl_setopt($ch,CURLOPT_POSTFIELDS,$body);
    $response=curl_exec($ch);$status=curl_getinfo($ch,CURLINFO_RESPONSE_CODE);curl_close($ch);
    if($response===false)fail(502,'Связь с Google прервалась. Повторите сохранение из этой карточки.');
    return [$status,$responseHeaders,$response];
}
function gd_http(string $url, string $method = 'GET', ?string $body = null, array $headers = []): array {
    [$status,,$response]=gd_request($url,$method,$body,$headers);
    return gd_response($url,$status,$response);
}
function gd_response(string $url,int $status,string $response): array {
    if ($status < 200 || $status >= 300) {
        if ($status === 403 && str_contains($url,'docs.googleapis.com') && (str_contains($response,'SERVICE_DISABLED') || str_contains($response,'accessNotConfigured'))) fail(503,'В проекте Google Cloud включите Google Docs API, затем повторите привязку.');
        if ($status === 400 && str_contains($url,'docs.googleapis.com') && stripos($response,'revision')!==false) fail(409,'Документ изменился во время сохранения. Сервер повторит сверку.');
        if ($status === 401 || $status === 400 && str_contains($response, 'invalid_grant')) fail(409, 'Доступ Google истёк. Подключите Google Диск заново.');
        if ($status===403 && str_contains($response,'storageQuotaExceeded')) fail(409,'На Google Диске закончилось место. Освободите место и повторите сохранение.');
        if ($status === 403 || $status === 404) fail(403, 'Google не разрешил доступ. Проверьте аккаунт, права редактора, включение Drive API и разрешения приложения.');
        fail(502, 'Google не выполнил запрос (HTTP ' . $status . '). Повторите позже.');
    }
    return json_decode($response, true) ?: [];
}
function gd_token_request(array $params): array {
    $c = gd_config();
    return gd_http('https://oauth2.googleapis.com/token', 'POST', http_build_query($params + ['client_id' => $c['client_id'], 'client_secret' => $c['client_secret']]), ['Content-Type: application/x-www-form-urlencoded']);
}
function gd_token(): string {
    $c = gd_get('connection');
    if (empty($c['token'])) fail(409, 'Сначала подключите Google Диск.');
    $t = json_decode(gd_decrypt($c['token']), true);
    if (($t['expires'] ?? 0) < time() + 90) {
        $new = gd_token_request(['grant_type' => 'refresh_token', 'refresh_token' => $t['refresh_token']]);
        $t = array_merge($t, $new, ['expires' => time() + (int)($new['expires_in'] ?? 3600)]);
        $c['token'] = gd_encrypt(json_encode($t)); gd_put('connection', $c);
    }
    return $t['access_token'];
}
function gd_api(string $path, array $query = []): array {
    return gd_http('https://www.googleapis.com/drive/v3/' . $path . ($query ? '?' . http_build_query($query) : ''), 'GET', null, ['Authorization: Bearer ' . gd_token()]);
}
function gd_id(string $id): string {
    if (preg_match('~^https://drive\.google\.com/drive/(?:u/\d+/)?folders/([A-Za-z0-9_-]+)(?:[/?#].*)?$~', trim($id), $m)) $id = $m[1];
    if (!preg_match('/^[A-Za-z0-9_-]{10,200}$/', $id)) fail(400, 'Укажите ссылку на папку Google Диска.');
    return $id;
}
// A missing or trashed archive item is recoverable; other API errors are not.
function gd_live_meta(string $id): ?array {
    $id=gd_id($id);
    $url='https://www.googleapis.com/drive/v3/files/'.$id.'?'.http_build_query(['fields'=>'id,name,mimeType,parents,trashed,capabilities(canAddChildren)','supportsAllDrives'=>'true']);
    [$status,,$body]=gd_request($url,'GET',null,['Authorization: Bearer '.gd_token()]);
    if($status===404)return null;
    $f=gd_response($url,$status,$body);
    return !empty($f['trashed'])?null:$f;
}
function gd_folder(string $id): array {
    $id = gd_id($id);
    $f = gd_api('files/' . $id, ['fields' => 'id,name,mimeType,parents,trashed,capabilities(canAddChildren)', 'supportsAllDrives' => 'true']);
    if (!empty($f['trashed']) || ($f['mimeType'] ?? '') !== 'application/vnd.google-apps.folder') fail(400, 'Выберите существующую папку, а не файл или ярлык.');
    return $f;
}
function gd_inside_root(string $id): array {
    $f = gd_folder($id); $current = $f; $seen = [];
    for ($i = 0; $i < 50; $i++) {
        if ($current['id'] === GD_ROOT) return $f;
        if (isset($seen[$current['id']]) || empty($current['parents'][0])) break;
        $seen[$current['id']] = true;
        $current = gd_folder($current['parents'][0]);
    }
    fail(400, 'Выберите папку внутри общей папки МАНТ. Ярлык не заменяет вложенную папку.');
}
function gd_binding_key(string $project, string $year): string {
    $row = one('SELECT data FROM docs WHERE id=1');
    return gd_project_binding_key($project, $year, json_decode($row['data'] ?? '{}')->folders ?? []);
}
function gd_project_binding_key(string $project, string $year, array $folders): string {
    if ($project === '' || strlen($project) > 128 || !preg_match('/^\d{4}$/D', $year)) fail(400, 'Укажите проект и год.');
    foreach ($folders as $folder) {
        if (($folder->id ?? '') === $project && ($folder->organization ?? '') === 'МАНТ') return 'binding:' . hash('sha256', $project . ':' . $year);
    }
    fail(400, 'Выберите проект МАНТ для привязки папки.');
}
function gd_bindings(): array {
    return array_map(fn($r) => json_decode($r['data'],true), all("SELECT data FROM google_drive_state WHERE k LIKE 'binding:%'"));
}
// Called under the shared Drive lock. Validate before the documents transaction begins.
function gd_prepare_binding(string $key, object $change): array {
    $current = gd_get($key)['folder'] ?? '';
    $input = trim((string)($change->folder ?? ''));
    $target = $input === '' ? '' : gd_id($input);
    if ($target === $current && empty($change->projectRoot)) return [];
    if (isset($change->previous) && $change->previous !== $current) fail(409, 'Другой администратор изменил папку. Обновите страницу и проверьте ссылку.');
    if ($target !== '') {
        if (!gd_ready()) fail(503,'Сначала настройте подключение Google Диска.');
        $folder = gd_inside_root($target);
        if (empty($folder['capabilities']['canAddChildren'])) fail(403, 'Нет прав редактора в папке проекта.');
        if(!empty($change->projectRoot)){
            if($target===GD_ROOT||preg_match('/^\d{4}$/D',$folder['name']))fail(400,'Выберите папку самого проекта со всеми годами.');
            // Reuse the bound year by ID even if the user renamed it.
            $saved=$current!==''?gd_live_meta($current):null;
            if($current!==''&&!$saved)fail(409,'Прежняя папка недоступна. Выберите папку года по ссылке.');
            $target=$saved&&in_array($target,$saved['parents']??[],true)?$current:dc_child($target,(string)$change->year);
            $folder=gd_folder($target);
        }
    }
    $updates=[];
    foreach (all("SELECT k,data FROM google_drive_state WHERE k LIKE 'budget:%'") as $row) {
        $link=json_decode($row['data'],true);
        if ($link['project']!==$change->project || $link['year']!==$change->year) continue;
        if ($target==='') fail(409,'С этой папкой связана смета. Сначала отвяжите оригинал в карточке сметы.');
        // The original must remain accessible inside the newly selected project folder.
        $link['folder']=$target;
        bs_file_in_folder($link['file'],$target);
        $updates[$row['k']]=$link;
    }
    $updates[$key]=$target==='' ? null : ['project'=>$change->project,'year'=>$change->year,'folder'=>$target,'name'=>$folder['name']];
    return $updates;
}
function gd_write_binding(array $updates): void {
    foreach ($updates as $key=>$value) {
        if ($value===null) q('DELETE FROM google_drive_state WHERE k=?',[$key]);
        else gd_put($key,$value);
    }
}
function gd_state_table(): void {
    $long = is_mysql() ? 'LONGTEXT' : 'TEXT';
    q("CREATE TABLE IF NOT EXISTS google_drive_state (k VARCHAR(191) PRIMARY KEY, data $long NOT NULL)");
}
function gd_lock() {
    $lock = fopen(data_dir() . '/google-drive.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) fail(503, 'Google Диск занят. Повторите запрос.');
    return $lock;
}
function handle_google_drive(string $path, string $method, array $me): void {
    if (!str_starts_with($path, '/api/google-drive')) return;
    require_admin($me);
    if ($me['must_change']) fail(403, 'Сначала задайте новый пароль.');
    header('Cache-Control: no-store'); header('Referrer-Policy: no-referrer');
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 15 * 1024 * 1024) fail(413, 'Документ слишком большой.');
    if ($method !== 'GET' && ($_SERVER['HTTP_X_HQ_DRIVE'] ?? '') !== '1') fail(403, 'Запрос отклонён. Обновите страницу.');
    gd_state_table();
    $lock=gd_lock();
    try { gd_handle_locked($path, $method, $me); }
    finally { flock($lock, LOCK_UN); fclose($lock); }
}
function gd_handle_locked(string $path, string $method, array $me): void {
    if ($path === '/api/google-drive/status' && $method === 'GET') {
        $c = gd_get('connection'); $bindings = gd_bindings();
        send_json(['configured' => gd_ready(), 'connected' => !empty($c['token']), 'account' => $c['account'] ?? '', 'root' => GD_ROOT, 'bindings' => $bindings,'generatedFiles'=>gd_generated_links()]);
    }
    if ($path==='/api/google-drive/contract-status'&&$method==='GET')send_json(['contractLinks'=>dc_links()]);
    if ($method==='POST'&&$path==='/api/google-drive/project-links')send_json(pl_request(read_json(),$me));
    if (!gd_ready()) fail(503, 'Администратору хостинга нужно установить GOOGLE_DRIVE_CLIENT_SECRET и включить PHP cURL/OpenSSL.');
    if ($method==='POST'&&$path==='/api/google-drive/directory')send_json(dr_directory(read_json()));
    if ($method==='POST'&&$path==='/api/google-drive/browse-folders')send_json(dr_browse(read_json()));
    if ($method==='POST'&&in_array($path,['/api/google-drive/contract-review','/api/google-drive/contract-confirm'],true))
        send_json(dc_review(read_json(),$me,$path==='/api/google-drive/contract-confirm'));
    if ($method==='POST'&&in_array($path,['/api/google-drive/contract-link','/api/google-drive/contract-unlink'],true)) dc_routes($path);
    if (str_starts_with($path,'/api/google-drive/budget-')) bs_routes($path,$method);
    if ($path === '/api/google-drive/connect' && $method === 'POST') {
        read_json(); $state = bin2hex(random_bytes(32)); $verifier = bin2hex(random_bytes(32));
        gd_put('oauth:' . hash('sha256', $_COOKIE['lphq']), ['state' => hash('sha256', $state), 'verifier' => $verifier, 'expires' => time() + 600]);
        send_json(['url' => 'https://accounts.google.com/o/oauth2/v2/auth?' . http_build_query(['client_id' => gd_config()['client_id'], 'redirect_uri' => GD_REDIRECT, 'response_type' => 'code', 'scope' => GD_SCOPE, 'access_type' => 'offline', 'prompt' => 'consent select_account', 'state' => $state, 'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='), 'code_challenge_method' => 'S256'])]);
    }
    if ($path === '/api/google-drive-callback.php' && $method === 'GET') {
        $key = 'oauth:' . hash('sha256', $_COOKIE['lphq']); $s = gd_get($key);
        if (!$s || ($s['expires'] ?? 0) < time() || !hash_equals($s['state'], hash('sha256', (string)($_GET['state'] ?? '')))) fail(400, 'Срок подключения истёк. Вернитесь на сайт и подключите Google Диск заново.');
        q('DELETE FROM google_drive_state WHERE k=?', [$key]);
        if (isset($_GET['error'])) { header('Location: /#view=docs&drive=cancelled'); exit; }
        $t = gd_token_request(['grant_type' => 'authorization_code', 'code' => (string)($_GET['code'] ?? ''), 'redirect_uri' => GD_REDIRECT, 'code_verifier' => $s['verifier']]);
        if (empty($t['access_token']) || empty($t['refresh_token']) || !in_array(GD_SCOPE, explode(' ', $t['scope'] ?? ''), true)) fail(400, 'Google не выдал нужный доступ. Повторите подключение с разрешением доступа к Диску.');
        // Validate the selected account before replacing a previously working connection.
        $headers = ['Authorization: Bearer ' . $t['access_token']];
        $root = gd_http('https://www.googleapis.com/drive/v3/files/' . GD_ROOT . '?fields=id,mimeType,trashed,capabilities(canAddChildren)&supportsAllDrives=true', 'GET', null, $headers);
        if (!empty($root['trashed']) || empty($root['capabilities']['canAddChildren'])) fail(403, 'У выбранного Google-аккаунта нет права добавлять файлы в папку МАНТ.');
        $about = gd_http('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', 'GET', null, $headers);
        $t['expires'] = time() + (int)($t['expires_in'] ?? 3600);
        gd_put('connection', ['token' => gd_encrypt(json_encode($t)), 'account' => $about['user']['emailAddress'] ?? '', 'connectedBy' => $me['email']]);
        header('Location: /#view=docs&drive=connected'); exit;
    }
    if ($path === '/api/google-drive/disconnect' && $method === 'POST') {
        read_json(); q("DELETE FROM google_drive_state WHERE k='connection' OR k LIKE 'oauth:%'");
        send_json(['ok' => true]);
    }
    if (in_array($path, ['/api/google-drive/bind','/api/google-drive/unbind'],true) && $method==='POST') {
        $change=read_json();
        $key=gd_binding_key((string)($change->project??''),(string)($change->year??''));
        if ($path==='/api/google-drive/unbind') $change->folder='';
        elseif (empty($change->folder)) fail(400,'Укажите ссылку на папку Google Диска.');
        $updates=gd_prepare_binding($key,$change);
        db()->beginTransaction();
        try { gd_write_binding($updates); db()->commit(); }
        catch(Throwable $e) {db()->rollBack(); throw $e;}
        send_json(['ok'=>true]);
    }
    if ($path === '/api/google-drive/upload' && $method === 'POST') {
        $b = read_json(15 * 1024 * 1024); $key = gd_binding_key((string)($b->project ?? ''), (string)($b->year ?? '')); $binding = gd_get($key);
        if (!$binding) send_json(['skipped' => true]);
        $f = gd_inside_root($binding['folder']);
        if (empty($f['capabilities']['canAddChildren'])) fail(403, 'Нет права сохранять документы в папку проекта.');
        $name = str_replace('∕','/',(string)($b->name ?? '')); $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        $type = gd_upload_type($name);
        $raw = base64_decode((string)($b->content ?? ''), true);
        if ($raw === false || strlen($raw) === 0 || strlen($raw) > 10 * 1024 * 1024) fail(413, 'Документ должен быть размером до 10 МБ.');
        $target=$binding['folder'];$native=false;$deal=null;
        if(isset($b->deal)){
            [$deal,$party]=($b->kind??'')==='payment'?gd_payment_context($b):dc_context($b);
            if(!in_array($b->kind??'',['contract','act','invoice','payment','upd'],true))fail(400,'Неизвестный вид документа.');
            $native=$b->kind==='contract';
            if($native){
                if($ext!=='docx')fail(400,'Нужен договор Word.');
                $source=dc_paragraphs($b->paragraphs??null);
                $link=gd_get(dc_key($deal->id));
                if(!empty($b->refreshFormatting)){
                    if(!$link||$link['file']!==($b->file??'')||$link['party']!==$deal->executorId||$link['project']!==$deal->folderId||$link['year']!==dc_year($deal))fail(409,'Привязка договора изменилась.');
                    if($link['state']!=='ready')fail(409,'Сначала завершите синхронизацию договора.');
                    $meta=bs_source($link);$doc=dc_document($link['file']);
                    if(($link['version']??'')!==($meta['version']??'')||!dc_stamp_matches($link['stamp'],$doc))fail(409,'Договор изменён на Диске. Обновление оформления остановлено, чтобы сохранить ручные правки.');
                    $boundary='hq'.bin2hex(random_bytes(16));
                    $updated=gd_http('https://www.googleapis.com/upload/drive/v3/files/'.$link['file'].'?uploadType=multipart&supportsAllDrives=true&fields=id','PATCH',
                        gd_multipart($boundary,['mimeType'=>DC_NATIVE],$type,$raw),['Authorization: Bearer '.gd_token(),'Content-Type: multipart/related; boundary='.$boundary]);
                    if(($updated['id']??'')!==$link['file'])fail(502,'Google не подтвердил обновление исходного договора.');
                    $link['state']='blocked';$link['message']='Оформление отправлено. Проверяется новая версия.';gd_put(dc_key($deal->id),$link);
                    $meta=bs_source($link);$doc=dc_document($link['file']);
                    unset($link['reviewedWithDifferences']);
                    $link['source']=$source;$link['rows']=$b->rows??[];$link['version']=$meta['version']??'';$link['stamp']=dc_stamp($doc);$link['state']='ready';$link['message']='Оформление обновлено по актуальному шаблону.';
                    gd_put(dc_key($deal->id),$link);
                    send_json(['id'=>$link['file'],'contractLinks'=>dc_links()]);
                }
                if($link){
                    if(gd_live_meta($link['file']))send_json(['id'=>$link['file'],'contractLinks'=>dc_links()]);
                    q('DELETE FROM google_drive_state WHERE k=?',[dc_key($deal->id)]);
                }
            }
            if(!$native)$context=gd_generated_context($b,$deal,$party);
            $target=dc_destination($deal,$party,$target,$b->path??[]);
        }
        if(!$native){
            $context??=gd_generated_context($b);
            $expected=['payment'=>'xls','upd'=>'xlsx'][$context['kind']]??'docx';
            if($ext!==$expected)fail(400,'Проверьте формат сохраняемого документа.');
            if(in_array($context['kind'],['act','payment'],true))send_json(gd_upload_native($context,$target,$name,$raw,$type,$b));
            send_json(gd_upload_generated($context,$target,$name,$raw,$type,$b));
        }
        $hash=$native?hash('sha256','contract:'.$deal->id):hash('sha256',$raw.$name.$target);
        $prop=$native?'hqContract':'hqDigest';
        $query=($native?'':"'$target' in parents and ")."trashed=false and appProperties has { key='$prop' and value='$hash' }";
        $hits=gd_upload_matches($query);
        if(count($hits)>1)fail(409,'На Диске несколько файлов этой версии. Проверьте папку перед сохранением.');
        $file=$hits[0]??null;
        $meta=['name'=>$native?substr($name,0,-5):$name,'parents'=>[$target],'appProperties'=>[$prop=>$hash]];
        if($native){
            $meta['mimeType']=DC_NATIVE;
            $key='contract-create:'.hash('sha256',$deal->id);
            $pending=gd_get($key);
            if(!$file&&!empty($pending['file'])){
                if(gd_live_meta($pending['file']))$file=['id'=>$pending['file']];
                else{q('DELETE FROM google_drive_state WHERE k=?',[$key]);$pending=[];}
            }
            if(!$file&&!empty($pending['session'])&&($pending['parent']??'')!==$target&&!gd_live_meta($pending['parent'])){
                q('DELETE FROM google_drive_state WHERE k=?',[$key]);$pending=[];
            }
            if(!$file){
                $file=gd_upload_contract($key,$pending,$meta,$raw,$type,$source,$b->rows??[],$name);
                $pending=gd_get($key);
            }
            $baseline=$pending['source']??$source;
            $link=dc_bind($deal,$binding,$file['id'],$baseline,$pending['rows']??$b->rows??[]);
            if($baseline!==$source){
                $link['state']='blocked';$link['message']='Восстановлена первая редакция договора. Сверьте изменения в карточке и на Диске перед продолжением.';
                gd_put(dc_key($deal->id),$link);
            }
            $file['contractLinks']=dc_links();
        }elseif(!$file){
            $boundary='hq'.bin2hex(random_bytes(16));
            $file=gd_http('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink','POST',
                gd_multipart($boundary,$meta,$type,$raw),['Authorization: Bearer '.gd_token(),'Content-Type: multipart/related; boundary='.$boundary]);
        }
        send_json($file);
    }
    fail(404, 'Действие Google Диска не найдено.');
}
