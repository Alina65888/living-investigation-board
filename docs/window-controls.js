// Keep each window's existing cancellation rules when adding its header close button.
export function addWindowHeader(panel, close) {
  const title = panel.querySelector('h2,h3');
  const heading = title?.closest('.wizard-head') || title;
  const header = document.createElement('header');
  header.className = 'window-heading';
  panel.prepend(header);
  if (heading) {
    header.append(heading);
    title.id ||= 'window-' + crypto.randomUUID();
    panel.setAttribute('aria-labelledby', title.id);
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'window-close';
  button.setAttribute('aria-label', 'Закрыть окно');
  button.title = 'Закрыть окно';
  button.textContent = '×';
  button.onclick = close;
  header.append(button);
  return button;
}

export function keepFocusInWindow(event, panel) {
  if (event.defaultPrevented || event.key !== 'Tab') return;
  const items = [...panel.querySelectorAll('button,input,textarea,select,a[href],iframe,summary')]
    .filter(el => !el.disabled && el.tabIndex !== -1 && el.getClientRects().length);
  if (!items.length) return;
  const first = items[0], last = items.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
