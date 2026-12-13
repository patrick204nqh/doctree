/**
 * engine.js
 * Shows one file in one element. A host picks the file and owns the folder, the toolbar and the
 * navigation; see ENGINE.md. No browser-extension APIs, no state shared across engines, no fixed element ids.
 *
 * Draws Markdown, CSV and TSV tables, JSON and JSONL, Mermaid files, HTML, images, audio and video, and source and plain
 * text; any other type shows as text.
 *
 * createEngine({ libs, host, allowedUriRegexp, linkCards, htmlFrameUrl })
 *   libs              { hljs, marked, DOMPurify, mermaid }: hljs, marked and DOMPurify are needed for what they show;
 *                     a missing hljs shows code unhighlighted, and a missing mermaid leaves a Mermaid fence as code and
 *                     shows a .mmd file as text.
 *   host              what only the host knows (all optional): resolveLink(path, href), resolveUrl(href),
 *                     readRelative(path, ref), navigate(path, anchor), diskLink(path, anchor), isDark(),
 *                     onView(view) before a file is drawn, onMeta(text) when its size is known later, copy(text, html),
 *                     store { get, set, remove } and scope() for what a table remembers (flags, hidden columns, rows per
 *                     page, wrapped cells); scope() prefixes the keys, so one file in two folders keeps two sets.
 *   palette           { light, dark }: custom property values over theme.css (see palette.js and accentPalette), put on the
 *                     document element; Mermaid then draws in the page's colours. engine.setPalette(next) swaps it: the CSS
 *                     follows at once, a diagram on the next show. Without one, Mermaid uses its own default and dark themes.
 *   allowedUriRegexp  DOMPurify's ALLOWED_URI_REGEXP for Markdown; SAFE_URI by default.
 *   linkCards         false (default), true or { sites }: marks trusted-site links and shows hover cards read from
 *                     those sites. The engine's only network use.
 *   htmlFrameUrl      a page that writes the HTML it is sent into itself (the extension's sandbox page, which postMessages
 *                     the file in and takes links out). By default an HTML file goes into the frame as its srcdoc, with the
 *                     two scripts from frame-shim.js added; srcdoc inherits the embedding page's CSP.
 */
import {
  fileInfo, formatSize, prettyJson, IMAGE_EXTS, MEDIA_TAGS, svgSize, splitFrontmatter, escapeAttr, isRelativeLink, isHexColor, DEFAULT_SITES,
} from './core.js';
import { decorateLinks, attachLinkCards } from './links.js';
import { emojify } from './emoji.js';
import { renderTable } from './table.js';
import { flash } from './menu.js';
import { storageShim, interceptLinks } from './frame-shim.js';
import { applyPalette, mermaidTheme } from './palette.js';

const TEXT_CAP = 256 * 1024; // bytes shown before "Show all"
const FORMAT_CAP = 1024 * 1024; // largest file shown formatted (JSON); highlighting stops at twice this
const JSON_NODE_CAP = 20000; // tree rows built before falling back to the indented text
const TABLE_CAP = 5 * FORMAT_CAP; // CSV and TSV are shown as a table up to this size
const PREVIEW = new Set(['md', 'html', 'svg', 'json', 'jsonl', 'csv', 'tsv', 'mmd', 'mermaid']); // types with a preview; the others show their text
const UNCAPPED = new Set(['md', 'html', 'svg']); // previewed at any size
const DIAGRAM = new Set(['mmd', 'mermaid']); // one Mermaid diagram per file

/** Links Markdown may keep: web links, mail and relative references. Not file:, blob: or chrome-extension:. */
export const SAFE_URI = /^(?:(?:https?|mailto):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

export function createEngine({ libs, host = {}, palette = null, allowedUriRegexp = SAFE_URI, linkCards = false, htmlFrameUrl = null }) {
  let colors = palette; // the palette now in force
  let colorsDoc = null; // the document it was last put on
  function setPalette(next) {
    colors = next;
    if (colorsDoc) applyPalette(colorsDoc.documentElement, colors, host.isDark?.());
  }
  let blobUrls = []; // object URLs to revoke on the next file
  let current = null; // { file, ext, path, target, tableCopy } of the open file, for copy, links and the table filter
  let off = null; // removes the listeners of the open target
  let seq = 0; // a show is stale once another show or dispose has run
  const tableStates = new Map(); // file path → its table's filter, sort, page and selection; kept so a reload puts you back

  function dispose() {
    seq++;
    blobUrls.forEach(URL.revokeObjectURL, URL);
    blobUrls = [];
    off?.();
    off = null;
    current = null;
  }

  const writeText = (text) => (host.copy ? host.copy(text) : navigator.clipboard.writeText(text));
  const writeRich = (text, html) => (host.copy
    ? host.copy(text, html)
    : navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([text], { type: 'text/plain' }),
      'text/html': new Blob([html], { type: 'text/html' }),
    })]));

  /** Show `file` (a Blob with a name) in `target`; `path` is its path in the host's folder. Resolves when it is on screen. */
  async function show(target, file, { raw = false, path = [] } = {}) {
    dispose();
    target.classList.add('doctree'); // engine.css styles what is under it
    const id = seq;
    const doc = target.ownerDocument;
    colorsDoc = doc;
    applyPalette(doc.documentElement, colors, host.isDark?.()); // the theme may have changed since the last file
    const info = fileInfo(file.name);
    const delim = info.ext === 'csv' ? ',' : info.ext === 'tsv' ? '\t' : null;
    const canPreview = PREVIEW.has(info.ext) && (UNCAPPED.has(info.ext) || file.size <= (delim ? TABLE_CAP : FORMAT_CAP))
      && !(DIAGRAM.has(info.ext) && !libs.mermaid); // a diagram needs mermaid
    const image = IMAGE_EXTS.has(info.ext) && !(info.ext === 'svg' && raw);
    const media = Object.hasOwn(MEDIA_TAGS, info.ext); // audio and video have no text to show or copy, so Raw changes nothing
    current = { file, ext: info.ext, path, target, tableCopy: null };
    off = attach(target);

    const view = {
      label: info.label,
      meta: `${info.label} · ${formatSize(file.size)}`,
      canPreview,
      raw,
      fill: info.ext === 'html' && canPreview && !raw, // a page fills the whole area
      copy: media ? 'none' : image && info.ext !== 'svg' ? 'image' : delim && canPreview && !raw ? 'table' : 'text',
    };
    host.onView?.(view); // the host's toolbar can change before a slow render
    if (media) {
      renderMedia(doc, target, file, info);
    } else if (image) {
      const dims = await renderImage(doc, target, file, info);
      if (dims) view.meta = [info.label, dims, formatSize(file.size)].join(' · ');
    } else if (canPreview && !raw) {
      const text = await file.text();
      if (id !== seq) return view;
      if (info.ext === 'md') await renderMarkdown(doc, target, text, path, id);
      else if (info.ext === 'html') await renderHtml(doc, target, text, path, file, id);
      else if (DIAGRAM.has(info.ext)) await renderDiagram(doc, target, text);
      else if (delim) {
        current.tableCopy = renderTable(doc, target, text, delim, path.join('/'), {
          store: host.store, scope: host.scope?.() ?? '', states: tableStates, copyText: writeText,
        });
      } else renderJson(doc, target, text, info.ext === 'jsonl');
    } else {
      await renderText(doc, target, file, info.lang, id);
    }
    return view;
  }

  /** What the toolbar Copy does for the open file: a picture as an image, a table as the rows shown, anything else as its text. */
  async function copy() {
    if (!current || Object.hasOwn(MEDIA_TAGS, current.ext)) return;
    if (current.tableCopy) return writeText(current.tableCopy());
    const { file, ext } = current;
    if (!IMAGE_EXTS.has(ext) || ext === 'svg') return writeText(await file.text());
    const png = ext === 'png' ? Promise.resolve(file.slice(0, file.size, 'image/png')) : toPng(file);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); // a promise keeps the click's user activation
  }

  /** Put the cursor in the open table's filter box; false when the open file has none. */
  function focusFilter() {
    const box = current?.target.querySelector('.table-bar input');
    box?.focus();
    box?.select();
    return Boolean(box);
  }

  /** Open a link found in a file: a file or folder the host knows. Anything else is ignored. */
  function follow(href) {
    const hit = isRelativeLink(href) && host.resolveLink?.(current?.path ?? [], href);
    if (hit) host.navigate?.(hit.path, hit.anchor);
  }

  /** Clicks under `target`: a link inside a file, and a Copy button on a block. Returns the function that stops listening. */
  function attach(target) {
    const onClick = async (e) => {
      const anchor = e.target.closest('a[data-anchor]');
      if (anchor) {
        e.preventDefault();
        const id = anchor.dataset.anchor.slice(1);
        if (id) target.querySelector(`[id="${id.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"]`)?.scrollIntoView();
        return;
      }
      const link = e.target.closest('a[data-md-link]');
      if (link) {
        e.preventDefault();
        follow(link.dataset.mdLink);
        return;
      }
      const btn = e.target.closest('.code-copy');
      if (!btn) return;
      try {
        const { text, html } = blockClip(target.ownerDocument, btn.previousElementSibling);
        await (html ? writeRich(text, html) : writeText(text));
      } catch (err) {
        console.warn('[Doctree] copy failed:', err);
        return;
      }
      flash(btn);
    };
    // A written HTML page posts the links it cannot follow itself (see frame-shim.js)
    const onMessage = (e) => {
      const frame = target.querySelector('.html-frame');
      if (frame && e.source === frame.contentWindow && typeof e.data?.link === 'string') follow(e.data.link);
    };
    const win = target.ownerDocument.defaultView;
    target.addEventListener('click', onClick);
    win.addEventListener('message', onMessage);
    const offCards = linkCards ? attachLinkCards(target) : null;
    return () => {
      target.removeEventListener('click', onClick);
      win.removeEventListener('message', onMessage);
      offCards?.();
    };
  }

  /* ── Markdown ───────────────────────────────────────────────────────── */
  async function renderMarkdown(doc, target, markdown, path, id) {
    const { marked, DOMPurify, hljs, mermaid } = libs;
    const renderer = new marked.Renderer();
    const titleOf = (title) => (title ? ` title="${escapeAttr(title)}"` : '');

    // A host that gives file URLs for relative references (a file opened on its own) has them written in as they are
    if (host.resolveUrl) {
      renderer.image = ({ href, title, text }) => `<img src="${escapeAttr(host.resolveUrl(href))}" alt="${escapeAttr(text)}"${titleOf(title)}>`;
    }
    renderer.link = ({ href, title, text }) => {
      const resolved = host.resolveUrl?.(href);
      if (resolved != null) {
        const blank = /^https?:/.test(resolved) ? ' target="_blank" rel="noopener noreferrer"' : '';
        return `<a href="${escapeAttr(resolved)}"${titleOf(title)}${blank}>${text}</a>`;
      }
      // Otherwise an internal link is marked for the host to open (see attach); a web link opens in a new tab
      const url = escapeAttr(href);
      if (/^https?:/.test(href)) return `<a href="${url}"${titleOf(title)} target="_blank" rel="noopener noreferrer">${text}</a>`;
      if (href.startsWith('#')) return `<a href="${url}" data-anchor="${url}"${titleOf(title)}>${text}</a>`;
      if (isRelativeLink(href)) return `<a href="#" data-md-link="${url}"${titleOf(title)}>${text}</a>`;
      return `<a href="${url}"${titleOf(title)}>${text}</a>`;
    };
    // A quote keeps its Markdown source, so its Copy button pastes code, emphasis and lists as written
    renderer.blockquote = function (token) {
      let md = token.text;
      // a reference link's definition sits outside the quote: write the link inline
      marked.walkTokens(token.tokens, (t) => {
        if (t.type === 'link' && t.raw.endsWith(']')) md = md.replace(t.raw, () => `[${t.text}](${t.href})`);
      });
      return `<blockquote data-md="${escapeAttr(md)}">\n${this.parser.parse(token.tokens)}</blockquote>\n`;
    };

    // A table wider than the view scrolls in its own box; without it a narrow host clips the table
    renderer.table = function (token) {
      return `<div class="md-table">${marked.Renderer.prototype.table.call(this, token)}</div>\n`;
    };

    const { fields, body } = splitFrontmatter(markdown);
    target.innerHTML = DOMPurify.sanitize(marked.parse(body, { renderer, gfm: true, breaks: false }), {
      ADD_ATTR: ['target'],
      FORBID_TAGS: ['style', 'form'], // a file could restyle or overlay the page
      ALLOWED_URI_REGEXP: allowedUriRegexp,
    });
    const sites = !linkCards ? null : typeof linkCards.sites === 'function' ? linkCards.sites() : linkCards.sites ?? DEFAULT_SITES;
    decorateLinks(target, { resolveLink: (href) => host.resolveLink?.(path, href) ?? null, sites });
    emojify(target);
    // `#E600E6` in inline code gets a swatch of that color (CSSOM, so no inline style reaches the sanitizer)
    target.querySelectorAll('code').forEach((el) => {
      if (el.closest('pre') || !isHexColor(el.textContent)) return;
      const dot = doc.createElement('span');
      dot.className = 'color-dot';
      dot.style.backgroundColor = el.textContent;
      el.append(dot);
    });
    if (fields.length) target.prepend(frontmatterCard(doc, fields, path));

    if (mermaid) {
      target.querySelectorAll('pre > code.language-mermaid').forEach((codeEl) => {
        const div = doc.createElement('div');
        div.className = 'mermaid';
        div.textContent = codeEl.textContent;
        codeEl.parentElement.replaceWith(div);
      });
    }
    if (hljs) {
      target.querySelectorAll('pre > code[class^="language-"]').forEach((el) => {
        if (hljs.getLanguage(el.className.slice(9))) hljs.highlightElement(el);
      });
    }
    // A Copy button on each code block and each quote (a quote holding a code block already has one; a nested quote rides on its outer one)
    target.querySelectorAll('pre').forEach((pre) => wrapCode(doc, pre));
    target.querySelectorAll('blockquote').forEach((q) => {
      if (!q.parentElement.closest('blockquote') && !q.querySelector('pre')) wrapCode(doc, q);
    });

    await runMermaid(target);
    await resolveImages(target, path, id);
  }

  async function runMermaid(target) {
    const nodes = target.querySelectorAll('.mermaid');
    if (!nodes.length) return;
    const dark = host.isDark?.();
    const theme = colors ? mermaidTheme(target.ownerDocument.documentElement, dark) : { theme: dark ? 'dark' : 'default' };
    libs.mermaid.initialize({ startOnLoad: false, ...theme, securityLevel: 'strict' });
    await libs.mermaid.run({ nodes }).catch((err) => console.error('[Doctree] mermaid:', err));
  }

  /** Relative images that the host can read become object URLs; the rest stay as written. */
  async function resolveImages(target, path, id) {
    if (host.resolveUrl) return;
    for (const img of target.querySelectorAll('img[src]')) {
      const blob = await readRef(path, img.getAttribute('src'));
      if (id !== seq) return;
      if (!blob) continue;
      const url = URL.createObjectURL(blob);
      blobUrls.push(url);
      img.src = url;
    }
  }

  /** The file the host holds for a relative reference (image, stylesheet, script), or null: not relative, not found or not readable. */
  async function readRef(path, ref) {
    if (!host.readRelative || !ref || !isRelativeLink(ref)) return null;
    try { return await host.readRelative(path, ref); } catch { return null; } // the reference stays as written
  }

  /** A .mmd file is one Mermaid diagram. */
  async function renderDiagram(doc, target, text) {
    const div = doc.createElement('div');
    div.className = 'mermaid';
    div.textContent = text;
    target.replaceChildren(div);
    await runMermaid(target);
  }

  /**
   * An HTML file in a sandboxed frame: its scripts run, but with no access to the host page or the folder. Relative
   * stylesheets, scripts and images are read from the host first.
   */
  async function renderHtml(doc, target, text, path, file, id) {
    const html = await inlineResources(doc, text, path);
    if (id !== seq) return;
    const frame = doc.createElement('iframe');
    frame.className = 'html-frame';
    frame.title = path.at(-1) ?? file.name;
    frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
    if (htmlFrameUrl) {
      frame.addEventListener('load', () => frame.contentWindow.postMessage(html, '*'), { once: true });
      frame.src = htmlFrameUrl;
    } else {
      frame.srcdoc = html;
    }
    target.replaceChildren(frame);
  }

  async function inlineResources(doc, html, path) {
    const { DOMParser } = doc.defaultView;
    const dataUrl = async (blob) => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`;
    };
    const page = new DOMParser().parseFromString(html, 'text/html'); // parsing runs nothing
    for (const el of page.querySelectorAll('link[rel~="stylesheet"][href]')) {
      const blob = await readRef(path, el.getAttribute('href'));
      if (blob) el.replaceWith(Object.assign(page.createElement('style'), { textContent: await blob.text() }));
    }
    for (const el of page.querySelectorAll('script[src]')) {
      const blob = await readRef(path, el.getAttribute('src'));
      if (!blob) continue;
      el.textContent = (await blob.text()).replaceAll('</script', '<\\/script');
      el.removeAttribute('src');
    }
    for (const el of page.querySelectorAll('img[src], source[src]')) {
      const blob = await readRef(path, el.getAttribute('src'));
      if (blob) el.src = await dataUrl(blob);
    }
    if (!htmlFrameUrl) { // no sandbox page to carry them: the page brings its own storage and link handling
      const script = (fn) => Object.assign(page.createElement('script'), { textContent: `(${fn})()` });
      page.head.prepend(script(storageShim));
      page.body.append(script(interceptLinks));
    }
    return '<!DOCTYPE html>' + page.documentElement.outerHTML;
  }

  /** The front matter as a row of chips; a value that names a file or folder in the host's folder becomes a link. */
  function frontmatterCard(doc, fields, path) {
    const card = doc.createElement('div');
    card.className = 'fm';
    for (const [key, value] of fields) {
      const chip = doc.createElement('span');
      const label = doc.createElement('b');
      label.textContent = key;
      chip.append(label, fieldLink(doc, value, path) ?? value);
      if (key === 'status') chip.dataset.status = value;
      card.append(chip);
    }
    return card;
  }

  function fieldLink(doc, value, path) {
    if (!isRelativeLink(value) || !host.resolveLink?.(path, value)) return null;
    const a = doc.createElement('a');
    a.href = '#';
    a.dataset.mdLink = value;
    a.textContent = value;
    return a;
  }

  /** A link to a file in the host's folder → the host's pasteable address for it (its file:// URL or path); null when nothing is there. */
  function diskLink(href) {
    const hit = host.resolveLink?.(current?.path ?? [], href);
    return hit && host.diskLink ? host.diskLink(hit.path, hit.anchor) : null;
  }

  /** A quote's Markdown for the plain-text copy: links stay as written, except a relative link, which becomes its disk link (a relative path breaks once pasted). */
  function quoteText(md) {
    libs.marked.walkTokens(libs.marked.lexer(md), (t) => {
      if (t.type !== 'link' || !isRelativeLink(t.href)) return;
      const href = diskLink(t.href);
      if (href) md = md.replace(t.raw, () => `[${t.text}](${href})`);
    });
    return md;
  }

  /**
   * What a block's Copy button puts on the clipboard. A quote's plain text is its Markdown source, links included; a code
   * block's is its text. text/html keeps each link as a real link (Slack, Confluence, Gmail and GitHub paste that as a
   * hyperlink); a block with no link copies as plain text only.
   */
  function blockClip(doc, block) {
    const md = block.dataset.md;
    if (!block.querySelector('a[href]')) return { text: md ?? block.textContent.replace(/\n$/, '') };
    const clone = block.cloneNode(true);
    clone.querySelectorAll('.color-dot').forEach((d) => d.remove());
    clone.querySelectorAll('.emoji-icon').forEach((i) => i.replaceWith(i.dataset.shortcode)); // an icon pastes as its :name:
    for (const a of clone.querySelectorAll('a[href]')) {
      const link = a.dataset.mdLink;
      const href = (link != null && isRelativeLink(link) && diskLink(link)) || link || a.getAttribute('href');
      const label = a.matches('.video-card') ? '' : a.textContent.trim(); // a video card's text is its title and channel, not the link's
      const plain = doc.createElement('a');
      plain.href = href;
      plain.textContent = label || href;
      a.replaceWith(plain);
    }
    const html = clone.innerHTML;
    if (md != null) return { text: quoteText(md), html };
    for (const a of clone.querySelectorAll('a')) a.replaceWith(a.textContent);
    // innerText needs a rendered element to keep paragraph breaks; keep the clone off screen
    const holder = doc.createElement('div');
    holder.style.cssText = 'position:fixed;left:-99999px;top:0;width:600px';
    holder.append(clone);
    doc.body.append(holder);
    const text = (clone.innerText ?? clone.textContent).replace(/\n$/, '');
    holder.remove();
    return { text, html };
  }

  /* ── Pictures, text and JSON ────────────────────────────────────────── */

  /** A picture scaled to fit. Inside an <img> an SVG cannot run scripts or load anything. Returns its size when known now. */
  async function renderImage(doc, target, file, info) {
    const img = doc.createElement('img');
    img.alt = file.name;
    img.className = 'picture';
    const url = URL.createObjectURL(info.ext === 'svg' ? file.slice(0, file.size, 'image/svg+xml') : file);
    blobUrls.push(url);
    img.src = url;
    target.replaceChildren(img);

    // An SVG reports its declared size (an <img> would say 150 × 150 for one with none); a bitmap reports what it decoded to.
    if (info.ext === 'svg') return svgSize(await file.text());
    img.addEventListener('load', () => img.isConnected && host.onMeta?.([info.label, `${img.naturalWidth} × ${img.naturalHeight}`, formatSize(file.size)].join(' · ')), { once: true });
    return null;
  }

  /** An mp3 or mp4 in the browser's own player; the file is streamed from its object URL, never read into memory. */
  function renderMedia(doc, target, file, info) {
    const el = doc.createElement(MEDIA_TAGS[info.ext]);
    el.className = 'picture';
    el.controls = true;
    el.preload = 'metadata';
    const url = URL.createObjectURL(file);
    blobUrls.push(url);
    el.src = url;
    target.replaceChildren(el);
  }

  async function renderText(doc, target, file, lang, id) {
    const capped = file.size > TEXT_CAP;
    const text = await (capped ? file.slice(0, TEXT_CAP) : file).text();
    if (id !== seq) return;
    const code = renderCode(doc, target, text, lang);
    if (!capped) return;

    const btn = doc.createElement('button');
    btn.className = 'btn';
    btn.textContent = `Showing the first ${TEXT_CAP / 1024} KB of ${Math.ceil(file.size / 1024)} KB. Show all`;
    btn.addEventListener('click', async () => {
      const all = await file.text();
      if (id !== seq) return;
      setCode(code, all, lang);
      btn.remove();
    });
    target.append(btn);
  }

  function renderCode(doc, target, text, lang) {
    const code = doc.createElement('code');
    setCode(code, text, lang);
    const pre = doc.createElement('pre');
    pre.append(code);
    target.replaceChildren(wrapCode(doc, pre));
    return code;
  }

  function setCode(el, text, lang) {
    if (lang && libs.hljs?.getLanguage(lang) && text.length <= 2 * FORMAT_CAP) {
      el.innerHTML = libs.hljs.highlight(text, { language: lang, ignoreIllegals: true }).value; // output is escaped
    } else {
      el.textContent = text;
    }
  }

  /** JSON or JSONL as a tree whose objects and arrays fold. Text that does not parse, or is too big, shows indented. */
  function renderJson(doc, target, text, lines) {
    let count = 0;
    const el = (tag, cls, txt) => {
      const e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (txt !== undefined) e.textContent = txt;
      return e;
    };
    const label = (key) => (key === null ? [] : [el('span', 'jk', typeof key === 'number' ? String(key) : JSON.stringify(key)), el('span', 'jp', ': ')]);
    const scalar = (v) => {
      const kind = v === null ? 'null' : typeof v;
      return el('span', 'j-' + kind, kind === 'string' ? JSON.stringify(v) : String(v));
    };
    const node = (key, value, depth) => {
      if (++count > JSON_NODE_CAP) throw new RangeError('too big');
      const isArr = Array.isArray(value);
      const entries = value !== null && typeof value === 'object'
        ? (isArr ? value.map((v, i) => [i, v]) : Object.entries(value)) : null;
      if (!entries?.length) {
        const row = el('div', 'jl');
        row.append(...label(key), entries ? el('span', 'jp', isArr ? '[]' : '{}') : scalar(value));
        return row;
      }
      const [open, close] = isArr ? ['[', ']'] : ['{', '}'];
      const details = el('details', 'jn');
      details.open = depth < 2;
      const summary = el('summary');
      summary.append(...label(key), el('span', 'jp', open),
        el('span', 'jhint', ` ${entries.length} ${isArr ? 'items' : 'keys'} ${close}`));
      const kids = el('div', 'jc');
      kids.append(...entries.map(([k, v]) => node(k, v, depth + 1)));
      details.append(summary, kids, el('div', 'jclose', close));
      return details;
    };

    const tree = el('div', 'json-tree');
    try {
      if (lines) {
        text.split(/\r?\n/).filter((l) => l.trim()).forEach((l, i) => {
          let parsed;
          try { parsed = JSON.parse(l); } catch { parsed = undefined; }
          const rec = el('div', 'jrec');
          rec.append(el('span', 'jidx', String(i + 1)), parsed === undefined ? el('div', 'jl j-bad', l) : node(null, parsed, 1));
          tree.append(rec);
        });
      } else {
        tree.append(node(null, JSON.parse(text), 0));
      }
    } catch {
      renderCode(doc, target, prettyJson(text, lines), 'json');
      return;
    }

    const bar = el('div', 'json-bar');
    for (const [name, open] of [['Expand all', true], ['Collapse all', false]]) {
      const btn = el('button', 'btn', name);
      btn.type = 'button';
      btn.addEventListener('click', () => tree.querySelectorAll('details').forEach((d) => { d.open = open; }));
      bar.append(btn);
    }
    target.replaceChildren(bar, tree);
  }

  return { show, copy, focusFilter, dispose, setPalette };
}

/** A code block or quote with a Copy button that shows on hover. */
function wrapCode(doc, pre) {
  const wrap = doc.createElement('div');
  wrap.className = 'code-block';
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'btn code-copy';
  btn.textContent = 'Copy';
  btn.title = 'Copy this block';
  pre.replaceWith(wrap); // does nothing for a block that is not in the page yet
  wrap.append(pre, btn);
  return wrap;
}

async function toPng(file) {
  const bmp = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}
