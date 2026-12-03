import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

// jsdom has no CSS, so these read the authored source.
const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8');
const css = read('find.css');

/** The body of the first rule whose selector list is exactly `selector`. */
const rule = (selector: string): string => {
  const start = css.indexOf(`\n${selector} {`);

  return start === -1 ? '' : css.slice(start, css.indexOf('}', start));
};

describe('find bar look', () => {
  it('draws its icons in full ink, idle and hovered alike', () => {
    expect(rule('[data-blok-find-icon-button]')).toContain('color: var(--blok-text-primary);');
    expect(rule('[data-blok-find-icon-button]')).not.toContain('--blok-text-secondary');
  });

  // Icons are never faded: a disabled one is solid gray ink, and its plate stays whole.
  it('turns a disabled button gray instead of fading it', () => {
    for (const selector of ['[data-blok-find-icon-button]:disabled', '[data-blok-find-text-button]:disabled']) {
      expect(rule(selector)).toContain('color: var(--blok-text-tertiary);');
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
  it('marks the open Replace button with the gray plate and the same ink', () => {
    const start = css.indexOf("[data-blok-find-replace-toggle][aria-expanded='true']");
    const open = css.slice(start, css.indexOf('}', start));

    expect(start).toBeGreaterThan(-1);
    expect(open).toContain('background: var(--blok-popover-icon-active-bg);');
    expect(open).toContain('color: var(--blok-icon-active-text);');
    expect(open).not.toMatch(/accent|focus-ring|primary-bg/);
  });

  it('keeps the Replace button the size and corner of the arrows beside it', () => {
    expect(rule('[data-blok-find-replace-toggle]')).toBe('');
    expect(css).not.toContain('[data-blok-find-replace-toggle] svg');
  });

  it('runs a hairline from edge to edge of the card, over the replace field', () => {
    expect(rule('[data-blok-find-replace-row]')).toContain('margin: var(--blok-space-1) calc(-1 * var(--blok-space-1)) calc(-1 * var(--blok-space-1));');
    expect(rule('[data-blok-find-rule]')).toContain('height: var(--blok-border-width-hairline);');
    expect(rule('[data-blok-find-rule]')).toContain('background: var(--blok-popover-border);');
  });

  it('leaves Replace all plain and fills Replace blue', () => {
    const plain = rule('[data-blok-find-text-button]');

    expect(plain).not.toMatch(/^\s*background[-a-z]*:/m);
    expect(plain).toContain('color: var(--blok-text-secondary);');
    expect(rule('[data-blok-find-primary]')).toContain('background: var(--blok-find-primary-bg);');
    expect(rule('[data-blok-find-primary]')).toContain('color: var(--blok-find-primary-text);');
    expect(rule('[data-blok-find-actions]')).toContain('justify-content: flex-end;');
  });

  it('takes the blue off a Replace that cannot be pressed', () => {
    const off = rule('[data-blok-find-primary]:disabled');

    expect(off).toContain('background: var(--blok-icon-bg);');
    expect(off).toContain('color: var(--blok-text-tertiary);');
    expect(off).not.toContain('opacity');
  });

  it('has no split button and no menu for Replace all', () => {
    expect(css).not.toContain('data-blok-find-split');
    expect(css).not.toContain('data-blok-find-replace-menu');
  });

  it('says "No results" in red words only: the field keeps its own look', () => {
    expect(css).not.toContain('[data-blok-find-field][data-blok-find-empty]');
    expect(rule('[data-blok-find-empty] [data-blok-find-counter]')).toContain('color: var(--blok-item-destructive-text);');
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
