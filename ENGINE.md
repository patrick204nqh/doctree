## Stage 2: shipping the engine as `@patrick204nqh/doctree`

Stage 1 (`./core`, commit 09284e07fd) is done. This section adds what the first draft left open, from a second read of `reader.js` 161-251, 549-651, `table.js`, `links.js` and `state.js`.

### Gaps in the draft above

| Gap | Where | Fix |
|---|---|---|
| Single-file mode rewrites links and images to real URLs (`resolveUrl(href, baseDir)`), not to `data-md-link`. `host.resolveLink` returns `{ path, anchor }`, so it cannot express this. | `renderMarkdown` `mode === 'single'` | Add optional `host.resolveUrl(href) -> string or null`. If it returns a string, the engine writes it into `href` or `src`; else a relative link becomes `data-md-link` and a click calls `host.navigate`. `mode` goes away. |
| `host.store` lists `get` / `set`, but `table.js` also calls `pref.remove` (flags, hidden columns). | `table.js` 58-61 | `host.store` is `{ get, set, remove }`. |
| `table.js` scopes saved flags and columns by `state.currentFolder.id`. | `table.js` 55 | The engine builds keys from the file path only (`flags:<path>`, `cols:<path>`). The host's `store` adds the folder scope. |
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

- `options.htmlFrame = { url }` keeps today's behavior (extension).
- Default is `<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcdoc>`. Without `allow-same-origin` the frame has an opaque origin, so `localStorage` throws; the engine prepends the storage shim and the link interceptor from `html-frame.html`. Both move to `engine/frame-shim.js`, and `html-frame.html` becomes a copy of that script so there is one source.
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
