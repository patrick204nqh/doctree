/**
 * palette.js
 * Colours for what the engine draws. theme.css holds the defaults (light, and dark under :root[data-theme="dark"]); a palette
 * overrides some of its custom properties, for the light theme, the dark one or both:
 *
 *   { light: { link: '#0a64d6' }, dark: { link: '#6cb0f2', 'code-bg': '#10161d' } }
 *
 * A name is a custom property without its `--` (bg, fg, muted, border, code-bg, link, hl-*, flag-*, series-*, hover-bg,
 * active-bg, active-fg). The values go on the root element, where theme.css defines them.
 */
const NAME = /^[a-z][a-z0-9-]*$/;
const LIGHT_BG = '#f6f4ee'; // theme.css, for the contrast of an accent
const DARK_BG = '#0a0c0f';
const applied = new WeakMap(); // root → the names it was given, so the next palette starts clean

/** Put the palette's values for the active theme on `root`, and take off what an earlier palette put there. */
export function applyPalette(root, palette, dark) {
  for (const name of applied.get(root) ?? []) root.style.removeProperty(`--${name}`);
  const vars = Object.entries(palette?.[dark ? 'dark' : 'light'] ?? {}).filter(([name, value]) => NAME.test(name) && typeof value === 'string');
  for (const [name, value] of vars) root.style.setProperty(`--${name}`, value);
  applied.set(root, vars.map(([name]) => name));
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
/** `color` moved toward `toward` until text of it reads on `bg` (WCAG 4.5). */
function readable(color, bg, toward) {
  let out = color;
  for (let t = 0.05; contrast(out, bg) < 4.5 && t <= 1; t += 0.05) out = mix(color, toward, t);
  return out;
}

/**
 * A palette from one accent colour (`#rrggbb`): links, the selected row, the hover row and the first chart series follow it, on
 * both themes. The accent is moved toward black on light and white on dark only as far as links need to be readable.
 * `bg` gives the page backgrounds when the host changed them from theme.css.
 */
export function accentPalette(accent, { bg = {} } = {}) {
  if (!/^#[0-9a-f]{6}$/i.test(accent)) throw new TypeError(`an accent is #rrggbb, not ${accent}`);
  const follow = (link) => ({
    link,
    'series-0': link,
    'hover-bg': `color-mix(in srgb, ${link} 8%, var(--bg))`,
    'active-bg': `color-mix(in srgb, ${link} 18%, var(--bg))`,
    'active-fg': `color-mix(in srgb, ${link} 70%, var(--fg))`,
  });
  return {
    light: follow(readable(accent, bg.light ?? LIGHT_BG, '#000000')),
    dark: follow(readable(accent, bg.dark ?? DARK_BG, '#ffffff')),
  };
}

/**
 * Mermaid's own theme settings from the palette now on `root`, so a diagram is drawn in the page's colours. Mermaid parses the
 * colours itself: they must be plain (hex, rgb, hsl), as the palette values above are.
 */
export function mermaidTheme(root, dark) {
  const style = root.ownerDocument.defaultView.getComputedStyle(root);
  const v = (name) => style.getPropertyValue(`--${name}`).trim();
  const variables = {
    darkMode: Boolean(dark),
    background: v('bg'),
    textColor: v('fg'),
    primaryColor: v('code-bg'),
    primaryTextColor: v('fg'),
    primaryBorderColor: v('link'),
    secondaryColor: v('code-bg'),
    tertiaryColor: v('bg'),
    lineColor: v('muted'),
    mainBkg: v('code-bg'),
    nodeBorder: v('link'),
    nodeTextColor: v('fg'),
    clusterBkg: v('bg'),
    clusterBorder: v('border'),
    titleColor: v('fg'),
    edgeLabelBackground: v('bg'),
    noteBkgColor: v('code-bg'),
    noteTextColor: v('fg'),
    noteBorderColor: v('border'),
    actorBkg: v('code-bg'),
    actorBorder: v('link'),
    actorTextColor: v('fg'),
    signalColor: v('fg'),
    signalTextColor: v('fg'),
    ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`pie${i + 1}`, v(`series-${i}`)])),
  };
  return { theme: 'base', themeVariables: Object.fromEntries(Object.entries(variables).filter(([, value]) => value !== '')) }; // a name the page does not define keeps Mermaid's own
}
