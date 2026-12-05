<?php
declare(strict_types=1);

const DOCUMENT_ERROR_FILTERS = [
    'kind' => ['contract', 'act', 'invoice', 'upd', 'payment', 'estimate', 'registry', 'other'],
    'category' => ['grammar', 'wording', 'requisites', 'amounts', 'dates', 'layout', 'other'],
    'status' => ['open', 'fixed', 'closed'],
];
const DOCUMENT_ERROR_PAGE_SIZE = 30;

function document_error_choice(string $key, mixed $value): string
{
    if (!in_array($value, DOCUMENT_ERROR_FILTERS[$key], true)) fail(400, 'Проверьте тип или статус записи.');
    return $value;
}

function document_error_text(object $body, string $key, int $length): string
{
    $value = $body->$key ?? '';
    if (!is_string($value) || mb_strlen($value, 'UTF-8') > $length) fail(400, 'Проверьте длину полей записи.');
    return trim($value);
}

function document_error_id(object $body): string
{
    $id = $body->id ?? '';
    if (!is_string($id) || !preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/D', $id)) fail(400, 'Некорректный номер записи.');
    return $id;
}

function document_error_create(object $body, string $author): void
{
    $id = document_error_id($body);
    $kind = document_error_choice('kind', $body->kind ?? null);
    $category = document_error_choice('category', $body->category ?? null);
    $field = document_error_text($body, 'field', 120);
    $before = document_error_text($body, 'before', 300);
    $after = document_error_text($body, 'after', 300);
    if ($field === '' || $before === $after) fail(400, 'Укажите поле и что в нём изменилось.');
    $note = document_error_text($body, 'note', 500);
    $dealId = document_error_text($body, 'dealId', 128);
    $template = document_error_text($body, 'template', 64);
    $version = document_error_text($body, 'templateVersion', 100);
    $onRepeat = is_mysql() ? 'ON DUPLICATE KEY UPDATE id=id' : 'ON CONFLICT(id) DO NOTHING';
    q("INSERT INTO document_errors
        (id, kind, category, field_name, before_text, after_text, note, deal_id, template_key, template_version, created_by, created_at, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open') $onRepeat",
        [$id, $kind, $category, $field, $before, $after, $note, $dealId, $template, $version, $author, now()]);
}

function document_error_update_status(object $body): void
{
    $id = document_error_id($body);
    $status = document_error_choice('status', $body->status ?? null);
    $updated = q('UPDATE document_errors SET status=? WHERE id=?', [$status, $id]);
    if (!$updated->rowCount() && !one('SELECT id FROM document_errors WHERE id=?', [$id])) fail(404, 'Запись не найдена.');
}

function document_error_list(array $filters): array
{
    $conditions = [];
    $values = [];
    foreach (array_keys(DOCUMENT_ERROR_FILTERS) as $field) {
        $value = $filters[$field] ?? '';
        if ($value === '') continue;
        $conditions[] = "$field=?";
        $values[] = document_error_choice($field, $value);
    }
    $cursor = $filters['cursor'] ?? '';
    if ($cursor !== '') {
        $id = document_error_id((object)['id' => $cursor]);
        $anchor = one('SELECT created_at FROM document_errors WHERE id=?', [$id]);
        if (!$anchor) fail(404, 'Обновите журнал и попробуйте ещё раз.');
        $conditions[] = '(created_at<? OR (created_at=? AND id<?))';
        array_push($values, $anchor['created_at'], $anchor['created_at'], $id);
    }
    $where = $conditions ? 'WHERE ' . implode(' AND ', $conditions) : '';
    $limit = DOCUMENT_ERROR_PAGE_SIZE + 1;
    $rows = all("SELECT id, kind, category, field_name AS field, before_text AS beforeValue, after_text AS afterValue,
        note, deal_id AS dealId, template_key AS template, template_version AS templateVersion,
        created_at AS createdAt, created_by AS author, status FROM document_errors
        $where ORDER BY created_at DESC, id DESC LIMIT $limit", $values);
    $more = count($rows) > DOCUMENT_ERROR_PAGE_SIZE;
    if ($more) array_pop($rows);
    foreach ($rows as &$row) {
        $row['before'] = $row['beforeValue'];
        $row['after'] = $row['afterValue'];
        unset($row['beforeValue'], $row['afterValue']);
    }
    return ['entries' => $rows, 'more' => $more];
}

function handle_document_errors(string $method, array $me): void
{
    require_admin($me);
    if ($method === 'GET') send_json(document_error_list($_GET));
    if ($method !== 'POST') fail(405, 'Метод не поддерживается.');
    $body = read_json();
    switch ($body->action ?? '') {
        case 'create':
            document_error_create($body, $me['name']);
            break;
        case 'status':
            document_error_update_status($body);
            break;
        default:
            fail(400, 'Неизвестное действие.');
    }
    send_json(['ok' => true]);
}
