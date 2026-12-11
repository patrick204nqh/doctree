// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createEngine } from '../engine/engine.js';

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

test('source is highlighted by its extension; a type with no preview yet shows as text', async () => {
  const { target, engine } = setup();
  let view = await engine.show(target, file('run.rb', 'def x; end'));
  assert.equal(view.label, 'Ruby');
  assert.equal(view.canPreview, false);
  assert.ok(target.querySelector('code [class^="hljs-"]'));
  view = await engine.show(target, file('data.csv', 'a,b'));
  assert.equal(view.canPreview, false); // a CSV table is not moved yet
  assert.equal(target.querySelector('code').textContent, 'a,b');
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
