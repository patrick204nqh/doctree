/**
 * core.js
 * Pure logic with no DOM or Chrome APIs, so `node --test` can run it.
 * Loaded as an ES module by the viewer and by import in tests.
 */

/**
 * DOMPurify options for rendered Markdown. Scripts, handlers and javascript: URLs go by default.
 * This also drops <style> and <form> (a file could restyle or overlay the viewer) and allows
 * file: and chrome-extension: links, which single-file mode writes for relative images and links.
 */
export const PURIFY_CONFIG = {
  ADD_ATTR: ['target'],
  FORBID_TAGS: ['style', 'form'],
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|file|blob|chrome-extension):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
};

/** Every shown extension → [label shown in the toolbar, highlight.js language or null]. */
const FILE_TYPES = {
  md: ['Markdown', 'markdown'],
  json: ['JSON', 'json'], jsonl: ['JSON Lines', 'json'],
  csv: ['CSV', null], tsv: ['TSV', null],
  mmd: ['Mermaid', null], mermaid: ['Mermaid', null],
  html: ['HTML', 'xml'], css: ['CSS', 'css'], xml: ['XML', 'xml'],
  txt: ['Text', null], log: ['Log', null],
  rb: ['Ruby', 'ruby'], py: ['Python', 'python'], js: ['JavaScript', 'javascript'], ts: ['TypeScript', 'typescript'],
  sh: ['Shell', 'bash'], rs: ['Rust', 'rust'], go: ['Go', 'go'], sql: ['SQL', 'sql'],
  yml: ['YAML', 'yaml'], yaml: ['YAML', 'yaml'], toml: ['TOML', 'ini'],
  svg: ['SVG', 'xml'],
  png: ['PNG', null], jpg: ['JPEG', null], jpeg: ['JPEG', null], gif: ['GIF', null], webp: ['WebP', null],
  mp3: ['MP3', null], mp4: ['MP4', null],
};
/** Shown as a picture. SVG is also text, so it keeps the Raw view; the rest are binary. */
export const IMAGE_EXTS = new Set(['svg', 'png', 'jpg', 'jpeg', 'gif', 'webp']);
/** Played with the browser's own controls: extension → element. Binary, so no Raw view and nothing to copy. */
export const MEDIA_TAGS = { mp3: 'audio', mp4: 'video' };
const EXTENSIONS = Object.keys(FILE_TYPES);
const EXT_PATTERN = EXTENSIONS.join('|');
export const SHOWN = new RegExp(`\\.(${EXT_PATTERN})$`, 'i');
/** A link that stays inside the open folder: no scheme ("https:", "mailto:"), not "/abs", not "#top". */
export const isRelativeLink = (href) => !/^([a-z][a-z\d+\-.]*:|\/|#)/i.test(href);
export const EXT_LABEL = EXTENSIONS.map((e) => '.' + e).join(', ');

/** "run.rb" → { ext: "rb", label: "Ruby", lang: "ruby" }. An unknown type reads as plain "Text". */
export function fileInfo(name) {
  const ext = splitName(name)[1].slice(1).toLowerCase();
  const [label, lang] = Object.hasOwn(FILE_TYPES, ext) ? FILE_TYPES[ext] : ['Text', null];
  return { ext, label, lang };
}

/** 900 → "900 B", 4300 → "4.2 KB", 3 MB → "3.0 MB". */
export function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

/**
 * JSON re-indented. For JSONL each record is indented and records are split by a blank line.
 * Text that does not parse stays as it is.
 */
export function prettyJson(text, lines = false) {
  const fmt = (s) => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } };
  return lines ? text.split(/\r?\n/).filter((l) => l.trim()).map(fmt).join('\n\n') : fmt(text);
}

/** CSV or TSV text → rows of cells. Handles "quoted, cells", "" escapes and line breaks inside quotes. */
export function parseDelimited(text, delim) {
  const s = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') {
      quoted = true;
    } else if (c === delim) {
      row.push(cell); cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else {
      cell += c;
    }
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const asNumber = (s) => { const n = s.trim() === '' ? NaN : Number(s); return Number.isFinite(n) ? n : null; };

/** Numbers before text, numbers by value, text in natural order ("a2" < "a10"). */
function compareCells(a, b) {
  const x = asNumber(a), y = asNumber(b);
  if (x !== null && y !== null) return x - y;
  if (x !== null || y !== null) return x !== null ? -1 : 1;
  return collator.compare(a, b);
}

/**
 * The words of a table filter. A "quoted phrase" is one word. `name:text` limits a word to the column called
 * `name` (any case; a prefix that is not a column, as in `https://x`, stays part of the text). A leading `-`
 * excludes. A word with no text yet (`name:` mid-typing) is skipped.
 */
export function parseFilter(query, head = []) {
  const names = head.map((h) => h.toLowerCase());
  return (query.match(/-?(?:[^\s"]+|"[^"]*")+/g) ?? []).flatMap((word) => {
    const not = word.length > 1 && word.startsWith('-');
    const body = (not ? word.slice(1) : word).replaceAll('"', '');
    const at = body.indexOf(':');
    const col = at > 0 ? names.indexOf(body.slice(0, at).toLowerCase()) : -1;
    const text = (col >= 0 ? body.slice(at + 1) : body).toLowerCase();
    return text ? [{ col, text, not }] : [];
  });
}

/**
 * Which of `rows` to show, as indices in display order. `query` is a filter (see parseFilter against `head`):
 * every word must match, in the named column or, for a plain word, in any of `cols` (every cell when null),
 * ignoring case. `keep(i)` tests a row first; `sortCol` (-1 for file order) sorts them, empty cells last.
 */
export function tableView(rows, { query = '', head = [], cols = null, sortCol = -1, desc = false, keep = null } = {}) {
  const words = parseFilter(query, head);
  let idx = rows.map((_, i) => i);
  if (keep) idx = idx.filter(keep);
  // ponytail: rescans and lowercases every row per call; cache lowercased rows if 50k+ row files feel slow
  if (words.length) {
    idx = idx.filter((i) => {
      let all; // the row's searchable text, built once and only if a plain word needs it
      return words.every((w) => {
        const hay = w.col >= 0 ? rows[i][w.col] ?? '' : (all ??= (cols ? cols.map((c) => rows[i][c] ?? '') : rows[i]).join('\t'));
        return hay.toLowerCase().includes(w.text) !== w.not;
      });
    });
  }
  if (sortCol >= 0) {
    const sign = desc ? -1 : 1;
    idx.sort((a, b) => {
      const x = rows[a][sortCol] ?? '', y = rows[b][sortCol] ?? '';
      return x === '' || y === '' ? (x === '') - (y === '') : sign * compareCells(x, y);
    });
  }
  return idx;
}

/** Rows back to CSV or TSV text: a cell with the delimiter, a quote or a line break gets quoted. */
export function toDelimited(rows, delim) {
  const cell = (c) => (c.includes(delim) || /["\r\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c);
  return rows.map((r) => r.map(cell).join(delim)).join('\n') + '\n';
}

/** A short stable id for a row from its cells (cyrb53 hash): flags follow the row's content, not its position. */
export function rowKey(cells) {
  const s = cells.join('\u0001');
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Which of `bins` equal-width bins starting at `min` a number falls in; the largest value lands in the last. */
export const binIndex = (n, min, width, bins) => Math.min(bins - 1, Math.floor((n - min) / width));

/** Round axis values from 0 up to just past `max`: niceTicks(87) → [0, 25, 50, 75, 100]. */
export function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => +(i * step).toFixed(10));
}

/**
 * What a column holds across the rows `idx`: a histogram when every filled cell is a number, otherwise the
 * `top` most common values with their counts (and how many rows the rest hold).
 */
export function columnStats(rows, idx, col, { top = 12, bins = 10 } = {}) {
  const values = idx.map((i) => rows[i][col] ?? '');
  const filled = values.filter((v) => v !== '');
  const base = { total: values.length, empty: values.length - filled.length };
  const nums = filled.map(asNumber);
  if (filled.length && nums.every((n) => n !== null)) {
    const min = nums.reduce((a, b) => Math.min(a, b));
    const max = nums.reduce((a, b) => Math.max(a, b));
    const width = (max - min) / bins || 1;
    const counts = new Array(max === min ? 1 : bins).fill(0);
    for (const n of nums) counts[binIndex(n, min, width, counts.length)]++;
    const edge = (b) => (b === counts.length ? max : min + b * width);
    return { ...base, kind: 'numbers', min, width, bins: counts.map((count, b) => ({ from: edge(b), to: edge(b + 1), count })) };
  }
  const tally = new Map();
  for (const v of filled) tally.set(v, (tally.get(v) || 0) + 1);
  const sorted = [...tally].sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0]));
  const common = sorted.slice(0, top);
  return {
    ...base, kind: 'text', distinct: sorted.length,
    top: common.map(([value, count]) => ({ value, count })),
    other: filled.length - common.reduce((n, [, c]) => n + c, 0),
  };
}

const FM_SKIP = new Set(['schema', 'key']);                // front matter keys not worth a chip
const INDEX_NAMES = ['index.md', 'readme.md', 'task.md'];  // a folder's entry file, first match wins
const IGNORED_DIRS = new Set(['.git', 'node_modules', '__pycache__']);

/** Leading "---" fence with simple "key: value" lines. Nested or list values are skipped. */
export function splitFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!m) return { fields: [], body: text };
  const fields = [];
  for (const line of m[1].split(/\r?\n/)) {
    const pair = line.match(/^([A-Za-z_][\w-]*):[ \t]*(\S.*)$/);
    if (pair && !FM_SKIP.has(pair[1]) && !/^[[{]/.test(pair[2])) fields.push([pair[1], pair[2].trim()]);
  }
  return { fields, body: text.slice(m[0].length) };
}

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

/**
 * Resolve a relative link against the path array of the file that holds it.
 * basePath: ["root", "docs", "page.md"], href: "../img/a%20b.png" → ["root", "img", "a b.png"].
 * Query and hash are dropped, %-escapes decoded, and ".." never climbs above the root.
 */
export function resolvePathArray(basePath, href) {
  const result = basePath.slice(0, -1);
  for (const raw of href.split(/[?#]/)[0].split('/')) {
    const part = safeDecode(raw);
    if (part === '..') {
      if (result.length > 1) result.pop();
    } else if (part && part !== '.') {
      result.push(part);
    }
  }
  return result;
}

/** Single-file mode: make a relative URL absolute against the file's folder. */
export function resolveUrl(href, base) {
  if (!href) return '';
  if (/^[a-z][a-z\d+\-.]*:/i.test(href) || href.startsWith('/') || href.startsWith('#')) return href;
  return base + href;
}

export function escapeAttr(str) {
  return (str ?? '').replace(/[&"<>]/g, (c) =>
    ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[c]));
}

/** The entry file of a folder (index.md, then README.md, then task.md), or null. */
export function findIndex(children) {
  for (const name of INDEX_NAMES) {
    const hit = children.find((c) => c.type === 'file' && c.name.toLowerCase() === name);
    if (hit) return hit;
  }
  return null;
}

/** The order the tree lists a folder in: entry file, then folders, then the other files. */
function orderEntries(dirs, files) {
  const index = findIndex(files);
  return [...(index ? [index] : []), ...dirs, ...files.filter((f) => f !== index)];
}

const inFolder = (f, folderPath) => f.path.length > folderPath.length && folderPath.every((p, i) => f.path[i] === p);

/** The first file under a folder in tree order (its entry file when it has one), or null. */
export function firstFileIn(files, folderPath) {
  return files.find((f) => inFolder(f, folderPath)) ?? null;
}

/**
 * Where a relative link points in the open folder: { path, anchor } or null when nothing is there.
 * A folder link opens its first file (the entry file when it has one); "a.md#sec" keeps "sec".
 */
export function resolveLink(files, basePath, href) {
  const path = resolvePathArray(basePath, href);
  const same = (p) => p.length === path.length && p.every((s, i) => s === path[i]);
  const hit = files.find((f) => same(f.path)) ?? firstFileIn(files, path);
  const hash = href.includes('#') ? href.slice(href.indexOf('#') + 1) : '';
  return hit ? { path: hit.path, anchor: safeDecode(hash) } : null;
}

/** What a folder holds, as the tree lists it. */
export function folderItems(files, folderPath) {
  const n = folderPath.length;
  const dirs = new Map();
  const here = [];
  for (const f of files.filter((f) => inFolder(f, folderPath))) {
    if (f.path.length === n + 1) here.push({ type: 'file', name: f.name, path: f.path });
    else if (!dirs.has(f.path[n])) dirs.set(f.path[n], { type: 'dir', name: f.path[n], path: f.path.slice(0, n + 1) });
  }
  return orderEntries([...dirs.values()], here);
}

/**
 * Read a directory handle into { name, type, path, children }.
 * Folders first (A–Z), then files (A–Z); the entry file leads. Build dirs and .git are always skipped;
 * other dot-names only unless showHidden.
 */
export async function buildTree(dirHandle, pathArr, showHidden = false) {
  const node = { name: dirHandle.name, type: 'dir', path: pathArr, children: [] };
  const dirs = [], files = [];

  for await (const [name, handle] of dirHandle) {
    if ((!showHidden && name.startsWith('.')) || IGNORED_DIRS.has(name)) continue;
    const childPath = [...pathArr, name];
    if (handle.kind === 'directory') {
      dirs.push(await buildTree(handle, childPath, showHidden));
    } else if (handle.kind === 'file' && SHOWN.test(name)) {
      files.push({ name, type: 'file', handle, path: childPath });
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));
  node.children = orderEntries(dirs, files);
  return node;
}

/** Every file of the tree as a flat list, for quick open. */
export function flatten(node, out = []) {
  for (const c of node.children) {
    if (c.type === 'dir') {
      flatten(c, out);
    } else {
      const rel = c.path.slice(1).join('/');
      out.push({ name: c.name, path: c.path, rel, search: rel.toLowerCase() });
    }
  }
  return out;
}

/** Fingerprint of a file on disk: changes when the file is edited. */
export const stampOf = (file) => file.lastModified + ':' + file.size;

/** The shown files' paths as one string, to tell whether a rescan found a file added, renamed or removed. */
export const signature = (files) => files.map((f) => f.rel).join('\n');

/** All words must appear in the path; files whose name matches come first, then shorter paths. */
export function searchFiles(files, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const nameHits = (f) => words.filter((w) => f.name.toLowerCase().includes(w)).length;
  return files
    .filter((f) => words.every((w) => f.search.includes(w)))
    .sort((a, b) => nameHits(b) - nameHits(a) || a.search.length - b.search.length)
    .slice(0, 50);
}

/** One unique GitHub-style id per heading text: "My Title" → "my-title", a repeat → "my-title-1". */
export function headingIds(texts) {
  const seen = new Map();
  return texts.map((t) => {
    const base = t.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-') || 'section';
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n ? base + '-' + n : base;
  });
}

/** Recent file paths (root-relative), newest first, without repeats, capped at max. */
export function pushRecent(rels, rel, max) {
  return [rel, ...rels.filter((r) => r !== rel)].slice(0, max);
}

/** Recent paths as flat-list files: the open file and files that no longer exist are left out. */
export function recentFiles(rels, openRel, files) {
  return rels.filter((r) => r !== openRel).map((r) => files.find((f) => f.rel === r)).filter(Boolean);
}

/** A folder's location typed by the reader: trailing slashes dropped; null unless it is a full path. */
export function parseBase(input) {
  const base = input.trim().replace(/[\\/]+$/, '');
  return /^(\/|[A-Za-z]:[\\/])/.test(base) ? base : null;
}

/** "#a/b%20c.md" ↔ ["root", "a", "b c.md"]: the address bar hash is the path below the root folder. */
export function pathToHash(pathArr) {
  return '#' + pathArr.slice(1).map(encodeURIComponent).join('/');
}

export function hashToPath(hash, rootName) {
  const rel = hash.slice(1);
  return rel ? [rootName, ...rel.split('/').map(decodeURIComponent)] : null;
}

/** "notes.md" → ["notes", ".md"]; a dotfile or a name with no dot keeps its whole name. */
export function splitName(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
}

/* ── Trusted sites: embeds and hover cards for links ──────────────────────── */

/** A site also covers its subdomains: "wikipedia.org" covers "en.wikipedia.org". */
export const DEFAULT_SITES = [
  'youtube.com', 'youtu.be', 'vimeo.com', 'loom.com', 'github.com', 'wikipedia.org',
  'atlassian.net', 'aws.amazon.com', 'datadoghq.com', 'datadoghq.eu', 'slack.com',
  'cloudflare.com', 'endoflife.date', 'thehackernews.com', 'google.com',
];

/** "https://www.GitHub.com/a, youtube.com" → ["github.com", "youtube.com"]: hosts only, one per entry. */
export const parseSites = (text) => [...new Set(
  text.toLowerCase().split(/[\s,]+/).map((s) => s.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')).filter(Boolean),
)];

const SEG = /^[\w.-]+$/;

/**
 * How a link to a trusted site previews, or null when the site is not trusted:
 * { site, card: { url, kind } } a public JSON API to read a hover card from (video: true for a video link, which can also
 * stand alone on its line as a thumbnail card), { site, info } a card read from the link itself (Jira, Confluence, AWS, Datadog
 * and Slack need a login, so no request is made), or { site } a trusted site with nothing to preview.
 */
export function previewFor(href, sites) {
  let u;
  try { u = new URL(href); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^www\./, '');
  const site = sites.find((s) => host === s || host.endsWith('.' + s));
  if (!site) return null;
  const seg = u.pathname.split('/').filter(Boolean);
  const id = (re, v) => (v && re.test(v) ? v : null);
  const video = (api) => ({ site, video: true, card: { url: api, kind: 'video' } });
  const oembed = (base, page) => `${base}${encodeURIComponent(page)}`;

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'm.youtube.com') {
    const v = host === 'youtu.be' ? seg[0] : seg[0] === 'watch' ? u.searchParams.get('v') : ['shorts', 'embed', 'live'].includes(seg[0]) ? seg[1] : null;
    const yt = id(/^[\w-]{11}$/, v);
    return yt ? video(oembed('https://www.youtube.com/oembed?format=json&url=', `https://www.youtube.com/watch?v=${yt}`)) : { site };
  }
  if (host === 'vimeo.com') {
    const vimeo = id(/^\d+$/, seg[0]);
    return vimeo ? video(oembed('https://vimeo.com/api/oembed.json?url=', `https://vimeo.com/${vimeo}`)) : { site };
  }
  if (host === 'loom.com') {
    const loom = seg[0] === 'share' && id(/^\w+$/, seg[1]);
    return loom ? video(oembed('https://www.loom.com/v1/oembed?url=', `https://www.loom.com/share/${loom}`)) : { site };
  }
  if (host === 'github.com' && seg.length >= 2 && SEG.test(seg[0]) && SEG.test(seg[1])) {
    const repo = `https://api.github.com/repos/${seg[0]}/${seg[1]}`;
    if (seg.length === 2) return { site, card: { url: repo, kind: 'github' } };
    if ((seg[2] === 'issues' || seg[2] === 'pull') && /^\d+$/.test(seg[3] ?? '')) return { site, card: { url: `${repo}/issues/${seg[3]}`, kind: 'github' } };
  }
  if (/^[a-z-]+\.wikipedia\.org$/.test(host) && seg[0] === 'wiki' && seg[1]) {
    return { site, card: { url: `https://${host}/api/rest_v1/page/summary/${seg[1]}`, kind: 'wikipedia' } };
  }
  const info = linkInfo(host, u, seg);
  return info ? { site, info } : { site };
}

const dec = (s) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };
const ISSUE_KEY = /^[A-Z][A-Z0-9]+-\d+$/;
const PROJECT_KEY = /^[A-Z][A-Z0-9]+$/;

/** A hover card for a link into a login-only tool, built from the URL alone: { title, text, meta } or null. */
function linkInfo(host, u, seg) {
  const q = (k) => u.searchParams.get(k);
  const card = (title, text, meta) => ({ title, text: text ?? '', meta });

  if (host.endsWith('.atlassian.net')) {
    if (seg[0] === 'wiki') {
      if (seg[1] !== 'spaces' || !seg[2]) return null;
      const meta = `Confluence · space ${dec(seg[2])}`;
      if (seg[3] === 'pages') return card(seg[5] ? dec(seg[5]) : 'Confluence page', '', meta);
      return card(`Space ${dec(seg[2])}`, '', `Confluence · ${host}`);
    }
    const key = seg[0] === 'browse' ? seg[1] : q('selectedIssue');
    if (key && ISSUE_KEY.test(key)) return card(key, '', `Jira · ${host}`);
    const project = seg[seg.indexOf('projects') + 1];
    if (seg.includes('projects') && PROJECT_KEY.test(project ?? '')) return card(`Project ${project}`, '', `Jira · ${host}`);
    return null;
  }

  if (host.endsWith('console.aws.amazon.com')) {
    const region = host.split('.')[0] !== 'console' ? host.split('.')[0] : q('region');
    const service = seg[0] ?? 'console';
    return card(`AWS ${service}`, dec(u.hash.slice(1)), ['AWS console', region].filter(Boolean).join(' · '));
  }

  if (host.endsWith('.datadoghq.com') || host.endsWith('.datadoghq.eu') || host === 'datadoghq.com' || host === 'datadoghq.eu') {
    if (!seg[0]) return null;
    const title = `${seg[0][0].toUpperCase()}${seg[0].slice(1)}${seg[1] ? ` ${dec(seg[1])}` : ''}`;
    return card(title, q('query') ?? '', `Datadog · ${host}`);
  }

  if (host.endsWith('slack.com')) {
    const space = host.split('.')[0];
    if (seg[0] === 'archives' && seg[1]) {
      const ts = /^p(\d{10})\d{6}$/.exec(seg[2] ?? '')?.[1] ?? /^(\d{10})\./.exec(q('thread_ts') ?? '')?.[1];
      const when = ts ? `${new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '';
      const title = q('thread_ts') ? 'Slack thread' : seg[2] ? 'Slack message' : 'Slack channel';
      return card(title, `Channel ${seg[1]}${when ? ` · ${when}` : ''}`, `Slack · ${space}`);
    }
    if (seg[0] === 'client' && seg[2]) return card('Slack channel', `Channel ${seg[2]}`, `Slack · workspace ${seg[1]}`);
  }
  return null;
}

/** The JSON a card API returned → { title, text, meta } as plain strings (shown with textContent, never as HTML); a video adds its https thumbnail URL as image. */
export function cardText(kind, d) {
  if (kind === 'video') return { title: d.title ?? '', text: '', meta: [d.author_name, d.provider_name].filter(Boolean).join(' · '), image: /^https:\/\//.test(d.thumbnail_url) ? d.thumbnail_url : '' };
  if (kind === 'wikipedia') return { title: d.title ?? '', text: d.extract ?? '', meta: d.description ?? '' };
  if (d.number) { // a GitHub issue or pull request
    return { title: `#${d.number} ${d.title}`, text: '', meta: [d.pull_request ? 'Pull request' : 'Issue', d.state, d.user?.login].filter(Boolean).join(' · ') };
  }
  return { title: d.full_name ?? '', text: d.description ?? '', meta: [`★ ${d.stargazers_count ?? 0}`, d.language].filter(Boolean).join(' · ') };
}

/** "64 × 64" from an SVG's width and height, else its viewBox; null when it declares neither (or units other than px). */
export function svgSize(text) {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0];
  if (!tag) return null;
  const attr = (name) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1];
  const px = (v) => (/^\s*\d+(\.\d+)?(px)?\s*$/.test(v ?? '') ? parseFloat(v) : null);
  const [w, h] = [px(attr('width')), px(attr('height'))];
  if (w && h) return `${w} × ${h}`;
  const vb = attr('viewBox')?.trim().split(/[\s,]+/).map(Number);
  return vb?.length === 4 && vb[2] > 0 && vb[3] > 0 ? `${vb[2]} × ${vb[3]}` : null;
}

/** Inline code that is exactly a hex color: "#E600E6", "#fff", "#11223380". */
export const isHexColor = (s) => /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s);
