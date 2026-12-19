/**
 * Table chrome in dark against Notion's measured dark values (research/21 §1).
 * jsdom has no CSS, so these read the authored source; the computed look is
 * pinned in test/playwright/tests/database/database-dark-table-chrome.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { normalizeColor, resolveThemed } from './helpers/notion-color';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const ruleBody = (selector: string): string =>
  [ ...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

/** A color with its alpha as the byte CSS stores: Notion's 8-digit hex can't hold 0.1, so 0.1 and #…1a compare equal. */
const byteColor = (color: string): string => {
  const [r, g, b, a = '1'] = normalizeColor(color).match(/[\d.]+/g) ?? [];

  return `${r}, ${g}, ${b}, ${Math.round(Number(a) * 255)}`;
};

const notion = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

/** A shadow's layers as color byte and four lengths; a var(--blok-...) is looked up in notion-colors.css for `theme`. */
const shadowLayers = (value: string, theme: number): string[] => {
  const reference = /^var\((--blok-[\w-]+)\)$/.exec(value);
  // Light, system dark, forced dark come first; the high-contrast copies follow.
  const shadow = reference === null
    ? value
    : [ ...notion.matchAll(new RegExp(`${reference[1]}: ([^;]+);`, 'g')) ].map((m) => m[1].trim())[theme] ?? '';

  return shadow.split(/,(?![^(]*\))/).map((layer) => {
    const color = /rgba?\([^)]*\)|#[0-9a-f]+/i.exec(layer)?.[0] ?? '';
    const parts = layer.replace(color, '').trim().split(/\s+/);
    const lengths = [ ...parts.filter((part) => part !== 'inset').map((part) => part.replace(/^0px$/, '0')), '0', '0', '0', '0' ].slice(0, 4);

    return `${byteColor(color)} ${lengths.join(' ')}${parts.includes('inset') ? ' inset' : ''}`;
  });
};

const luminance = (rgb: string): number => {
  const channels = rgb.match(/\d+/g)?.slice(0, 3).map(Number) ?? [];

  const [r, g, b] = channels.map((v) => {
    const c = v / 255;

    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);

  return (hi + 0.05) / (lo + 0.05);
};

/** A token's light, system dark and forced dark colors. */
const paints = (token: string): string[] => resolveThemed(Array<string>(3).fill(`var(${token})`));

const BUTTON_BORDER_DARK = 'rgba(255, 255, 235, 0.1)';
const MENU_BG_DARK = 'rgb(37, 37, 37)';
const MENU_SHADOW_LIGHT = 'rgba(25, 25, 25, 0.05) 0 20px 24px, rgba(25, 25, 25, 0.027) 0 5px 8px, rgba(42, 28, 0, 0.07) 0 0 0 1px';
const MENU_SHADOW_DARK = 'rgb(56, 56, 54) 0 0 0 1px, rgba(25, 25, 25, 0.2) 0 14px 28px -6px, rgba(25, 25, 25, 0.118) 0 2px 4px -1px';
/** A shadow token's three theme values, as layers. */
const shadowOf = (token: string): string[][] => [0, 1, 2].map((theme) => shadowLayers(`var(${token})`, theme));

describe('view tabs in dark (research/21 §1b)', () => {
  // Notion: the row hover in light; gray.background.secondaryTranslucent, rgba(255, 255, 235, 0.1), in dark.
  it('hover with the row hover fill in light and Notion\'s gray soft fill in dark', () => {
    expect(ruleBody('[data-blok-database-tab]:hover')).toContain('background-color: var(--_blok-tab-hover)');
    const colors = readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf8');
    const hover = [...colors.matchAll(/--_blok-tab-hover:\s*var\((--blok-[\w-]+)\);/g)].map((m) => m[1]);

    expect(hover).toHaveLength(3);
    expect([paints(hover[0])[0], paints(hover[1])[1], paints(hover[2])[2]].map(byteColor))
      .toEqual(['rgba(33, 27, 23, 0.051)', 'rgba(255, 255, 235, 0.1)', 'rgba(255, 255, 235, 0.1)'].map(byteColor));
  });
});

describe('"New" split button in dark (research/21 §1b)', () => {
  it('fills with the blue button fill, hovers by the hover function, and passes AA for its words', () => {
    const [lightBg, darkBg] = paints('--blok-blue-fill-button');
    const [text] = paints('--blok-blue-text-on-accent');

    expect(database).toContain('background-color: hsl(from var(--blok-blue-fill-button) h s calc(l + min(var(--blok-hover-dir) * var(--blok-hover-mult) * 5, 2.5)) / alpha)');
    expect(contrast(lightBg, text)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(darkBg, text)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('outline controls in dark (research/21 §1a)', () => {
  it('use Notion\'s dark button border', () => {
    expect(ruleBody('[data-blok-database-confirm-action]')).toContain('border: 1px solid var(--blok-line-overlay)');
    expect(paints('--blok-line-overlay').map(byteColor))
      .toEqual(['rgba(28, 19, 1, 0.11)', BUTTON_BORDER_DARK, BUTTON_BORDER_DARK].map(byteColor));
  });
});

describe('selection bar in dark (research/21 §1e)', () => {
  it('takes the measured bar shadow in dark', () => {
    expect(ruleBody('[data-blok-database-table-selection-bar]')).toContain('box-shadow: var(--blok-shadow-outline-md)');
    const dark = shadowLayers('rgb(56, 56, 54) 0 0 0 1px, rgba(25, 25, 25, 0.08) 0 4px 12px -2px', 1);

    expect(shadowOf('--blok-shadow-outline-md').slice(1)).toEqual([dark, dark]);
  });
});

describe('database menus in dark (research/21 §1a, §1l)', () => {
  it('take the menu fill and shadow in both dark blocks', () => {
    expect(ruleBody('[data-blok-database-person-card]')).toContain('box-shadow: var(--blok-shadow-outline-lg)');
    expect(paints('--blok-popover-fill').slice(1)).toEqual([MENU_BG_DARK, MENU_BG_DARK]);
    expect(shadowOf('--blok-shadow-outline-lg'))
      .toEqual([MENU_SHADOW_LIGHT, MENU_SHADOW_DARK, MENU_SHADOW_DARK].map((shadow) => shadowLayers(shadow, 0)));
  });
});

describe('OPEN button in dark (research/22 §12)', () => {
  it('takes Notion\'s measured dark shadow and inner fill', () => {
    const shadow = shadowLayers('rgb(56, 56, 54) 0 0 0 1px, rgba(25, 25, 25, 0.08) 0 4px 12px -2px', 1);

    expect(ruleBody('[data-blok-database-table-cell-actions]')).toContain('box-shadow: var(--blok-shadow-outline-md)');
    expect(shadowOf('--blok-shadow-outline-md').slice(1)).toEqual([shadow, shadow]);
    // findings K06 (live): the pill is rgb(32, 32, 32), darker than the menus.
    expect(ruleBody('[data-blok-database-table-cell-actions]')).toContain('background-color: var(--blok-fill-raised)');
    expect(paints('--blok-fill-raised').slice(1)).toEqual(['rgb(32, 32, 32)', 'rgb(32, 32, 32)']);
  });
});

describe('"+ New page" in dark (research/22 §12)', () => {
  it('fills only the button on hover, with the header hover fill', () => {
    const hover = ruleBody('[data-blok-database-table-add-row]:hover');

    expect(hover).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(ruleBody('[data-blok-database-table-add-row]')).toContain('width: fit-content');
    expect(paints('--blok-fill-hover-overlay').slice(1)).toEqual(['rgba(255, 255, 255, 0.055)', 'rgba(255, 255, 255, 0.055)']);
  });

  it('greys its words to the faint text ink and its plus to the measured dark ink', () => {
    expect(ruleBody('[data-blok-database-table-add-row]')).toContain('color: var(--blok-text-faint)');
    expect(paints('--blok-icon-faint').slice(1)).toEqual(['rgb(125, 122, 117)', 'rgb(125, 122, 117)']);
  });
});

describe('select pills in dark (research/22 §12)', () => {
  it.each([
    ['--blok-fill-strong-overlay', '--blok-text', 'rgba(255, 255, 243, 0.082)', 'rgb(240, 239, 237)'],
    ['--blok-brown-fill-strong-overlay', '--blok-brown-text', 'rgba(255, 184, 132, 0.365)', 'rgb(245, 237, 233)'],
    ['--blok-red-fill-strong-overlay', '--blok-red-text', 'rgba(255, 116, 105, 0.525)', 'rgb(252, 233, 231)'],
  ])('%s keeps the measured dark fill and ink', (fill, text, bg, ink) => {
    expect(paints(fill).slice(1)).toEqual([bg, bg]);
    expect(paints(text).slice(1)).toEqual([ink, ink]);
  });
});

/** Notion's dark tertiary ink (research/21 §1a); it fails AA on Blok's dark surfaces. */
const NOTION_DARK_TERTIARY = 'rgb(125, 122, 117)';
const DARK_MENU = 'rgb(37, 37, 37)';
/** Blok's dark page #191919, and #1d1d1c, which hosts can keep by setting --blok-fill-page. */
const DARK_PAGES = ['rgb(25, 25, 25)', 'rgb(29, 29, 28)'];

/** The faint text ink in dark: the AA step for Notion's tertiary (scripts/notion-color-overrides.json). */
const darkFaint = (): string => {
  const dark = paints('--blok-text-faint').slice(1);

  expect(dark).toEqual(['rgb(155, 154, 151)', 'rgb(155, 154, 151)']);

  return dark[0];
};

describe('date picker in dark (research/21 §1l, research/08)', () => {
  it('inks the weekday header with the faint text ink, AA on the menu', () => {
    expect(ruleBody('[data-blok-database-date-weekday]')).toContain('color: var(--blok-text-faint)');
    expect(contrast(darkFaint(), DARK_MENU)).toBeGreaterThanOrEqual(4.5);
  });

  it('sets "Today" at 12px weight 500 in the measured gray', () => {
    const body = ruleBody('[data-blok-database-date-today]');

    expect(body).toContain('font-size: 12px');
    expect(body).toContain('font-weight: 500');
    expect(body).toContain('color: var(--blok-gray-text-accent)');
    expect(paints('--blok-gray-text-accent').slice(1)).toEqual(['rgb(142, 139, 134)', 'rgb(142, 139, 134)']);
    expect(contrast('rgb(142, 139, 134)', DARK_MENU)).toBeGreaterThanOrEqual(4.5);
  });

  it('inks the Remind and date setting values with the measured dark secondary', () => {
    expect(ruleBody('[data-blok-database-date-remind-value]')).toContain('color: var(--blok-text-soft)');
    expect(paints('--blok-text-soft').slice(1)).toEqual(['rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
  });
});

describe('panels in dark (research/21 §1c, §1l)', () => {
  it('inks row values and the rule operator with the AA step of Notion\'s tertiary', () => {
    expect(ruleBody('[data-blok-database-panel-value]')).toContain('color: var(--blok-text-faint)');
    expect(contrast(NOTION_DARK_TERTIARY, DARK_MENU)).toBeLessThan(4.5);
    expect(contrast(darkFaint(), DARK_MENU)).toBeGreaterThanOrEqual(4.5);
  });

  it('fills a panel field with Notion\'s dark menu field fill', () => {
    expect(ruleBody('[data-blok-database-panel-input]')).toContain('background-color: var(--blok-fill-soft-overlay)');
    expect(paints('--blok-fill-soft-overlay').map(byteColor))
      .toEqual(['rgba(66, 35, 3, 0.03)', 'rgba(252, 252, 252, 0.03)', 'rgba(252, 252, 252, 0.03)'].map(byteColor));
  });

  it('inks "Add sort" and "Delete sort" secondary, the measured dark value in dark', () => {
    expect(ruleBody('[data-blok-database-panel-row][data-muted]')).toContain('color: var(--blok-text-soft)');
    expect(paints('--blok-text-soft').slice(1)).toEqual(['rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
  });
});

describe('"+ Filter" in dark (research/21 §1c)', () => {
  it('takes the AA step of Notion\'s tertiary on the dark page', () => {
    expect(ruleBody('[data-blok-database-filter-add]')).toContain('color: var(--blok-text-faint)');
    for (const page of DARK_PAGES) {
      expect(contrast(NOTION_DARK_TERTIARY, page)).toBeLessThan(4.5);
      expect(contrast(darkFaint(), page)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('form answer field in dark (research/21 §1k)', () => {
  it('rings the field with the measured value in both themes', () => {
    expect(ruleBody('[data-blok-database-form-question] :is(input:not([type="checkbox"], [type="radio"], [data-blok-database-form-question-name], [data-blok-database-form-option-name]), textarea, select, [data-blok-database-form-provider-answer]):not([data-blok-database-form-checkbox-label])'))
      .toContain('border: 1px solid var(--blok-line-soft)');
    expect(paints('--blok-line-soft')).toEqual(['rgb(240, 239, 237)', 'rgb(44, 44, 43)', 'rgb(44, 44, 43)']);
  });
});

describe('"Empty" in the row page, dark (research/21 §1m)', () => {
  it('takes the AA step of Notion\'s tertiary on the peek', () => {
    const peek = 'rgb(32, 32, 32)';

    expect(ruleBody('[data-blok-database-cell][data-empty]')).toContain('color: var(--blok-text-faint)');
    expect(contrast(NOTION_DARK_TERTIARY, peek)).toBeLessThan(4.5);
    expect(contrast(darkFaint(), peek)).toBeGreaterThanOrEqual(4.5);
  });
});
