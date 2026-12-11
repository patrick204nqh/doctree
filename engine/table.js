/**
 * table.js
 * A CSV or TSV file as a table. A bar above it filters rows, shows or hides columns (Columns menu), shows
 * flagged or unflagged rows (Flags menu) and charts a column. Headers sort, a checkbox column selects rows to
 * copy or flag with a colour, and rows come in pages.
 *
 * Flags and hidden columns are saved in the browser per folder and file, never in the folder. A flag follows
 * the row's content (a hash of its cells), not its position. Filter, sort, page and selection are kept per
 * file for the session, so a reload after the file changes puts you back where you were.
 */
import { parseDelimited, tableView, toDelimited, rowKey, columnStats, asNumber, binIndex } from './core.js';
import { flash, setupMenu } from './menu.js';
import { drawBars, drawPlot, drawDonut, describe } from './chart.js';
import { chartToCanvas } from './chart-png.js';

const URL_CELL = /^https?:\/\/\S+$/i;
const FLAGS = ['red', 'orange', 'green', 'blue', 'purple']; // colours a table row can be flagged with
const cap = (word) => word[0].toUpperCase() + word.slice(1);
const DONUT_TOP = 8; // values with a slice of their own; the rest share "Other"

const NO_STORE = { get: () => null, set() {}, remove() {} }; // a host with no store keeps nothing: defaults every time

/** Table rows per page (the host's "rows" setting); "all" is a page too big to fill. */
const rowsPerPage = (store) => {
  const v = store.get('rows') ?? '500';
  return v === 'all' ? Number.MAX_SAFE_INTEGER : Number(v) || 500; // not Infinity: page × Infinity is NaN
};

/** A saved JSON value for this file, or `fallback` when it is missing or damaged. */
function readSaved(store, name, fallback) {
  try { return JSON.parse(store.get(name) || 'null') ?? fallback; } catch { return fallback; }
}

/**
 * Draws the table into `target` and returns a function giving the text Copy should take: the matching rows.
 * `store` ({ get, set, remove }) keeps flags and hidden columns, under keys that start with `scope`; `states` keeps
 * each file's filter, sort, page and selection between draws; `copyText(text)` puts text on the clipboard.
 */
export function renderTable(doc, target, text, delim, key, { store = NO_STORE, scope = '', states, copyText }) {
  const make = (tag, props, ...kids) => { const el = Object.assign(doc.createElement(tag), props); el.append(...kids); return el; };
  const [head = [], ...rows] = parseDelimited(text, delim);
  const label = (i) => head[i] || `Column ${i + 1}`;
  const cellEl = (cell) => {
    const td = make('td', cell.length > 60 ? { title: cell } : {}); // a long cell may be cut short, so its full text is the tooltip
    if (URL_CELL.test(cell)) td.append(make('a', { href: cell, textContent: cell, target: '_blank', rel: 'noopener noreferrer' }));
    else td.textContent = cell;
    return td;
  };

  const where = `${scope}:${key}`;
  const keys = rows.map(rowKey);
  const flags = readSaved(store, `flags:${where}`, {}); // row key → colour
  const saveFlags = () => (Object.keys(flags).length ? store.set(`flags:${where}`, JSON.stringify(flags)) : store.remove(`flags:${where}`));
  const saveHidden = () => {
    const names = [...s.hidden].map((i) => head[i]);
    if (names.length) store.set(`cols:${where}`, JSON.stringify(names)); else store.remove(`cols:${where}`);
  };

  const saved = states.get(key);
  const s = saved && saved.sortCol < head.length ? saved
    : { query: '', sortCol: -1, desc: false, page: 0, flag: 'all', eq: null, chart: { open: false, col: 0, type: 'bar', top: 10 }, selected: new Set() };
  const size = rowsPerPage(store);
  if (s.size !== size) s.page = 0; // a new page size starts from the first page
  s.size = size;
  s.hidden = new Set(readSaved(store, `cols:${where}`, []).map((name) => head.indexOf(name)).filter((i) => i >= 0));
  if (s.hidden.has(s.sortCol)) { s.sortCol = -1; s.desc = false; }
  states.set(key, s);

  const visible = () => head.map((_, i) => i).filter((i) => !s.hidden.has(i));
  /** The rows `ids` as copyable cells: the header and the visible columns only. */
  const project = (ids) => {
    const cols = visible();
    return [cols.map((c) => head[c]), ...ids.map((i) => cols.map((c) => rows[i][c] ?? ''))];
  };

  // Cells are built on demand, one page at a time: the DOM stays small however long the file is.
  const trs = new Array(rows.length);
  const trAt = (i) => {
    if (trs[i]) return trs[i];
    const pick = make('td', { className: 'sel-cell' },
      make('input', { type: 'checkbox', className: 'row-pick', ariaLabel: `Select row ${i + 1}` }),
      make('span', { className: 'flag-mark', textContent: '⚑', role: 'img' }));
    const tr = make('tr', {}, pick, ...rows[i].map(cellEl));
    tr.dataset.i = i;
    return (trs[i] = tr);
  };
  const paint = (i) => {
    const tr = trs[i], color = flags[keys[i]], on = s.selected.has(keys[i]);
    if (color) tr.dataset.flag = color; else delete tr.dataset.flag;
    tr.classList.toggle('picked', on);
    const [box, mark] = tr.firstChild.children;
    box.checked = on;
    mark.classList.toggle('on', Boolean(color));
    mark.ariaLabel = color ? `Flagged ${color}` : null;
    for (let c = 0; c < head.length; c++) tr.children[c + 1].hidden = s.hidden.has(c); // the tick cell comes first
  };

  // ── The table ──
  const ths = head.map((_, i) => make('th', {}, make('button', { type: 'button', className: 'sort-head' },
    make('span', { className: 'sort-label', textContent: label(i) }), make('span', { className: 'sort-icon', ariaHidden: 'true' }))));
  const pickAll = make('input', { type: 'checkbox', ariaLabel: 'Select every matching row', title: 'Select every matching row' });
  const tbody = make('tbody');
  const table = make('table', {});
  table.createTHead().append(make('tr', {}, make('th', { className: 'sel-cell' }, pickAll), ...ths));
  table.append(tbody);
  const wrap = make('div', { className: 'table-wrap' }, table);

  // ── The bar: filter, Columns, Flags, Chart · count, selection tools, pager ──
  const menuButton = (text, title) => make('button', { type: 'button', className: 'btn menu-btn', textContent: text, title, ariaHasPopup: 'menu', ariaExpanded: 'false' });
  const popup = (button, fill) => {
    const menu = make('div', { className: 'menu table-menu', popover: 'auto', role: 'menu' });
    button.popoverTargetElement = menu;
    setupMenu(menu, button, fill, button);
    return menu;
  };
  const choice = (role, name, ...extra) => make('button', { type: 'button', role }, make('span', { className: 'm-check', ariaHidden: 'true' }), make('span', { className: 'm-name', textContent: name }), ...extra);

  const query = make('input', {
    type: 'search', placeholder: 'Filter rows, or column:text ( / )', autocomplete: 'off', ariaLabel: 'Filter rows', value: s.query,
    title: 'Every word must match. A plain word looks in the visible columns; column:text looks in that column only; "quotes" keep a phrase together; -word leaves matches out.',
  });

  const colBtn = menuButton('Columns', 'Show or hide columns');
  const colItems = head.map((_, i) => { const b = choice('menuitemcheckbox', label(i)); b.dataset.col = i; return b; });
  const showAllItem = make('button', { type: 'button', role: 'menuitem', textContent: 'Show all columns' });
  const colMenu = popup(colBtn, () => syncColumns());
  colMenu.append(...colItems, make('hr'), showAllItem);

  const flagBtn = menuButton('Flags', 'Show flagged or unflagged rows');
  const flagChoices = ['all', 'flagged', 'unflagged', ...FLAGS];
  const flagLabel = (v) => (v === 'all' ? 'All rows' : cap(v));
  const flagItems = flagChoices.map((v) => {
    const dot = make('span', { className: 'flag-dot', ariaHidden: 'true' });
    dot.dataset.color = FLAGS.includes(v) ? v : '';
    const b = make('button', { type: 'button', role: 'menuitemradio' }, make('span', { className: 'm-check', ariaHidden: 'true' }), dot,
      make('span', { className: 'm-name', textContent: flagLabel(v) }), make('span', { className: 'm-count' }));
    b.dataset.flag = v;
    return b;
  });
  const flagMenu = popup(flagBtn, () => syncFlags());
  flagMenu.append(...flagItems);

  const chartBtn = make('button', { type: 'button', className: 'btn', textContent: 'Chart', title: 'Chart a column of the matching rows', disabled: head.length === 0 });
  const eqChip = make('button', { type: 'button', className: 'btn eq-chip', title: 'Show all rows again' });
  const count = make('span', { className: 'table-count' });

  const picked = make('span', { className: 'bulk-count', role: 'status' });
  const copyPick = make('button', { type: 'button', className: 'btn', textContent: 'Copy', title: 'Copy the selected rows' });
  const swatches = make('span', { className: 'flag-swatches', role: 'group', ariaLabel: 'Flag the selected rows' },
    ...FLAGS.map((c) => { const b = make('button', { type: 'button', className: 'flag-swatch', ariaLabel: `Flag ${c}`, title: `Flag ${c}` }); b.dataset.color = c; return b; }),
    make('button', { type: 'button', className: 'flag-swatch none', textContent: '×', ariaLabel: 'Remove flag', title: 'Remove flag' }));
  const clearPick = make('button', { type: 'button', className: 'btn', textContent: 'Clear', title: 'Clear the selection' });
  const bulk = make('div', { className: 'table-bulk', role: 'toolbar', ariaLabel: 'Selected rows', hidden: true }, picked, copyPick, swatches, clearPick);
  const prevBtn = make('button', { type: 'button', className: 'btn', textContent: '‹', ariaLabel: 'Previous page', title: 'Previous page' });
  const nextBtn = make('button', { type: 'button', className: 'btn', textContent: '›', ariaLabel: 'Next page', title: 'Next page' });
  const pager = make('span', { className: 'table-pager' }, prevBtn, nextBtn);
  const bar = make('div', { className: 'table-bar' }, query, colBtn, flagBtn, eqChip, chartBtn, count, pager);

  // ── The chart panel ──
  const chartCol = make('select', { ariaLabel: 'Chart column', title: 'Chart column' }, ...head.map((_, i) => make('option', { value: i, textContent: label(i) })));
  const chartTop = make('select', { ariaLabel: 'Values shown', title: 'How many of the most common values to show' }, ...[10, 25, 50].map((n) => make('option', { value: n, textContent: `Top ${n}` })));
  const typeBtns = ['bar', 'line', 'donut'].map((t) => { const b = make('button', { type: 'button', textContent: cap(t) }); b.dataset.type = t; return b; });
  const chartType = make('span', { className: 'seg', role: 'group', ariaLabel: 'Chart type' }, ...typeBtns);
  const chartNote = make('span', { className: 'chart-note' });
  const copyImg = make('button', { type: 'button', className: 'btn', textContent: 'Copy image', title: 'Copy the chart as a picture to paste into a chat or document' });
  const savePng = make('button', { type: 'button', className: 'btn', textContent: 'Save PNG', title: 'Download the chart as a PNG picture' });
  const chartActions = make('span', { className: 'chart-actions' }, copyImg, savePng);
  const chartBody = make('div', { className: 'chart-body' });
  const chart = make('section', { className: 'table-chart', ariaLabel: 'Chart', hidden: true },
    make('div', { className: 'chart-head' }, chartCol, chartTop, chartType, chartNote, chartActions), chartBody);

  // the selection bar floats over the table's bottom edge; it comes before the rows so Tab reaches it first
  const view = make('div', { className: 'table-view' }, bar, chart, bulk, wrap, colMenu, flagMenu);

  // ── What is shown ──
  const flagTest = () => (s.flag === 'all' ? null : (i) => {
    const color = flags[keys[i]];
    return s.flag === 'flagged' ? Boolean(color) : s.flag === 'unflagged' ? !color : color === s.flag;
  });
  // `eq` comes from clicking a chart bar: only rows whose cell in that column is that value, or in that bin of numbers
  const eqTest = (eq) => (eq.bin === undefined
    ? (i) => rows[i][eq.col] === eq.value
    : (i) => { const n = asNumber(rows[i][eq.col] ?? ''); return n !== null && binIndex(n, eq.min, eq.width, eq.bins) === eq.bin; });
  const matching = () => {
    const tests = [flagTest(), s.eq && eqTest(s.eq)].filter(Boolean);
    return tableView(rows, { ...s, head, cols: s.hidden.size ? visible() : null, keep: tests.length ? (i) => tests.every((t) => t(i)) : null });
  };
  let shown = [];   // every matching row, in display order
  let onPage = [];  // the rows on the current page
  let last = -1;    // position in `shown` of the last row ticked, for shift-click ranges
  let flagCounts = {};

  const syncColumns = () => {
    const open = visible().length;
    colItems.forEach((b, i) => {
      const on = !s.hidden.has(i);
      b.setAttribute('aria-checked', String(on));
      b.disabled = on && open === 1; // one column always stays
    });
    showAllItem.disabled = s.hidden.size === 0;
  };
  const syncFlags = () => {
    flagItems.forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.flag === s.flag));
      b.lastChild.textContent = (flagCounts[b.dataset.flag] ?? 0).toLocaleString();
    });
  };
  const applyHidden = () => ths.forEach((th, i) => { th.hidden = s.hidden.has(i); }); // body cells follow in `paint`

  let noteText = '';
  let plotWidth = 0;
  let lastChart = null; // what is drawn, for Copy image and Save PNG; null when there is nothing to draw
  // the first column whose values repeat (counting them says something), else the first number column, else the first
  const usefulColumn = () => {
    let numeric = -1;
    for (let c = 0; c < head.length; c++) {
      const st = columnStats(rows, shown, c, { top: 1 });
      if (st.kind === 'text' && st.distinct < (st.total - st.empty) / 2) return c;
      if (st.kind === 'numbers' && numeric < 0) numeric = c;
    }
    return Math.max(numeric, 0);
  };
  const filterText = () => [
    s.query.trim() && `filter “${s.query.trim()}”`,
    s.eq && `${label(s.eq.col)} = ${s.eq.label ?? s.eq.value}`,
    s.flag !== 'all' && `flags: ${flagLabel(s.flag)}`,
  ].filter(Boolean).join(' · ');
  const renderChart = () => {
    chart.hidden = !s.chart.open;
    chartBtn.setAttribute('aria-pressed', String(s.chart.open));
    if (!s.chart.open) return;
    const { col, type, top } = s.chart;
    const st = columnStats(rows, shown, col, { top: type === 'donut' ? DONUT_TOP : top });
    const num = (n) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
    const filled = st.total - st.empty;
    const kind = st.kind === 'text' ? type : type === 'line' ? 'line' : 'bar'; // a donut needs text values; a number column shows bars instead
    chartCol.value = String(col);
    chartTop.value = String(top);
    chartTop.hidden = st.kind !== 'text' || kind === 'donut';
    typeBtns.forEach((b) => {
      b.hidden = b.dataset.type === 'donut' && st.kind !== 'text';
      b.setAttribute('aria-pressed', String(b.dataset.type === kind));
    });
    const span = st.kind === 'text' ? `${st.distinct.toLocaleString()} distinct` : `${num(st.min)} to ${num(st.bins.at(-1).to)}`;
    noteText = `${span} · ${st.total.toLocaleString()} row${st.total === 1 ? '' : 's'}${st.empty ? ` · ${st.empty.toLocaleString()} empty` : ''}`;
    chartNote.textContent = noteText;
    if (!filled) {
      chartBody.replaceChildren(make('p', { className: 'chart-empty', textContent: st.total ? 'This column is empty in the matching rows.' : 'No rows match the filter.' }));
      lastChart = null;
      chartActions.hidden = true;
      return;
    }
    const points = st.kind === 'text'
      ? st.top.map((t) => ({ label: t.value, n: t.count, share: t.count / filled, pick: { col, value: t.value } }))
      : st.bins.map((b, i) => {
        const name = `${num(b.from)} – ${num(b.to)}`;
        return { label: name, n: b.count, share: b.count / filled, pick: { col, bin: i, min: st.min, width: st.width, bins: st.bins.length, label: name } };
      });
    const otherValues = st.kind === 'text' ? st.distinct - st.top.length : 0;
    if (kind === 'donut' && st.other) {
      points.push({ label: `Other (${otherValues.toLocaleString()} values)`, n: st.other, share: st.other / filled, other: true, pick: null });
    }
    const pick = (p) => p.pick && change({ eq: p.pick });
    const hover = (p) => { chartNote.textContent = p ? describe(p) : noteText; };
    plotWidth = chartBody.clientWidth;
    if (kind === 'donut') drawDonut(chartBody, points, { onPick: pick, onHover: hover });
    else if (st.kind === 'text' && kind === 'bar') drawBars(chartBody, points, { onPick: pick });
    else drawPlot(chartBody, points, { type: kind, width: plotWidth, onPick: pick, onHover: hover });
    if (st.other && kind !== 'donut') chartBody.append(make('p', { className: 'chart-foot', textContent: `${st.other.toLocaleString()} more rows in ${otherValues.toLocaleString()} other values` }));
    const shape = kind === 'donut' ? 'donut' : st.kind === 'text' && kind === 'bar' ? 'bars' : kind === 'line' ? 'line' : 'columns';
    const file = key.split('/').at(-1);
    const rowsText = shown.length === rows.length ? `${rows.length.toLocaleString()} rows` : `${shown.length.toLocaleString()} of ${rows.length.toLocaleString()} rows`;
    lastChart = {
      shape, points,
      title: `${label(col)} · ${st.kind === 'text' ? 'most common values' : 'distribution'}`,
      subtitle: [file, rowsText, filterText()].filter(Boolean).join(' · '),
      note: st.other && kind !== 'donut' ? `${st.other.toLocaleString()} more rows in ${otherValues.toLocaleString()} other values` : '',
      name: `${file.replace(/\.[^.]*$/, '')}-${label(col)}-${shape}`,
    };
    chartActions.hidden = false;
  };
  // the plot is drawn to the panel's width: draw again when the panel is attached or resized
  const { ResizeObserver } = doc.defaultView;
  if (ResizeObserver) new ResizeObserver(() => { if (s.chart.open && chartBody.clientWidth && Math.abs(chartBody.clientWidth - plotWidth) > 1) renderChart(); }).observe(chartBody);

  /** Selection and flag counts, the selection bar and the select-all box: no table rebuild, so focus stays. */
  const refresh = () => {
    let flagged = 0, picks = 0;
    flagCounts = {};
    keys.forEach((k) => {
      const color = flags[k];
      if (color) { flagCounts[color] = (flagCounts[color] || 0) + 1; flagged++; }
      if (s.selected.has(k)) picks++;
    });
    Object.assign(flagCounts, { all: rows.length, flagged, unflagged: rows.length - flagged });
    picked.textContent = `${picks.toLocaleString()} selected`;
    bulk.hidden = picks === 0;
    view.classList.toggle('has-bulk', picks > 0); // leaves room under the last row for the bar
    const ticked = shown.filter((i) => s.selected.has(keys[i])).length;
    pickAll.checked = ticked > 0 && ticked === shown.length;
    pickAll.indeterminate = ticked > 0 && ticked < shown.length;
  };
  const update = () => {
    shown = matching();
    last = -1;
    const pages = Math.max(1, Math.ceil(shown.length / size));
    s.page = Math.min(s.page, pages - 1);
    const from = s.page * size;
    const to = Math.min(shown.length, from + size);
    onPage = shown.slice(from, to);
    const frag = doc.createDocumentFragment();
    for (const i of onPage) { frag.append(trAt(i)); paint(i); }
    tbody.replaceChildren(frag);
    const filtered = shown.length !== rows.length;
    count.textContent = (pages > 1 ? `${(from + 1).toLocaleString()}–${to.toLocaleString()} of ` : '')
      + (filtered ? `${shown.length.toLocaleString()} matching · ${rows.length.toLocaleString()} rows`
        : `${rows.length.toLocaleString()} row${rows.length === 1 ? '' : 's'}`);
    pager.hidden = pages === 1;
    prevBtn.disabled = s.page === 0;
    nextBtn.disabled = s.page === pages - 1;
    ths.forEach((th, i) => {
      const on = i === s.sortCol;
      th.setAttribute('aria-sort', !on ? 'none' : s.desc ? 'descending' : 'ascending');
      th.firstChild.title = !on ? 'Sort ascending' : !s.desc ? 'Sort descending' : 'Back to file order';
    });
    refresh();
    colBtn.textContent = s.hidden.size ? `Columns · ${s.hidden.size} hidden` : 'Columns';
    colBtn.classList.toggle('active', s.hidden.size > 0);
    flagBtn.textContent = s.flag === 'all' ? 'Flags' : `Flags: ${flagLabel(s.flag)}`;
    flagBtn.classList.toggle('active', s.flag !== 'all');
    eqChip.hidden = !s.eq;
    if (s.eq) eqChip.textContent = `${label(s.eq.col)} = ${s.eq.label ?? s.eq.value} ×`;
    renderChart();
  };
  const change = (patch) => { Object.assign(s, patch, { page: 0 }); update(); }; // a new filter or sort starts from the first page
  const turn = (by) => { s.page += by; update(); wrap.scrollTop = 0; };
  const tick = (positions, on) => {
    for (const p of positions) s.selected[on ? 'add' : 'delete'](keys[shown[p]]);
    onPage.forEach(paint); // no rebuild: the checkbox keeps focus
    refresh();
  };
  const toggleColumn = (i) => {
    if (s.hidden.has(i)) s.hidden.delete(i); else s.hidden.add(i);
    if (s.hidden.has(s.sortCol)) { s.sortCol = -1; s.desc = false; }
    saveHidden();
    applyHidden();
    syncColumns();
    change({}); // the filter now looks only at the visible columns
  };

  // ── Events ──
  let timer;
  query.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => change({ query: query.value }), 120); });
  query.addEventListener('keydown', (e) => { if (e.key === 'Escape' && query.value) { query.value = ''; change({ query: '' }); } });
  colMenu.addEventListener('click', (e) => {
    const item = e.target.closest('[role^="menuitem"]');
    if (!item || item.disabled) return;
    if (item.dataset.col !== undefined) toggleColumn(Number(item.dataset.col));
    else { s.hidden.clear(); saveHidden(); applyHidden(); syncColumns(); change({}); }
  });
  flagMenu.addEventListener('click', (e) => {
    const item = e.target.closest('[data-flag]');
    if (!item) return;
    flagMenu.hidePopover();
    change({ flag: item.dataset.flag });
  });
  chartBtn.addEventListener('click', () => {
    s.chart.open = !s.chart.open;
    if (s.chart.open && !s.chart.chosen) s.chart.col = usefulColumn(); // until you pick a column, open on one worth counting
    update();
  });
  chartCol.addEventListener('change', () => { s.chart.col = Number(chartCol.value); s.chart.chosen = true; renderChart(); });
  const chartBlob = () => new Promise((resolve, reject) => {
    chartToCanvas(doc, lastChart).toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The picture could not be made'))), 'image/png');
  });
  copyImg.addEventListener('click', async () => {
    if (!lastChart) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': chartBlob() })]);
      flash(copyImg);
    } catch (err) {
      console.warn('[Doctree] copy failed:', err);
    }
  });
  savePng.addEventListener('click', async () => {
    if (!lastChart) return;
    const url = URL.createObjectURL(await chartBlob());
    make('a', { href: url, download: `${lastChart.name.replace(/[^\w.-]+/g, '-')}.png` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash(savePng, 'Saved');
  });
  chartTop.addEventListener('change', () => { s.chart.top = Number(chartTop.value); renderChart(); });
  chartType.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) { s.chart.type = b.dataset.type; renderChart(); }
  });
  eqChip.addEventListener('click', () => change({ eq: null }));
  prevBtn.addEventListener('click', () => turn(-1));
  nextBtn.addEventListener('click', () => turn(1));
  // a header click: ascending, then descending, then back to file order
  ths.forEach((th, i) => th.addEventListener('click', () => {
    if (s.sortCol !== i) change({ sortCol: i, desc: false });
    else if (!s.desc) change({ desc: true });
    else change({ sortCol: -1, desc: false });
  }));

  tbody.addEventListener('click', (e) => {
    const box = e.target.closest('.row-pick');
    if (!box) return;
    const pos = shown.indexOf(Number(box.closest('tr').dataset.i));
    const [lo, hi] = e.shiftKey && last >= 0 ? [Math.min(last, pos), Math.max(last, pos)] : [pos, pos];
    last = pos;
    tick(Array.from({ length: hi - lo + 1 }, (_, n) => lo + n), box.checked);
  });
  pickAll.addEventListener('change', () => tick(shown.keys(), pickAll.checked));
  clearPick.addEventListener('click', () => { s.selected.clear(); onPage.forEach(paint); refresh(); });
  swatches.addEventListener('click', (e) => {
    const swatch = e.target.closest('.flag-swatch');
    if (!swatch) return;
    for (const k of s.selected) { if (swatch.dataset.color) flags[k] = swatch.dataset.color; else delete flags[k]; }
    saveFlags();
    update(); // a flag filter may now show different rows
  });
  copyPick.addEventListener('click', async () => {
    const chosen = tableView(rows, { sortCol: s.sortCol, desc: s.desc, keep: (i) => s.selected.has(keys[i]) });
    try {
      await copyText(toDelimited(project(chosen), delim));
      flash(copyPick);
    } catch (err) {
      console.warn('[Doctree] copy failed:', err);
    }
  });

  applyHidden();
  syncColumns();
  syncFlags();
  update();
  wrap.classList.toggle('compact', (store.get('table-wrap') ?? 'off') !== 'on');
  target.replaceChildren(view);
  return () => toDelimited(project(matching()), delim);
}
