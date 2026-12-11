/**
 * menu.js
 * The popover menu behaviour and the "Copied" flash shared by the engine's table and the extension's toolbar,
 * folder and breadcrumb menus.
 */

/** A popover menu opened by a button: fills on open, places under the anchor, focuses the first item. */
export function setupMenu(menu, button, fill, anchor = button.parentElement) {
  menu.addEventListener('beforetoggle', (e) => {
    if (e.newState === 'open') fill();
  });
  menu.addEventListener('toggle', (e) => {
    button.setAttribute('aria-expanded', String(e.newState === 'open'));
    if (e.newState !== 'open') return;
    placeMenu(menu, anchor);
    (menu.querySelector('[autofocus]') ?? menu.querySelector('button:not([disabled])'))?.focus();
  });
  menuArrows(menu);
}

export function menuArrows(menu) {
  menu.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...menu.querySelectorAll('button:not([disabled])')];
    const i = items.indexOf(menu.ownerDocument.activeElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  });
}

export function placeMenu(menu, anchor) {
  const rect = anchor.getBoundingClientRect();
  const { innerWidth } = menu.ownerDocument.defaultView;
  menu.style.top = rect.bottom + 4 + 'px';
  menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - menu.offsetWidth - 8)) + 'px';
}

/** Show a short confirmation on a button, then put its label back. */
export function flash(btn, text = 'Copied', ms = 1200) {
  btn.dataset.label ??= btn.textContent;
  btn.textContent = text;
  clearTimeout(btn.flashTimer);
  btn.flashTimer = setTimeout(() => { btn.textContent = btn.dataset.label; }, ms);
}
