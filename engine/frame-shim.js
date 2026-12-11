/**
 * frame-shim.js
 * The two scripts a written HTML page needs inside its sandboxed frame. The engine puts them into the page it
 * writes (`srcdoc` mode); viewer/html-frame.html, the extension's sandbox page, holds the same two functions, and a
 * test checks that the two copies match. Each function runs inside the frame, so it uses nothing from this module.
 */

export function storageShim() {
  // A sandboxed page has no storage: touching localStorage throws. Written pages get an in-memory one
  // (it lasts until the file is opened again), so a theme switch or a saved filter does not break the report.
  for (const name of ['localStorage', 'sessionStorage']) {
    const data = new Map();
    Object.defineProperty(window, name, {
      configurable: true,
      value: {
        getItem: (k) => data.get(String(k)) ?? null,
        setItem: (k, v) => { data.set(String(k), String(v)); },
        removeItem: (k) => { data.delete(String(k)); },
        clear: () => data.clear(),
        key: (i) => [...data.keys()][i] ?? null,
        get length() { return data.size; },
      },
    });
  }
}

// Runs inside the written page: "#section" links scroll, web links open a tab,
// every other link is handed to the parent to open in the folder.
export function interceptLinks() {
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    const href = a && a.getAttribute('href');
    if (!href || href.startsWith('#')) return;
    e.preventDefault();
    if (/^https?:/i.test(href)) window.open(href, '_blank', 'noopener');
    else parent.postMessage({ link: href }, '*');
  }, true);
}
