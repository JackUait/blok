/**
 * The "+" and the drag handle copy Notion's block toolbar (USER, 2026-12-01).
 * Numbers measured from Notion's live page.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { IconBlockAdd20, IconBlockHandle20 } from '../../../../../src/components/icons';

const root = resolve(__dirname, '../../../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

const parse = (markup: string): SVGSVGElement => {
  const svg = new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('svg');

  if (!(svg instanceof SVGSVGElement)) {
    throw new Error('no svg');
  }

  return svg;
};

/** The value of a custom property in the first rule block that matches `selectorStart`. */
const tokenIn = (css: string, selectorStart: string, token: string): string | undefined => {
  const start = css.indexOf(selectorStart);
  const block = css.slice(start, css.indexOf('\n}', start));

  return new RegExp(`${token}:\\s*([^;]+);`).exec(block)?.[1].trim();
};

describe('Notion block toolbar look', () => {
  it('draws the plus with arms from 4.25 to 15.75 and a 1.32 line', () => {
    const path = parse(IconBlockAdd20).querySelector('path');

    expect(path?.getAttribute('d')).toBe('M4.25 10H15.75M10 4.25V15.75');
    expect(path?.getAttribute('stroke-width')).toBe('1.32');
    expect(path?.getAttribute('stroke-linecap')).toBe('round');
  });

  it('draws the handle as six 1.25 dots, 5 apart across and 6 apart down', () => {
    const dots = [...parse(IconBlockHandle20).querySelectorAll('circle')].map(c =>
      [c.getAttribute('cx'), c.getAttribute('cy'), c.getAttribute('r')].join(' '));

    expect(dots).toEqual([
      '7.5 4 1.25', '12.5 4 1.25',
      '7.5 10 1.25', '12.5 10 1.25',
      '7.5 16 1.25', '12.5 16 1.25',
    ]);
  });

  // The corner comes from the short side: the 24px "+" is a control (6), the 18px handle a small control (4).
  it.each([
    ['src/components/modules/toolbar/plus-button.ts', 'IconBlockAdd20', 'w-6 h-6', 'rounded-(--blok-radius-control)'],
    ['src/components/modules/toolbar/settings-toggler.ts', 'IconBlockHandle20', 'w-[18px] h-6', 'rounded-(--blok-radius-control-sm)'],
  ])('%s shows a 20px drawing in a button rounded by its short side', (file, icon, box, rounded) => {
    const text = read(file);

    expect(text).toContain(`innerHTML: ${icon},`);
    expect(text).toContain(box);
    expect(text).toContain('[&_svg]:h-5 [&_svg]:w-5');
    expect(text).toContain(`${rounded} `);
    expect(text).toContain('text-(--blok-toolbar-icon)');
    expect(text).toContain('can-hover:hover:bg-(--blok-toolbar-hover-bg)');
    expect(text).toContain('transition-[background] duration-[20ms] ease-[ease-in]');
    expect(text).not.toContain('stroke-width:1.0417px');
  });

  it('the open handle wears the hover fill', () => {
    expect(read('src/components/modules/toolbar/settings-toggler.ts'))
      .toContain('group-data-[blok-block-settings-opened=true]:bg-(--blok-toolbar-hover-bg)');
  });

  it.each([
    ['light', ':where([data-blok-top-layer]:not([data-blok-interface] *)) {', '#ada9a3', '#211b170d'],
    ['dark (system)', '@media (prefers-color-scheme: dark)', '#7d7a75', '#ffffff0e'],
    ['dark (explicit)', ':where([data-blok-theme="dark"] [data-blok-interface])', '#7d7a75', '#ffffff0e'],
  ])('%s theme uses Notion ink and hover fill', (_theme, selector, ink, fill) => {
    const css = read('src/styles/colors.css');

    expect(tokenIn(css, selector, '--blok-toolbar-icon')).toBe(ink);
    expect(tokenIn(css, selector, '--blok-toolbar-hover-bg')).toBe(fill);
  });

  it('hints read word for word like Notion\'s', () => {
    const en = JSON.parse(read('src/components/i18n/locales/en.json')) as Record<string, string>;

    expect(en['blockSettings.dragToMove']).toBe('Drag to move');
    expect(en['blockSettings.clickAction'] + en['blockSettings.orConjunction'] + en['blockSettings.menuShortcutMac'] + en['blockSettings.openMenuAction'])
      .toBe('Click or ⌘/ to open menu');
    expect(en['blockSettings.clickToOpenMenu']).toBe('Click to open menu');
    expect(en['toolbox.addBelow']).toBe('Click to add below');
    expect(en['toolbox.optionAddAbove']).toBe('Option-click to add above');
  });
});
