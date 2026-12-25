import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const sheet = postcss.parse(readFileSync(resolve(__dirname, '../../../src/styles/page-title.css'), 'utf8'));

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The last value of `prop` among the rules that list `selector`, inside `media` or outside every at-rule. */
const valueOf = (selector: string, prop: string, media?: string): string | undefined => {
  let value: string | undefined;

  sheet.walkRules((rule) => {
    const parent = rule.parent;
    const place = parent instanceof postcss.AtRule ? `@${parent.name} ${flat(parent.params)}` : undefined;

    if (place === media && postcss.list.comma(rule.selector).map(flat).includes(selector)) {
      rule.walkDecls(prop, (decl) => {
        value = flat(decl.value);
      });
    }
  });

  return value;
};

const ROW = '[data-blok-page-icon-row]';
const ROW_ICON = '[data-blok-page-icon-row] > [data-blok-page-icon]';
const TOOLS = ['[data-blok-page-add-icon]', '[data-blok-page-add-cover]', '[data-blok-page-header-action]'];
const ANY_TOOL = `:is(${TOOLS.join(', ')})`;

describe('page header look', () => {
  it('leaves 16px between the title and the first block, and no room inside the title', () => {
    expect(valueOf('[data-blok-page-title]', 'margin-block')).toBe('0 var(--blok-space-4)');
    expect(valueOf('[data-blok-page-title]', 'padding-block')).toBe('0');
  });

  it('gives the icon a line of its own, so the tools stand under it', () => {
    expect(valueOf(ROW, 'flex-wrap')).toBe('wrap');
    expect(valueOf(ROW_ICON, 'margin-inline-end')).toBe('calc(100% - var(--blok-page-icon-box) + var(--_blok-page-icon-overhang))');
  });

  it('puts 8px between the picture and the tools, and 4px between the row and the title', () => {
    expect(valueOf(ROW, '--_blok-page-icon-overhang')).toBe('calc((var(--blok-page-icon-box) - var(--blok-page-icon-glyph)) / 2)');
    expect(valueOf(ROW_ICON, 'margin-block-end')).toBe('calc(var(--blok-space-2) - var(--_blok-page-icon-overhang))');
  });

  it('starts the picture 16px into the header', () => {
    expect(valueOf(`${ROW}[data-has-icon]`, 'margin-block')).toBe('calc(var(--blok-space-4) - var(--_blok-page-icon-overhang)) var(--blok-space-1)');
  });

  it('lays the icon 42px over the lower edge of a cover, above it', () => {
    expect(valueOf('[data-blok-page-header]:has(> [data-blok-page-cover]) > [data-blok-page-icon-row][data-has-icon]', 'margin-block-start'))
      .toBe('calc((var(--blok-space-2) + var(--_blok-cover-icon-overlap) + var(--_blok-page-icon-overhang)) * -1)');
    expect(valueOf('[data-blok-page-icon-row]', '--_blok-cover-icon-overlap')).toBe('42px');
    expect(valueOf(ROW_ICON, 'position')).toBe('relative');
  });

  it('keeps one icon size at every width', () => {
    const sizes: string[] = [];

    sheet.walkDecls(/^--blok-page-icon-(box|glyph)$/, (decl) => {
      sizes.push(`${decl.prop}: ${decl.value}`);
    });

    expect(sizes).toEqual(['--blok-page-icon-box: 92px', '--blok-page-icon-glyph: 78px']);
  });

  it('writes the title in 28px on a phone, whatever the width of the header', () => {
    expect(valueOf('[data-blok-page-title]', '--blok-page-title-size', '@media (max-width: 650px)')).toBe('var(--blok-phone-page-title)');
  });

  it.each(TOOLS)('writes %s in the quiet text ink, on one line', (tool) => {
    expect(valueOf(tool, 'color')).toBe('var(--blok-text-faint)');
    expect(valueOf(tool, 'white-space')).toBe('nowrap');
  });

  it('gives a finger 44px on each tool, most of it above, off the title', () => {
    expect(valueOf(ANY_TOOL, 'position', '@media (hover: none)')).toBe('relative');
    expect(valueOf(`${ANY_TOOL}::after`, 'inset-block', '@media (hover: none)')).toBe('calc(var(--blok-space-3) * -1) calc(var(--blok-space-1) * -1)');
  });
});
