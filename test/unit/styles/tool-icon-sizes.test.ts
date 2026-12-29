/**
 * Icons in the table, emoji picker, link picker and the playground chrome
 * render at 16, 20 or 24 px only (icons README, "Size-true rules"). jsdom has
 * no CSS, so this reads the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '');
const read = (path: string): string => strip(readFileSync(resolve(__dirname, '../../../src', path), 'utf-8'));

const block = (css: string, selector: string): string | null => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|[},])\\s*${escaped}\\s*(?:,[^{]*)?\\{([^}]*)\\}`));

  return match?.[1] ?? null;
};

const PICKER = '[data-blok-emoji-picker]:not([data-emoji-picker-inline])';

/** [stylesheet, selector, icon size in px] */
const SIZES: [string, string, number][] = [
  ['styles/tables.css', '[data-blok-table-fullscreen-header] svg', 20],
  ['styles/tables.css', '[data-blok-table-fullscreen-step] svg', 16],
  ['styles/tables.css', '[data-blok-table-fullscreen-toggle] svg', 20],
  ['styles/emoji-picker.css', '[data-blok-emoji-picker] [data-emoji-picker-clear] svg', 16],
  ['styles/emoji-picker.css', '[data-blok-emoji-picker] [data-emoji-nav] svg', 20],
  ['styles/emoji-picker.css', `${PICKER} [data-emoji-nav] svg`, 20],
  ['styles/emoji-picker.css', `${PICKER} [data-emoji-picker-stage-glyph] svg`, 24],
  ['styles/link-picker.css', '[data-link-recent-icon] > svg', 24],
  ['playground/page-tree.css', '.pg-pages-close svg', 16],
  ['playground/page-tree.css', '.pg-tree-icon svg', 20],
  ['playground/page-tree.css', '.pg-tree-toggle svg', 20],
  ['playground/history-drawer.css', '.pg-history-button svg', 16],
  ['playground/history-drawer.css', '.pg-history__group-chevron svg', 16],
  ['playground/history-drawer.css', '.pg-history__check svg', 16],
  ['playground/history-drawer.css', '.pg-history__mark svg', 16],
  ['playground/history-drawer.css', '.pg-history__more svg', 16],
  ['playground/history-panels.css', '.pg-hp-back__icon svg', 16],
  ['playground/history-panels.css', '.pg-hp-update__open svg', 16],
];

/** A 20-unit drawing at 24 px needs this to keep a 1.25 px line (1.25 * 20 / 24). */
const LINE_AT_24 = 'stroke-width: 1.0417px';

describe('tools and playground — icon sizes', () => {
  it.each(SIZES)('%s: %s is %d px', (file, selector, size) => {
    const body = block(read(file), selector);

    expect(body).not.toBeNull();
    expect(body).toMatch(new RegExp(`(^|[\\s;])width: ${size}px`));
    expect(body).toMatch(new RegExp(`(^|[\\s;])height: ${size}px`));
  });

  it('the table size card mode button shows a 16 px icon', () => {
    const css = read('styles/tables.css');
    const rule = css.slice(css.indexOf('[data-blok-table-fullscreen-size-mode] {'));

    expect(rule).toMatch(/^[^]*?& svg \{\s*width: 16px;\s*height: 16px;\s*\}/);
    expect(rule.slice(0, rule.indexOf('& svg {') + 60)).not.toContain('14px');
  });

  it('the empty emoji stage keeps a 1.25 px line at 24 px', () => {
    expect(block(read('styles/emoji-picker.css'), `${PICKER} [data-emoji-picker-stage-glyph] svg [stroke-width]`)).toContain(LINE_AT_24);
  });

  it('the link sign keeps a 1.25 px line at 24 px', () => {
    expect(block(read('styles/link-picker.css'), '[data-link-recent-icon] > svg [stroke-width]')).toContain(LINE_AT_24);
  });

  it('the current emoji category does not scale its drawing', () => {
    const body = block(read('styles/emoji-picker.css'), "[data-blok-emoji-picker] [data-emoji-nav][aria-current='true'] [data-emoji-nav-icon]");

    expect(body).not.toBeNull();
    expect(body).not.toContain('scale(');
  });

  it('the tabs add button shows a 16 px icon', () => {
    const body = block(read('styles/tabs.css'), '[data-blok-tabs-add] svg');

    expect(body).toContain('width: var(--blok-space-4)');
    expect(read('styles/colors.css')).toContain('--blok-space-4: 16px');
  });
});
