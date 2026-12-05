import {api, hosted} from './workspace-store.js?v=98';

const kinds = {
  contract: 'Договор', act: 'Акт', invoice: 'Счёт', upd: 'УПД',
  payment: 'Платёжное поручение', estimate: 'Смета', registry: 'Реестр', other: 'Другой документ',
};
const categories = {
  grammar: 'Падежи и согласование', wording: 'Формулировка', requisites: 'Реквизиты',
  amounts: 'Суммы и расчёты', dates: 'Даты и номера', layout: 'Оформление', other: 'Другое',
};
const statuses = {open: 'На разборе', fixed: 'Правило исправлено', closed: 'Разовая правка'};
const pageSize = 30;
const path = '/api/docs/errors';
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
const options = (values, selected) => Object.entries(values).map(([id, label]) =>
  `<option value="${id}" ${selected === id ? 'selected' : ''}>${label}</option>`).join('');

let database;
function openJournal() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open('living-hq-document-errors', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('errors', {keyPath: 'id'});
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => {
      database = null;
      throw error;
    });
  }
  return database;
}

async function localTransaction(mode, operate) {
  const db = await openJournal();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('errors', mode);
    const request = operate(tx.objectStore('errors'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

async function listErrors(filters, cursor) {
  if (hosted) return api(path + '?' + new URLSearchParams({...filters, cursor}));
  const rows = (await localTransaction('readonly', store => store.getAll()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const remaining = rows.slice(rows.findIndex(row => row.id === cursor) + 1)
    .filter(row => Object.entries(filters).every(([key, value]) => !value || row[key] === value));
  return {entries: remaining.slice(0, pageSize), more: remaining.length > pageSize};
}

async function createError(record) {
  if (hosted) return api(path, {action: 'create', ...record});
  await localTransaction('readwrite', store => {
    const request = store.get(record.id);
    request.onsuccess = () => {
      if (!request.result) store.add({...record, status: 'open', createdAt: new Date().toISOString()});
    };
    return request;
  });
}

async function setStatus(id, status) {
  if (hosted) return api(path, {action: 'status', id, status});
  await localTransaction('readwrite', store => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result) store.put({...request.result, status});
    };
    return request;
  });
}

export function openDocumentErrorForm(context = {}, onSaved) {
  const dialog = document.createElement('dialog');
  dialog.className = 'home-panel docs-form';
  dialog.style.width = 'min(40rem, calc(100vw - 2rem))';
  dialog.setAttribute('aria-labelledby', 'document-error-heading');
  const kind = context.kind || 'contract';
  dialog.innerHTML = `<form>
    <h2 id="document-error-heading">Записать правку</h2>
    <div class="docs-grid">
      <label class="field"><span>Документ</span><select name="kind" ${context.kind ? 'disabled' : ''}>${options(kinds, kind)}</select></label>
      <label class="field"><span>Тип ошибки</span><select name="category" required><option value="">Выберите тип</option>${options(categories)}</select></label>
      <label class="field wide"><span>Какое поле или пункт исправили</span><input name="field" placeholder="Например, должность после «в лице»" maxlength="120" required></label>
      <label class="field"><span>Было</span><textarea name="before" rows="3" maxlength="300"></textarea></label>
      <label class="field"><span>Стало</span><textarea name="after" rows="3" maxlength="300"></textarea></label>
      <label class="field wide"><span>Почему пришлось исправить</span><textarea name="note" rows="2" maxlength="500"></textarea></label>
    </div>
    ${context.template ? `<p class="docs-note">Шаблон: ${escape(context.template)} · ${escape(context.templateVersion)}</p>` : ''}
    <p class="docs-note">Вставьте короткий пример с вымышленными данными. Оставьте «Было» пустым для пропуска, а «Стало» — для удаления текста.</p>
    <p class="docs-warn" role="alert" hidden></p>
    <div class="docs-buttons"><button type="submit" class="btn primary">Сохранить правку</button><button type="button" class="btn" data-cancel>Отмена</button></div>
  </form>`;
  const form = dialog.querySelector('form');
  const submit = form.querySelector('[type=submit]');
  const cancel = form.querySelector('[data-cancel]');
  const error = form.querySelector('[role=alert]');
  const id = crypto.randomUUID();
  const origin = document.activeElement;
  cancel.onclick = () => dialog.close();
  dialog.oncancel = event => { if (submit.disabled) event.preventDefault(); };
  dialog.onclose = () => { dialog.remove(); origin?.focus(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
    error.hidden = true;
    if (!values.field || values.before === values.after) {
      error.textContent = !values.field ? 'Укажите поле или пункт.' : 'Укажите, что изменилось.';
      error.hidden = false;
      return;
    }
    submit.disabled = cancel.disabled = true;
    try {
      await createError({...context, ...values, id, kind: context.kind || values.kind});
      dialog.close();
      onSaved?.();
    } catch (failure) {
      error.textContent = failure.message || 'Не удалось сохранить правку.';
      error.hidden = false;
    } finally {
      submit.disabled = cancel.disabled = false;
    }
  };
  document.body.append(dialog);
  dialog.showModal();
}

export function renderDocumentErrors(main, {back, toast}) {
  main.innerHTML = `<div class="main-scroll docs-page">
    <nav class="return-bar" aria-label="Навигация по документам"><button type="button" class="btn return-link" data-back>К документам</button></nav>
    <div class="page-head"><h1>Журнал ошибок</h1><button type="button" class="btn primary" data-report>Записать правку</button></div>
    <form class="home-panel docs-form"><div class="docs-grid">
      <label class="field"><span>Документ</span><select name="kind"><option value="">Все документы</option>${options(kinds)}</select></label>
      <label class="field"><span>Тип ошибки</span><select name="category"><option value="">Все типы</option>${options(categories)}</select></label>
      <label class="field"><span>Статус</span><select name="status"><option value="">Все статусы</option>${options(statuses)}</select></label>
    </div></form>
    <div data-error-list aria-live="polite"></div>
    <button type="button" class="btn" data-more hidden>Показать ещё</button>
  </div>`;
  const root = main.firstElementChild;
  const list = root.querySelector('[data-error-list]');
  const filters = root.querySelector('form');
  const more = root.querySelector('[data-more]');
  let generation = 0;
  let cursor = '';
  async function load(append = false) {
    const request = ++generation;
    if (!append) {
      cursor = '';
      list.textContent = 'Загружаем правки…';
    }
    more.hidden = true;
    try {
      const result = await listErrors(Object.fromEntries(new FormData(filters)), cursor);
      if (!root.isConnected || request !== generation) return;
      const html = result.entries.map(row => `<article class="home-panel docs-form">
        <h2>${escape(row.field)}</h2>
        <p class="docs-note">${kinds[row.kind]} · ${categories[row.category]} · ${new Date(row.createdAt).toLocaleString('ru-RU')}${row.author ? ' · ' + escape(row.author) : ''}</p>
        ${row.template ? `<p class="docs-note">Шаблон: ${escape(row.template)} · ${escape(row.templateVersion)}</p>` : ''}
        <p style="white-space:pre-wrap;overflow-wrap:anywhere"><strong>Было</strong> ${escape(row.before) || '—'}</p>
        <p style="white-space:pre-wrap;overflow-wrap:anywhere"><strong>Стало</strong> ${escape(row.after) || '—'}</p>
        ${row.note ? `<p style="white-space:pre-wrap;overflow-wrap:anywhere">${escape(row.note)}</p>` : ''}
        <div class="docs-buttons">
          <label class="field"><span>Статус</span><select data-error-status="${escape(row.id)}" data-saved-status="${escape(row.status)}">${options(statuses, row.status)}</select></label>
          ${row.dealId ? `<a class="btn" href="#view=docs&amp;deal=${encodeURIComponent(row.dealId)}&amp;step=3">Открыть сделку</a>` : ''}
        </div>
      </article>`).join('');
      if (append) list.insertAdjacentHTML('beforeend', html);
      else list.innerHTML = html || '<p class="home-empty">Подходящих записей пока нет.</p>';
      cursor = result.entries.at(-1)?.id || '';
      more.hidden = !result.more;
    } catch (failure) {
      if (!root.isConnected || request !== generation) return;
      const message = failure.message || 'Не удалось загрузить журнал.';
      if (!append) list.textContent = message;
      else { more.hidden = false; toast(message); }
    }
  }
  root.querySelector('[data-back]').onclick = back;
  root.querySelector('[data-report]').onclick = () => openDocumentErrorForm({}, () => {
    filters.reset();
    toast('Правка записана в журнал');
    load();
  });
  filters.onchange = () => load();
  more.onclick = () => load(true);
  list.onchange = async event => {
    const select = event.target.closest('[data-error-status]');
    if (!select) return;
    select.disabled = true;
    try {
      await setStatus(select.dataset.errorStatus, select.value);
      select.dataset.savedStatus = select.value;
      if (filters.elements.status.value) load();
      toast('Статус сохранён');
    } catch (failure) {
      select.value = select.dataset.savedStatus;
      toast(failure.message || 'Не удалось сохранить статус.');
    } finally {
      select.disabled = false;
    }
  };
  load();
}
