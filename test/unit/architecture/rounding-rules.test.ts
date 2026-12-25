import { describe, expect, it } from 'vitest';

import type { RoundBox, RoundParent } from '../../playwright/fixtures/rounding-rules';
import { expectedRadius } from '../../playwright/fixtures/rounding-rules';

const box = (height: number, radius: number, extra: Partial<RoundBox> = {}): RoundBox => ({
  width: 200,
  height,
  radii: [radius, radius, radius, radius],
  pseudo: 0,
  role: 'other',
  ...extra,
});

const inside = (radius: number, inset: number): RoundParent => ({ radius, insets: [inset, inset, 40, 40] });

describe('expectedRadius', () => {
  it('gives a 28px row 4px inside a 10 card a 6 corner', () => {
    expect(expectedRadius(box(28, 8, { role: 'row' }), inside(10, 4)).expected).toBe(6);
  });

  it('floors a row 8px inside a 10 card at 4', () => {
    expect(expectedRadius(box(28, 6, { role: 'row' }), inside(10, 8)).expected).toBe(4);
  });

  it('gives a 24px button 2px inside a 6 toolbar a 4 corner', () => {
    expect(expectedRadius(box(24, 6, { width: 24 }), inside(6, 2)).expected).toBe(4);
  });

  it('keeps an element 12px inside a 10 card on its own corner', () => {
    expect(expectedRadius(box(24, 4, { width: 24 }), inside(10, 12)).expected).toBe(6);
  });

  it('gives a hint 6 at any height, since a hint is not a card', () => {
    expect([22, 26.8, 43.6].map((height) => expectedRadius(box(height, 10, { role: 'hint' }), null).expected)).toEqual([6, 6, 6]);
    expect(expectedRadius(box(43.6, 10, { role: 'card' }), null).expected).toBe(10);
  });

  it('gives a field 7', () => {
    expect(expectedRadius(box(28, 6, { role: 'field' }), inside(10, 12)).expected).toBe(7);
  });

  it('keeps a pill round', () => {
    expect(expectedRadius(box(20, 9999), null).expected).toBeNull();
  });

  it('keeps a circle drawn on a pseudo-element round', () => {
    expect(expectedRadius(box(28, 0, { width: 28, pseudo: 9999 }), inside(10, 4)).expected).toBeNull();
  });

  it('keeps a square panel square', () => {
    expect(expectedRadius(box(400, 0, { role: 'card' }), null).expected).toBe(0);
  });

  it('gives a row inside a square panel its own corner', () => {
    expect(expectedRadius(box(28, 6, { role: 'row' }), null).expected).toBe(6);
  });

  it('never gives a control at its parent\'s edge a bigger corner than the parent', () => {
    expect(expectedRadius(box(28, 8), { radius: 4, insets: [0, 0, 20, 20] }).expected).toBe(4);
  });

  it('leaves a child far from every edge on its own corner, even inside a smaller one', () => {
    expect(expectedRadius(box(62, 8), { radius: 9, insets: [20, 20, 20, 20] }).expected).toBe(10);
  });

  it('keeps a two-line row on 6', () => {
    expect(expectedRadius(box(45, 6, { role: 'row' }), inside(10, 4)).expected).toBe(6);
  });

  it('gives a checkbox 1.5', () => {
    expect(expectedRadius(box(16, 4, { width: 16, role: 'checkbox' }), null).expected).toBe(1.5);
  });

  it('gives the selection tint a flat 4', () => {
    expect(expectedRadius(box(80, 10, { role: 'selection' }), null).expected).toBe(4);
  });

  // A mark's height is its font's content box, so it lands on 20 or 21 by OS font.
  it.each([19, 20, 21, 24])('gives a %ipx marked word a flat 4', (height) => {
    expect(expectedRadius(box(height, 4, { width: 40, role: 'mark' }), null).expected).toBe(4);
  });

  // USER, 2026-12-14: less round than Notion's 6, which rule 3 would give a 28px plate.
  it.each([28, 39, 44])('gives a %ipx block fill a flat 3', (height) => {
    expect(expectedRadius(box(height, 3, { width: 600, role: 'block-fill' }), null).expected).toBe(3);
  });

  // CLAUDE.md highlight rule 7 and 5791ddf913: a picked table cell's ring has corner 2 at any height.
  it.each([28, 38, 76])('gives a %ipx picked table cell a flat 2', (height) => {
    expect(expectedRadius(box(height, 2, { width: 200, role: 'cell-selection' }), null).expected).toBe(2);
  });

  it('leaves a mark that touches the next one alone', () => {
    expect(expectedRadius({ ...box(21, 0, { role: 'mark' }), radii: [4, 0, 0, 4] }, null).expected).toBeNull();
  });

  it('gives cards 10, the inline toolbar 14, dialogs 12 and the tabs frame 16', () => {
    expect(expectedRadius(box(300, 12, { role: 'card' }), null).expected).toBe(10);
    expect(expectedRadius(box(100, 10, { role: 'inline-card' }), null).expected).toBe(14);
    expect(expectedRadius(box(300, 10, { role: 'dialog' }), null).expected).toBe(12);
    expect(expectedRadius(box(120, 10, { role: 'tabs' }), null).expected).toBe(16);
  });

  it('leaves a one-sided shape alone', () => {
    expect(expectedRadius({ ...box(32, 0), radii: [8, 8, 0, 0] }, null).expected).toBeNull();
  });

  it('reads the short side, so a thin upright bar is small', () => {
    expect(expectedRadius(box(71, 4, { width: 16 }), null).expected).toBe(4);
  });

  it('keeps a large part near a parent\'s edge on its own corner, like Notion\'s board card 8px inside its column', () => {
    expect(expectedRadius(box(40, 6, { width: 260 }), inside(10, 8)).expected).toBe(10);
  });

  it('gives a large part flush in a bordered card the card\'s inner corner', () => {
    expect(expectedRadius(box(64, 10), { radius: 9, insets: [0, 0, 0, 0] }).expected).toBe(9);
  });

  it('gives a tall text area the field corner', () => {
    expect(expectedRadius(box(96, 10, { role: 'field' }), null).expected).toBe(7);
  });

  describe('height bands', () => {
    it.each([
      [18, 4], [20, 4], [21, 6], [28, 6], [34, 6], [35, 10], [48, 10],
    ])('a %ipx control gets %i', (height, want) => {
      expect(expectedRadius(box(height, 2), null).expected).toBe(want);
    });
  });
});
