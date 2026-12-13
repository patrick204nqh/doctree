// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createEngine } from '../engine/engine.js';
import { accentPalette, applyPalette } from '../engine/palette.js';
const umd = (name) => {
  const m = { exports: {} };
  new Function('module', 'exports', readFileSync(new URL(`../libs/${name}`, import.meta.url), 'utf8'))(m, m.exports);
  return m.exports;
};
const marked = umd('marked.min.js');
const DOMPurify = umd('purify.min.js')(new JSDOM('').window);
const setup = ({ libs, ...options } = {}, host = {}) => {
  const { document } = new JSDOM('<div id="t"></div>').window;
  return { document, target: document.getElementById('t'), engine: createEngine({ libs: { marked, DOMPurify, ...libs }, host, ...options }) };
};
const md = new File(['```mermaid\nflowchart LR\n  a --> b\n```\n'], 'a.md');
const ratio = (hex, bg) => {
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)).reduce((acc, c, i) => acc + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(hex), lum(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
};

test('a palette puts its values for the active theme on the document, and the next palette removes them', async () => {
  const palette = { light: { link: '#0a64d6' }, dark: { link: '#6cb0f2', 'code-bg': '#10161d' } };
  const { document, target, engine } = setup({ palette }, { isDark: () => true });
  await engine.show(target, new File(['hi'], 'a.txt'));
  const root = document.documentElement;
  assert.equal(root.style.getPropertyValue('--link'), '#6cb0f2');
  assert.equal(root.style.getPropertyValue('--code-bg'), '#10161d');
  engine.setPalette({ dark: { fg: '#fff' } });
  assert.equal(root.style.getPropertyValue('--link'), '');
  assert.equal(root.style.getPropertyValue('--fg'), '#fff');
});

test('a palette ignores names that are not custom properties', () => {
  const { document } = setup();
  applyPalette(document.documentElement, { light: { 'x; color: red': '1', link: '#123456' } }, false);
  assert.equal(document.documentElement.style.cssText, '--link: #123456;');
});

test('Mermaid draws in the palette: the base theme with the page colours; without a palette it keeps its own themes', async () => {
  const calls = [];
  const mermaid = { initialize: (o) => calls.push(o), run: async () => {} };
  let { target, engine } = setup({ libs: { mermaid }, palette: { light: { link: '#0a64d6', fg: '#111111', 'code-bg': '#eeeeee' } } });
  await engine.show(target, md);
  assert.equal(calls[0].theme, 'base');
  assert.equal(calls[0].themeVariables.primaryBorderColor, '#0a64d6');
  assert.equal(calls[0].themeVariables.textColor, '#111111');
  assert.equal(calls[0].themeVariables.mainBkg, '#eeeeee');
  assert.equal('lineColor' in calls[0].themeVariables, false, 'a colour the page does not define is left to Mermaid');
  ({ target, engine } = setup({ libs: { mermaid } }, { isDark: () => true }));
  await engine.show(target, md);
  assert.equal(calls[1].theme, 'dark');
});

test('an accent palette keeps links readable on both themes and rejects what is not #rrggbb', () => {
  for (const accent of ['#0a64d6', '#ffe14d', '#101040']) {
    const { light, dark } = accentPalette(accent);
    assert.ok(ratio(light.link, '#f6f4ee') >= 4.5, `${accent} on light: ${light.link}`);
    assert.ok(ratio(dark.link, '#0a0c0f') >= 4.5, `${accent} on dark: ${dark.link}`);
  }
  assert.equal(accentPalette('#0a64d6').light.link, '#0a64d6', 'an accent that already reads is kept');
  assert.throws(() => accentPalette('blue'), TypeError);
});
