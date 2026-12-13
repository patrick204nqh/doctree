# Doctree engine (draft spec)

Status: in progress on branch `engine`. `engine/engine.js` shows source and plain text, JSON and JSONL, images, audio and video, Markdown, CSV and TSV tables with charts, Mermaid files and HTML (`show`, `copy`, `focusFilter`, `dispose`), with `test/engine.test.js` under `jsdom`; `core.js`, `emoji.js`, `links.js`, `table.js`, `chart.js`, `chart-png.js`, `menu.js`, `frame-shim.js` and the icons live in `engine/` too. `examples/engine/index.html` is a host in about 150 lines (in-memory files, theme, Raw, Copy, `/`); serve the repository root and open it. The content CSS moved too: `engine/engine.css` (everything under the class `doctree`, which `engine.show` puts on its target) and `engine/theme.css` (the light and dark custom properties it reads); the extension's `viewer/host.js` wires the engine in, and `reader.js` hands it every file. Written from a full read of `viewer/reader.js`, `state.js` and the grep of `table.js`, `links.js`, `outline.js`, `emoji.js`. Lines refer to the 1.6.0 source.

The engine shows one file in one element. A host (the Chrome extension, Lookout's `WKWebView`) picks the file, the folder, the toolbar and the navigation. The engine holds no `chrome.*`, no `state.js` singleton and no fixed element id.

## Surface

```js
import { createEngine } from './engine/engine.js';

const engine = createEngine({ libs: { marked, DOMPurify, hljs, mermaid }, host });

// Show `file` (a File or Blob with a name) in `target`. `path` is the file's path array in the host's folder.
const view = await engine.show(target, file, { path, raw: false });
// view = { label: 'Markdown', meta: 'Markdown · 4.2 KB', canPreview: true, raw: false, fill: false, copy: 'text' | 'image' | 'table' | 'none' }

await engine.copy(); // what the toolbar Copy does for the open file
engine.dispose();    // revokes blob URLs, detaches listeners
```

`show` replaces everything in `target` and resolves when the file is rendered (Mermaid included). The file is always a `Blob`; the engine never lists a folder, so the host owns the File System Access API (or a fetch to a scheme handler).

### Palette

`theme.css` holds the light and dark colours as custom properties. A host changes some of them with a palette, passed to `createEngine` or swapped with `engine.setPalette(next)`:

```js
import { accentPalette } from '@patrick204nqh/doctree/palette';

const engine = createEngine({ libs, host, palette: accentPalette('#0a64d6') });
// or by hand: { light: { link: '#0a64d6' }, dark: { link: '#6cb0f2', 'code-bg': '#10161d' } }
engine.setPalette(accentPalette('#d6540a')); // CSS follows at once; a Mermaid diagram on the next show
```

A name is a custom property without its `--` (`bg`, `fg`, `muted`, `border`, `code-bg`, `link`, `hl-*`, `flag-*`, `series-*`, `hover-bg`, `active-bg`, `active-fg`). The values for the theme `host.isDark()` names go on the document element, so the host's own chrome can read them too. With a palette, Mermaid draws with its `base` theme and the page's colours (diagram colours must be plain hex, rgb or hsl); without one it keeps its default and dark themes. `accentPalette(hex)` makes a palette from one `#rrggbb`: links, the selected row, the hover row and the first chart series follow it, and the accent is moved toward black or white only as far as links need 4.5:1 on `theme.css`'s backgrounds.

## Host

| Member | Replaces | Used for |
|---|---|---|
| `host.resolveUrl(href) -> string or null` (optional) | `resolveUrl(href, baseDir)` in single-file mode | a host that gives file URLs for relative links and images: the engine writes them in as they are and does not call `resolveLink` for them |
| `host.resolveLink(path, href) -> { path, anchor } or null` | `resolveLink(state.allFiles, state.currentPath, href)` | links in Markdown, front-matter values |
| `host.readRelative(path, ref) -> Promise<Blob or null>` | `fileAt` / `navigateToHandle` | relative images, and the stylesheets, scripts and images of an HTML file |
| `host.navigate(path, anchor)` | `followLink` -> `openPath` | a click on an internal link |
| `host.isDark() -> boolean` | `isDark()` from `settings.js` | Mermaid theme |
| `host.diskLink(path, anchor) -> string` | `diskLink` (uses `state.currentFolder.base`) | a block's Copy puts a pasteable path |
| `host.onView(view)` (optional) | the toolbar code at the top of `renderFile` | the file's label, size, preview and copy kind, before a slow render |
| `host.onMeta(text)` | `fileMetaEl.textContent` | the late "800 x 600" of an image |
| `host.store` (optional `{ get, set, remove }`) and `host.scope()` | `pref` and `state.currentFolder.id` in `table.js` | a table's saved flags and hidden columns (keys `flags:<scope>:<path>`, `cols:<scope>:<path>`), and the host's `rows` and `table-wrap` settings. Filter, sort, page and selection are kept in the engine for the session |
| `host.copy(text, html) -> Promise` (optional) | `navigator.clipboard` | hosts where the clipboard API is not available |
| `options.linkCards` (default `false`) | `decorateLinks` (`links.js`) | trusted-site hover cards: the engine's only network use |
| `options.htmlFrameUrl` | the literal `'html-frame.html'` | a page that writes the HTML it is sent into itself (the extension's sandbox page). Left out, the file goes into the frame as its `srcdoc` with the two scripts of `frame-shim.js` added |
| `options.allowedUriRegexp` | `PURIFY_CONFIG.ALLOWED_URI_REGEXP` (allows `chrome-extension:`) | each host's own URL scheme |

## What moves, what stays

Moves into `engine/`:

- `renderFile` dispatch, the caps (`TEXT_CAP`, `FORMAT_CAP`, `TABLE_CAP`), `PREVIEW` and `UNCAPPED` (reader.js 21-23, 139-140, 168-210).
- `renderMarkdown` (without the `single` and `folder` link rules, which become `host.resolveLink` and `host.navigate`), `runMermaid`, `frontmatterCard`, `fieldLink`, `resolveImages`.
- `renderImage`, `renderMedia`, `renderText`, `renderCode`, `setCode`, `renderJson`, `renderDiagram`, `renderHtml`, `inlineResources`, `wrapCode`, `blockClip` and the code-copy click handler.
- `table.js` (`renderTable`), `chart.js`, `emoji.js`, `core.js` as they are, apart from the `state` and `pref` imports in `table.js` and `links.js`.
- The content part of `viewer.css` (about 670 of 1496 lines: typography, lists, quote, code, tables, images, Mermaid, front matter, highlight, CSV table, HTML frame, code copy, JSON tree, link cards, media) becomes `engine/engine.css`.

Stays in the extension (host code):

- Navigation: `popstate`, hash, `leftAt` scroll memory (31-80). Link clicks and the message from the HTML frame moved into the engine: it owns the frame, so it calls `host.resolveLink` and `host.navigate` for both.
- The reload poll on `lastModified:size` (92-112) and `loadFileHandle`'s toolbar, crumbs and title work.
- Preview | Raw buttons and `r` (`setRaw`), the Copy button wiring, `buildToc` (the host calls it after `show`), tree, palette, crumbs, settings, theme.
- Single-file mode with `chrome.storage` (212-242): a host that supplies `resolveLink` for a base URL.

## Seams that need a decision while moving

1. **Libraries.** Decided: the engine takes `marked`, `DOMPurify`, `hljs` and `mermaid` as arguments (`createEngine({ libs })`), not globals, so a host chooses how it loads them. Only `hljs` is used so far.
2. **Module state.** `blobUrls`, `rawPath`, `tableCopy` and `removed` become fields of one engine instance.
3. **Page-level handlers.** The engine attaches its click handler to `target`, not to `bodyEl`, and removes it in `dispose`.
4. **Clipboard in a `WKWebView`.** `navigator.clipboard` and `ClipboardItem` may be unavailable on a custom URL scheme. Unverified; `host.copy` is the escape hatch.
5. **Tests.** Decided: `jsdom` as a `devDependency`, CI runs `npm ci` first. `core.js` stays tested in Node. Render tests (JSON tree, image, code; Markdown table next) run under `jsdom`, which has no `URL.createObjectURL`: the tests stub it. Mermaid needs layout, so it is covered by `npm run screenshots` in a real browser (`puppeteer-core` is installed with `--no-save`, and `npm i -D` removes it: reinstall it for screenshots).
6. **Version.** The engine and its host interface share one version. Breaking the host interface is a major; `manifest.json`, `package.json` and `CHANGELOG.md` move together, as today.
7. **Packaging.** Done: `core.js` is `engine/core.js`, and `exports` and `files` point there. `engine/` imports nothing from `viewer/`; `viewer/` imports `../engine/`. `PURIFY_CONFIG` left `core.js`: the engine's `SAFE_URI` is the default policy, and the extension passes its own `allowedUriRegexp`.
8. **Cost of highlighting.** `hljs` on a 1 MB file did not finish in 120 seconds in a test run, which is why the engine highlights only up to 2 MB and the cap test uses a no-op highlighter. A host with large files may want a lower cap or a worker.

## Acceptance

- The extension passes `npm test` and its README screenshots match after retaking.
- A throwaway host (an HTML page with an in-memory `host`) shows a Markdown file with a table and a Mermaid block, a JSON file, a PNG and a source file.
- `rg "chrome\.|state\.js|getElementById" engine/` finds nothing.

## Stage 2: shipping the engine as `@patrick204nqh/doctree`

Stage 1 (`./core`, commit 09284e07fd) is done. This section adds what the first draft left open, from a second read of `reader.js` 161-251, 549-651, `table.js`, `links.js` and `state.js`.

### Gaps in the draft above

| Gap | Where | Fix |
|---|---|---|
| Single-file mode rewrites links and images to real URLs (`resolveUrl(href, baseDir)`), not to `data-md-link`. `host.resolveLink` returns `{ path, anchor }`, so it cannot express this. | `renderMarkdown` `mode === 'single'` | Add optional `host.resolveUrl(href) -> string or null`. If it returns a string, the engine writes it into `href` or `src`; else a relative link becomes `data-md-link` and a click calls `host.navigate`. `mode` goes away. |
| `host.store` lists `get` / `set`, but `table.js` also calls `pref.remove` (flags, hidden columns). | `table.js` 58-61 | `host.store` is `{ get, set, remove }`. |
| `table.js` scopes saved flags and columns by `state.currentFolder.id`. | `table.js` 55 | Done as `host.scope()`: the engine builds `flags:<scope>:<path>`, the same key as before, so flags already saved still load. |
| The engine reads two host settings: `rows` and `table-wrap` (`table.js` 25, 442). `links.js` reads `sites`. | `table.js`, `links.js` | Read through `host.store.get`; the Settings panel stays in the host and writes the same keys. `linkCards` takes the `sites` list as an option, so `links.js` no longer reads `pref`. |
| `table.js` sets `copyContentBtn.title` and `bodyEl.replaceChildren`. | `table.js` 443-444 | `show` returns `view.copyTitle`; the engine renders into `target`. |
| `toPng` (Copy image) needs `createImageBitmap` and `OffscreenCanvas`. | `reader.js` 161 | Stays browser-only, inside `engine.copy()`. Not covered by jsdom tests. |

### Package surface

```json
"exports": {
  "./core": "./engine/core.js",
  "./engine": "./engine/engine.js",
  "./engine.css": "./engine/engine.css"
}
```

- `./core` keeps its name; only the file moves, so stage 1 consumers do not break.
- `engine/` has no `import` of `marked`, `dompurify`, `highlight.js` or `mermaid`: the host passes them in `libs`. That removes the conflict with "no runtime dependencies beyond `libs/`" in `AGENTS.md`. The package declares them as optional `peerDependencies` for documentation only (`mermaid` is needed only for Mermaid files and `.md` Mermaid blocks; without it those blocks stay as code).
- Minimum versions are the vendored ones: marked 17 (token renderer API: `renderer.link({ href, title, text })`, `walkTokens`), DOMPurify 3, highlight.js 11.
- `files` adds `engine/`. The extension zip (`npm run package`) and `manifest.json` `web_accessible_resources` add `engine/` too, because `viewer/viewer.html` imports it.

### Sanitizer default

`PURIFY_CONFIG.ALLOWED_URI_REGEXP` allows `file:`, `blob:` and `chrome-extension:`. Reading the code, only single-file mode needs `file:`: it writes resolved `file://` URLs into the HTML before DOMPurify sees it. Folder mode sets `img.src` to a blob URL after sanitizing (`resolveImages`), so it does not need `blob:` in the regexp.

- Engine default: `https?:` and `mailto:`, plus relative references; no `file:`, `blob:` or `chrome-extension:`. `FORBID_TAGS: ['style', 'form']` stays.
- `options.allowedUriRegexp` replaces the default. The extension passes the current regexp, so its behavior does not change.
- Mermaid stays `securityLevel: 'strict'`; the engine does not expose that setting.

### HTML files

`renderHtml` loads `html-frame.html` from the extension's sandbox and posts the document to it. A web host has no manifest sandbox page.

- `options.htmlFrameUrl` keeps today's behavior (extension): the engine loads that page and posts the file to it.
- Default is `<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcdoc>`. Without `allow-same-origin` the frame has an opaque origin, so `localStorage` throws; the engine prepends the storage shim and the link interceptor from `html-frame.html`. Both are in `engine/frame-shim.js`; `html-frame.html` holds the same two functions (a sandbox page cannot be sure to load a module), and a test keeps the copies equal.
- Risk: `srcdoc` inherits the embedding page's CSP. A host with a strict `script-src` blocks the page's inline scripts. Document it; the `url` mode is the escape hatch.

### Order of work (extension stays working at each step)

1. Add `engine/` with `core.js` moved, `createEngine`, and `viewer/host.js`, the adapter that binds `state.js`, `pref` and the File System Access handles to `host`. Move `renderFile` and the render functions. `reader.js` keeps navigation, reload polling, toolbar, Raw/Preview and calls `engine.show`. Extension check: `npm test` and `npm run screenshots` match.
2. Split `viewer.css`: content rules to `engine/engine.css`. Viewer chrome stays.
3. Add `jsdom` as a `devDependency` and `test/engine.test.js`: Markdown table and front matter; script, `javascript:` and `file:` stripped by default and `file:` kept with `allowedUriRegexp`; relative link calls `host.navigate`; `resolveUrl` rewrites links and images; JSON tree; CSV table page and filter; Mermaid fence becomes `.mermaid` without `mermaid` in `libs`; `dispose` removes listeners and revokes blob URLs.
4. Throwaway host page from "Acceptance" above, as `examples/engine/index.html`.
5. `exports` (`./core` now points at `engine/core.js`; `files` adds `engine/`), zip, `web_accessible_resources`, `AGENTS.md` layout table, README, CHANGELOG. Release as 1.7.0: the package gains exports and the extension's behavior is unchanged.

### Decisions I made, change on request

- `createEngine` returns an instance, not a bare `show` function, because `blobUrls`, `rawPath`, `tableCopy` and `removed` need an owner (seam 2).
- `mermaid` is optional; the engine renders a Mermaid fence as a plain code block when it is missing.
- `linkCards` stays off by default and takes `{ sites }`; the engine makes no network call unless a host turns it on.
- `htmlFrame` defaults to `srcdoc`, so the package works outside the extension without setup.

### Decided

- The entry stays `createEngine`.
- `outline.js` stays in the host. It is 54 lines and reads the page, so the host calls `buildToc()` after `show`.
