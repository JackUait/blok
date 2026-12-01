/**
 * Core UI stylesheets size an icon at 16, 20 or 24 px only. At 24 px the
 * 20-unit drawing keeps a 1.25 px line (1.25 * 20 / 24).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import postcss from 'postcss';

const sheet = (name: string): postcss.Root =>
  postcss.parse(readFileSync(resolve(__dirname, '../../../src/styles', name), 'utf8'));

/** Every value of `prop` set by a rule whose selector list has `selector`. Nested rules match by their own selector. */
const values = (root: postcss.Root, selector: string, prop: string): string[] => {
  const found: string[] = [];

  root.walkRules((rule) => {
    if (!rule.selector.split(',').map((part) => part.trim()).includes(selector)) return;
    rule.each((node) => {
      if (node.type === 'decl' && node.prop === prop) found.push(node.value);
    });
  });

  return found;
};

const LINE_AT_24 = '1.0417px';

describe('core icon sizes in css', () => {
  it('block menu rows show 20px icons', () => {
    const root = sheet('popover-animation.css');
    const iconBox = '> [data-blok-popover-item-icon]:not([data-blok-popover-item-icon-chevron-right])';
    const widths: string[] = [];

    root.walkRules((rule) => {
      if (rule.selector !== 'svg' || !(rule.parent?.type === 'rule' && rule.parent.selector === iconBox)) return;
      rule.walkDecls(/^(width|height)$/, (d) => {
        widths.push(d.value);
      });
    });

    expect(widths).toEqual(['20px', '20px']);
    // The box size comes from the menu geometry tokens.
    expect(values(root, '> [data-blok-popover-item-icon]', 'width')).toEqual(['var(--blok-menu-icon-box)']);
    expect(values(root, ':where([data-blok-interface])', '--blok-menu-icon-box')).toEqual(['20px']);
  });

  it('a phone shows icons at 24px with a 1.25px line', () => {
    const read = (path: string): string => readFileSync(resolve(__dirname, '../../../src', path), 'utf8');
    const line = 'mobile:[&_svg]:w-icon-mobile mobile:[&_svg]:h-icon-mobile mobile:[&_svg_[stroke-width]]:[stroke-width:1.0417px]';

    expect(read('styles/tokens.css')).toMatch(/--spacing-icon-mobile: 24px;/);
    expect(read('styles/main.css')).toContain(line);
    expect(read('components/utils/popover/components/popover-item/popover-item-default/popover-item-default.ts')).toContain(line);
  });

  describe('find bar', () => {
    const root = sheet('find.css');

    it('icon buttons show 20px icons', () => {
      expect(values(root, '[data-blok-find-icon-button] svg', 'width')).toEqual(['20px']);
      expect(values(root, '[data-blok-find-icon-button] svg', 'height')).toEqual(['20px']);
    });

    it('the replace menu chevron is 16px', () => {
      expect(values(root, '[data-blok-find-split] > [data-blok-find-replace-menu] svg', 'width')).toEqual(['16px']);
      expect(values(root, '[data-blok-find-split] > [data-blok-find-replace-menu] svg', 'height')).toEqual(['16px']);
    });
  });

  it('the assistant rose keeps a 1.25px line at 24px', () => {
    const root = sheet('assistant.css');

    expect(values(root, '[data-blok-assistant-icon] svg', 'width')).toEqual(['24px']);
    expect(values(root, '[data-blok-assistant-icon] svg [stroke-width]', 'stroke-width')).toEqual([LINE_AT_24]);
  });

  it('the toast check is 24px with a 1.25px line', () => {
    const root = sheet('notifier-card.css');
    const check = "[data-blok-toast='card'] [data-blok-toast-part='check'] svg";

    expect(values(root, check, 'width')).toEqual(['24px']);
    expect(values(root, check, 'height')).toEqual(['24px']);
    expect(values(root, `${check} path`, 'stroke-width')).toEqual([LINE_AT_24]);
  });

  it('the search field glyph is the 16 drawing', () => {
    const css = readFileSync(resolve(__dirname, '../../../src/styles/field.css'), 'utf8');
    const glyph = /--_blok-search-glyph: url\("([^"]+)"\)/.exec(css)?.[1] ?? '';

    expect(glyph).toContain("viewBox='0 0 16 16'");
    expect(glyph).toContain("cx='7' cy='7' r='4.5'");
    expect(glyph).toContain("d='M10.25 10.25l3.25 3.25'");
    expect(values(postcss.parse(css), "[data-blok-field='search']::before", 'width')).toEqual(['16px']);
  });
});
