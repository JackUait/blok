import { describe, it, expect, vi } from 'vitest';
import {
  computeWidthResult,
  attachResizeHandle,
  alignmentFraction,
  computeHeightResult,
  attachHeightResizeHandle,
  MIN_HEIGHT_PX,
  MAX_HEIGHT_PX,
} from '../../../../src/tools/image/resizer';

const NOTION_COLUMN = 704;
// Two decimals of a percent land within 0.04px; the picture is drawn on the whole pixel.
const px = (percent: number, container = NOTION_COLUMN): number => Math.round((percent * container) / 100);

describe('computeWidthResult', () => {
  // Notion live: a centered 704px image, its right pill dragged left in 37.5px steps.
  const notionDrag = (currentX: number): number => px(computeWidthResult({
    edge: 'right',
    containerWidth: NOTION_COLUMN,
    startWidth: NOTION_COLUMN,
    startX: 1000,
    currentX,
    alignFrac: 0.5,
  }).percent);

  it('snaps the width in 48px steps of the block box, as in Notion', () => {
    expect(notionDrag(1000 - 37.5)).toBe(608);
    expect(notionDrag(1000 - 75)).toBe(560);
    expect(notionDrag(1000 - 112.5)).toBe(464);
    expect(notionDrag(1000 - 150)).toBe(368);
  });

  it('leaves full width after 16px of travel, as Notion\'s picture, video and embed (steps at 16, 29, 53)', () => {
    // Centred, so the width moves 2px per pointer px: raw 674 at 15px, 672 at 16px.
    expect(notionDrag(1000 - 15)).toBe(704);
    expect(notionDrag(1000 - 16)).toBe(656);
    expect(notionDrag(1000 - 28)).toBe(656);
    expect(notionDrag(1000 - 29)).toBe(608);
    expect(notionDrag(1000 - 52)).toBe(608);
    expect(notionDrag(1000 - 53)).toBe(560);
  });

  it('snaps in 12px steps while the width is under 144px', () => {
    const result = computeWidthResult({
      edge: 'right', containerWidth: 1000, startWidth: 200, startX: 0, currentX: -100, alignFrac: 0,
    });

    expect(px(result.percent, 1000)).toBe(80);
  });

  it('follows the pointer unsnapped when asked, still above the snapped floor', () => {
    const base = { edge: 'right' as const, containerWidth: 1000, startWidth: 704, startX: 0, alignFrac: 0, snap: false };

    expect(computeWidthResult({ ...base, currentX: -75 }).percent).toBe(62.9);
    expect(px(computeWidthResult({ ...base, currentX: -2000, minWidthPx: 230 }).percent, 1000)).toBe(224);
  });

  it('stops an image at Notion\'s 36px block box (20px picture) by default', () => {
    const result = computeWidthResult({
      edge: 'right', containerWidth: NOTION_COLUMN, startWidth: NOTION_COLUMN, startX: 1000, currentX: 0, alignFrac: 0.5,
    });

    expect(px(result.percent)).toBe(20);
    expect(result.clampedToMin).toBe(true);
  });

  it('floors at minWidthPx, then snaps, like Notion\'s 246px embed floor showing as 224', () => {
    const result = computeWidthResult({
      edge: 'right', containerWidth: NOTION_COLUMN, startWidth: NOTION_COLUMN, startX: 1000, currentX: 0, alignFrac: 0.5, minWidthPx: 230,
    });

    expect(px(result.percent)).toBe(224);
    expect(result.clampedToMin).toBe(true);
  });

  it('does not flag clampedToMin while the width stays above the floor', () => {
    expect(computeWidthResult({
      edge: 'right', containerWidth: 1000, startWidth: 464, startX: 0, currentX: 48, alignFrac: 0, minWidthPx: 300,
    }).clampedToMin).toBe(false);
  });

  it('grows 1x from an anchored edge and 2x when centered', () => {
    const base = { containerWidth: 1000, startWidth: 464 };

    expect(computeWidthResult({ ...base, edge: 'right', startX: 0, currentX: 48, alignFrac: 0 }).percent).toBe(51.2);
    expect(computeWidthResult({ ...base, edge: 'left', startX: 0, currentX: -48, alignFrac: 1 }).percent).toBe(51.2);
    expect(computeWidthResult({ ...base, edge: 'right', startX: 0, currentX: 48, alignFrac: 0.5 }).percent).toBe(56);
    expect(computeWidthResult({ ...base, edge: 'left', startX: 0, currentX: -48, alignFrac: 0.5 }).percent).toBe(56);
  });

  it('falls back to 1x when the dragged edge is the anchor (no division by zero)', () => {
    const base = { containerWidth: 1000, startWidth: 464 };

    expect(computeWidthResult({ ...base, edge: 'right', startX: 0, currentX: 48, alignFrac: 1 }).percent).toBe(51.2);
    expect(computeWidthResult({ ...base, edge: 'left', startX: 0, currentX: -48, alignFrac: 0 }).percent).toBe(51.2);
  });

  it('becomes full width within 32px of the container, the edge not counted', () => {
    const base = { edge: 'right' as const, containerWidth: 1000, startWidth: 900, startX: 0, alignFrac: 0 };

    expect(computeWidthResult({ ...base, currentX: 68 }).percent).toBe(94.4);
    expect(computeWidthResult({ ...base, currentX: 69 }).percent).toBe(100);
    expect(computeWidthResult({ ...base, currentX: 5000 }).percent).toBe(100);
  });

  // r12-notion item 3: from a 384 block (368 media), Notion steps at 20, 44 … 140px of travel.
  // A saved 52.27% draws 367.97px, which must still step on Notion's pixel.
  it('steps on Notion\'s travel when growing from a saved percent a hair under its pixel', () => {
    const grow = (travel: number, startWidth: number): number => px(computeWidthResult({
      edge: 'right', containerWidth: NOTION_COLUMN, startWidth, startX: 0, currentX: travel, alignFrac: 0.5,
    }).percent);
    const start = (52.27 * NOTION_COLUMN) / 100;

    expect(grow(19, start)).toBe(368);
    expect(grow(20, start)).toBe(416);
    expect(grow(43, start)).toBe(416);
    expect(grow(44, start)).toBe(464);
    expect(grow(140, start)).toBe(656);
    expect(grow(152, start)).toBe(656);
    expect(grow(153, start)).toBe(704);
    // A start a hair over its pixel (54.55% = 384.03) keeps Notion's absolute grid: 368 at once, 416 at 12.
    const over = (54.55 * NOTION_COLUMN) / 100;

    expect(grow(1, over)).toBe(368);
    expect(grow(11, over)).toBe(368);
    expect(grow(12, over)).toBe(416);
  });

  it('never goes under minPercent of the container, even where a step would land under it', () => {
    const base = { edge: 'right' as const, containerWidth: 704, startWidth: 704, startX: 1000, alignFrac: 0.5, minPercent: 10 };

    // 10% of 704 is 70.4. Without it, raw 70 snaps to 56 (7.95%), and a far drag to the 20px picture (2.84%).
    expect(computeWidthResult({ ...base, currentX: 0 })).toMatchObject({ percent: 10, clampedToMin: true });
    expect(computeWidthResult({ ...base, currentX: 1000 - 317 }).percent).toBe(10);
    // Above the floor the 12px grid holds: raw 104 gives a 108 box, a 92px picture.
    expect(computeWidthResult({ ...base, currentX: 1000 - 300 })).toMatchObject({ percent: 13.07, clampedToMin: false });
  });

  // The whole-px start must never sit above the box itself, or a fractional box starts past full width.
  it('keeps Notion\'s 16/29/53 shrink steps in a fractional 321.5px box', () => {
    const shrink = (travel: number): number => computeWidthResult({
      edge: 'right', containerWidth: 321.5, startWidth: 321.5, startX: 1000, currentX: 1000 - travel, alignFrac: 0.5,
    }).percent;

    expect(shrink(15)).toBe(100);
    expect(shrink(16)).toBeLessThan(100);
    expect(shrink(29)).toBeLessThan(shrink(28));
    expect(shrink(53)).toBeLessThan(shrink(52));
    expect(shrink(28)).toBe(shrink(16));
    expect(shrink(52)).toBe(shrink(29));
  });

  it('does not reach past a fractional 695.7px column on a press with no movement', () => {
    const result = computeWidthResult({
      edge: 'right', containerWidth: 695.7, startWidth: 695.7, startX: 1000, currentX: 1000, alignFrac: 0.5, bleedWidth: 900,
    });

    expect(result).toMatchObject({ over: 0, bleed: false, percent: 100 });
  });

  // 10% of 704 is 70.4. Raw 89 snaps to 68, under it, so the width already stops there.
  it('shows the can\'t-shrink cue from where the width stops at minPercent', () => {
    const at = (raw: number): ReturnType<typeof computeWidthResult> => computeWidthResult({
      edge: 'right', containerWidth: 704, startWidth: 704, startX: 1000, currentX: 1000 - (704 - raw), alignFrac: 0, minPercent: 10,
    });

    expect(at(89)).toMatchObject({ percent: 10, clampedToMin: true });
    expect(at(90)).toMatchObject({ clampedToMin: false });
    expect(at(90).percent).toBeGreaterThan(10);
  });

  it('keeps two decimals of the percent so a reload lands on the same pixel', () => {
    const result = computeWidthResult({
      edge: 'right', containerWidth: 703, startWidth: 608, startX: 0, currentX: 0, alignFrac: 0,
    });

    expect(result.percent).toBe(86.49);
  });
});

describe('attachResizeHandle', () => {
  function makeRect(width: number, left = 0): DOMRect {
    return {
      left,
      right: left + width,
      width,
      top: 0,
      bottom: 100,
      height: 100,
      x: left,
      y: 0,
      toJSON: () => ({}),
    };
  }

  it('captures starting width on pointerdown so first move does not jump (center symmetric)', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    parent.appendChild(figure);
    Object.defineProperty(parent, 'getBoundingClientRect', {
      value: () => makeRect(1000, 0),
    });
    Object.defineProperty(figure, 'getBoundingClientRect', {
      value: () => makeRect(464, 268),
    });
    const handle = document.createElement('div');
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    const updates: number[] = [];
    let committed: number | undefined;
    const detach = attachResizeHandle({
      handle,
      figure,
      container: parent,
      edge: 'right',
      onPreview: (p) => updates.push(p),
      onCommit: (p) => { committed = p; },
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 750, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 750, bubbles: true }));

    expect(updates[0]).toBe(46.4);

    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 850, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 850, bubbles: true }));

    expect(updates[updates.length - 1]).toBe(65.6);
    expect(committed).toBe(65.6);
    detach();
  });

  // The figure's width percent is of the container's content box, so its inline padding is not room to resize into.
  it('measures percents against the container less its inline padding', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    parent.appendChild(figure);
    parent.style.paddingLeft = '50px';
    parent.style.paddingRight = '50px';
    document.body.appendChild(parent);
    Object.defineProperty(parent, 'getBoundingClientRect', {
      value: () => makeRect(1000, 0),
    });
    Object.defineProperty(figure, 'getBoundingClientRect', {
      value: () => makeRect(450, 275),
    });
    const handle = document.createElement('div');
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    const updates: number[] = [];
    const detach = attachResizeHandle({
      handle,
      figure,
      container: parent,
      edge: 'right',
      onPreview: (p) => updates.push(p),
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 725, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 725, bubbles: true }));

    // 450 snaps to Notion's 416 (432 - 16): of the 900 content box, not the 1000 box.
    expect(updates[0]).toBe(46.22);
    detach();
    parent.remove();
  });

  it('toggles data-resize-blocked on the figure while pinned at the floor, clears on release', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    parent.appendChild(figure);
    Object.defineProperty(parent, 'getBoundingClientRect', {
      value: () => makeRect(1000, 0),
    });
    Object.defineProperty(figure, 'getBoundingClientRect', {
      value: () => makeRect(464, 268),
    });
    const handle = document.createElement('div');
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    const detach = attachResizeHandle({
      handle,
      figure,
      container: parent,
      edge: 'right',
      minWidthPx: 300,
      onPreview: () => undefined,
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 750, bubbles: true }));
    // Push well above the floor first → not blocked.
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 900, bubbles: true }));
    expect(figure.getAttribute('data-resize-blocked')).not.toBe('true');
    // Then yank far past the wall → pinned at the floor → blocked.
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: -2000, bubbles: true }));
    expect(figure.getAttribute('data-resize-blocked')).toBe('true');
    // Releasing clears the cue.
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: -2000, bubbles: true }));
    expect(figure.getAttribute('data-resize-blocked')).not.toBe('true');
    detach();
  });

  it('resolves a function-form minWidthPx at drag start (context-dependent floor)', () => {
    // The floor for an image depends on where it lives (e.g. inside a table cell),
    // which is only known once mounted — so it's supplied as a thunk resolved on
    // pointerdown, not a fixed number captured at attach time.
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    parent.appendChild(figure);
    Object.defineProperty(parent, 'getBoundingClientRect', {
      value: () => makeRect(1000, 0),
    });
    Object.defineProperty(figure, 'getBoundingClientRect', {
      value: () => makeRect(464, 268),
    });
    const handle = document.createElement('div');
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    let resolvedAtDown = false;
    const updates: number[] = [];
    const detach = attachResizeHandle({
      handle,
      figure,
      container: parent,
      edge: 'right',
      minWidthPx: () => { resolvedAtDown = true; return 300; },
      onPreview: (p) => updates.push(p),
      onCommit: () => undefined,
    });

    // Thunk is not consulted until a drag begins.
    expect(resolvedAtDown).toBe(false);
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 750, bubbles: true }));
    expect(resolvedAtDown).toBe(true);
    // Yank far past the floor: pinned at the 300px floor, snapped to 320.
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: -2000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: -2000, bubbles: true }));
    expect(updates[updates.length - 1]).toBe(32);
    detach();
  });

  it('left-edge grows symmetrically as pointer moves left (center default)', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    parent.appendChild(figure);
    Object.defineProperty(parent, 'getBoundingClientRect', {
      value: () => makeRect(1000, 0),
    });
    Object.defineProperty(figure, 'getBoundingClientRect', {
      value: () => makeRect(464, 268),
    });
    const handle = document.createElement('div');
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    const updates: number[] = [];
    const detach = attachResizeHandle({
      handle,
      figure,
      container: parent,
      edge: 'left',
      onPreview: (p) => updates.push(p),
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 250, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 150, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 150, bubbles: true }));

    expect(updates[updates.length - 1]).toBe(65.6);
    detach();
  });

  it('does not apply translateX on center alignment (auto-centering handles symmetry)', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    parent.appendChild(figure);
    Object.defineProperty(parent, 'getBoundingClientRect', {
      value: () => makeRect(1000, 0),
    });
    Object.defineProperty(figure, 'getBoundingClientRect', {
      value: () => makeRect(464, 268),
    });
    const handle = document.createElement('div');
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    const detach = attachResizeHandle({
      handle,
      figure,
      container: parent,
      edge: 'right',
      alignment: 'center',
      onPreview: () => undefined,
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 750, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 850, bubbles: true }));

    expect(figure.style.transform).toBe('');

    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 850, bubbles: true }));

    expect(figure.style.transform).toBe('');
    detach();
  });

  it('left-aligned right handle grows 1x (anchored at left)', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    parent.appendChild(figure);
    Object.defineProperty(parent, 'getBoundingClientRect', {
      value: () => makeRect(1000, 0),
    });
    Object.defineProperty(figure, 'getBoundingClientRect', {
      value: () => makeRect(464, 0),
    });
    const handle = document.createElement('div');
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    const updates: number[] = [];
    const detach = attachResizeHandle({
      handle,
      figure,
      container: parent,
      edge: 'right',
      alignment: 'left',
      onPreview: (p) => updates.push(p),
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 500, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 600, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 600, bubbles: true }));

    expect(updates[updates.length - 1]).toBe(56);
    expect(figure.style.transform).toBe('');
    detach();
  });

  it('honours a per-source minWidthPx floor while dragging smaller', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    parent.appendChild(figure);
    Object.defineProperty(parent, 'getBoundingClientRect', {
      value: () => makeRect(1000, 0),
    });
    Object.defineProperty(figure, 'getBoundingClientRect', {
      value: () => makeRect(1000, 0),
    });
    const handle = document.createElement('div');
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    const updates: number[] = [];
    let committed: number | undefined;
    const detach = attachResizeHandle({
      handle,
      figure,
      container: parent,
      edge: 'right',
      alignment: 'left',
      minWidthPx: 400,
      onPreview: (p) => updates.push(p),
      onCommit: (p) => { committed = p; },
    });

    // Drag the right edge far left; the 400px floor holds it.
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 100, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 100, bubbles: true }));

    expect(updates[updates.length - 1]).toBe(41.6);
    expect(committed).toBe(41.6);
    detach();
  });
});

describe('computeHeightResult', () => {
  it('grows by the pointer delta when dragging down', () => {
    expect(
      computeHeightResult({ startHeight: 480, startY: 300, currentY: 500 })
    ).toEqual({ heightPx: 680, clampedToMin: false });
  });

  it('shrinks by the pointer delta when dragging up', () => {
    expect(
      computeHeightResult({ startHeight: 480, startY: 500, currentY: 400 })
    ).toEqual({ heightPx: 380, clampedToMin: false });
  });

  it('pins at the global floor and reports the clamp', () => {
    expect(
      computeHeightResult({ startHeight: 480, startY: 1000, currentY: 0 })
    ).toEqual({ heightPx: MIN_HEIGHT_PX, clampedToMin: true });
    // Notion's embed height floor.
    expect(MIN_HEIGHT_PX).toBe(96);
  });

  it('raises the floor to a per-source minimum', () => {
    expect(
      computeHeightResult({ startHeight: 480, startY: 1000, currentY: 0, minHeightPx: 320 })
    ).toEqual({ heightPx: 320, clampedToMin: true });
  });

  it('caps at the global ceiling', () => {
    expect(
      computeHeightResult({ startHeight: 480, startY: 0, currentY: 10000 }).heightPx
    ).toBe(MAX_HEIGHT_PX);
  });

  it('rounds fractional pointer deltas to whole pixels', () => {
    expect(
      computeHeightResult({ startHeight: 480, startY: 0, currentY: 10.4 }).heightPx
    ).toBe(490);
  });
});

describe('attachHeightResizeHandle', () => {
  const setup = (): { figure: HTMLElement; handle: HTMLElement } => {
    const figure = document.createElement('figure');
    const handle = document.createElement('div');

    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    return { figure, handle };
  };

  const drag = (handle: HTMLElement, fromY: number, toY: number): void => {
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: fromY, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: toY, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: toY, bubbles: true }));
  };

  it('previews and commits the dragged height', () => {
    const { figure, handle } = setup();
    const updates: number[] = [];
    let committed: number | undefined;

    const detach = attachHeightResizeHandle({
      handle,
      figure,
      startHeight: () => 480,
      onPreview: (px) => updates.push(px),
      onCommit: (px) => { committed = px; },
    });

    drag(handle, 300, 500);

    expect(updates[updates.length - 1]).toBe(680);
    expect(committed).toBe(680);
    detach();
  });

  it('marks the figure resize-blocked while pinned at the floor and clears it on release', () => {
    const { figure, handle } = setup();

    const detach = attachHeightResizeHandle({
      handle,
      figure,
      startHeight: () => 480,
      minHeightPx: 320,
      onPreview: () => undefined,
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 0, bubbles: true }));
    expect(figure.getAttribute('data-resize-blocked')).toBe('true');
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 0, bubbles: true }));
    expect(figure.getAttribute('data-resize-blocked')).not.toBe('true');
    detach();
  });

  it('does not commit when the pointer never moved', () => {
    const { figure, handle } = setup();
    let committed: number | undefined;

    const detach = attachHeightResizeHandle({
      handle,
      figure,
      startHeight: () => 480,
      onPreview: () => undefined,
      onCommit: (px) => { committed = px; },
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 300, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 300, bubbles: true }));

    expect(committed).toBeUndefined();
    detach();
  });
});

describe('alignmentFraction', () => {
  it('maps left to 0', () => {
    expect(alignmentFraction('left')).toBe(0);
  });
  it('maps center to 0.5', () => {
    expect(alignmentFraction('center')).toBe(0.5);
  });
  it('maps right to 1', () => {
    expect(alignmentFraction('right')).toBe(1);
  });
});

describe('snap on release', () => {
  it('previews the free width and commits the snapped one', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    const handle = document.createElement('div');
    parent.appendChild(figure);
    figure.appendChild(handle);
    const rect = (width: number): DOMRect => ({ left: 0, right: width, width, top: 0, bottom: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) });
    Object.defineProperty(parent, 'getBoundingClientRect', { value: () => rect(1000) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(704) });
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;
    const previews: number[] = [];
    let committed: number | undefined;
    const detach = attachResizeHandle({
      handle, figure, container: parent, edge: 'right', alignment: 'left', snap: 'release',
      onPreview: (p) => previews.push(p), onCommit: (p) => { committed = p; },
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 0, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: -75, bubbles: true }));

    expect(previews.at(-1)).toBe(62.9);

    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: -75, bubbles: true }));

    expect(committed).toBe(60.8);
    expect(previews.at(-1)).toBe(60.8);
    detach();
  });
});

describe('resize start', () => {
  it('runs onStart on pointerdown, before the first preview', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    const handle = document.createElement('div');
    parent.appendChild(figure);
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    const calls: string[] = [];
    const detach = attachResizeHandle({
      handle,
      figure,
      container: parent,
      edge: 'right',
      onStart: () => calls.push('start'),
      onPreview: () => calls.push('preview'),
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 0, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 10, bubbles: true }));

    expect(calls).toEqual(['start', 'preview']);
    detach();
  });

  it('runs onStart for a bottom handle too', () => {
    const figure = document.createElement('figure');
    const handle = document.createElement('div');
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    const onStart = vi.fn();
    const detach = attachHeightResizeHandle({
      handle, figure, startHeight: () => 300, onStart, onPreview: () => undefined, onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 0, bubbles: true }));

    expect(onStart).toHaveBeenCalledTimes(1);
    detach();
  });
});

describe('resize container', () => {
  it('measures the container without its padding, the box a percent width uses', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    const handle = document.createElement('div');
    parent.style.paddingLeft = '2px';
    parent.style.paddingRight = '14px';
    parent.appendChild(figure);
    figure.appendChild(handle);
    document.body.appendChild(parent);
    const rect = (width: number): DOMRect => ({ left: 0, right: width, width, top: 0, bottom: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) });
    Object.defineProperty(parent, 'getBoundingClientRect', { value: () => rect(720) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(704) });
    handle.setPointerCapture = (): void => undefined;
    const updates: number[] = [];
    const detach = attachResizeHandle({
      handle, figure, container: parent, edge: 'right', alignment: 'center', onPreview: (p) => updates.push(p), onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 700, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 662.5, bubbles: true }));

    // Notion: 704 dragged in 37.5px from centre lands on 608 of the 704 box.
    expect(Math.round((updates.at(-1) ?? 0) * 7.04)).toBe(608);
    detach();
    parent.remove();
  });
});

describe('full width', () => {
  const base = { edge: 'right' as const, containerWidth: 704, startWidth: 704, startX: 0, alignFrac: 0.5, bleedWidth: 914 };

  it('fills the page width within one step of it, as Notion does', () => {
    expect(computeWidthResult({ ...base, currentX: 100 })).toEqual({ percent: 100, clampedToMin: false, bleed: true, over: 0 });
  });

  it('grows past the column toward the page while dragged, as Notion\'s 887-wide frame', () => {
    expect(computeWidthResult({ ...base, currentX: 50 })).toEqual({ percent: 100, clampedToMin: false, bleed: false, over: 100 });
    // Notion's frame: 887 on a 914 page is still short of full width.
    expect(computeWidthResult({ ...base, currentX: 91.5 })).toEqual({ percent: 100, clampedToMin: false, bleed: false, over: 183 });
  });

  it('never grows past the column without a page width', () => {
    expect(computeWidthResult({ ...base, bleedWidth: undefined, currentX: 50 }).over).toBe(0);
  });

  it('leaves the page width when dragged in by more than a step', () => {
    const result = computeWidthResult({ ...base, startWidth: 914, currentX: -60 });

    expect(result.bleed).toBe(false);
    expect(result.percent).toBe(100);
    expect(computeWidthResult({ ...base, startWidth: 914, currentX: -10 }).bleed).toBe(true);
  });

  it('never bleeds without a page width wider than the column', () => {
    expect(computeWidthResult({ ...base, bleedWidth: undefined, currentX: 400 }).bleed).toBe(false);
  });
});

describe('resizing mark', () => {
  const setup = (): { figure: HTMLElement; handle: HTMLElement } => {
    const parent = document.createElement('div');
    const figure = document.createElement('figure');
    const handle = document.createElement('div');

    parent.appendChild(figure);
    figure.appendChild(handle);
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    return { figure, handle };
  };

  // The embed hides its toolbar on it, as Notion does mid-drag.
  it('marks the figure while a width drag moves, and clears it on release', () => {
    const { figure, handle } = setup();
    const detach = attachResizeHandle({
      handle,
      figure,
      container: figure.parentElement ?? figure,
      edge: 'right',
      onPreview: () => undefined,
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 100, bubbles: true }));

    expect(figure.hasAttribute('data-resizing')).toBe(false);

    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 80, bubbles: true }));

    expect(figure.hasAttribute('data-resizing')).toBe(true);

    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 80, bubbles: true }));

    expect(figure.hasAttribute('data-resizing')).toBe(false);
    detach();
  });

  // Notion hides the handles while a side drag of a video or an embed moves.
  it('fades the handles while a fadeHandles drag moves, and clears it on release', () => {
    const { figure, handle } = setup();
    const detach = attachResizeHandle({
      handle,
      figure,
      container: figure.parentElement ?? figure,
      edge: 'right',
      fadeHandles: true,
      onPreview: () => undefined,
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 100, bubbles: true }));

    expect(figure.hasAttribute('data-resize-fade')).toBe(false);

    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 80, bubbles: true }));

    expect(figure.hasAttribute('data-resize-fade')).toBe(true);

    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 80, bubbles: true }));

    expect(figure.hasAttribute('data-resize-fade')).toBe(false);
    detach();
  });

  // The cursor rule keys on the holder's own attribute: a :has() on every holder restyles them all per insert.
  it('marks its own block holder while a side drag moves, and clears it on release, cancel and detach', () => {
    const { figure, handle } = setup();
    const holder = document.createElement('div');

    holder.setAttribute('data-blok-element', '');
    holder.appendChild(figure.parentElement ?? figure);
    const opts = {
      handle,
      figure,
      container: figure.parentElement ?? figure,
      edge: 'right' as const,
      fadeHandles: true,
      onPreview: (): void => undefined,
      onCommit: (): void => undefined,
    };
    const detach = attachResizeHandle(opts);
    const move = (): void => {
      handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 100, bubbles: true }));
      handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 80, bubbles: true }));
    };

    move();
    expect(holder.hasAttribute('data-blok-side-resizing')).toBe(true);
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 80, bubbles: true }));
    expect(holder.hasAttribute('data-blok-side-resizing')).toBe(false);

    move();
    handle.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, clientX: 80, bubbles: true }));
    expect(holder.hasAttribute('data-blok-side-resizing')).toBe(false);

    move();
    detach();
    expect(holder.hasAttribute('data-blok-side-resizing')).toBe(false);
  });

  it('keeps the handles on a drag that does not ask to fade them (a corner)', () => {
    const { figure, handle } = setup();
    const detach = attachResizeHandle({
      handle,
      figure,
      container: figure.parentElement ?? figure,
      edge: 'right',
      onPreview: () => undefined,
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 100, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 80, bubbles: true }));

    expect(figure.hasAttribute('data-resize-fade')).toBe(false);

    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 80, bubbles: true }));
    detach();
  });

  // r12-notion item 4: Notion eases each width step of a picture or video over 0.2s, but a change
  // made by the gesture's first pointermove jumps. The CSS transition keys on this mark.
  describe('ease mark', () => {
    const down = (handle: HTMLElement): void => {
      handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 100, bubbles: true }));
    };
    const move = (handle: HTMLElement, clientX: number): void => {
      handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX, bubbles: true }));
    };

    it('arms from the second move, so the first move\'s change jumps, and clears on release, cancel and detach', () => {
      const { figure, handle } = setup();
      const marked: boolean[] = [];
      const detach = attachResizeHandle({
        handle,
        figure,
        container: figure.parentElement ?? figure,
        edge: 'right',
        ease: 'after-first-move',
        onPreview: () => marked.push(figure.hasAttribute('data-resize-ease')),
        onCommit: () => undefined,
      });

      down(handle);
      move(handle, 80);
      move(handle, 60);
      // The mark is in place before the second width is written, or that change would jump too.
      expect(marked).toEqual([false, true]);

      handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 60, bubbles: true }));
      expect(figure.hasAttribute('data-resize-ease')).toBe(false);

      down(handle);
      move(handle, 80);
      expect(figure.hasAttribute('data-resize-ease')).toBe(false);
      move(handle, 60);
      handle.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, clientX: 60, bubbles: true }));
      expect(figure.hasAttribute('data-resize-ease')).toBe(false);

      down(handle);
      move(handle, 80);
      move(handle, 60);
      detach();
      expect(figure.hasAttribute('data-resize-ease')).toBe(false);
    });

    it('arms on the first move when asked to ease every move (the embed)', () => {
      const { figure, handle } = setup();
      const detach = attachResizeHandle({
        handle,
        figure,
        container: figure.parentElement ?? figure,
        edge: 'right',
        ease: 'every-move',
        onPreview: () => undefined,
        onCommit: () => undefined,
      });

      down(handle);
      move(handle, 80);
      expect(figure.hasAttribute('data-resize-ease')).toBe(true);
      handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 80, bubbles: true }));
      expect(figure.hasAttribute('data-resize-ease')).toBe(false);
      detach();
    });

    it('never arms on a drag that does not ask to ease (an embed corner)', () => {
      const { figure, handle } = setup();
      const detach = attachResizeHandle({
        handle,
        figure,
        container: figure.parentElement ?? figure,
        edge: 'right',
        onPreview: () => undefined,
        onCommit: () => undefined,
      });

      down(handle);
      move(handle, 80);
      move(handle, 60);
      expect(figure.hasAttribute('data-resize-ease')).toBe(false);
      handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 60, bubbles: true }));
      detach();
    });
  });

  it('marks the figure while a height drag moves, and clears it on cancel', () => {
    const { figure, handle } = setup();
    const detach = attachHeightResizeHandle({
      handle,
      figure,
      startHeight: () => 200,
      onPreview: () => undefined,
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 100, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 140, bubbles: true }));

    expect(figure.hasAttribute('data-resizing')).toBe(true);

    handle.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true }));

    expect(figure.hasAttribute('data-resizing')).toBe(false);
    detach();
  });
});

describe('Escape during a resize', () => {
  const setup = (): { container: HTMLElement; figure: HTMLElement; handle: HTMLElement } => {
    const container = document.createElement('div');
    const figure = document.createElement('figure');
    const handle = document.createElement('div');

    container.appendChild(figure);
    figure.appendChild(handle);
    document.body.appendChild(container);
    Object.defineProperty(container, 'getBoundingClientRect', { value: () => ({ width: 704, left: 0 }) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => ({ width: 704, left: 0 }) });
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    return { container, figure, handle };
  };

  const escape = (): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    document.body.dispatchEvent(event);

    return event;
  };

  it('puts the width back, ignores later moves and commits nothing on release, as Notion', () => {
    const { container, figure, handle } = setup();
    const previews: number[] = [];
    const commits: number[] = [];
    const cancels: number[] = [];
    const detach = attachResizeHandle({
      handle,
      figure,
      container,
      edge: 'right',
      onPreview: (percent) => previews.push(percent),
      onCommit: (percent) => commits.push(percent),
      onCancel: () => cancels.push(1),
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 800, bubbles: true }));
    expect(figure.hasAttribute('data-resizing')).toBe(true);

    const event = escape();

    expect(cancels).toHaveLength(1);
    expect(event.defaultPrevented).toBe(true);
    expect(figure.hasAttribute('data-resizing')).toBe(false);

    const before = previews.length;

    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 900, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 900, bubbles: true }));

    expect(previews).toHaveLength(before);
    expect(commits).toEqual([]);
    detach();
    container.remove();
  });

  it('leaves Escape alone when no drag is held', () => {
    const { container, figure, handle } = setup();
    const cancels: number[] = [];
    const detach = attachResizeHandle({
      handle,
      figure,
      container,
      edge: 'right',
      onPreview: () => undefined,
      onCommit: () => undefined,
      onCancel: () => cancels.push(1),
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 1000, bubbles: true }));

    expect(escape().defaultPrevented).toBe(false);
    expect(cancels).toEqual([]);
    detach();
    container.remove();
  });

  it('cancels a height drag the same way', () => {
    const { container, figure, handle } = setup();
    const commits: number[] = [];
    const cancels: number[] = [];
    const detach = attachHeightResizeHandle({
      handle,
      figure,
      startHeight: () => 320,
      onPreview: () => undefined,
      onCommit: (height) => commits.push(height),
      onCancel: () => cancels.push(1),
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 500, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 600, bubbles: true }));
    escape();
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 650, bubbles: true }));

    expect(cancels).toHaveLength(1);
    expect(commits).toEqual([]);
    expect(figure.hasAttribute('data-resizing')).toBe(false);
    detach();
    container.remove();
  });
});
