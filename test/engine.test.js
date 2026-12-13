// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createEngine } from '../engine/engine.js';
import { storageShim, interceptLinks } from '../engine/frame-shim.js';

// libs/*.min.js are UMD and the package is "type": "module", so evaluate each one by hand
const umd = (name, ...args) => {
  const m = { exports: {} };
  new Function('module', 'exports', readFileSync(new URL(`../libs/${name}`, import.meta.url), 'utf8'))(m, m.exports, ...args);
  return m.exports;
};
const hljs = umd('highlight.min.js');
const marked = umd('marked.min.js');
const DOMPurify = umd('purify.min.js')(new JSDOM('').window); // the UMD export is a factory until it has a window

const made = []; // [url, blob] of every object URL the engine asked for
const revoked = [];
URL.createObjectURL = (blob) => { made.push(blob); return 'blob:test/' + made.length; };
URL.revokeObjectURL = (url) => revoked.push(url);

function setup(host = {}, options = {}) {
  const { document } = new JSDOM('<div id="t"></div>').window;
  const target = document.getElementById('t');
  const { libs, ...rest } = options;
  return { target, engine: createEngine({ libs: { hljs, marked, DOMPurify, ...libs }, host, ...rest }) };
}
const settle = () => new Promise((r) => setTimeout(r, 20));
const file = (name, text) => new File([text], name);

test('JSON shows as a tree: two levels open, the rest folded, with counts', async () => {
  const { target, engine } = setup();
  const view = await engine.show(target, file('a.json', '{"a":{"b":{"c":[1,2]}},"n":null}'));
  assert.equal(view.label, 'JSON');
  assert.ok(view.canPreview);
  const open = [...target.querySelectorAll('details')].map((d) => d.open);
  assert.deepEqual(open, [true, true, false, false]); // root, a, a.b, a.b.c
  assert.equal(target.querySelector('.jhint').textContent, ' 2 keys }');
  assert.equal(target.querySelector('.j-null').textContent, 'null');
});

test('JSON Expand all and Collapse all fold every node', async () => {
  const { target, engine } = setup();
  await engine.show(target, file('a.json', '{"a":{"b":{"c":1}}}'));
  const [expand, collapse] = target.querySelectorAll('.json-bar button');
  expand.click();
  assert.ok([...target.querySelectorAll('details')].every((d) => d.open));
  collapse.click();
  assert.ok([...target.querySelectorAll('details')].every((d) => !d.open));
});

test('JSON that does not parse shows as text, unchanged', async () => {
  const { target, engine } = setup();
  await engine.show(target, file('a.json', '{"a": '));
  assert.equal(target.querySelector('.json-tree'), null);
  assert.equal(target.querySelector('.code-block code').textContent, '{"a": ');
});

test('JSONL numbers each record and marks a line that is not JSON', async () => {
  const { target, engine } = setup();
  await engine.show(target, file('a.jsonl', '{"a":1}\n\nnope\n[2]\n'));
  const recs = [...target.querySelectorAll('.jrec')];
  assert.deepEqual(recs.map((r) => r.querySelector('.jidx').textContent), ['1', '2', '3']);
  assert.ok(recs[1].querySelector('.j-bad'));
  assert.equal(recs[1].querySelector('.j-bad').textContent, 'nope');
});

test('Raw shows the file text on disk, highlighted', async () => {
  const { target, engine } = setup();
  const text = '{"a":1}';
  const view = await engine.show(target, file('a.json', text), { raw: true });
  assert.ok(view.raw && view.canPreview);
  const code = target.querySelector('.code-block code');
  assert.equal(code.textContent, text);
  assert.ok(code.querySelector('[class^="hljs-"]'));
});

test('JSON over 1 MB is not formatted and has no preview', async () => {
  const { target, engine } = setup({}, { libs: { hljs: { getLanguage: () => false } } }); // real highlighting of 1 MB takes minutes; this test is about the cap
  const view = await engine.show(target, file('big.json', '[' + '1,'.repeat(600 * 1024) + '1]'));
  assert.equal(view.canPreview, false);
  assert.equal(target.querySelector('.json-tree'), null);
});

test('source is highlighted by its extension and has no preview', async () => {
  const { target, engine } = setup();
  const view = await engine.show(target, file('run.rb', 'def x; end'));
  assert.equal(view.label, 'Ruby');
  assert.equal(view.canPreview, false);
  assert.ok(target.querySelector('code [class^="hljs-"]'));
});

test('text past 256 KB shows the first part and a Show all button', async () => {
  const { target, engine } = setup();
  const text = 'x'.repeat(300 * 1024);
  await engine.show(target, file('big.txt', text));
  const btn = target.querySelector('button.btn:not(.code-copy)');
  assert.match(btn.textContent, /Showing the first 256 KB of 300 KB/);
  assert.equal(target.querySelector('code').textContent.length, 256 * 1024);
  btn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(target.querySelector('code').textContent.length, text.length);
  assert.equal(target.querySelector('button.btn:not(.code-copy)'), null);
});

test('an SVG shows as a picture with its declared size; Raw shows its markup', async () => {
  const { target, engine } = setup();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"></svg>';
  let view = await engine.show(target, file('a.svg', svg));
  assert.equal(view.meta, `SVG · 64 × 48 · ${svg.length} B`);
  assert.equal(view.copy, 'text');
  assert.equal(made.at(-1).type, 'image/svg+xml');
  assert.equal(target.querySelector('img.picture').alt, 'a.svg');
  view = await engine.show(target, file('a.svg', svg), { raw: true });
  assert.equal(target.querySelector('img'), null);
  assert.equal(target.querySelector('code').textContent, svg);
});

test('a bitmap reports its decoded size to the host once it loads', async () => {
  const seen = [];
  const { target, engine } = setup({ onMeta: (t) => seen.push(t) });
  const view = await engine.show(target, new File([new Uint8Array(2048)], 'a.png'));
  assert.equal(view.copy, 'image');
  assert.equal(view.canPreview, false);
  const img = target.querySelector('img');
  Object.defineProperty(img, 'naturalWidth', { value: 800 });
  Object.defineProperty(img, 'naturalHeight', { value: 600 });
  img.dispatchEvent(new img.ownerDocument.defaultView.Event('load'));
  assert.deepEqual(seen, ['PNG · 800 × 600 · 2.0 KB']);
});

test('a block Copy button sends its text to the host and says Copied', async () => {
  const sent = [];
  const { target, engine } = setup({ copy: async (t) => sent.push(t) });
  await engine.show(target, file('run.rb', 'puts 1\n'));
  const btn = target.querySelector('.code-copy');
  btn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(sent, ['puts 1']);
  assert.equal(btn.textContent, 'Copied');
});

test('engine.copy puts the open file text on the host clipboard', async () => {
  const sent = [];
  const { target, engine } = setup({ copy: async (t) => sent.push(t) });
  await engine.show(target, file('a.json', '{"a":1}'));
  await engine.copy();
  assert.deepEqual(sent, ['{"a":1}']);
});

test('showing another file, or dispose, revokes the picture and stops listening', async () => {
  const { target, engine } = setup({ copy: async () => assert.fail('copy after dispose') });
  await engine.show(target, file('a.svg', '<svg width="1" height="1"/>'));
  const url = 'blob:test/' + made.length;
  await engine.show(target, file('a.json', '{}'));
  assert.ok(revoked.includes(url));
  await engine.show(target, file('a.txt', 'x'));
  engine.dispose();
  target.querySelector('.code-copy').click(); // no handler left
  await new Promise((r) => setTimeout(r, 20));
});

/* ── Markdown ─────────────────────────────────────────────────────────── */

const FILE_URI = /^(?:(?:https?|file):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

test('Markdown shows a table and a heading, with the preview on', async () => {
  const { target, engine } = setup();
  const view = await engine.show(target, file('a.md', '# Title\n\n| a | b |\n|---|---|\n| 1 | 2 |\n'));
  assert.equal(view.label, 'Markdown');
  assert.ok(view.canPreview);
  assert.equal(target.querySelector('h1').textContent, 'Title');
  assert.deepEqual([...target.querySelectorAll('td')].map((td) => td.textContent), ['1', '2']);
  assert.ok(target.querySelector('.md-table > table'), 'a Markdown table sits in its own scroll box');
});

test('Markdown drops scripts, handlers and javascript: and file: links by default; the host can allow file:', async () => {
  const md = '[j](javascript:alert(1)) [f](file:///etc/passwd) [w](https://x.test)\n\n<script>alert(1)</script><img src="x.png" onerror="alert(1)">';
  let { target, engine } = setup();
  await engine.show(target, file('a.md', md));
  assert.equal(target.querySelector('script'), null);
  assert.equal(target.querySelector('img').hasAttribute('onerror'), false);
  assert.deepEqual([...target.querySelectorAll('a')].map((a) => a.getAttribute('href')), [null, null, 'https://x.test']);

  ({ target, engine } = setup({}, { allowedUriRegexp: FILE_URI }));
  await engine.show(target, file('a.md', md));
  assert.deepEqual([...target.querySelectorAll('a')].map((a) => a.getAttribute('href')), [null, 'file:///etc/passwd', 'https://x.test']);
});

test('front matter shows as chips; a value naming a file in the folder is a link', async () => {
  const { target, engine } = setup({ resolveLink: (path, href) => (href === '../b/draft.md' ? { path: ['r', 'b', 'draft.md'] } : null) });
  await engine.show(target, file('a.md', '---\nstatus: open\nnext: ../b/draft.md\nowner: me\n---\n# T'), { path: ['r', 'a', 'a.md'] });
  assert.equal(target.querySelector('.fm span[data-status="open"]').textContent, 'statusopen');
  assert.equal(target.querySelector('.fm a[data-md-link="../b/draft.md"]').textContent, '../b/draft.md');
  assert.equal(target.querySelector('.fm a[data-md-link="me"]'), null);
});

test('a relative link asks the host to open the file it resolves to; a web link opens in a new tab', async () => {
  const opened = [];
  const host = {
    resolveLink: (path, href) => (href === 'b.md#x' ? { path: [...path.slice(0, -1), 'b.md'], anchor: 'x' } : null),
    navigate: (path, anchor) => opened.push([path, anchor]),
  };
  const { target, engine } = setup(host);
  await engine.show(target, file('a.md', '[b](b.md#x) [gone](c.md) [web](https://x.test)'), { path: ['r', 'a.md'] });
  const [b, gone, web] = target.querySelectorAll('a');
  b.click();
  gone.click();
  assert.deepEqual(opened, [[['r', 'b.md'], 'x']]);
  assert.equal(web.target, '_blank');
  assert.equal(web.rel, 'noopener noreferrer');
  assert.equal(web.hasAttribute('data-md-link'), false);
  assert.equal(JSON.parse(b.dataset.info).meta, 'Markdown · in this folder'); // a file link's card comes from the host, with no network
  assert.equal(JSON.parse(gone.dataset.info).meta, 'Not found in this folder');
});

test('a #anchor link scrolls to that id in the target, ids with quotes included', async () => {
  const { target, engine } = setup();
  await engine.show(target, file('a.md', '[go](#a"b)\n\n## Sec'));
  const seen = [];
  target.ownerDocument.defaultView.Element.prototype.scrollIntoView = function () { seen.push(this.id); };
  target.querySelector('h2').id = 'a"b';
  target.querySelector('a[data-anchor]').click();
  assert.deepEqual(seen, ['a"b']);
});

test('host.resolveUrl writes file URLs into links and images (a file opened on its own)', async () => {
  const resolveUrl = (h) => (/^([a-z][a-z\d+.-]*:|\/|#)/i.test(h) ? h : 'file:///d/' + h);
  const { target, engine } = setup({ resolveUrl }, { allowedUriRegexp: FILE_URI });
  await engine.show(target, file('a.md', '[b](b.md) [web](https://x.test) ![p](img/p.png)'));
  const [b, web] = target.querySelectorAll('a');
  assert.equal(b.getAttribute('href'), 'file:///d/b.md');
  assert.equal(b.target, '');
  assert.equal(web.target, '_blank');
  assert.equal(target.querySelector('img').getAttribute('src'), 'file:///d/img/p.png');
});

test('relative images the host can read become object URLs; the rest stay as written', async () => {
  const before = made.length;
  const { target, engine } = setup({ readRelative: async (path, ref) => (ref === 'a.png' ? new Blob(['x']) : null) });
  await engine.show(target, file('a.md', '![a](a.png) ![m](missing.png) ![w](https://x.test/w.png)'), { path: ['r', 'a.md'] });
  assert.deepEqual([...target.querySelectorAll('img')].map((i) => i.getAttribute('src')), [`blob:test/${before + 1}`, 'missing.png', 'https://x.test/w.png']);
});

test('a show that another show replaced makes no object URL and does not touch the page', async () => {
  const before = made.length;
  let release;
  const gate = new Promise((r) => { release = r; });
  const { target, engine } = setup({ readRelative: () => gate });
  const first = engine.show(target, file('a.md', '![a](a.png)'), { path: ['r', 'a.md'] });
  await settle(); // the first show is waiting on the host
  await engine.show(target, file('b.json', '{"b":1}'));
  release(new Blob(['x']));
  await first;
  assert.equal(made.length, before);
  assert.ok(target.querySelector('.json-tree'));
  assert.equal(target.querySelector('img'), null);
});

test('a Mermaid fence becomes a diagram when the host gives mermaid, and stays code when not', async () => {
  const md = '```mermaid\nflowchart LR\n  a --> b\n```\n';
  let { target, engine } = setup();
  await engine.show(target, file('a.md', md));
  assert.ok(target.querySelector('pre > code.language-mermaid'));
  assert.equal(target.querySelector('.mermaid'), null);

  const calls = [];
  const mermaid = { initialize: (o) => calls.push(['init', o.theme, o.securityLevel]), run: async ({ nodes }) => calls.push(['run', nodes.length]) };
  ({ target, engine } = setup({ isDark: () => true }, { libs: { mermaid } }));
  await engine.show(target, file('a.md', md));
  assert.equal(target.querySelector('.mermaid').textContent, 'flowchart LR\n  a --> b\n');
  assert.deepEqual(calls, [['init', 'dark', 'strict'], ['run', 1]]);
});

test('fenced code is highlighted, shortcodes become icons, hex colors get a swatch', async () => {
  const { target, engine } = setup();
  await engine.show(target, file('a.md', '```ruby\nputs 1\n```\n\n:rocket: :github: `#E600E6` `:rocket:`'));
  assert.ok(target.querySelector('.code-block code [class^="hljs-"]'));
  assert.match(target.textContent, /🚀/);
  assert.equal(target.querySelector('.emoji-icon').dataset.shortcode, ':github:');
  assert.equal(target.querySelector('code .color-dot').parentElement.textContent, '#E600E6');
  assert.equal([...target.querySelectorAll('code')].at(-1).textContent, ':rocket:'); // inline code keeps its text
});

test('a quote copies as its Markdown with disk links, and as HTML with real links', async () => {
  const sent = [];
  const host = {
    resolveLink: (path, href) => (href === 'b.md' ? { path: ['r', 'b.md'] } : null),
    diskLink: (path) => 'file:///d/' + path.slice(1).join('/'),
    copy: async (text, html) => sent.push([text, html]),
  };
  const { target, engine } = setup(host);
  await engine.show(target, file('a.md', '> **hi** [x](b.md)'), { path: ['r', 'a.md'] });
  target.querySelector('.code-block .code-copy').click();
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], '**hi** [x](file:///d/b.md)');
  assert.match(sent[0][1], /<a href="file:\/\/\/d\/b\.md">x<\/a>/);
});

test('trusted-site links are marked only when the host turns link cards on', async () => {
  const md = '[repo](https://github.com/a/b) [other](https://example.com)';
  let { target, engine } = setup();
  await engine.show(target, file('a.md', md));
  assert.equal(target.querySelector('a.trusted'), null);

  ({ target, engine } = setup({}, { linkCards: true }));
  await engine.show(target, file('a.md', md));
  assert.deepEqual([...target.querySelectorAll('a.trusted')].map((a) => a.dataset.site), ['github.com']);

  ({ target, engine } = setup({}, { linkCards: { sites: () => ['example.com'] } }));
  await engine.show(target, file('a.md', md));
  assert.deepEqual([...target.querySelectorAll('a.trusted')].map((a) => a.dataset.site), ['example.com']);
});

test('without hljs code shows as plain text', async () => {
  const { target, engine } = setup({}, { libs: { hljs: null } });
  await engine.show(target, file('run.rb', 'puts 1'));
  assert.equal(target.querySelector('code').innerHTML, 'puts 1');
});

test('the host hears about the file before it is drawn', async () => {
  const seen = [];
  const { target, engine } = setup({ onView: (v) => seen.push([v.label, v.canPreview, target.children.length]) });
  await engine.show(target, file('a.json', '{"a":1}'));
  assert.deepEqual(seen, [['JSON', true, 0]]);
  assert.ok(target.querySelector('.json-tree'));
});

/* ── CSV and TSV tables ───────────────────────────────────────────────── */

const CSV = 'name,n,city\nann,3,Hanoi\nbob,10,Hue\ncat,2,Hanoi\ndee,7,Hanoi\neli,1,Hue\n';
const memStore = (data = {}) => ({ data, get: (k) => data[k] ?? null, set: (k, v) => { data[k] = v; }, remove: (k) => { delete data[k]; } });
const rowsOf = (target, col) => [...target.querySelectorAll('tbody tr')].map((tr) => tr.children[col].textContent);
const typeFilter = async (target, text) => {
  const input = target.querySelector('.table-bar input');
  input.value = text;
  input.dispatchEvent(new target.ownerDocument.defaultView.Event('input'));
  await new Promise((r) => setTimeout(r, 200)); // the filter waits 120 ms for typing to stop
};
const button = (target, text) => [...target.querySelectorAll('button')].find((b) => b.textContent === text);

test('a CSV file shows as a table with a row count; Raw shows its text', async () => {
  const { target, engine } = setup();
  const view = await engine.show(target, file('p.csv', CSV), { path: ['r', 'p.csv'] });
  assert.equal(view.label, 'CSV');
  assert.ok(view.canPreview);
  assert.equal(view.copy, 'table');
  assert.deepEqual([...target.querySelectorAll('th .sort-label')].map((e) => e.textContent), ['name', 'n', 'city']);
  assert.deepEqual(rowsOf(target, 1), ['ann', 'bob', 'cat', 'dee', 'eli']);
  assert.equal(target.querySelector('.table-count').textContent, '5 rows');

  const raw = await engine.show(target, file('p.csv', CSV), { raw: true });
  assert.equal(raw.copy, 'text');
  assert.equal(target.querySelector('table'), null);
  assert.equal(target.querySelector('code').textContent, CSV);
});

test('a TSV file splits on tabs', async () => {
  const { target, engine } = setup();
  await engine.show(target, file('p.tsv', 'a\tb\n1\t2\n'));
  assert.deepEqual(rowsOf(target, 2), ['2']);
});

test('the filter keeps matching rows, takes column:text, and is kept when the file is shown again', async () => {
  const { target, engine } = setup();
  const show = () => engine.show(target, file('p.csv', CSV), { path: ['r', 'p.csv'] });
  await show();
  await typeFilter(target, 'hanoi');
  assert.deepEqual(rowsOf(target, 1), ['ann', 'cat', 'dee']);
  assert.equal(target.querySelector('.table-count').textContent, '3 matching · 5 rows');
  await typeFilter(target, 'city:hue -eli');
  assert.deepEqual(rowsOf(target, 1), ['bob']);
  await show(); // a reload after the file changed
  assert.equal(target.querySelector('.table-bar input').value, 'city:hue -eli');
  assert.deepEqual(rowsOf(target, 1), ['bob']);
});

test('a header click sorts numbers by value, again descending, again back to file order', async () => {
  const { target, engine } = setup();
  await engine.show(target, file('p.csv', CSV), { path: ['r', 'p.csv'] });
  const head = target.querySelectorAll('th .sort-head')[1];
  head.click();
  assert.deepEqual(rowsOf(target, 2), ['1', '2', '3', '7', '10']);
  head.click();
  assert.deepEqual(rowsOf(target, 2), ['10', '7', '3', '2', '1']);
  head.click();
  assert.deepEqual(rowsOf(target, 2), ['3', '10', '2', '7', '1']);
});

test('rows per page come from the host store, with a pager', async () => {
  const { target, engine } = setup({ store: memStore({ rows: '2' }) });
  await engine.show(target, file('p.csv', CSV), { path: ['r', 'p.csv'] });
  assert.equal(target.querySelector('.table-count').textContent, '1–2 of 5 rows');
  button(target, '›').click();
  assert.equal(target.querySelector('.table-count').textContent, '3–4 of 5 rows');
  assert.deepEqual(rowsOf(target, 1), ['cat', 'dee']);
});

test('flags are saved per scope and file, and come back; another scope sees none', async () => {
  const store = memStore();
  let scope = 'f1';
  let { target, engine } = setup({ store, scope: () => scope });
  await engine.show(target, file('p.csv', CSV), { path: ['r', 'p.csv'] });
  target.querySelector('tbody tr .row-pick').click();
  target.querySelector('.flag-swatch[data-color="red"]').click();
  assert.deepEqual(Object.keys(store.data), ['flags:f1:r/p.csv']);
  assert.deepEqual(Object.values(JSON.parse(store.data['flags:f1:r/p.csv'])), ['red']);

  ({ target, engine } = setup({ store, scope: () => scope }));
  await engine.show(target, file('p.csv', CSV), { path: ['r', 'p.csv'] });
  assert.equal(target.querySelectorAll('tbody tr[data-flag="red"]').length, 1);
  scope = 'f2';
  ({ target, engine } = setup({ store, scope: () => scope }));
  await engine.show(target, file('p.csv', CSV), { path: ['r', 'p.csv'] });
  assert.equal(target.querySelectorAll('tbody tr[data-flag]').length, 0);
});

test('hidden columns come back from the store and Copy takes the visible columns of the matching rows', async () => {
  const sent = [];
  const store = memStore({ 'cols:f1:r/p.csv': '["n"]' });
  const { target, engine } = setup({ store, scope: () => 'f1', copy: async (t) => sent.push(t) });
  await engine.show(target, file('p.csv', CSV), { path: ['r', 'p.csv'] });
  assert.equal(target.querySelectorAll('th')[2].hidden, true);
  assert.match(button(target, 'Columns · 1 hidden')?.textContent ?? '', /1 hidden/);
  await typeFilter(target, 'hue');
  await engine.copy();
  assert.deepEqual(sent, ['name,city\nbob,Hue\neli,Hue\n']);
});

test('the Chart button counts the most common values of a column; a bar shows only those rows', async () => {
  const { target, engine } = setup();
  await engine.show(target, file('p.csv', CSV), { path: ['r', 'p.csv'] });
  assert.equal(target.querySelector('.table-chart').hidden, true);
  button(target, 'Chart').click();
  assert.equal(target.querySelector('.table-chart').hidden, false);
  const bars = [...target.querySelectorAll('.bar-row')];
  assert.deepEqual(bars.map((b) => b.querySelector('.bar-label').textContent + ':' + b.querySelector('.bar-n').textContent), ['Hanoi:3', 'Hue:2']);
  bars[0].click();
  assert.equal(target.querySelector('.eq-chip').textContent, 'city = Hanoi ×');
  assert.deepEqual(rowsOf(target, 1), ['ann', 'cat', 'dee']);
});

test('over 5 MB a CSV shows as text, with no table', async () => {
  const { target, engine } = setup();
  const view = await engine.show(target, file('big.csv', 'a,b\n' + '1,2\n'.repeat(1_400_000)));
  assert.equal(view.canPreview, false);
  assert.equal(view.copy, 'text');
  assert.equal(target.querySelector('table'), null);
});

test('focusFilter puts the cursor in the table filter and says whether there is one', async () => {
  const { target, engine } = setup();
  await engine.show(target, file('p.csv', CSV));
  assert.equal(engine.focusFilter(), true);
  assert.equal(target.ownerDocument.activeElement, target.querySelector('.table-bar input'));
  await engine.show(target, file('a.json', '{}'));
  assert.equal(engine.focusFilter(), false);
});

/* ── Mermaid files and HTML ───────────────────────────────────────────── */

const fakeMermaid = () => {
  const calls = [];
  return { calls, initialize: (o) => calls.push(['init', o.theme, o.securityLevel]), run: async ({ nodes }) => calls.push(['run', nodes.length]) };
};

test('a .mmd file is one diagram, drawn in the host theme; without mermaid it is text', async () => {
  const mermaid = fakeMermaid();
  let { target, engine } = setup({ isDark: () => true }, { libs: { mermaid } });
  const view = await engine.show(target, file('flow.mmd', 'graph TD\n a-->b\n'));
  assert.equal(view.label, 'Mermaid');
  assert.ok(view.canPreview);
  assert.equal(target.querySelector('.mermaid').textContent, 'graph TD\n a-->b\n');
  assert.deepEqual(mermaid.calls, [['init', 'dark', 'strict'], ['run', 1]]);

  const raw = await engine.show(target, file('flow.mmd', 'graph TD'), { raw: true });
  assert.ok(raw.canPreview && raw.raw);
  assert.equal(target.querySelector('.mermaid'), null);

  ({ target, engine } = setup());
  const plain = await engine.show(target, file('flow.mermaid', 'graph TD'));
  assert.equal(plain.canPreview, false);
  assert.equal(target.querySelector('code').textContent, 'graph TD');
});

const PAGE = '<html><head><link rel="stylesheet" href="s.css"><link rel="stylesheet" href="https://x.test/w.css"></head>'
  + '<body><p>hi</p><script src="a.js"></script><script src="gone.js"></script><img src="i.png"></body></html>';
const siblings = { 's.css': 'p{color:red}', 'a.js': 'console.log("</script>")', 'i.png': 'PNG' };
const readRelative = async (path, ref) => (ref in siblings ? new Blob([siblings[ref]]) : null);

test('an HTML file goes into a sandboxed frame as its srcdoc, with its siblings inlined and the shims added', async () => {
  const { target, engine } = setup({ readRelative });
  const view = await engine.show(target, file('r.html', PAGE), { path: ['r', 'r.html'] });
  assert.ok(view.canPreview && view.fill);
  const frame = target.querySelector('iframe.html-frame');
  assert.equal(frame.title, 'r.html');
  assert.equal(frame.getAttribute('sandbox'), 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
  assert.equal(frame.hasAttribute('src'), false);
  const html = frame.getAttribute('srcdoc');
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.indexOf(`(${storageShim})()`) < html.indexOf('<p>hi</p>')); // storage first, so the page can use it
  assert.ok(html.indexOf(`(${interceptLinks})()`) > html.indexOf('<p>hi</p>'));
  assert.match(html, /<style>p\{color:red\}<\/style>/);
  assert.match(html, /<script>console\.log\("<\\\/script>"\)<\/script>/); // the closing tag inside a script cannot end it
  assert.match(html, /<img src="data:[^"]*;base64,/);
  assert.match(html, /href="https:\/\/x\.test\/w\.css"/); // a web stylesheet stays a link
  assert.match(html, /<script src="gone\.js">/); // so does one the host cannot find

  const raw = await engine.show(target, file('r.html', PAGE), { raw: true });
  assert.equal(raw.fill, false);
  assert.equal(target.querySelector('iframe'), null);
  assert.equal(target.querySelector('code').textContent, PAGE);
});

test('with htmlFrameUrl the page is loaded and sent the file as text; its links go to the host', async () => {
  const opened = [];
  const host = { readRelative, resolveLink: (path, href) => (href === 'b.md' ? { path: ['r', 'b.md'] } : null), navigate: (p) => opened.push(p) };
  const { target, engine } = setup(host, { htmlFrameUrl: 'html-frame.html' });
  await engine.show(target, file('r.html', PAGE), { path: ['r', 'r.html'] });
  const frame = target.querySelector('iframe');
  assert.equal(frame.getAttribute('src'), 'html-frame.html');
  assert.equal(frame.hasAttribute('srcdoc'), false);
  const sent = [];
  frame.contentWindow.postMessage = (m) => sent.push(m);
  frame.dispatchEvent(new target.ownerDocument.defaultView.Event('load'));
  assert.equal(sent.length, 1);
  assert.ok(!sent[0].includes('(function storageShim') && !sent[0].includes('interceptLinks')); // the sandbox page brings the shims

  const win = target.ownerDocument.defaultView;
  const post = (data, source) => win.dispatchEvent(new win.MessageEvent('message', { data, source }));
  post({ link: 'b.md' }, frame.contentWindow);
  post({ link: 'https://x.test' }, frame.contentWindow); // not relative
  post({ link: 'b.md' }, null); // not from the frame
  assert.deepEqual(opened, [['r', 'b.md']]);
  engine.dispose();
  post({ link: 'b.md' }, frame.contentWindow);
  assert.equal(opened.length, 1); // no listener left
});

test('an HTML show that another show replaced leaves no frame behind', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { target, engine } = setup({ readRelative: () => gate });
  const first = engine.show(target, file('r.html', PAGE), { path: ['r', 'r.html'] });
  await settle();
  await engine.show(target, file('a.json', '{}'));
  release(new Blob(['x']));
  await first;
  assert.equal(target.querySelector('iframe'), null);
  assert.ok(target.querySelector('.json-tree'));
});

test("the extension's sandbox page holds the same two shim functions as the engine", () => {
  const page = readFileSync(new URL('../viewer/html-frame.html', import.meta.url), 'utf8');
  assert.ok(page.includes(String(storageShim)));
  assert.ok(page.includes(String(interceptLinks)));
});

/* ── Audio and video ──────────────────────────────────────────────────── */

test('mp3 and mp4 play in the browser player from an object URL; Raw and Copy do nothing', async () => {
  const sent = [];
  const before = made.length;
  const { target, engine } = setup({ copy: async (t) => sent.push(t) });
  let view = await engine.show(target, new File([new Uint8Array(2048)], 'a.mp3'));
  assert.deepEqual([view.label, view.canPreview, view.copy], ['MP3', false, 'none']);
  const audio = target.querySelector('audio.picture');
  assert.equal(audio.controls, true);
  assert.equal(audio.preload, 'metadata');
  assert.equal(audio.getAttribute('src'), `blob:test/${before + 1}`);

  view = await engine.show(target, new File([new Uint8Array(10)], 'v.mp4'), { raw: true });
  assert.ok(view.raw);
  assert.ok(target.querySelector('video.picture'));
  assert.equal(target.querySelector('code'), null);
  assert.ok(revoked.includes(`blob:test/${before + 1}`)); // the first player's URL went with it

  await engine.copy();
  assert.deepEqual(sent, []);
});

test('the target gets the doctree class that engine.css styles', async () => {
  const { target, engine } = setup();
  assert.equal(target.classList.contains('doctree'), false);
  await engine.show(target, file('a.txt', 'x'));
  assert.equal(target.classList.contains('doctree'), true);
});
