/**
 * Database surfaces take Notion's measured colours (USER 2026-10-21; audit in
 * docs/plans/2026-10-09-database-notion-parity/34-colour-audit-2026-10-21.md).
 * Text that fails WCAG AA at Notion's value keeps the nearest passing step.
 * Each part reads a token from src/styles/notion-colors.css; these resolve it.
 * jsdom has no CSS, so these read the source; the computed look is checked in a built page.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TOOLTIP_MUTED_INK } from '../../../src/components/modules/toolbar/tooltip';
import { columnAccent, HUE_ROLES, hueToken, type HueRole } from '../../../src/shared/hue-token';

import { normalizeColor, resolveColor, type NotionTheme } from './helpers/notion-color';

const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const database = read('database.css');
const tokens = read('tokens.css');
const notion = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8');
const boardView = readFileSync(resolve(__dirname, '../../../src/tools/database/database-board-view.ts'), 'utf8');

const value = (block: string, name: string): string | undefined =>
  block.match(new RegExp(`${name}: ([^;]+);`))?.[1].trim();

const ruleBody = (selector: string): string =>
  [ ...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

type Theme = 'light' | 'media' | 'attr';

const NOTION_THEME: Record<Theme, NotionTheme> = { light: 'light', media: 'system-dark', attr: 'dark' };

/** notion-colors.css theme blocks: light, system dark, forced dark. */
const NOTION_BLOCKS: Record<Theme, string> = (() => {
  const media = notion.indexOf('@media (prefers-color-scheme: dark)');
  const forced = notion.indexOf(':where([data-blok-theme="dark"]');
  const contrast = notion.indexOf(':where(:root[data-blok-theme="light"][data-blok-contrast="high"]');

  return { light: notion.slice(0, media), media: notion.slice(media, forced), attr: notion.slice(forced, contrast) };
})();

/** A token's colour in one theme. */
const color = (theme: Theme, name: string): string => resolveColor(`var(${name})`, NOTION_THEME[theme]);

/** A token's colour in light, system dark and forced dark. */
const themed = (name: string): { light: string; dark: string; attr: string } =>
  ({ light: color('light', name), dark: color('media', name), attr: color('attr', name) });

/** A shadow token's raw value in one theme. */
const shadow = (theme: Theme, name: string): string => {
  const found = value(NOTION_BLOCKS[theme], name);

  if (found === undefined) {
    throw new Error(`${name} is not declared in notion-colors.css`);
  }

  return found;
};

/** The first token a declaration reads. */
const tokenIn = (body: string, property: string): string =>
  body.match(new RegExp(`(?:^|[;\\s])${property}: [^;]*?var\\((--blok-[\\w-]+)`))?.[1] ?? '';

/** The token board-view.ts gives a coloured column's channel, e.g. `--_blok-group-accent` -> `text-accent`. */
const groupRole = (channel: string): string => {
  // The tint is computed once into `tint`, which the light card hover reuses.
  const set = channel === 'tint' ? 'const tint = ' : `'--_blok-group-${channel}', `;

  return boardView.match(new RegExp(`${set}hueToken\\(c, (?:c === 'default' \\? '[\\w-]+' : )?'([\\w-]+)'\\)`))?.[1] ?? '';
};

const asRole = (role: string): HueRole => {
  const found = HUE_ROLES.find((candidate) => candidate === role);

  if (found === undefined) {
    throw new Error(`board-view.ts sets no hue role "${role}"`);
  }

  return found;
};

/** The token a coloured column paints a channel with; the accent comes from columnAccent. */
const groupToken = (hue: string, channel: string): string =>
  (channel === 'accent' ? columnAccent(hue) : hueToken(hue, asRole(groupRole(channel)))).slice(4, -1);

/** The lightness step board-view.ts gives a coloured card's hover. */
const groupHoverStep = (): number => Number(boardView.match(/'--_blok-group-card-hover-dark', `hsl\(from \$\{hueToken\(c, 'fill-raised'\)\} h s calc\(l \+ var\(--blok-hover-dir\) \* var\(--blok-hover-mult\) \* ([\d.]+)\)/)?.[1]);

/** The lightness step a rule's `hsl(from var(--x) ... * N)` hover takes. */
const ruleStep = (body: string, property: string): number =>
  Number(body.match(new RegExp(`${property}: [^;]*calc\\(l \\+ var\\(--blok-hover-dir\\) \\* var\\(--blok-hover-mult\\) \\* ([\\d.]+)\\)`))?.[1]);

const channels = (css: string): number[] => {
  const match = normalizeColor(css).match(/rgba?\(([^)]+)\)/);

  if (match === null) {
    throw new Error(`not an rgb colour: ${css}`);
  }

  return match[1].split(',').map((part) => Number(part.trim()));
};

/** A colour as 8-bit channels. Notion's hex tokens cannot hold 0.03 exactly, so 0.031 and 0.03 are one byte. */
const bytes = (css: string): string => {
  const [r, g, b, a = 1] = channels(css);

  return `${r}, ${g}, ${b}, ${Math.round(a * 255)}`;
};

/** Shadow layers in order, as `x y blur spread | colour bytes`. */
const shadowLayers = (layers: string): string[] =>
  layers.split(/,(?![^(]*\))/).map((layer) => {
    const found = layer.match(/rgba?\([^)]+\)|#[0-9a-f]+/i)?.[0];

    if (found === undefined) {
      throw new Error(`no colour in shadow layer: ${layer}`);
    }

    const lengths = layer.replace(found, '').trim().split(/\s+/).map((length) => (length === '0px' ? '0' : length));

    return `${[...lengths, '0', '0', '0', '0'].slice(0, 4).join(' ')} | ${bytes(found)}`;
  });

const linear = (c: number): number => {
  const v = c / 255;

  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

const luminance = ([r, g, b]: number[]): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** Paints `top` (rgba allowed) over an opaque `base`. */
const over = (top: number[], base: number[]): number[] => {
  const alpha = top[3] ?? 1;

  return [0, 1, 2].map((i) => top[i] * alpha + base[i] * (1 - alpha));
};

const contrast = (ink: string, surface: number[]): number => {
  const a = luminance(over(channels(ink), surface));
  const b = luminance(surface);

  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

/** `hsl(from <rgb> h s calc(l + step))`, as the browser computes it. */
const shiftLightness = ([r, g, b]: number[], step: number): number[] => {
  const [rn, gn, bn] = [r, g, b].map((c) => c / 255);
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const hueOf = (): number => {
    if (d === 0) {
      return 0;
    }
    if (max === rn) {
      return ((gn - bn) / d + 6) % 6;
    }
    if (max === gn) {
      return (bn - rn) / d + 2;
    }

    return (rn - gn) / d + 4;
  };
  const hue = hueOf();
  const nl = Math.min(1, Math.max(0, l + step / 100));
  const c = (1 - Math.abs(2 * nl - 1)) * sat;
  const x = c * (1 - Math.abs((hue % 2) - 1));
  const m = nl - c / 2;
  const [r1, g1, b1] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hue) % 6];

  return [r1, g1, b1].map((v) => Math.round((v + m) * 255));
};

/** A token's hover: `step` lightness points toward contrast (darker in light, lighter in dark). */
const hovered = (theme: Theme, name: string, step: number): number[] =>
  shiftLightness(channels(color(theme, name)), theme === 'light' ? -step : step);

/** Each channel within 1 of the measured colour. */
const near = (actual: number[], measured: number[]): boolean => actual.every((c, i) => Math.abs(c - measured[i]) <= 1);

const WHITE = [255, 255, 255];
/** Blok's dark page #191919, and #1d1d1c, which hosts can keep by setting their own page fill. Inks must pass on both. */
const DARK_PAGES = [[25, 25, 25], [29, 29, 28]];
const LIGHT_HOVER = over([33, 27, 23, 0.051], WHITE);
const DARK_PAGE = [25, 25, 25];
const DARK_MENU = [37, 37, 37];
const DARK_CARD_HOVER = [38, 38, 38];

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('tooltips take Notion\'s look in both themes (research/26 §5, research/31 §1)', () => {
  const tooltip = readFileSync(resolve(__dirname, '../../../src/components/utils/tooltip.ts'), 'utf8');

  it.each<[string, Theme]>([
    ['light', 'light'],
    ['dark (media)', 'media'],
    ['dark (attribute)', 'attr'],
  ])('%s: bg rgb(44, 44, 43), ink rgb(240, 239, 237)', (_label, theme) => {
    expect(tooltip).toContain('bg-fill-accent');
    expect(tooltip).toContain('text-text-on-accent');
    expect(color(theme, '--blok-fill-accent')).toBe('rgb(44, 44, 43)');
    expect(color(theme, '--blok-text-on-accent')).toBe('rgb(240, 239, 237)');
  });

  it('the tooltip shadow is Notion\'s soft drop plus a 5% inner ring', () => {
    expect(value(tokens, '--shadow-tooltip')).toBe('0 4px 12px -2px rgba(0, 0, 0, 0.08), inset 0 0 0 1px rgba(255, 255, 255, 0.05)');
  });

  it('a hint\'s highlighted word uses the tooltip ink, and the lightbox shortcut the second-line ink', () => {
    const hint = readFileSync(resolve(__dirname, '../../../src/components/modules/toolbar/tooltip.ts'), 'utf8');
    const ui = readFileSync(resolve(__dirname, '../../../src/tools/image/ui.ts'), 'utf8');

    expect(hint).toContain("span.style.color = 'var(--blok-text-on-accent)';");
    // The lightbox tooltip is kept dark, so its soft ink is the dark one.
    expect(read('image.css')).toContain('.blok-image-lightbox-tooltip__shortcut { color: var(--blok-text-soft);');
    expect(ui).toContain("root.setAttribute(DATA_ATTR.themeScope, 'dark');");
    expect(color('attr', '--blok-text-soft')).toBe('rgb(173, 169, 163)');
  });

  it('the toolbox preview card, Notion\'s slash-menu hint, writes in the tooltip ink', () => {
    const preview = read('block-preview.css');

    expect(preview).toContain("[data-blok-interface='block-preview'] [data-blok-preview-card] { padding: var(--blok-preview-card-pad); border-radius: var(--blok-radius-surface); background: var(--blok-fill-accent); color: var(--blok-text-on-accent);");
  });

  it('a hint\'s second line is Notion\'s inverse secondary ink', () => {
    expect(TOOLTIP_MUTED_INK).toBe('var(--blok-text-on-accent-soft)');

    for (const theme of ['light', 'media', 'attr'] as const) {
      const ink = color(theme, '--blok-text-on-accent-soft');

      expect(ink).toBe('rgb(173, 169, 163)');
      expect(contrast(ink, [44, 44, 43])).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('database inks', () => {
  it('primary ink is Notion\'s in both themes', () => {
    expect(themed('--blok-text')).toEqual({ light: 'rgb(44, 44, 43)', dark: 'rgb(240, 239, 237)', attr: 'rgb(240, 239, 237)' });
  });

  it('secondary ink: Notion\'s 125,122,117 is 4.27:1 in light, so the AA step; dark is Notion\'s', () => {
    expect(contrast('rgb(125, 122, 117)', WHITE)).toBeLessThan(4.5);
    expect(themed('--blok-text-soft')).toEqual({ light: 'rgb(107, 106, 101)', dark: 'rgb(173, 169, 163)', attr: 'rgb(173, 169, 163)' });
  });

  it('tertiary ink fails AA at Notion\'s value in both themes, so both take the AA step', () => {
    expect(contrast('rgb(161, 158, 153)', WHITE)).toBeLessThan(4.5);
    expect(contrast('rgb(125, 122, 117)', DARK_PAGE)).toBeLessThan(4.5);
    expect(themed('--blok-text-faint')).toEqual({ light: 'rgb(112, 111, 108)', dark: 'rgb(155, 154, 151)', attr: 'rgb(155, 154, 151)' });
  });

  it('every step passes AA on the worst surface it sits on', () => {
    for (const name of ['--blok-text-soft', '--blok-text-faint']) {
      expect(contrast(color('light', name), LIGHT_HOVER)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color('media', name), DARK_CARD_HOVER)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color('media', name), DARK_MENU)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('hover fill is Notion\'s 0.051 in light and 0.055 white in dark', () => {
    expect(themed('--blok-fill-hover-overlay')).toEqual({ light: 'rgba(33, 27, 23, 0.051)', dark: 'rgba(255, 255, 255, 0.055)', attr: 'rgba(255, 255, 255, 0.055)' });
  });

  it('the database title is inked inline in the primary ink', () => {
    const tool = readFileSync(resolve(__dirname, '../../../src/tools/database/index.ts'), 'utf8');

    expect(tool).toContain("titleEl.style.color = 'var(--blok-text)';");
  });

  it('the database root paints its text in the primary ink, so cards, list rows and titles inherit it', () => {
    expect(ruleBody('[data-blok-database-wrapper]')).toContain('color: var(--blok-text)');
  });
});

describe('text that held a failing Notion value takes the AA step', () => {
  it.each([
    ['[data-blok-database-table-column-header]', '--blok-text-soft'],
    ['[data-blok-database-place-card] [data-blok-database-place-card-address]', '--blok-text-soft'],
    ['[data-blok-database-layout-section-empty]', '--blok-text-faint'],
    ['[data-blok-database-timeline-empty]', '--blok-text-faint'],
    ['[data-blok-database-drawer-prop-placeholder]', '--blok-text-faint'],
  ])('%s takes the AA step %s', (selector, step) => {
    expect(tokenIn(ruleBody(selector), 'color')).toBe(step);
  });

  // notion-spec-2 §21.9: calendar card values are 12/18 ink. calendar-card.png: the email, date and phone glyphs are rgb(44, 44, 43).
  it('calendar event values take the primary ink', () => {
    expect(ruleBody('[data-blok-database-calendar-event-property]')).toContain('color: var(--blok-text)');
  });

  it('the form respondent chip takes Notion\'s dark fill (research/36 §13); light is unmeasured', () => {
    expect(ruleBody('[data-blok-database-form-respondent]')).toContain('background-color: var(--blok-fill-soft-overlay)');
    expect(ruleBody('[data-blok-database-form-anonymous]')).toContain('background-color: var(--blok-fill-soft-overlay)');
    for (const theme of ['media', 'attr'] as const) {
      expect(near(over(channels(color(theme, '--blok-fill-soft-overlay')), DARK_PAGE), over([255, 255, 255, 0.03], DARK_PAGE))).toBe(true);
    }
  });

  it('reminder dates keep Notion\'s blue hue at a passing step', () => {
    const ink = tokenIn(ruleBody('[data-blok-database-cell="date"][data-reminder]'), 'color');

    expect(contrast('rgb(39, 131, 222)', WHITE)).toBeLessThan(4.5);
    expect(contrast(color('light', ink), WHITE)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('media', ink), [32, 32, 32])).toBeGreaterThanOrEqual(4.5);
  });

  it('the destructive outline button keeps a red at a passing step in light', () => {
    expect(contrast('rgb(229, 100, 88)', WHITE)).toBeLessThan(4.5);
    expect(contrast(color('light', '--blok-red-text-destructive'), LIGHT_HOVER)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('media', '--blok-red-text-destructive'), DARK_MENU)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('fills and lines that differed from Notion', () => {
  it('hover fills are Notion\'s 0.051 in light and 0.055 in dark', () => {
    for (const selector of ['[data-blok-database-view-toolbar] > button:hover', '[data-blok-database-place-view] [data-blok-database-place-clear]:hover']) {
      expect(tokenIn(ruleBody(selector), 'background-color')).toBe('--blok-fill-row-hover-overlay');
    }
    expect(color('light', '--blok-fill-row-hover-overlay')).toBe('rgba(33, 27, 23, 0.051)');
    expect(color('attr', '--blok-fill-row-hover-overlay')).toBe('rgba(255, 255, 255, 0.055)');
  });

  it('a checked checkbox is Notion\'s blue in both themes (research/07:75, 07:223)', () => {
    expect(ruleBody('[data-blok-database-checkbox][data-state="checked"]')).toContain('background-color: var(--blok-blue-fill-accent)');
    expect(themed('--blok-blue-fill-accent')).toEqual({ light: 'rgb(39, 131, 222)', dark: 'rgb(39, 131, 222)', attr: 'rgb(39, 131, 222)' });
  });

  it('a switch that is on stays Blok\'s blue', () => {
    // Notion measured rgb(39, 131, 222) (research/08:109); no token holds it — see the token audit lab.
    expect(color('light', '--blok-blue-fill-switch')).toBe('rgb(35, 131, 226)');
  });

  it('board: coloured columns take their tint and card ring from the hue\'s page overlay and soft line', () => {
    expect(groupRole('tint')).toBe('fill-page-overlay');
    expect(groupRole('ring')).toBe('line-soft-overlay');
  });

  it('board: light blue and green columns use the measured tint and card ring (research/21 §1f)', () => {
    expect(bytes(color('light', groupToken('blue', 'tint')))).toBe(bytes('rgba(0, 128, 213, 0.047)'));
    expect(bytes(color('light', groupToken('blue', 'ring')))).toBe(bytes('rgba(0, 124, 215, 0.094)'));
    expect(bytes(color('light', groupToken('green', 'tint')))).toBe(bytes('rgba(3, 87, 31, 0.035)'));
    expect(bytes(color('light', groupToken('green', 'ring')))).toBe(bytes('rgba(0, 100, 45, 0.09)'));
  });

  it('board: Notion\'s blue and green counts fail AA on their light tint', () => {
    expect(contrast('rgb(39, 131, 222)', over([0, 128, 213, 0.047], WHITE))).toBeLessThan(4.5);
    expect(contrast('rgb(70, 161, 113)', over([3, 87, 31, 0.035], WHITE))).toBeLessThan(4.5);
  });

  // findings-board B21: an AA step of Notion's hue, on the tint and under both hover fills ("+ New page", count, header buttons).
  it.each(['blue', 'green'])('board: the %s count passes AA on its light tint and under both hover fills', (hue) => {
    const tint = over(channels(color('light', groupToken(hue, 'tint'))), WHITE);
    const fills = [tint, over([55, 53, 47, 0.06], tint), over([33, 27, 23, 0.051], tint)];
    const ink = color('light', groupToken(hue, 'accent'));

    fills.forEach((fill) => expect(contrast(ink, fill), `${hue} ${ink}`).toBeGreaterThanOrEqual(4.5));
  });

  it('board: the default column looks like the plain (gray) column (research/08:72, 08:345, 08:347)', () => {
    expect(ruleBody('[data-blok-database-column]')).toContain('background-color: var(--_blok-group-tint, var(--blok-fill-soft-overlay))');
    expect(ruleBody('[data-blok-database-column-count]')).toContain('color: var(--_blok-group-accent, var(--blok-text-accent))');
    expect(database).toContain('var(--_blok-group-ring, var(--blok-line-soft-overlay)) 0 0 0 1px');
  });

  it('board: a hovered light card takes Notion\'s 3% warm wash (research/07:134)', () => {
    // A plain column's card hovers to the soft fill in light (database.css, --_blok-group-card-hover-light).
    expect(database).toContain('--_blok-group-card-hover-light: var(--blok-fill-soft-overlay)');
    expect(near(over(channels(color('light', '--blok-fill-soft-overlay')), WHITE), over([54, 29, 2, 0.031], WHITE))).toBe(true);
  });

  it('menus: the tab overflow list uses Notion\'s menu shadow in light', () => {
    expect(shadowLayers(shadow('light', '--blok-shadow-outline-lg')))
      .toEqual(shadowLayers('rgba(25, 25, 25, 0.05) 0 20px 24px, rgba(25, 25, 25, 0.027) 0 5px 8px, rgba(42, 28, 0, 0.07) 0 0 0 1px'));
  });

  it('menus: a field inside a panel is Notion\'s warm 3% fill in light (research/26 §4a)', () => {
    expect(bytes(color('light', '--blok-fill-soft-overlay'))).toBe(bytes('rgba(66, 35, 3, 0.03)'));
  });

  it('menus: the dark select editor head is Notion\'s 3% white (research/22 §4)', () => {
    expect(bytes(color('media', '--blok-token-input-menu-item-fill'))).toBe(bytes('rgba(255, 255, 255, 0.03)'));
    expect(bytes(color('attr', '--blok-token-input-menu-item-fill'))).toBe(bytes('rgba(255, 255, 255, 0.03)'));
  });

  it('dialogs: dark is the raised 32 surface with Notion\'s dialog shadow (research/26 §5a)', () => {
    const dialog = 'rgb(56, 56, 54) 0 0 0 1px, rgba(25, 25, 25, 0.64) 0 24px 48px, rgba(25, 25, 25, 0.56) 0 4px 12px';

    expect(color('media', '--blok-fill-raised')).toBe('rgb(32, 32, 32)');
    expect(color('attr', '--blok-fill-raised')).toBe('rgb(32, 32, 32)');
    expect(shadowLayers(shadow('media', '--blok-shadow-outline-scrim'))).toEqual(shadowLayers(dialog));
    expect(shadowLayers(shadow('attr', '--blok-shadow-outline-scrim'))).toEqual(shadowLayers(dialog));
  });

  it('templates and form answers use Notion\'s light lines (research/26 §2, research/21 §1k)', () => {
    expect(color('light', '--blok-line')).toBe('rgb(230, 229, 227)');
    expect(color('light', '--blok-line-soft')).toBe('rgb(240, 239, 237)');
  });

  // Both need the toolbar prefix: the toolbar's own `button` rule is more specific and painted them in primary ink.
  it('calendar prev / next chevrons are Notion\'s icon gray (research/07:171)', () => {
    expect(ruleBody('[data-blok-database-calendar-nav] [data-blok-database-calendar-prev]')).toContain('color: var(--blok-icon-soft)');
  });

  it('"Edit filters" and "No date (N)" are icon-gray words, so light takes the AA step (research/08:239, 21:139)', () => {
    expect(ruleBody('[data-blok-database-table-edit-filters]')).toContain('color: var(--blok-text-soft)');
    expect(ruleBody('[data-blok-database-view-toolbar] [data-blok-database-no-date-button]')).toContain('color: var(--blok-text-soft)');
  });

  it('timeline zoom, "+ New" and "Show table" labels are icon-gray text at the AA step (research/07:195)', () => {
    expect(ruleBody('[data-blok-database-timeline-toolbar] [data-blok-database-timeline-zoom]')).toContain('color: var(--blok-text-soft)');
  });

  // notion-motion.md Round 114 §1 #9 (r114-n-tl-closedpanel-ink.raw): the closed » is an icon, not text, so no AA step.
  it('the closed timeline » takes Notion\'s icon ink: 142 in light, 173 in dark', () => {
    expect(ruleBody('[data-blok-database-timeline-toolbar] [data-blok-database-timeline-table-toggle]:not([aria-pressed="true"])'))
      .toContain('color: var(--blok-icon-soft)');
    expect(themed('--blok-icon-soft')).toEqual({ light: 'rgb(142, 139, 134)', dark: 'rgb(173, 169, 163)', attr: 'rgb(173, 169, 163)' });
    // WCAG 1.4.11: an icon needs 3:1.
    expect(contrast('rgb(142, 139, 134)', WHITE)).toBeGreaterThanOrEqual(3);
  });
});

describe('pass 2: research/33 §4 colour dump', () => {
  const both = (name: string, dark: string): void => {
    expect(bytes(color('media', name))).toBe(bytes(dark));
    expect(bytes(color('attr', name))).toBe(bytes(dark));
  };

  it.each([
    ['orange', 'rgba(186, 72, 3, 0.043)', 'rgba(224, 101, 1, 0.13)', 'rgba(254, 139, 71, 0.043)', 'rgba(255, 134, 51, 0.157)'],
    ['purple', 'rgba(98, 3, 161, 0.03)', 'rgba(102, 0, 178, 0.08)', 'rgba(196, 101, 253, 0.05)', 'rgba(201, 122, 255, 0.165)'],
    ['pink', 'rgba(161, 3, 66, 0.03)', 'rgba(197, 0, 93, 0.086)', 'rgba(255, 78, 149, 0.055)', 'rgba(255, 104, 171, 0.165)'],
    ['red', 'rgba(199, 3, 3, 0.035)', 'rgba(223, 22, 0, 0.094)', 'rgba(251, 107, 107, 0.047)', 'rgba(255, 106, 94, 0.173)'],
  ])('board: the %s column takes Notion\'s tint and card ring in both themes', (hue, lightBg, lightRing, darkBg, darkRing) => {
    expect(bytes(color('light', groupToken(hue, 'tint')))).toBe(bytes(lightBg));
    expect(bytes(color('light', groupToken(hue, 'ring')))).toBe(bytes(lightRing));
    both(groupToken(hue, 'tint'), darkBg);
    both(groupToken(hue, 'ring'), darkRing);
  });

  it('board: the brown card ring is Notion\'s', () => {
    expect(color('light', groupToken('brown', 'ring'))).toBe('rgba(139, 46, 0, 0.086)');
    both(groupToken('brown', 'ring'), 'rgba(255, 174, 122, 0.133)');
  });

  // Worst surfaces: the hovered count (tint and the 0.055 hover over each dark page) and, where measured,
  // the hovered "+ New" row, which takes the hovered card's fill (research/36 §11).
  const DARK_ADD_HOVER = (tint: number[]): number[][] => DARK_PAGES.map((page) => over([255, 255, 255, 0.055], over(tint, page)));
  const DARK_ROW_HOVER: Record<string, number[]> = { red: [73, 44, 42] };
  const darkSurfaces = (hue: string, tint: number[]): number[][] => [...DARK_ADD_HOVER(tint), ...(hue in DARK_ROW_HOVER ? [DARK_ROW_HOVER[hue]] : [])];
  const passesAll = (ink: string, surfaces: number[][]): boolean => surfaces.every((surface) => contrast(ink, surface) >= 4.5);

  it.each([
    ['orange', [213, 128, 59], [254, 139, 71, 0.043]],
    ['purple', [181, 119, 214], [196, 101, 253, 0.05]],
    ['red', [229, 100, 88], [251, 107, 107, 0.047]],
    ['blue', [39, 131, 222], [41, 139, 253, 0.063]],
    ['green', [70, 161, 113], [83, 255, 140, 0.035]],
    ['brown', [182, 137, 101], [253, 158, 101, 0.05]],
    ['pink', [219, 105, 153], [255, 78, 149, 0.055]],
  ])('board: Notion\'s %s dot ink fails AA as a dark count, so the count takes a passing step', (hue, dot, darkTint) => {
    expect(passesAll(`rgb(${dot.join(', ')})`, darkSurfaces(hue, darkTint))).toBe(false);
    for (const theme of ['media', 'attr'] as const) {
      expect(passesAll(color(theme, groupToken(hue, 'accent')), darkSurfaces(hue, darkTint))).toBe(true);
    }
  });

  it('board: dark cards in yellow and red columns take Notion\'s tinted card', () => {
    expect(groupRole('card')).toBe('fill-raised');
    both('--blok-yellow-fill-raised', 'rgb(55, 51, 37)');
    both('--blok-red-fill-raised', 'rgb(65, 39, 37)');
    expect(hovered('media', '--blok-yellow-fill-raised', groupHoverStep())).toEqual([63, 58, 42]);
    expect(hovered('media', '--blok-red-fill-raised', groupHoverStep())).toEqual([73, 44, 42]);
  });

  it('board: a light red card hovers to Notion\'s red wash (research/36 §1.1)', () => {
    // A light card hovers to its column's tint (board-view.ts sets --_blok-group-card-hover-light to it).
    expect(near(over(channels(color('light', groupToken('red', 'tint'))), WHITE), over([186, 3, 3, 0.035], WHITE))).toBe(true);
    expect(color('light', groupToken('red', 'tint'))).toBe('rgba(199, 3, 3, 0.035)');
    both(groupToken('red', 'tint'), 'rgba(251, 107, 107, 0.047)');
  });

  it.each([
    ['brown', 'rgb(182, 137, 101)'],
    ['orange', 'rgb(213, 128, 59)'],
    ['yellow', 'rgb(216, 163, 47)'],
    ['purple', 'rgb(181, 119, 214)'],
    ['pink', 'rgb(219, 105, 153)'],
    ['red', 'rgb(229, 100, 88)'],
  ])('status: the %s dot is Notion\'s, the same in both themes', (hue, dot) => {
    const token = tokenIn(ruleBody(`[data-blok-database-option-pill][data-status-group][data-color="${hue}"]::before`), 'background-color');

    expect(token).toBe(`--blok-${hue}-icon-accent`);
    expect(themed(token)).toEqual({ light: dot, dark: dot, attr: dot });
  });

  it('pressed: header cells and toolbar icons darken to Notion\'s pressed fill, twice the hover', () => {
    const pressed = (theme: Theme): string => {
      const [r, g, b, a] = channels(color(theme, '--blok-fill-hover-overlay'));

      return bytes(`rgba(${r}, ${g}, ${b}, ${a * 2})`);
    };

    expect([pressed('light'), pressed('media'), pressed('attr')]).toEqual(['rgba(33, 27, 23, 0.102)', 'rgba(255, 255, 255, 0.11)', 'rgba(255, 255, 255, 0.11)'].map(bytes));
    expect(ruleBody('[data-blok-database-table-column-header]:active')).toContain('--_blok-database-header-tint: rgb(from var(--blok-fill-row-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2)))');
    expect(ruleBody('[data-blok-database-view-toolbar] > button:active')).toContain('background-color: rgb(from var(--blok-fill-row-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2)))');
  });

  // r19 db-gallery-card-reorder: rgba(55, 53, 47, 0.04) on white, rgb(47, 47, 47) in dark.
  it('hover: a gallery card takes Notion\'s fill in both themes', () => {
    const steps = [...readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf8').matchAll(/--_blok-gallery-hover-step: (\d+);/g)].map((m) => Number(m[1]));

    expect(steps).toEqual([3, 6, 6]);
    expect(ruleBody('[data-blok-database-gallery-card]:hover')).toContain('* var(--_blok-gallery-hover-step)');
    expect(hovered('light', '--blok-fill-raised', 3)).toEqual([247, 247, 247]);
    expect(hovered('media', '--blok-fill-raised', 6)).toEqual([47, 47, 47]);
  });

  it('pressed: a gallery card takes the press of its own fill', () => {
    const body = ruleBody('[data-blok-database-gallery-card]:active');
    const step = ruleStep(body, 'background-color');

    expect(body).toContain('background-color: hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 10) / alpha)');
    // Notion measured rgba(55, 53, 47, 0.06) over white light, rgb(37, 37, 37) dark (research/33 §4); no token holds it — see the token audit lab.
    expect(hovered('light', '--blok-fill-raised', step)).toEqual([230, 230, 230]);
    expect(hovered('media', '--blok-fill-raised', step)).toEqual([58, 58, 58]);
  });

  it('calendar: the dark today digit is Notion\'s black, which passes AA where white does not', () => {
    const today = [229, 100, 88];

    expect(contrast('rgb(255, 255, 255)', today)).toBeLessThan(4.5);
    expect(contrast('rgb(0, 0, 0)', today)).toBeGreaterThanOrEqual(4.5);
    expect(themed('--blok-white')).toEqual({ light: 'rgb(255, 255, 255)', dark: 'rgb(0, 0, 0)', attr: 'rgb(0, 0, 0)' });
    expect(ruleBody('[data-blok-database-calendar-day][data-today] [data-blok-database-calendar-day-number]')).toContain('color: var(--blok-white)');
  });

  it('row page: the line under the properties is the soft divider', () => {
    expect(ruleBody('[data-blok-database-drawer] hr')).toContain('border-top: 1px solid var(--blok-line-soft-overlay)');
    const line = themed('--blok-line-soft-overlay');

    // Notion measured rgba(55, 53, 47, 0.09) light, rgba(255, 255, 255, 0.094) dark (research/33 §4); no token holds it — see the token audit lab.
    expect([line.light, line.dark, line.attr].map(bytes)).toEqual(['#2a1c0012', '#fffff315', '#fffff315'].map(bytes));
  });

  // Notion rings the picked tile in blue (research/33 §3.2); the no-blue law keeps Blok's ink ring.
  it('card layout: the picked tile has an ink ring, not blue, and an ink label', () => {
    const picked = ruleBody('[data-blok-database-card-layout-tile][aria-pressed="true"] [data-blok-database-card-layout-drawing]');

    expect(picked).toContain('outline: 2px solid var(--blok-text)');
    expect(picked).not.toMatch(/39, 131, 222|35, 131, 226|focus|blue/);
    expect(ruleBody('[data-blok-database-card-layout-tile][aria-pressed="true"]')).toContain('color: var(--blok-text)');
  });
});

describe('round 13: research/35 §1.1-§1.3, §1.8', () => {
  const both = (name: string, dark: string): void => {
    expect(bytes(color('media', name))).toBe(bytes(dark));
    expect(bytes(color('attr', name))).toBe(bytes(dark));
  };
  const LIGHT_TINT = over([66, 35, 3, 0.03], WHITE);
  const DARK_TINTS = DARK_PAGES.map((page) => over([252, 252, 252, 0.03], page));
  // Worst surfaces: the hovered "+ New" row and the hovered count button.
  const LIGHT_SURFACES = [over([54, 29, 2, 0.031], LIGHT_TINT), over([33, 27, 23, 0.051], LIGHT_TINT)];
  // research/36 §11: a hovered gray "+ New" row is the hovered card, 50,50,49.
  const DARK_SURFACES = [...DARK_TINTS.map((tint) => over([255, 255, 255, 0.055], tint)), [50, 50, 49]];
  const passes = (ink: string, surfaces: number[][]): boolean => surfaces.every((s) => contrast(ink, s) >= 4.5);

  it('board: a gray column keeps the plain tint and ring', () => {
    expect(themed(groupToken('gray', 'tint'))).toEqual(themed('--blok-fill-soft-overlay'));
    expect(themed(groupToken('gray', 'ring'))).toEqual(themed('--blok-line-soft-overlay'));
  });

  it('board: Notion\'s gray count 142,139,134 fails AA in both themes, so the count takes a passing step', () => {
    expect(passes('rgb(142, 139, 134)', LIGHT_SURFACES)).toBe(false);
    expect(passes('rgb(142, 139, 134)', DARK_SURFACES)).toBe(false);
    expect(passes(color('light', groupToken('gray', 'accent')), LIGHT_SURFACES)).toBe(true);
    expect(passes(color('media', groupToken('gray', 'accent')), DARK_SURFACES)).toBe(true);
  });

  it('board: the default column keeps Notion\'s 95,94,89 / 188,186,182 count', () => {
    expect(themed('--blok-text-accent')).toEqual({ light: 'rgb(95, 94, 89)', dark: 'rgb(188, 186, 182)', attr: 'rgb(188, 186, 182)' });
  });

  it('board: dark gray cards are 44,44,43 and hover to 50,50,49; light gray cards stay white', () => {
    both('--blok-gray-fill-raised', 'rgb(44, 44, 43)');
    expect(hovered('media', '--blok-gray-fill-raised', groupHoverStep())).toEqual([50, 50, 49]);
    expect(color('light', '--blok-gray-fill-raised')).toBe('rgb(255, 255, 255)');
  });

  it('board: default cards are white / 32 and hover to Notion\'s translucent wash / 38', () => {
    const step = ruleStep(ruleBody('[data-blok-database-card]:hover'), 'background-color');

    expect(themed('--blok-fill-raised')).toEqual({ light: 'rgb(255, 255, 255)', dark: 'rgb(32, 32, 32)', attr: 'rgb(32, 32, 32)' });
    // A plain column's card hovers to the soft fill in light (database.css, --_blok-group-card-hover-light).
    expect(database).toContain('--_blok-group-card-hover-light: var(--blok-fill-soft-overlay)');
    expect(near(over(channels(color('light', '--blok-fill-soft-overlay')), WHITE), over([54, 29, 2, 0.031], WHITE))).toBe(true);
    expect(hovered('media', '--blok-fill-raised', step)).toEqual([38, 38, 38]);
  });

  it('board: a yellow card hovers to Notion\'s yellow wash in light and 63,58,42 in dark', () => {
    expect(near(over(channels(color('light', groupToken('yellow', 'tint'))), WHITE), over([194, 164, 0, 0.063], WHITE))).toBe(true);
    expect(hovered('media', '--blok-yellow-fill-raised', groupHoverStep())).toEqual([63, 58, 42]);
  });

  it('board: a picked card keeps its column\'s hover fill', () => {
    expect(ruleBody('[data-blok-database-card-active]')).toContain('background-color: var(--_blok-group-card-hover, hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 2.5) / alpha))');
  });

  it('toolbar: Filter and Sort hover to 0.051 / 0.055 and press to double', () => {
    expect(ruleBody('[data-blok-database-view-toolbar] > button:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(themed('--blok-fill-hover-overlay')).toEqual({ light: 'rgba(33, 27, 23, 0.051)', dark: 'rgba(255, 255, 255, 0.055)', attr: 'rgba(255, 255, 255, 0.055)' });
    expect(ruleBody('[data-blok-database-view-toolbar] > button:active')).toContain('background-color: rgb(from var(--blok-fill-row-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2)))');
  });

  // Notion's blue fails AA under its words (rest 3.67, light hover 4.37, dark hover 3.15, dark pressed 2.73).
  // Blok keeps an AA step and Notion's direction: light darkens on hover and press, dark lightens.
  it('toolbar: "New" and its chevron darken on hover and press in light, lighten in dark, all AA', () => {
    const button = ruleBody('[data-blok-database-new] > button');
    const text = color('light', tokenIn(button, 'color'));
    const fill = tokenIn(button, 'background-color');
    // The hover function with a cap: a dark hover lightens at most the second number.
    const cappedStep = (state: string): [number, number] => {
      const match = ruleBody(`[data-blok-database-new] > button:${state}`)
        .match(/calc\(l \+ min\(var\(--blok-hover-dir\) \* var\(--blok-hover-mult\) \* ([\d.]+), ([\d.]+)\)\)/);

      return [Number(match?.[1]), Number(match?.[2])];
    };
    const step = (theme: Theme, [own, cap]: [number, number]): number => (theme === 'light' ? own : Math.min(own, cap));
    const [hoverStep, pressStep] = [cappedStep('hover'), cappedStep('active')];
    const states = (theme: Theme): number[] => [channels(color(theme, fill)), hovered(theme, fill, step(theme, hoverStep)), hovered(theme, fill, step(theme, pressStep))]
      .map((rgb) => {
        expect(contrast(text, rgb)).toBeGreaterThanOrEqual(4.5);

        return luminance(rgb);
      });

    // Notion's own words, rgb(243, 249, 253), on its blue.
    expect(contrast('rgb(243, 249, 253)', [31, 118, 204])).toBeLessThan(4.5);

    const [lightRest, lightHover, lightPressed] = states('light');
    const [darkRest, darkHover, darkPressed] = states('media');

    expect(lightHover).toBeLessThan(lightRest);
    expect(lightPressed).toBeLessThan(lightHover);
    expect(darkHover).toBeGreaterThan(darkRest);
    expect(darkPressed).toBeGreaterThanOrEqual(darkHover);
    expect(ruleBody('[data-blok-database-new] > button:active')).toContain('background-color: hsl(from var(--blok-blue-fill-button) h s calc(l + min(var(--blok-hover-dir) * var(--blok-hover-mult) * 10, 2.5)) / alpha)');
  });

  const MORE = "[data-blok-popover][data-blok-popover-custom-class~='blok-database-menu'] [data-blok-popover-item-more]";

  it('template "…": Notion\'s icon gray glyph (a non-text 3:1 icon), the menu hover fill, double when pressed', () => {
    expect(ruleBody(MORE)).toContain('color: var(--blok-icon-soft)');
    expect(themed('--blok-icon-soft')).toEqual({ light: 'rgb(142, 139, 134)', dark: 'rgb(173, 169, 163)', attr: 'rgb(173, 169, 163)' });
    expect(contrast('rgb(142, 139, 134)', WHITE)).toBeGreaterThanOrEqual(3);
    expect(ruleBody(`${MORE}:active`)).toContain('background-color: rgb(from var(--blok-fill-row-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2)))');
  });

  it('template "…": keeps its hover fill while its submenu is open', () => {
    expect(ruleBody("[data-blok-popover][data-blok-popover-custom-class~='blok-database-menu'] [aria-expanded=\"true\"] > [data-blok-popover-item-more]"))
      .toContain('background-color: var(--blok-fill-hover-overlay)');
  });

  // The shared menu rule sizes the rows (CLAUDE.md "Menu geometry mantra"); a fork here would win over it.
  it('leaves the templates menu\'s rows, and every database menu\'s, to the shared menu geometry', () => {
    const ROW = '[data-blok-database-template-menu] > [data-blok-popover-container] [data-blok-popover-item]';

    expect(ruleBody(ROW)).not.toMatch(/height|padding/);
    expect(ruleBody("[data-blok-popover][data-blok-popover-custom-class~='blok-database-menu'] [data-blok-popover-item]")).not.toMatch(/height|padding/);
  });

  // notion-motion.md Round 27 §3: "+ New template" reads in the header's gray, its plus in the icon gray 142,139,134.
  it('"New template" is gray: secondary text, gray plus', () => {
    const ADD = "[data-blok-database-template-menu] [data-blok-item-name='template-add']";

    expect(ruleBody(ADD)).toContain('color: var(--blok-text-soft)');
    expect(ruleBody(`${ADD} [data-blok-popover-item-icon]`)).toContain('color: var(--blok-icon-soft)');
  });

  // r27-newchev-anat.raw: the text is 14px 400 on a 16.8 line.
  it('"New template" sets its text 14px 400 on a 16.8 line', () => {
    const ADD = "[data-blok-database-template-menu] [data-blok-item-name='template-add']";

    expect(ruleBody(`${ADD} [data-blok-popover-item-title]`)).toContain('font-size: 14px');
    expect(ruleBody(`${ADD} [data-blok-popover-item-title]`)).toContain('font-weight: 400');
    expect(ruleBody(`${ADD} [data-blok-popover-item-title]`)).toContain('line-height: 16.8px');
  });
});

describe('research/35 §9 and 36 §7: the place editor after a pick', () => {
  const LINK = '[data-blok-database-place-view-map] + [data-blok-database-place-google-maps]';

  it('"Open in Google Maps" sits on white with a raised shadow in light, and on 25,25,25 in dark', () => {
    expect(themed('--blok-fill-page')).toEqual({ light: 'rgb(255, 255, 255)', dark: 'rgb(25, 25, 25)', attr: 'rgb(25, 25, 25)' });
    expect(ruleBody(LINK)).toContain('background-color: var(--blok-fill-page)');
    expect(ruleBody(LINK)).toContain('box-shadow: var(--blok-shadow-outline-md)');
    // research/37 §4.2: in dark a 1px ring and a soft drop.
    expect(shadowLayers(shadow('light', '--blok-shadow-outline-md'))).toEqual(shadowLayers('rgba(25, 25, 25, 0.027) 0 8px 12px, rgba(25, 25, 25, 0.027) 0 2px 6px, rgba(42, 28, 0, 0.07) 0 0 0 1px'));
    for (const theme of ['media', 'attr'] as const) {
      expect(shadowLayers(shadow(theme, '--blok-shadow-outline-md'))).toEqual(shadowLayers('rgb(56, 56, 54) 0 0 0 1px, rgba(25, 25, 25, 0.08) 0 4px 12px -2px'));
    }
  });

  it('"Open in Google Maps" draws its glyph 142,139,134 and hovers to its own fill\'s hover', () => {
    expect(ruleBody(`${LINK} svg`)).toContain('color: var(--blok-icon-soft)');
    expect(ruleBody(`${LINK}:hover`)).toContain('background-color: hsl(from var(--blok-fill-page) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 5) / alpha)');
    // research/37 §4.2: dark glyph 173,169,163; hover lightens 25 to 38.
    const step = ruleStep(ruleBody(`${LINK}:hover`), 'background-color');

    expect(themed('--blok-icon-soft')).toEqual({ light: 'rgb(142, 139, 134)', dark: 'rgb(173, 169, 163)', attr: 'rgb(173, 169, 163)' });
    // Notion measured rgb(244, 243, 243) light (research/37 §4.2); no token holds it — see the token audit lab.
    expect(hovered('light', '--blok-fill-page', step)).toEqual([242, 242, 242]);
    expect(hovered('media', '--blok-fill-page', step)).toEqual([38, 38, 38]);
    // A glyph needs 3:1, at rest and on hover, in both themes.
    expect(contrast('rgb(142, 139, 134)', [242, 242, 242])).toBeGreaterThanOrEqual(3);
    expect(contrast('rgb(173, 169, 163)', [25, 25, 25])).toBeGreaterThanOrEqual(3);
    expect(contrast('rgb(173, 169, 163)', [38, 38, 38])).toBeGreaterThanOrEqual(3);
  });

  it('"Open in Google Maps" sits 8px from the map\'s end and 10px from its bottom', () => {
    // The map is inset 4px inside the view, which positions the link.
    expect(ruleBody(LINK)).toContain('inset-block-end: calc(var(--blok-space-1) + var(--blok-space-2-5))');
    expect(ruleBody(LINK)).toContain('inset-inline-end: calc(var(--blok-space-1) + var(--blok-space-2))');
  });

  it('notion-spec-2 §19.18: the place sits in a 37px bar on 249,248,247 with 6px top corners and 4px padding', () => {
    const BAR = '[data-blok-database-place-view] > [data-blok-database-place-head]';

    expect(color('light', '--blok-fill-soft')).toBe('rgb(249, 248, 247)');
    expect(ruleBody(BAR)).toContain('background-color: var(--blok-fill-soft)');
    expect(ruleBody(BAR)).toContain('block-size: 37px');
    expect(ruleBody(BAR)).toContain('padding: var(--blok-space-1)');
    expect(ruleBody(BAR)).toContain('border-start-start-radius: var(--blok-radius-control)');
    expect(ruleBody(BAR)).toContain('border-start-end-radius: var(--blok-radius-control)');
  });

  it('notion-spec-2 §19.18: the address chip is 20 tall, 12/14.4, 4px corners, padding 0 6px, on 33,27,23 at 5.1%, at most 198 wide and cut with "…"', () => {
    const CHIP = '[data-blok-database-place-view] [data-blok-database-place-chip]';

    expect(ruleBody(CHIP)).toContain('font-size: 12px');
    expect(ruleBody(CHIP)).toContain('line-height: 14.4px');
    expect(ruleBody(CHIP)).toContain('padding: 0 var(--blok-space-1-5)');
    expect(ruleBody(CHIP)).toContain('max-inline-size: 198px');
    expect(ruleBody(CHIP)).toContain('background-color: var(--blok-fill-hover-overlay)');
    expect(color('light', '--blok-fill-hover-overlay')).toBe('rgba(33, 27, 23, 0.051)');
    expect(ruleBody('[data-blok-database-place-view] [data-blok-database-place-name]')).toContain('text-overflow: ellipsis');
  });

  // side-by-side-3 #11: in notion-live-3/place-editor.png the chip's "Eiffel Tower Ln, Paris, TN 3…" inks 182px, the width of that text at 14px (12px gives 161).
  it('draws the address in the chip at 14px, though the chip box reads 12/14.4', () => {
    expect(ruleBody('[data-blok-database-place-view] [data-blok-database-place-name]')).toContain('font-size: 14px');
  });

  it('notion-spec-2 §19.18: the hover card is a white menu surface with floating-card corners and the menu shadow', () => {
    const CARD = '[data-blok-database-place-card]';

    expect(ruleBody(CARD)).toContain('background-color: var(--blok-popover-fill)');
    expect(ruleBody(CARD)).toContain('border-radius: var(--blok-radius-surface)');
    expect(ruleBody(CARD)).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(shadowLayers(shadow('light', '--blok-shadow-outline-lg')))
      .toEqual(shadowLayers('rgba(25, 25, 25, 0.05) 0 20px 24px, rgba(25, 25, 25, 0.027) 0 5px 8px, rgba(42, 28, 0, 0.07) 0 0 0 1px'));
  });

  it('notion-live-3 hover-16, research/20 35-place-cell-hovercard: the card hugs its text with 12px sides (216 at least), the name 14/20 bold over a 12/16 grey address, and a 168-tall map nested in the card bottom corners', () => {
    const CARD = '[data-blok-database-place-card]';

    expect(ruleBody(CARD)).toContain('inline-size: max-content');
    expect(ruleBody(CARD)).toContain('min-inline-size: 216px');
    expect(ruleBody(CARD)).toContain('padding: var(--blok-space-2-5) var(--blok-space-3) var(--blok-space-2)');
    expect(ruleBody(CARD)).not.toContain('inline-size: 284px');
    expect(ruleBody(`${CARD} [data-blok-database-place-card-name]`)).toContain('font-size: 14px');
    expect(ruleBody(`${CARD} [data-blok-database-place-card-name]`)).toContain('line-height: 20px');
    expect(ruleBody(`${CARD} [data-blok-database-place-card-name]`)).toContain('font-weight: 600');
    expect(ruleBody(`${CARD} [data-blok-database-place-card-address]`)).toContain('color: var(--blok-text-soft)');
    expect(ruleBody(`${CARD} [data-blok-database-place-card-map]`)).toContain('block-size: 168px');
    expect(ruleBody(`${CARD} [data-blok-database-place-card-map]`)).toContain('margin-block-start: var(--blok-space-2)');
    expect(ruleBody(`${CARD} [data-blok-database-place-card-map]`)).toContain('border-radius: var(--blok-radius-control-lg)');
  });

  it('notion-spec-2 §18.2, notion-live-3 created-by-editor: the profile card is 280x84, 10px corners, the menu shadow, a 56px round avatar 12px in, the name 14/24 bold 12px after it', () => {
    const CARD = '[data-blok-database-person-card]';

    expect(ruleBody(CARD)).toContain('inline-size: 280px');
    expect(ruleBody(CARD)).toContain('min-block-size: 84px');
    expect(ruleBody(CARD)).toContain('padding: var(--blok-space-3-5) var(--blok-space-3)');
    expect(ruleBody(CARD)).toContain('gap: var(--blok-space-3)');
    expect(ruleBody(CARD)).toContain('border-radius: var(--blok-radius-surface)');
    expect(ruleBody(CARD)).toContain('background-color: var(--blok-popover-fill)');
    expect(ruleBody(CARD)).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(ruleBody(`${CARD} [data-blok-database-person-card-avatar]`)).toContain('inline-size: 56px');
    expect(ruleBody(`${CARD} [data-blok-database-person-card-avatar]`)).toContain('block-size: 56px');
    expect(ruleBody(`${CARD} [data-blok-database-person-card-avatar]`)).toContain('border-radius: 50%');
    expect(ruleBody(`${CARD} [data-blok-database-person-card-name]`)).toContain('font-size: 14px');
    expect(ruleBody(`${CARD} [data-blok-database-person-card-name]`)).toContain('line-height: 24px');
    expect(ruleBody(`${CARD} [data-blok-database-person-card-name]`)).toContain('font-weight: 600');
  });

  it('the × takes Notion\'s icon grey: 142,139,134 light, 173,169,163 dark', () => {
    expect(ruleBody('[data-blok-database-place-view] [data-blok-database-place-clear]')).toContain('color: var(--blok-icon-soft)');
    expect(themed('--blok-icon-soft')).toEqual({ light: 'rgb(142, 139, 134)', dark: 'rgb(173, 169, 163)', attr: 'rgb(173, 169, 163)' });
    expect(contrast('rgb(142, 139, 134)', LIGHT_HOVER)).toBeGreaterThanOrEqual(3);
    expect(ruleBody('[data-blok-database-place-view] [data-blok-database-place-clear]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });
});

// notion-spec-2 §11: Notion rings every colour swatch (Color list, Color value, option colour menu)
// with 1px of its own colour: the fill itself in light (Default takes Gray's), a fainter step in dark.
describe('colour swatch ring', () => {
  const DARK_RING: Record<string, string> = {
    default: 'rgba(255, 255, 235, 0.1)',
    gray: 'rgba(255, 255, 235, 0.1)',
    brown: 'rgba(255, 177, 129, 0.192)',
    orange: 'rgba(255, 147, 75, 0.28)',
    yellow: 'rgba(255, 205, 75, 0.24)',
    green: 'rgba(108, 255, 172, 0.157)',
    blue: 'rgba(67, 155, 255, 0.24)',
    purple: 'rgba(200, 125, 255, 0.2)',
    pink: 'rgba(255, 103, 177, 0.23)',
    red: 'rgba(255, 104, 92, 0.24)',
  };

  it.each(Object.keys(DARK_RING))('rings %s in its own colour, light and dark', (hue) => {
    const ring = tokenIn(ruleBody(`[data-blok-database-option-swatch][data-color="${hue}"]`), 'box-shadow');
    const fill = tokenIn(ruleBody(`[data-blok-database-option-swatch][data-color="${hue === 'default' ? 'gray' : hue}"]`), 'background-color');

    expect(ring).toMatch(/-line-overlay$/);
    // Light: the ring is the swatch's own fill.
    expect(color('light', ring)).toBe(color('light', fill));
    expect(bytes(color('media', ring))).toBe(bytes(DARK_RING[hue]));
    expect(bytes(color('attr', ring))).toBe(bytes(DARK_RING[hue]));
  });
});

// notion-spec-2 §11, §12: the Color button keeps Notion's hover fill while its list is open.
describe('the Color dropdown button', () => {
  it.each([
    "[data-blok-popover][data-blok-popover-custom-class~='blok-database-row-page-menu'] [data-blok-popover-item][data-blok-item-name=\"color\"][data-blok-popover-item-children-open] [data-blok-popover-item-dropdown-button]",
    "[data-blok-popover][data-blok-popover-custom-class~='blok-database-header-menu'] [data-blok-popover][data-blok-nested] [data-blok-popover-item][data-blok-item-name=\"color\"][data-blok-popover-item-children-open] [data-blok-popover-item-dropdown-button]",
  ])('fills with the database hover fill while open: %s', (selector) => {
    expect(ruleBody(selector)).toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });
});
