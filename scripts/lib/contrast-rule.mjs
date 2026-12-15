/**
 * Notion's normal → high-contrast change, learned from its own token pairs and
 * applied to any color. A token that does a Notion job shifts the way that Notion
 * token shifts. Without a Notion high-contrast value, the change comes from the
 * nearest Notion tokens of the same role (`text.secondary`, `border.primary`…).
 * Hue is kept. Rules and numbers: src/styles/COLOR-TOKENS.md, "High contrast".
 */

const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\((?!\s*from\s)[^)]*\)/g;
const PARTS = ['text', 'icon', 'border', 'background', 'shadow'];

/**
 * @param {string} value
 * @returns {[number, number, number, number] | null} r, g, b in 0..1 and alpha
 */
export const parseColor = (value) => {
  const text = value.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(text);

  if (hex) {
    const raw = hex[1].length <= 4 ? [...hex[1]].map((c) => c + c).join('') : hex[1];

    if (![6, 8].includes(raw.length)) {
      return null;
    }

    const at = (i) => parseInt(raw.slice(i, i + 2), 16) / 255;

    return [at(0), at(2), at(4), raw.length === 8 ? at(6) : 1];
  }

  const fn = /^rgba?\(([^)]*)\)$/i.exec(text);

  if (!fn) {
    return null;
  }

  const parts = fn[1].split(/[\s,/]+/).filter(Boolean);

  if (parts.length < 3) {
    return null;
  }

  const channel = (p) => (p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / 255);
  const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
  const out = [channel(parts[0]), channel(parts[1]), channel(parts[2]), alpha];

  return out.every(Number.isFinite) ? out : null;
};

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/**
 * @param {[number, number, number, number]} rgba
 * @returns {[number, number, number, number]} L, C, H (degrees), alpha
 */
export const toOklch = ([r, g, b, a]) => {
  const [lr, lg, lb] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360, a];
};

const rawRgb = ([L, C, H]) => {
  const A = C * Math.cos((H * Math.PI) / 180);
  const B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};

const inGamut = (rgb) => rgb.every((c) => c >= -1e-4 && c <= 1 + 1e-4);

/** Out-of-range colors lose chroma, not a channel, so the hue survives. */
const fromOklch = ([L, C, H, a]) => {
  let chroma = C;

  if (!inGamut(rawRgb([L, chroma, H]))) {
    let low = 0;

    for (let i = 0; i < 24; i++) {
      const mid = (low + chroma) / 2;

      if (inGamut(rawRgb([L, mid, H]))) {
        low = mid;
      } else {
        chroma = mid;
      }
    }
    chroma = low;
  }

  return [...rawRgb([L, chroma, H]).map((c) => Math.min(1, Math.max(0, fromLinear(Math.min(1, Math.max(0, c)))))), a];
};

const toHex = ([r, g, b, a]) => {
  const byte = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');

  return `#${byte(r)}${byte(g)}${byte(b)}${a < 1 ? byte(a) : ''}`;
};

const lab = ([L, C, H]) => [L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];
const median = (values) => {
  const sorted = [...values].sort((x, y) => x - y);

  return sorted[Math.floor(sorted.length / 2)];
};

const partOf = (path) => PARTS.find((part) => path.toLowerCase().includes(part)) ?? 'background';
const NAME_PARTS = [
  ['shadow', /shadow/],
  ['border', /border|line|divider|outline|ring|separator|stroke|edge|rule/],
  ['icon', /icon|glyph|chevron|arrow|handle|grip|caret|check/],
  ['text', /text|ink|font|placeholder|label|caption|fg\b|-fg-|title|link/],
];
/** The job a Blok token name says it does. */
const partOfName = (name) => NAME_PARTS.find(([, re]) => re.test(name))?.[0] ?? null;
// Notion keeps soft shadows as they are in high contrast; only an outline ring changes.
const STRONGER = new Set(['text', 'icon', 'border']);
const roleOf = (path) => path.split('.').slice(-2).join('.');

/**
 * @typedef {{ theme: 'light' | 'dark', like: string, leaveOut?: boolean, part?: 'text' | 'icon' | 'border' | 'background' | 'shadow' }} ContrastOptions
 * @param {Array<{ name: string, path: string, light: string | null, dark: string | null, hcLight: string | null, hcDark: string | null }>} tokens - scripts/notion-colors.json entries
 * @param {Record<string, string>} [map] - Blok token → Notion plain name (scripts/blok-token-map.json)
 * @returns {{ color: (value: string, opts: ContrastOptions) => string, value: (css: string, opts: ContrastOptions) => string }}
 */
export const createContrastRule = (tokens, map = {}) => {
  const byName = new Map(tokens.map((token) => [token.name, token]));
  const pairs = [];

  for (const token of tokens) {
    for (const [theme, hcKey] of [['light', 'hcLight'], ['dark', 'hcDark']]) {
      const from = token[theme] && parseColor(token[theme]);
      const to = token[hcKey] && parseColor(token[hcKey]);

      if (!from || !to) {
        continue;
      }

      const [L, C, H, A] = toOklch(from);
      const [L2, C2, , A2] = toOklch(to);

      pairs.push({
        name: token.name, theme, role: roleOf(token.path), part: partOf(token.path), seeThrough: A < 1,
        L, C, H, A, dL: L2 - L, cr: C > 0.05 ? C2 / C : null, ar: A > 0 ? A2 / A : 1,
      });
    }
  }

  /** The typical real change of a part, from the pairs that do change. */
  const typical = (part, theme, seeThrough) => {
    const moving = pairs.filter((p) => p.part === part && p.theme === theme && p.seeThrough === seeThrough && (Math.abs(p.dL) > 0.01 || p.ar > 1.05));
    const pool = moving.length > 0 ? moving : pairs.filter((p) => p.part === part && p.theme === theme && (Math.abs(p.dL) > 0.01 || p.ar > 1.05));

    return { dL: median(pool.map((p) => p.dL)), cr: 1, ar: median(pool.map((p) => p.ar)) };
  };

  const change = (lch, theme, token, leaveOut, part) => {
    const own = !leaveOut && token && pairs.find((p) => p.name === token.name && p.theme === theme && p.part !== 'shadow');

    if (own && part !== 'shadow') {
      return { ...own, cr: own.cr ?? 1 };
    }

    const others = pairs.filter((p) => p.theme === theme && p.name !== token?.name);
    const role = token && part !== 'shadow' ? others.filter((p) => p.role === roleOf(token.path)) : [];
    const pool = role.length >= 2 ? role : others.filter((p) => p.part === part && p.seeThrough === (lch[3] < 1));
    const near = (pool.length > 0 ? pool : others)
      .map((p) => ({ p, d: Math.hypot(...lab(lch).map((v, i) => v - lab([p.L, p.C, p.H])[i])) }))
      .sort((x, y) => x.d - y.d)
      .slice(0, role.length >= 2 ? 3 : 5)
      .map(({ p }) => p);
    const ratios = near.map((p) => p.cr).filter((r) => r !== null);

    return { dL: median(near.map((p) => p.dL)), cr: ratios.length > 0 ? median(ratios) : 1, ar: median(near.map((p) => p.ar)) };
  };

  const apply = (lch, { dL, cr, ar }) => [Math.min(1, Math.max(0, lch[0] + dL)), lch[1] * cr, lch[2], Math.min(1, lch[3] * ar)];
  const moved = (a, b) => 100 * Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]), (a[3] - b[3]) * 0.5);

  /**
   * @param value - one color
   * @param opts - theme, `like` (a Notion plain name or a mapped Blok token), `leaveOut` (ignore the token's own pair)
   */
  const color = (value, { theme, like, leaveOut = false, part: asPart }) => {
    const rgba = parseColor(value);

    if (!rgba) {
      return value;
    }

    const direct = byName.get(like);
    const mapped = byName.get(map[like]);
    // A name that does not say its job takes the job of its mapped Notion token.
    const part = asPart ?? (direct ? partOf(direct.path) : partOfName(like) ?? (mapped ? partOf(mapped.path) : 'background'));
    // A mapped Notion token counts only when it does the same kind of job.
    const token = direct ?? (mapped && partOf(mapped.path) === part ? mapped : undefined);
    const hc = token && (theme === 'light' ? token.hcLight : token.hcDark);

    // The Notion token's own value maps to its own high-contrast value exactly.
    const normal = token?.[theme] ? parseColor(token[theme]) : null;

    if (!leaveOut && hc && normal && parseColor(hc) && toHex(normal) === toHex(rgba)) {
      return hc;
    }

    const lch = toOklch(rgba);
    let out = apply(lch, change(lch, theme, token, leaveOut, part));

    // Ink and lines always get stronger: at least their part's typical step.
    if (STRONGER.has(part) && !direct && moved(out, lch) < 2) {
      out = apply(lch, typical(part, theme, lch[3] < 1));
    }

    // ...and only toward contrast: lighter in dark, darker in light, never more see-through.
    if (STRONGER.has(part) && !direct) {
      out = [theme === 'dark' ? Math.max(out[0], lch[0]) : Math.min(out[0], lch[0]), out[1], out[2], Math.max(out[3], lch[3])];
    }

    return toHex(fromOklch(out));
  };

  /** Moves every color inside a CSS value (a shadow, a gradient) and keeps the rest. */
  const value = (css, opts) => {
    const token = byName.get(opts.like);
    const hc = token && (opts.theme === 'light' ? token.hcLight : token.hcDark);

    // A Notion shadow keeps Notion's own high-contrast shadow.
    if (!opts.leaveOut && hc && token[opts.theme] === css) {
      return hc;
    }

    if (!/\d(px|em|rem)?\s/.test(css) || parseColor(css)) {
      return css.replace(COLOR, (match) => color(match, opts));
    }

    // A shadow, layer by layer: a ring (no blur, some spread) is a line; a soft layer stays.
    return css.split(/,(?![^(]*\))/).map((layer) => {
      const lengths = layer.replace(COLOR, ' ').match(/-?\d*\.?\d+(px|em|rem)?/g) ?? [];
      const [, , blur = '0', spread = '0'] = lengths.map((n) => n.replace(/[a-z]+$/, ''));
      const ring = parseFloat(blur) === 0 && parseFloat(spread) > 0;

      return ring ? layer.replace(COLOR, (match) => color(match, { ...opts, part: 'border' })) : layer;
    }).join(',');
  };

  return { color, value };
};
