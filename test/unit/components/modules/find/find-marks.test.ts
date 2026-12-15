import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MatchBox } from '../../../../../src/components/modules/find/find-marks';
import { FindMarks, layoutMarks } from '../../../../../src/components/modules/find/find-marks';

const NO_SCROLL = { x: 0, y: 0 };

const box = (left: number, width: number, extra: Partial<MatchBox> = {}): MatchBox => ({
  rects: [{ top: 10, left, width, height: 18 }],
  rtl: false,
  current: false,
  ...extra,
});

const capsIn = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-blok-testid="find-cap"]'));

const seamsIn = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-blok-testid="find-seam"]'));

describe('layoutMarks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives a match a round end on each side of its fill', () => {
    const [marks] = layoutMarks([box(100, 40)], NO_SCROLL, 1);

    expect(marks.start).toEqual({ x: 100, top: 10, height: 18, side: 'left', solid: false });
    expect(marks.end).toEqual({ x: 140, top: 10, height: 18, side: 'right', solid: false });
    expect(marks.seam).toBeNull();
  });

  it('draws the current match\'s ends solid', () => {
    const [marks] = layoutMarks([box(100, 40, { current: true })], NO_SCROLL, 1);

    expect(marks.start?.solid).toBe(true);
    expect(marks.end?.solid).toBe(true);
  });

  it('puts a line, and no round ends, where two matches touch', () => {
    const [first, second] = layoutMarks([box(100, 30), box(130, 30)], NO_SCROLL, 1);

    expect(second.seam).toEqual({ x: 130, top: 10, height: 18 });
    expect(first.end).toBeNull();
    expect(second.start).toBeNull();
    expect(first.start?.x).toBe(100);
    expect(second.end?.x).toBe(160);
    expect(first.seam).toBeNull();
  });

  it('keeps the round ends of matches a space apart', () => {
    const [first, second] = layoutMarks([box(100, 30), box(134, 30)], NO_SCROLL, 1);

    expect(first.end).not.toBeNull();
    expect(second.start).not.toBeNull();
    expect(second.seam).toBeNull();
  });

  it('does not join matches on different lines', () => {
    const [first, second] = layoutMarks([
      box(100, 30),
      { rects: [{ top: 40, left: 130, width: 30, height: 18 }], rtl: false, current: false },
    ], NO_SCROLL, 1);

    expect(first.end).not.toBeNull();
    expect(second.seam).toBeNull();
  });

  it('rounds a wrapped match once: where it starts and where it ends', () => {
    const [marks] = layoutMarks([{
      rects: [{ top: 10, left: 300, width: 60, height: 18 }, { top: 30, left: 20, width: 40, height: 18 }],
      rtl: false,
      current: false,
    }], NO_SCROLL, 1);

    expect(marks.start).toMatchObject({ x: 300, top: 10, side: 'left' });
    expect(marks.end).toMatchObject({ x: 60, top: 30, side: 'right' });
  });

  it('starts a right-to-left match on its right', () => {
    const [marks] = layoutMarks([box(100, 40, { rtl: true })], NO_SCROLL, 1);

    expect(marks.start).toMatchObject({ x: 140, side: 'right' });
    expect(marks.end).toMatchObject({ x: 100, side: 'left' });
  });

  it('joins touching right-to-left matches at the first one\'s left edge', () => {
    const [first, second] = layoutMarks([box(130, 30, { rtl: true }), box(100, 30, { rtl: true })], NO_SCROLL, 1);

    expect(second.seam?.x).toBe(130);
    expect(first.end).toBeNull();
    expect(second.start).toBeNull();
  });

  // The browser paints a highlight fill on whole device pixels. An end that is not, leaves a hairline beside it.
  it('snaps to device pixels, as the fill does', () => {
    const [marks] = layoutMarks([{ rects: [{ top: 676.53, left: 456.75, width: 11.19, height: 16 }], rtl: false, current: false }], NO_SCROLL, 1);

    expect(marks.start).toMatchObject({ x: 457, top: 677, height: 16 });
    expect(marks.end?.x).toBe(468);

    const [sharp] = layoutMarks([{ rects: [{ top: 676.53, left: 456.76, width: 11.19, height: 16 }], rtl: false, current: false }], NO_SCROLL, 2);

    expect(sharp.start).toMatchObject({ x: 457, top: 676.5 });
    expect(sharp.end?.x).toBe(468);
  });

  it('answers in page coordinates, so the page scroll carries the marks', () => {
    const [marks] = layoutMarks([box(100, 40)], { x: 5, y: 200 }, 1);

    expect(marks.start).toMatchObject({ x: 105, top: 210 });
  });

  it('drops an end that a scroller has cut off', () => {
    const [marks] = layoutMarks([box(100, 40, { clip: { top: 0, left: 120, width: 300, height: 100 } })], NO_SCROLL, 1);

    expect(marks.start).toBeNull();
    expect(marks.end).not.toBeNull();
  });

  it('gives a match with no boxes no marks', () => {
    expect(layoutMarks([{ rects: [], rtl: false, current: false }], NO_SCROLL, 1)).toEqual([{ start: null, end: null, seam: null }]);
  });
});

describe('FindMarks', () => {
  let container: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    container.remove();
  });

  it('adds nothing to the container until it first draws', () => {
    const marks = new FindMarks(container);

    expect(container.children).toHaveLength(0);

    marks.destroy();
  });

  it('places a left end in the 2px before the fill and a right end in the 2px after it', () => {
    const marks = new FindMarks(container);

    marks.draw(layoutMarks([box(100, 40)], NO_SCROLL, 1));

    const [start, end] = capsIn(container);

    expect(start.getAttribute('data-blok-find-cap')).toBe('left');
    expect(start.style.transform).toBe('translate(98px, 10px)');
    expect(start.style.height).toBe('18px');
    expect(end.getAttribute('data-blok-find-cap')).toBe('right');
    // The end's own width is the stylesheet's; it is pulled back by it, so its right edge is on 142.
    expect(end.style.transform).toBe('translate(142px, 10px) translateX(-100%)');

    marks.destroy();
  });

  it('marks the current match\'s ends solid, and only those', () => {
    const marks = new FindMarks(container);

    marks.draw(layoutMarks([box(100, 40, { current: true }), box(200, 40)], NO_SCROLL, 1));

    expect(capsIn(container).map((cap) => cap.hasAttribute('data-blok-find-cap-solid'))).toEqual([true, true, false, false]);

    marks.destroy();
  });

  it('centres a 2px line on the seam of touching matches', () => {
    const marks = new FindMarks(container);

    marks.draw(layoutMarks([box(100, 30), box(130, 30)], NO_SCROLL, 1));

    const [seam] = seamsIn(container);

    expect(seamsIn(container)).toHaveLength(1);
    expect(seam.style.transform).toBe('translate(129px, 10px)');
    expect(seam.style.height).toBe('18px');
    expect(capsIn(container)).toHaveLength(2);

    marks.destroy();
  });

  it('reuses its elements and drops the spare ones on the next draw', () => {
    const marks = new FindMarks(container);

    marks.draw(layoutMarks([box(100, 30), box(130, 30), box(300, 30)], NO_SCROLL, 1));
    const before = capsIn(container);

    marks.draw(layoutMarks([box(50, 30, { current: true })], NO_SCROLL, 1));

    expect(capsIn(container)).toHaveLength(2);
    expect(capsIn(container)[0]).toBe(before[0]);
    expect(capsIn(container)[0].hasAttribute('data-blok-find-cap-solid')).toBe(true);
    expect(seamsIn(container)).toHaveLength(0);

    marks.destroy();
  });

  it('shows only the asked part of a sweeping end', () => {
    const marks = new FindMarks(container);

    marks.draw(layoutMarks([box(100, 40)], NO_SCROLL, 1));
    marks.drawSweep([
      { x: 100, top: 10, height: 18, side: 'left', solid: true, show: [0, 1.5] },
      { x: 140, top: 10, height: 18, side: 'right', solid: true, show: [0.5, 2] },
    ]);

    const sweeping = Array.from(container.querySelectorAll<HTMLElement>('[data-blok-find-cap-sweep]'));

    expect(sweeping).toHaveLength(2);
    expect(sweeping.every((cap) => cap.hasAttribute('data-blok-find-cap-solid'))).toBe(true);
    // Left end: 1.5px of it shows, the part next to the fill.
    expect(sweeping[0].style.clipPath).toBe('inset(0px calc(100% - 2px) 0px 0.5px)');
    // Right end: its outer 1.5px shows.
    expect(sweeping[1].style.clipPath).toBe('inset(0px 0px 0px calc(100% - 1.5px))');

    marks.drawSweep([]);

    expect(container.querySelectorAll('[data-blok-find-cap-sweep]')).toHaveLength(0);
    expect(capsIn(container)).toHaveLength(2);

    marks.destroy();
  });

  it('takes the match colours from the editor, since it lives outside it', () => {
    const editor = document.createElement('div');

    editor.style.setProperty('--blok-find-highlight-match-unselected-fill', 'rgba(1, 2, 3, 0.4)');
    editor.style.setProperty('--blok-find-highlight-match-selected-fill', 'rgb(4, 5, 6)');
    editor.style.setProperty('--blok-yellow-line-accent', 'rgb(7, 8, 9)');
    document.body.appendChild(editor);
    const marks = new FindMarks(container, editor);

    marks.draw(layoutMarks([box(100, 40)], NO_SCROLL, 1));

    const root = container.querySelector<HTMLElement>('[data-blok-testid="find-marks"]');

    expect(root?.style.getPropertyValue('--blok-find-highlight-match-unselected-fill')).toBe('rgba(1, 2, 3, 0.4)');
    expect(root?.style.getPropertyValue('--blok-find-highlight-match-selected-fill')).toBe('rgb(4, 5, 6)');
    expect(root?.style.getPropertyValue('--blok-yellow-line-accent')).toBe('rgb(7, 8, 9)');
    expect(root?.getAttribute('aria-hidden')).toBe('true');
    expect(root?.style.pointerEvents).toBe('none');

    marks.destroy();
    editor.remove();
  });

  it('hides without forgetting, and removes itself on destroy', () => {
    const marks = new FindMarks(container);

    marks.draw(layoutMarks([box(100, 40)], NO_SCROLL, 1));
    marks.hide();

    expect(container.querySelector<HTMLElement>('[data-blok-testid="find-marks"]')?.hidden).toBe(true);

    marks.draw(layoutMarks([box(100, 40)], NO_SCROLL, 1));

    expect(container.querySelector<HTMLElement>('[data-blok-testid="find-marks"]')?.hidden).toBe(false);

    marks.destroy();

    expect(container.children).toHaveLength(0);
  });
});
