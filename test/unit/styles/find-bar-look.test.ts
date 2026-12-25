import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';
import { resolveThemed } from './helpers/notion-color';

// jsdom has no CSS, so these read the authored source.
const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8');
const css = read('find.css');

/** The body of the first rule whose selector list is exactly `selector`. */
const rule = (selector: string): string => {
  const start = css.indexOf(`\n${selector} {`);

  return start === -1 ? '' : css.slice(start, css.indexOf('}', start));
};

describe('find bar look', () => {
  // USER, 2026-12-04: this bar's icons are one solid gray, the same in both themes.
  it('draws its icons in the bar\'s own gray, idle and hovered alike', () => {
    expect(rule('[data-blok-find-icon-button]')).toContain('color: var(--blok-icon-find);');
    expect(rule('[data-blok-find-icon-button]:hover:not(:disabled)')).not.toContain('color:');
    // One gray in light and dark alike.
    expect(resolveThemed(Array<string>(3).fill('var(--blok-icon-find)'))).toEqual(Array<string>(3).fill('rgb(141, 139, 134)'));
  });

  it('makes the row 42px tall: 34px buttons inside 4px of padding', () => {
    const button = rule('[data-blok-find-icon-button]');

    expect(read('colors.css').match(/--blok-find-control-size: [^;]+;/g)).toEqual(['--blok-find-control-size: 34px;']);
    expect(button).toContain('height: var(--blok-find-control-size);');
    expect(button).toContain('width: calc(var(--blok-find-control-size) - var(--blok-space-1));');
    expect(rule('[data-blok-find-field]')).toContain('height: var(--blok-find-control-size);');
    expect(rule('[data-blok-find-panel] > [data-blok-find-field]')).toContain('height: calc(var(--blok-find-control-size) + var(--blok-space-2));');
  });

  it('sets both fields and both Replace buttons in 14px text, and the counter in 13px', () => {
    expect(rule('[data-blok-find-field] > input')).toContain('font-size: max(var(--blok-font-size-body), var(--blok-touch-text));');
    expect(rule('[data-blok-find-text-button]')).toContain('font-size: var(--blok-font-size-body);');
    expect(rule('[data-blok-find-counter]')).toContain('font-size: var(--blok-font-size-ui-label);');
  });

  it('makes the Replace buttons 32px tall with 12px at their sides', () => {
    const plain = rule('[data-blok-find-text-button]');

    expect(plain).toContain('height: calc(var(--blok-find-control-size) - var(--blok-space-0-5));');
    expect(plain).toContain('padding-inline: var(--blok-space-3);');
    expect(rule('[data-blok-find-primary]')).toContain('padding-inline-end: var(--blok-space-2-5);');
  });

  // Icons are never faded: a disabled one is solid gray ink, and its plate stays whole.
  it('turns a disabled button gray instead of fading it', () => {
    expect(rule('[data-blok-find-icon-button]:disabled')).toContain('color: var(--blok-icon-off);');
    expect(rule('[data-blok-find-text-button]:disabled')).toContain('color: var(--blok-text-off);');
    for (const selector of ['[data-blok-find-icon-button]:disabled', '[data-blok-find-text-button]:disabled']) {
      expect(rule(selector)).not.toContain('opacity');
    }
  });

  it('turns the one arrow drawing down for Next and leaves it up for Previous', () => {
    expect(rule('[data-blok-find-next] svg')).toContain('transform: rotate(180deg);');
    expect(rule('[data-blok-find-previous] svg')).toBe('');
  });

  it('keeps 4px around its parts, and gives them the corner that shares the card\'s centre', () => {
    const bar = rule('[data-blok-find-bar]');

    expect(bar).toContain('padding: var(--blok-space-1);');
    expect(bar).toContain('--blok-radius-inner: max(var(--blok-radius-floor), calc(var(--blok-radius-surface) - var(--blok-space-1)));');
  });

  it('parts the options button and the close from the arrows with space, not a line', () => {
    const divider = rule('[data-blok-find-divider]');

    expect(divider).toContain('flex: 0 0 var(--blok-space-1-5);');
    expect(divider).not.toContain('background');
  });

  // Bare text on the card: no fill, no box, no ring. The caret alone shows focus.
  it('draws both fields bare', () => {
    const field = rule('[data-blok-find-field]');

    expect(field).not.toMatch(/^\s*(background|border|box-shadow)[-a-z]*:/m);
    expect(css).not.toContain('[data-blok-find-field][data-blok-field]');
    expect(css).not.toMatch(/\[data-blok-find-field\][^{]*:focus/);
  });

  it('starts the text of both fields 12px from the card, one under the other', () => {
    expect(rule('[data-blok-find-field]')).toContain('padding-inline: var(--blok-space-2);');
    expect(rule('[data-blok-find-panel] > [data-blok-find-field]')).toContain('padding-inline: calc(var(--blok-space-1) + var(--blok-space-2));');
  });

  // A selected state is never blue: the open Replace button gets the neutral plate.
  it('marks the open Replace button with the gray plate and leaves its ink alone', () => {
    const start = css.indexOf("[data-blok-find-replace-toggle][aria-expanded='true']");
    const open = css.slice(start, css.indexOf('}', start));

    expect(start).toBeGreaterThan(-1);
    expect(open).toContain('background: var(--blok-fill-strong-overlay);');
    expect(open).not.toContain('color:');
    expect(open).not.toMatch(/accent|focus-ring|primary-bg/);
  });

  it('keeps the Replace button the size and corner of the arrows beside it', () => {
    expect(rule('[data-blok-find-replace-toggle]')).toBe('');
    expect(css).not.toContain('[data-blok-find-replace-toggle] svg');
  });

  it('runs a hairline from edge to edge of the card, over the replace field', () => {
    expect(rule('[data-blok-find-replace-row]')).toContain('margin: var(--blok-space-1) calc(-1 * var(--blok-space-1)) calc(-1 * var(--blok-space-1));');
    expect(rule('[data-blok-find-rule]')).toContain('height: var(--blok-border-width-hairline);');
    expect(rule('[data-blok-find-rule]')).toContain('background: var(--blok-line-soft-overlay);');
  });

  it('leaves Replace all plain and fills Replace blue', () => {
    const plain = rule('[data-blok-find-text-button]');

    expect(plain).not.toMatch(/^\s*background[-a-z]*:/m);
    expect(plain).toContain('color: var(--blok-text-soft);');
    expect(rule('[data-blok-find-primary]')).toContain('background: var(--blok-blue-fill-button);');
    expect(rule('[data-blok-find-primary]')).toContain('color: var(--blok-blue-text-on-accent);');
    expect(rule('[data-blok-find-actions]')).toContain('justify-content: flex-end;');
  });

  it('takes the blue off a Replace that cannot be pressed', () => {
    const off = rule('[data-blok-find-primary]:disabled');

    expect(off).toContain('background: var(--blok-fill-strong);');
    expect(off).toContain('color: var(--blok-text-off);');
    expect(off).not.toContain('opacity');
  });

  it('has no split button and no menu for Replace all', () => {
    expect(css).not.toContain('data-blok-find-split');
    expect(css).not.toContain('data-blok-find-replace-menu');
  });

  // USER, 2026-12-04: "Not found" is the counter's own gray, not red.
  it('says "Not found" in the counter\'s gray: no red, and the field keeps its own look', () => {
    expect(css).not.toContain('[data-blok-find-field][data-blok-find-empty]');
    expect(css).not.toContain('[data-blok-find-empty] [data-blok-find-counter]');
    expect(css).not.toContain('destructive');
    expect(rule('[data-blok-find-counter]')).toContain('color: var(--blok-text-faint);');
    expect(read('colors.css')).not.toMatch(/--blok-find-empty-(bg|border)/);
  });

  it('rolls the count in 240ms on an easing that never passes 1', () => {
    const roll = rule('[data-blok-find-roll]');

    expect(roll).toContain('--blok-find-roll-ease: cubic-bezier(0.22, 1, 0.36, 1);');
    expect(roll).toContain('animation: blok-find-roll-in 240ms var(--blok-find-roll-ease) both;');
    expect(rule('[data-blok-find-roll]::before')).toContain('animation: blok-find-roll-out 240ms var(--blok-find-roll-ease) both;');
  });

  it('closes by shrinking a little toward its corner', () => {
    expect(rule('[data-blok-find][hidden]')).toContain('transform: scale(0.94);');
    expect(rule('[data-blok-find][hidden]')).not.toContain('translate');
    expect(css).toContain('opacity 140ms var(--blok-ease-exit),');
    expect(css).toContain('transform 140ms var(--blok-ease-exit),');
  });

  it('shows a row\'s check only while the row is on', () => {
    expect(rule('[data-blok-find-options-menu] [data-blok-popover-item]:not([data-blok-popover-item-active]) > [data-blok-testid=\'popover-item-trailing-icon\']'))
      .toContain('display: none;');
  });
});
