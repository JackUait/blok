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

  // A colour on the split half outranks the disabled gray and keeps its chevron black.
  it('leaves the Replace menu half its ink from the shared icon button rule', () => {
    expect(rule('[data-blok-find-split] > [data-blok-find-replace-menu]')).not.toContain('color:');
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

  // 20px wide: the corner rules give a part that narrow a 4px corner, even beside 6px buttons.
  it('gives the narrow Replace toggle the small-control corner', () => {
    expect(rule('[data-blok-find-replace-toggle]')).toContain('border-radius: var(--blok-radius-control-sm);');
  });

  it('parts the options button from the arrows with space, not a line', () => {
    const divider = rule('[data-blok-find-divider]');

    expect(divider).toContain('flex: 1 0 var(--blok-space-1-5);');
    expect(divider).not.toContain('background');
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
