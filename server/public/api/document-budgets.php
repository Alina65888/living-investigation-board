<?php
declare(strict_types=1);

// Old clients interpret numeric section indexes using the former categories.
// Guard both live estimates and restorable estimates in the document trash.
function document_budgets_need_protocol(?object $docs): bool {
    if (!$docs) return false;
    $current=static function(mixed $estimate): bool {
        $version=is_object($estimate)?($estimate->sectionSchemaVersion??null):null;
        return is_numeric($version)&&(float)$version>=2;
    };
    $estimates=$docs->estimates??[];
    if (is_array($estimates)||is_object($estimates)) foreach ($estimates as $estimate) if ($current($estimate)) return true;
    $trash=$docs->documentTrash??[];
    if (is_array($trash)||is_object($trash)) foreach ($trash as $entry)
        if (is_object($entry)&&($entry->kind??'')==='estimate'&&$current($entry->record??null)) return true;
    return false;
}

function validate_budget_protocol(?object $incoming,?object $previous,mixed $protocol): void {
    if ((document_budgets_need_protocol($incoming)||document_budgets_need_protocol($previous))&&$protocol!==1)
        fail(409,'Обновлены разделы смет. Сохраните свои изменения в копию и обновите страницу перед записью документов.');
}
