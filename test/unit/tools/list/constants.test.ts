import { describe, it, expect } from 'vitest';
import { INDENT_PER_LEVEL, ORDERED_INDENT_PER_LEVEL, ITEM_STYLES, BASE_STYLES } from '../../../../src/tools/list/constants';

describe('list constants (Notion alignment)', () => {
  it('uses a 32px indent per level, Notion\'s nested list step', () => {
    expect(INDENT_PER_LEVEL).toBe(32);
  });

  it('uses the same 32px step for ordered lists, as Notion does for every list style', () => {
    expect(ORDERED_INDENT_PER_LEVEL).toBe(32);
  });

  it('uses unitless leading-[1.5] to match Notion line-height', () => {
    expect(ITEM_STYLES).toContain('leading-[1.5]');
  });
});

describe('list BASE_STYLES', () => {
  it('pads via the --_blok-list-pad indirection, not the public token directly', () => {
    expect(BASE_STYLES).toContain('ps-[var(--_blok-list-pad,0px)]');
    expect(BASE_STYLES).not.toContain('--blok-list-padding-start');
  });

  // The holder carries the gap between blocks (block-gaps.css). A margin here would add to it.
  it('has no vertical margin', () => {
    expect(BASE_STYLES.split(' ').filter((name) => /^-?m[tby]-/.test(name))).toStrictEqual([]);
  });
});
