<p align="center">
  <img src="brand/doctree-mark.svg" alt="Doctree logo" width="96" height="96">
</p>

<h1 align="center">Doctree</h1>

<p align="center">
  Read a local folder in your browser: a file tree on the left, the file on the right.<br>
  Markdown, HTML, JSON, CSV and source code. Read-only. No account, no tracking.
</p>

<p align="center">
  <a href="https://github.com/patrick204nqh/doctree/actions/workflows/test.yml"><img src="https://github.com/patrick204nqh/doctree/actions/workflows/test.yml/badge.svg" alt="test"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/manifest-v3-4285F4.svg" alt="Manifest V3">
  <img src="https://img.shields.io/badge/chrome-102%2B-brightgreen.svg" alt="Chrome 102+">
  <a href="https://chromewebstore.google.com/detail/doctree/ppdnpfcndaedmhojnjgfhjpbealkacap"><img src="https://img.shields.io/badge/Chrome_Web_Store-available-4caf50.svg" alt="Available on Chrome Web Store"></a>
</p>

<p align="center">
  <img src="docs/screenshots/markdown.png" alt="Doctree showing a Markdown file with its folder tree" width="900">
</p>

## Features

- **Folder tree** with every name and extension shown, a filter box, and a breadcrumb with folder lists.
- **Quick open** (`Cmd K` or `Ctrl K`): jump to any file by path, even with the tree hidden.
- **Markdown** with GitHub-style tables and task lists, Mermaid diagrams, relative images, links between files and front matter chips.
- **HTML files** in a sandboxed frame, **JSON** as a foldable tree, **CSV** as a table, **Mermaid** `.mmd` / `.mermaid` as a diagram, **source** with syntax highlighting.
- **Preview | Raw** switch, a Copy menu (text, absolute path, relative path) and an outline panel.
- **Live refresh:** the open file reloads within 2 seconds of a change.
- Light and dark theme, keyboard first.
- **Images:** SVG, PNG, JPEG, GIF and WebP files open as pictures.
- **Audio and video:** MP3 and MP4 files play in place.
- **Trusted sites:** hover a GitHub, Wikipedia or video link for a card; a video link on its own line shows a thumbnail. Jira, Confluence, AWS console, Datadog and Slack links get a card read from the URL itself (no request). The site list is editable in Settings.
- **Read-only:** Doctree never edits, uploads or deletes anything.

## Screenshots

| Mermaid diagrams and task lists | JSON tree |
|---|---|
| ![Mermaid diagram in a Markdown file](docs/screenshots/mermaid.png) | ![JSON file as a foldable tree](docs/screenshots/json.png) |
| **Dark theme and outline** | **Quick open** |
| ![Dark theme with the outline panel](docs/screenshots/dark-outline.png) | ![Quick open palette](docs/screenshots/quick-open.png) |
| **Images (SVG, PNG and more)** | **Link cards for trusted sites** |
| ![An SVG file shown as a picture](docs/screenshots/image.png) | ![Hover card on a GitHub link and a video thumbnail card](docs/screenshots/link-card.png) |

## Install

<a href="https://chromewebstore.google.com/detail/doctree/ppdnpfcndaedmhojnjgfhjpbealkacap"><img src="https://img.shields.io/badge/Get_it_from_the_Chrome_Web_Store-4caf50.svg" alt="Get it from the Chrome Web Store"></a>

Or load it unpacked:

1. Clone this repository.
2. Open `chrome://extensions/` and turn on **Developer mode**.
3. Click **Load unpacked** and select this directory.

Works in Chrome 102+, and in other Chromium browsers that support the File System Access API (not tested).

## Quick start

1. Click the toolbar icon. The viewer replaces the current tab; Back returns to the page you were on.
2. Click **Open Folder** and pick a folder. Chrome asks to allow read access.
3. The folder's entry file opens first: `index.md`, else `README.md`, else `task.md`.

No folder to hand? Open [`examples/demo`](examples/demo) from this repository.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Cmd K` / `Ctrl K` | Quick open: search every file by path. With an empty search it lists the files you opened last |
| `\` | Show or hide the file tree |
| `o` | Show or hide the outline (h1 to h3 of the open file) |
| `w` | Switch reading width: **Full** or **Contained** (860px column) |
| `/` | Focus the filter box above a CSV or TSV table |
| `r` | Switch Preview and Raw |
| `Esc` | Close open lists and menus |

## What it reads

| Type | **Preview** (default) |
|------|----------|
| `.md` | Rendered Markdown (GFM, Mermaid diagrams, relative images, links between files). A leading `key: value` front matter block shows as a row of chips; a value that is a path to a file or folder in the open folder (`next: ../b/draft.md`) is a link |
| `.html` | Rendered in a sandboxed frame: scripts run, but with no access to the extension or the folder. Relative stylesheets, scripts and images load from the folder, and links to other files open in Doctree |
| `.json`, `.jsonl` | A tree: objects and arrays fold, the first two levels start open, and **Expand all** and **Collapse all** open or close the rest. Text that does not parse, or a file over 1 MB or about 20,000 values, shows as indented, highlighted text |
| `.csv`, `.tsv` | A table with a sticky header row and a bar above it: a filter box, a **Columns** menu to show or hide columns (saved per file), a **Flags** menu, and **Chart**. The filter needs every word to match: a plain word looks in the visible columns, `item_url:themeforest.net` looks in that column only (any case), `"two words"` keeps a phrase together and `-word` or `-column:text` leaves matches out. Headers sort: click one for ascending, again for descending, again for file order (numbers by value, text in natural order). Rows come in pages of 100, 500 (default), 1,000 or all (Settings → Tables → Rows per page). Tick rows (shift-click for a range, the header box for every matching row) to copy them or flag them red, orange, green, blue or purple; the **Flags** menu shows only flagged, unflagged or one colour. Flags are saved in the browser per folder and file, never in the folder, and follow a row's content: editing a row drops its flag, and identical rows share one. **Chart** charts one column of the matching rows as **Bar** or **Line**, or for a text column as a **Donut**: the most common values (top 10, 25 or 50; the donut shows the top 8 and groups the rest as Other) or, for numbers, a 10-bin histogram, with counts and shares. Hover a point to read it (arrow keys move between points) and click one to show only those rows. **Copy image** and **Save PNG** make a picture of the chart, with its title, file name and filter, in the current theme. Cells are cut to one line (Settings → Tables → Wrap long cells shows them whole), `http(s)` cells are links, and Copy takes the matching rows and visible columns from every page. Files over 5 MB show as text |
| `.mmd`, `.mermaid` | A Mermaid diagram (strict mode, same as in Markdown). Files over 1 MB show as text |
| `.rb`, `.py`, `.js`, `.ts`, `.sh`, `.rs`, `.go`, `.sql`, `.css`, `.xml`, `.yml`, `.yaml`, `.toml` | Source with syntax highlighting (no switch: this is the text) |
| `.txt`, `.log` | Plain text, exactly as in the file (no switch) |

**Raw** shows the exact text on disk, markup included, so you can select and copy it. The choice lasts for that file until you open another. Text files over 256 KB show the first 256 KB with a **Show all** button. The toolbar shows the file type and size (`Ruby · 4.2 KB`).

Dotfiles and dot folders are hidden until you turn on **Hidden files** in Settings. `.git`, `node_modules` and folders with no supported file are always hidden.

## Using Doctree

**Tree and links.** Click a folder's name to open its entry file and expand it, or its chevron to expand only. The buttons beside the folder name collapse every folder, jump back to the open file and rescan the folder. Every file you open is a history step: the ‹ › buttons beside Open Folder (also Alt + ←/→, or ⌘[ / ⌘]) go Back and Forward, and Back returns to where you were scrolled in that file. A link to a folder (`flows/`) opens that folder's entry file, and `other.md#section` scrolls to the heading. The address bar `#path` is a deep link to the open file.

**Breadcrumb.** The toolbar shows the open file's path. Hover a folder (or focus it and press the down arrow) to list what it holds: the entry file, then subfolders, then files. Hover a subfolder (or press the right arrow) to open its list beside it; the left arrow goes back. Pick a file to open it, or a subfolder to open its first file.

**Settings.** The sliders button opens one panel for every saved preference: theme, reading width, breadcrumb, outline and file tree. Doctree remembers every choice. The theme follows the system until you pick one.

**Recent folders.** The arrow beside **Open Folder** lists the last 8 folders you opened. Pick one to switch to it, or use the cross to forget it. Doctree reopens the most recent one after a Chrome restart, or shows a **Reopen** button if Chrome asks for read access again.

**Copy.** The button copies the file's exact text, whichever view is showing. Its arrow offers the same text, the absolute path, or the relative path. Chrome does not tell an extension where a folder lives on disk, so the first time you copy an absolute path Doctree asks for the folder's location once and remembers it. A code block shows its own **Copy** button on hover.

**Refresh.** Chrome gives an extension no file-change events, so Doctree polls. The open file reloads within 2 seconds of a change. If it is deleted or renamed, the last copy stays on screen with "Removed from disk" beside the name, and it reloads if the file comes back. The tree rescans when you return to the tab, every 15 seconds while the tab is visible, and from the rescan button. A rescan redraws the tree only when a file was added, renamed or removed, and keeps your open folders, scroll position and filter. On a very large folder the interval stretches.

**Single file.** Opening a `.md` file directly in Chrome also renders it. This needs **Allow access to file URLs** on the extension card (Details). The folder tree does not need it.

## Permissions and privacy

`storage` (single-file mode) and `file://*`. No host access to websites. Doctree calls a site only for links to the trusted sites you list in Settings (YouTube, GitHub, Wikipedia and a few more by default): hovering such a link reads that page's public API, and a video link on its own line shows its thumbnail. Remove a site from the list to stop this. Content you open can also call out: Markdown that links to a remote image loads it, and an HTML file can load scripts, styles and images from the web inside its sandboxed frame.

Rendered Markdown is sanitized with DOMPurify and Mermaid runs in strict mode. See [SECURITY.md](./SECURITY.md) and [PRIVACY.md](./PRIVACY.md) (no data collected).

## Develop

`engine/` is the part that shows a file in an element and can be reused: `core.js` holds the pure logic (tree building, search, link resolution, file types, JSON and CSV parsing, front matter, heading ids, recent files, hash paths) with no DOM, so Node can test it (`npm test`), and `engine.js` renders a file into an element for a host to drive (see [ENGINE.md](./ENGINE.md)). `table.js` (CSV and TSV tables: filter, columns, sort, pages, row flags, charts), `chart.js` and `chart-png.js` (the chart as SVG and as a PNG for Copy image and Save PNG) live there too, with `engine.css` and `theme.css`, the look of what the engine draws. [examples/engine/index.html](./examples/engine/index.html) is a small host that shows how to use it: serve the repository root (`python3 -m http.server`) and open `/examples/engine/`. The rest of `viewer/` is the extension's own plain ES modules with no build step, one per feature:

| File | Owns |
|------|------|
| `viewer.js` | Entry point: single-file or folder mode |
| `state.js` | Open folder and file, shared page elements, saved preferences |
| `dom.js` | Icons, element builders, popover menu behaviour |
| `settings.js` | Settings panel, tree toggle, keyboard shortcuts |
| `folders.js` | Pick, remember and switch folders (IndexedDB); copy path |
| `tree.js` | Sidebar tree, filter, resize, rescan |
| `crumbs.js` | Breadcrumb and its folder lists |
| `nav.js` | Back and Forward buttons |
| `palette.js` | Quick open and recent files |
| `outline.js` | Outline panel |
| `host.js` | The engine's host: folder lookups, toolbar updates, the engine instance |
| `reader.js` | Navigation and reload on change; hands every file to the engine |
| `html-frame.html` | Sandboxed page that runs an opened HTML file (declared under `sandbox` in the manifest); the engine sends it the file |

Check the DOM code by loading the extension unpacked. `npm run package` builds `doctree.zip` (the files the extension needs, no tests or brand assets) for the Chrome Web Store; the listing text and permission justifications are in [store/listing.md](./store/listing.md).

### Use it as a package

`npm i @patrick204nqh/doctree` gives you the engine that draws Doctree's files in any page, and the pure logic under it. It is ES modules for the browser, with no build step.

| Import | What it is |
|---|---|
| `@patrick204nqh/doctree/engine` | `createEngine({ libs, host })`: shows one file in one element |
| `@patrick204nqh/doctree/engine.css`, `@patrick204nqh/doctree/theme.css` | The look of what the engine draws, and the light and dark colours it reads |
| `@patrick204nqh/doctree/palette` | `accentPalette(hex)` and the palette helpers: your own colours over `theme.css`, and Mermaid in them (see [ENGINE.md](./ENGINE.md)) |
| `@patrick204nqh/doctree/core` | Pure logic with no DOM: tree building, CSV and JSON parsing, front matter, link resolution |

```js
import { createEngine } from '@patrick204nqh/doctree/engine';

// marked, DOMPurify, hljs and mermaid are yours: the engine takes them rather than importing them
const engine = createEngine({ libs: { marked, DOMPurify, hljs, mermaid }, host: { resolveLink, readRelative, navigate } });
const view = await engine.show(element, file, { path: ['docs', 'a.md'] }); // file is a File or a Blob with a name
```

It draws Markdown, CSV and TSV tables with charts, JSON, Mermaid files, HTML (in a sandboxed frame), pictures, audio and video, and source text. `hljs` and `mermaid` are optional. Links in Markdown keep only `http(s)`, `mailto` and relative references unless you pass `allowedUriRegexp`. `host` is where the page tells the engine about its files and toolbar: [ENGINE.md](./ENGINE.md) lists every hook, and [examples/engine/index.html](./examples/engine/index.html) is a small working host.

```js
import { buildTree, parseDelimited, splitFrontmatter, resolveLink } from '@patrick204nqh/doctree/core';
```

`buildTree` takes a File System Access directory handle (or anything shaped like one).

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](./CONTRIBUTING.md) first, and [PRODUCT.md](./PRODUCT.md) for what Doctree is and is not. Changes are listed in [CHANGELOG.md](./CHANGELOG.md).

## License

MIT. See [LICENSE](./LICENSE) and [THIRD_PARTY_NOTICES](./THIRD_PARTY_NOTICES). Started from [aktnk/chrome-markdown-viewer](https://github.com/aktnk/chrome-markdown-viewer) (MIT).