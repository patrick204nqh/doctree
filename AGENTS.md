# Doctree — agent guide

Chrome extension (Manifest V3) to read a local folder in the browser: file tree on
the left, file on the right. Markdown, HTML, JSON, CSV, source files and images. Read-only,
no account, no tracking. Network only for trusted-site links (see `engine/links.js`).

## Layout

| Path | What |
|---|---|
| `background/service_worker.js` | Extension lifecycle, folder access, messaging |
| `content/content_script.js` | In-page glue |
| `engine/` | Shows one file in one element for a host to drive (`engine.js`), plus the pure logic (`core.js`), link cards, emoji icons and their CSS (`engine.css`, `theme.css`); no `chrome.*`, no page globals. Published as `@patrick204nqh/doctree`; spec in `ENGINE.md` |
| `viewer/` | The extension's viewer app, the engine's host: `html-frame.html` runs in a sandboxed frame |
| `libs/` | Vendored third-party minified JS; each carries its `*.LICENSE*` file here — keep them |
| `icons/`, `brand/` | Icons and brand assets |
| `docs/screenshots/` | README screenshots |
| `examples/demo/` | Sample folder for trying the extension |
| `store/` | Chrome Web Store listing draft (`listing.md`) |
| `test/` | Node tests |
| `scripts/` | Dev scripts: `screenshots.mjs` retakes the README screenshots |

## Commands

- `npm test` — `node --test test/*.test.js`, no framework, no build step.
- `npm run screenshots [-- image link-card]` — retakes `docs/screenshots/*.png` from `examples/demo` in the real
  extension (`scripts/screenshots.mjs`; first `npm i --no-save puppeteer-core`, needs Chrome for Testing).
- `npm run package` — produces `doctree.zip` (manifest, background, content,
  viewer, libs, icons, LICENSE, THIRD_PARTY_NOTICES) for the Web Store upload.

## Loading locally

1. `chrome://extensions/` → enable Developer mode → **Load unpacked** → repo root.
2. Click the toolbar icon, **Open Folder**, pick a folder.

## Conventions

- Plain ES modules, no bundler, no runtime dependencies beyond `libs/`. `engine/` imports only its own files and takes `marked`, `DOMPurify`, `hljs` and `mermaid` from its host (`createEngine({ libs })`); the package lists them as optional peers for documentation.
- The extension never writes, uploads or deletes user files; rendered HTML is
  sanitized with DOMPurify.
- User-facing changes append to `CHANGELOG.md` (Keep a Changelog, semver in
  `manifest.json` and `package.json` together).
- `THIRD_PARTY_NOTICES` and each `libs/*.LICENSE*` must stay in sync with the
  vendored files.
- Contributions: see `CONTRIBUTING.md`; security: see `SECURITY.md`.