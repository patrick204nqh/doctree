/**
 * host.js
 * The extension's side of the engine (engine/engine.js): what the engine asks the page, the open folder and the toolbar.
 * reader.js calls `engine.show` for every file the engine can draw.
 */
import { state, pref, fileMetaEl, modeSwitch, previewBtn, rawBtn, contentWrapper, copyContentBtn } from './state.js';
import { isRelativeLink, resolveLink, resolvePathArray } from '../engine/core.js';
import { createEngine } from '../engine/engine.js';
import { isDark, getSites } from './settings.js';
import { openPath } from './reader.js';

/** Links Markdown may keep here: the engine's defaults plus file: and chrome-extension:, which single-file mode writes for relative images and links, and blob:. */
const EXTENSION_URI = /^(?:(?:https?|mailto|file|blob|chrome-extension):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

/** Navigate from a root FileSystemDirectoryHandle to a file by path array. */
export async function navigateToHandle(rootDirHandle, pathArr) {
  // pathArr[0] is the root dir name itself, skip it
  let handle = rootDirHandle;
  for (let i = 1; i < pathArr.length - 1; i++) {
    handle = await handle.getDirectoryHandle(pathArr[i]);
  }
  return await handle.getFileHandle(pathArr[pathArr.length - 1]);
}

/** The file in the open folder that a relative reference points at (image, stylesheet, script), or null. */
export async function fileAt(filePath, ref) {
  if (!ref || !isRelativeLink(ref) || !state.rootHandle) return null;
  try {
    return await (await navigateToHandle(state.rootHandle, resolvePathArray(filePath, ref))).getFile();
  } catch {
    return null; // not found: the reference stays as written
  }
}

/** A link to a file in the open folder → its file:// URL, or its path from the folder root when the folder's location on disk is not set. */
function diskLink(path, anchor) {
  const rel = path.slice(1).join('/');
  const base = state.currentFolder?.base;
  return (base ? 'file://' + encodeURI(`${base}/${rel}`) : rel) + (anchor ? '#' + anchor : '');
}

/** Folder mode: the toolbar follows the file the engine is about to draw. Single-file mode has no toolbar. */
function onView(view) {
  if (!state.rootHandle) return;
  fileMetaEl.textContent = view.meta;
  fileMetaEl.hidden = false;
  modeSwitch.hidden = !view.canPreview;
  previewBtn.setAttribute('aria-pressed', String(!view.raw));
  rawBtn.setAttribute('aria-pressed', String(view.raw));
  contentWrapper.classList.toggle('fill', view.fill);
  copyContentBtn.disabled = view.copy === 'none';
  copyContentBtn.title = { image: 'Copy the image', table: 'Copy the matching rows (visible columns), every page' }[view.copy] ?? "Copy the file's text";
}

/** `resolveUrl` is added in single-file mode (see reader.js loadFromStorage). Imports from settings.js and reader.js are read when called: those modules import this one. */
export const host = {
  resolveLink: (path, href) => (state.rootHandle ? resolveLink(state.allFiles, path, href) : null),
  readRelative: (path, ref) => fileAt(path, ref),
  navigate: (path, anchor) => openPath(path, 'push', anchor),
  isDark: () => isDark(),
  diskLink,
  onView,
  store: { get: (key) => pref.get(key), set: (key, value) => pref.set(key, value), remove: (key) => pref.remove(key) },
  scope: () => state.currentFolder?.id ?? '', // a table's flags and hidden columns are kept per folder
  onMeta: (text) => { fileMetaEl.textContent = text; },
};

export const engine = createEngine({
  libs: { marked, DOMPurify, hljs, mermaid },
  host,
  allowedUriRegexp: EXTENSION_URI,
  linkCards: { sites: () => getSites() },
  htmlFrameUrl: 'html-frame.html', // the manifest's sandbox page, next to viewer.html
});
