/**
 * reader.js
 * Opens a file and shows it: navigation (history, deep links) and reload when the file changes on disk. The engine
 * (host.js) draws every file except audio and video, which the reader puts in the browser's own player.
 */
import { state, bodyEl, fileNameEl, fileMetaEl, modeSwitch, previewBtn, rawBtn, contentWrapper, copyGroup, copyContentBtn } from './state.js';
import { resolveUrl, hashToPath, pathToHash, fileInfo, formatSize, stampOf, MEDIA_TAGS } from '../engine/core.js';
import { buildToc } from './outline.js';
import { renderCrumbs } from './crumbs.js';
import { highlightActiveByPath } from './tree.js';
import { rememberRecent } from './palette.js';
import { engine, host, navigateToHandle } from './host.js';

const RELOAD_CHECK_MS = 2000;
let blobUrls = []; // object URLs to revoke on next file load
let rawPath = null; // path of the file the reader switched to its raw text
let engineShown = false; // the open file was drawn by the engine
let removed = false; // the open file is gone from disk; its last copy stays on screen
const leftAt = new Map(); // hash of a file → scroll position when the reader left it, so Back lands where they were

/* ── Navigation: links, history, deep links ─────────────────────────────── */

window.addEventListener('popstate', () => {
  const path = state.rootHandle && hashToPath(location.hash, state.rootHandle.name);
  if (path) openPath(path, null);
});

/** historyMode: 'push' adds a Back entry, 'replace' rewrites the current one, null leaves it (Back, Forward, a deep link). anchor: heading id to scroll to. */
export async function openPath(pathArr, historyMode, anchor) {
  if (state.currentPath.length) leftAt.set(pathToHash(state.currentPath), contentWrapper.scrollTop);
  try {
    await loadFileHandle(await navigateToHandle(state.rootHandle, pathArr), pathArr);
  } catch (err) {
    console.warn('[Doctree] cannot open:', pathArr.join('/'), err);
    return;
  }
  const hash = pathToHash(pathArr);
  if (anchor) bodyEl.querySelector('#' + CSS.escape(anchor))?.scrollIntoView();
  else if (!historyMode && leftAt.has(hash)) contentWrapper.scrollTop = leftAt.get(hash);
  highlightActiveByPath(pathArr);
  rememberRecent(pathArr);
  if (historyMode === 'replace') history.replaceState(null, '', hash);
  else if (historyMode === 'push' && location.hash !== hash) history.pushState(null, '', hash);
}

/* ── Reload the open file when it changes on disk ───────────────────────── */

export async function reloadCurrent() {
  const top = contentWrapper.scrollTop;
  await loadFileHandle(state.currentHandle, state.currentPath);
  contentWrapper.scrollTop = top;
}

setInterval(async () => {
  if (document.hidden || !state.currentHandle) return;
  try {
    if (stampOf(await state.currentHandle.getFile()) === state.currentStamp && !removed) return;
    await reloadCurrent();
  } catch (err) {
    // Gone: say so and keep the last copy. Any other error is a read mid-write: retry next tick
    if (err.name !== 'NotFoundError' || removed) return;
    removed = true;
    fileMetaEl.textContent = 'Removed from disk · showing the last copy';
    fileMetaEl.hidden = false;
  }
}, RELOAD_CHECK_MS);

/* ── Load a file ────────────────────────────────────────────────────────── */
async function loadFileHandle(handle, pathArr) {
  removed = false;
  revokeBlobUrls();
  engine.dispose();

  try {
    const file = await handle.getFile();
    state.currentHandle = handle;
    state.currentStamp = stampOf(file);
    state.currentPath = pathArr;
    copyGroup.hidden = false;
    setTitle(handle.name);
    renderCrumbs();
    await renderFile(file, fileInfo(handle.name), pathArr);
  } catch (err) {
    console.error('[Doctree] loadFileHandle:', err);
    bodyEl.textContent = 'Could not read the file: ' + err.message;
    contentWrapper.classList.remove('fill');
    buildToc();
  }

  contentWrapper.scrollTop = 0;
}

/* Preview | Raw: a file with a preview opens in it; the switch (or "r") shows the text on disk. */
function setRaw(raw) {
  const key = state.currentPath.join('/');
  if ((rawPath === key) === raw) return;
  rawPath = raw ? key : null;
  loadFileHandle(state.currentHandle, state.currentPath);
}
previewBtn.addEventListener('click', () => setRaw(false));
rawBtn.addEventListener('click', () => setRaw(true));

/** The open file on the clipboard: a picture as an image, a table as the rows shown, anything else as its text on disk. */
export async function copyCurrent() {
  if (engineShown) return engine.copy();
  return navigator.clipboard.writeText(await (await state.currentHandle.getFile()).text());
}

async function renderFile(file, info, pathArr) {
  const raw = rawPath === pathArr.join('/');
  const media = Object.hasOwn(MEDIA_TAGS, info.ext);
  engineShown = !media;

  if (!media) {
    await engine.show(bodyEl, file, { raw, path: pathArr });
    buildToc();
    return;
  }

  fileMetaEl.textContent = `${info.label} · ${formatSize(file.size)}`;
  fileMetaEl.hidden = false;
  modeSwitch.hidden = true;
  previewBtn.setAttribute('aria-pressed', String(!raw));
  rawBtn.setAttribute('aria-pressed', String(raw));
  contentWrapper.classList.remove('fill');
  copyContentBtn.disabled = true;
  copyContentBtn.title = "Copy the file's text";
  renderMedia(file, info);
  buildToc();
}

/** Single-file mode: the content script left the raw text in chrome.storage.local. */
export function loadFromStorage(url) {
  const baseDir = url.substring(0, url.lastIndexOf('/') + 1);
  chrome.storage.local.get(url, async (result) => {
    if (chrome.runtime.lastError) {
      bodyEl.textContent = 'Storage error: ' + chrome.runtime.lastError.message;
      return;
    }

    let markdown = result[url];

    // Fallback: fetch the file directly (e.g. after a reload, once the unload
    // handler has already cleared storage)
    if (markdown == null) {
      try {
        const response = await fetch(url);
        markdown = await response.text();
      } catch (err) {
        bodyEl.textContent = 'Could not read the file: ' + err.message;
        return;
      }
    }

    host.resolveUrl = (href) => resolveUrl(href, baseDir); // links and images point at files next to the one opened
    await engine.show(bodyEl, new File([markdown], 'document.md'), { path: [] });
    buildToc();
    contentWrapper.scrollTop = 0;
  });

  window.addEventListener('unload', () => {
    chrome.runtime.sendMessage({ type: 'REMOVE_STORAGE_KEY', key: url });
  });
}

/* ── Render ─────────────────────────────────────────────────────────────── */
/** An mp3 or mp4 in the browser's own player; the file is streamed from its blob URL, never read into memory. */
function renderMedia(file, info) {
  const el = document.createElement(MEDIA_TAGS[info.ext]);
  el.className = 'picture';
  el.controls = true;
  el.preload = 'metadata';
  const url = URL.createObjectURL(file);
  blobUrls.push(url);
  el.src = url;
  bodyEl.replaceChildren(el);
}

export function setTitle(name) {
  fileNameEl.textContent = name;
  document.title = name + ' — Doctree';
}

function revokeBlobUrls() {
  blobUrls.forEach(URL.revokeObjectURL, URL);
  blobUrls = [];
}
