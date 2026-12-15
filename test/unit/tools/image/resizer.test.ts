import { describe, it, expect } from 'vitest';
import {
  computeWidthPercent,
  computeWidthResult,
  clampPercent,
  attachResizeHandle,
  alignmentFraction,
  computeHeightResult,
  attachHeightResizeHandle,
  MIN_HEIGHT_PX,
  MAX_HEIGHT_PX,
} from '../../../../src/tools/image/resizer';

describe('clampPercent', () => {
  it('clamps below MIN to 10', () => {
    expect(clampPercent(5)).toBe(10);
  });
  it('clamps above MAX to 100', () => {
    expect(clampPercent(150)).toBe(100);
  });
  it('passes through in-range', () => {
    expect(clampPercent(42)).toBe(42);
  });
  it('raises the floor to a custom minPercent', () => {
    expect(clampPercent(20, 40)).toBe(40);
  });
  it('passes through a value above a custom minPercent', () => {
    expect(clampPercent(55, 40)).toBe(55);
  });
  it('never lets a custom minPercent drop below the global floor', () => {
    expect(clampPercent(3, 5)).toBe(10);
  });
  it('caps a custom minPercent that exceeds the max', () => {
    expect(clampPercent(50, 150)).toBe(100);
  });
});

describe('computeWidthPercent', () => {
  it('right-edge with zero delta returns starting percent', () => {
    expect(
      computeWidthPercent({
        edge: 'right',
        containerWidth: 1000,
        startWidth: 500,
        startX: 600,
        currentX: 600,
      })
    ).toBe(50);
  });

  it('right-edge grows by pointer delta (left-anchored)', () => {
    expect(
      computeWidthPercent({
        edge: 'right',
        containerWidth: 1000,
        startWidth: 500,
        startX: 600,
        currentX: 700,
        alignFrac: 0,
      })
    ).toBe(60);
  });

  it('left-edge with zero delta returns starting percent', () => {
    expect(
      computeWidthPercent({
        edge: 'left',
        containerWidth: 1000,
        startWidth: 500,
        startX: 100,
        currentX: 100,
      })
    ).toBe(50);
  });

  it('left-edge grows when pointer moves left of startX (right-anchored)', () => {
    expect(
      computeWidthPercent({
        edge: 'left',
        containerWidth: 1000,
        startWidth: 500,
        startX: 100,
        currentX: 0,
        alignFrac: 1,
      })
    ).toBe(60);
  });

  it('right-edge center-anchored doubles delta (symmetric resize)', () => {
    expect(
      computeWidthPercent({
        edge: 'right',
        containerWidth: 1000,
        startWidth: 500,
        startX: 600,
        currentX: 700,
        alignFrac: 0.5,
      })
    ).toBe(70);
  });

  it('left-edge center-anchored doubles delta (symmetric resize)', () => {
    expect(
      computeWidthPercent({
        edge: 'left',
        containerWidth: 1000,
        startWidth: 500,
        startX: 100,
        currentX: 0,
        alignFrac: 0.5,
      })
    ).toBe(70);
  });

  it('right-edge on right-anchored figure falls back to 1x (no division by zero)', () => {
    expect(
      computeWidthPercent({
        edge: 'right',
        containerWidth: 1000,
        startWidth: 500,
        startX: 600,
        currentX: 700,
        alignFrac: 1,
      })
    ).toBe(60);
  });

  it('left-edge on left-anchored figure falls back to 1x (no division by zero)', () => {
    expect(
      computeWidthPercent({
        edge: 'left',
        containerWidth: 1000,
        startWidth: 500,
        startX: 100,
        currentX: 0,
        alignFrac: 0,
      })
    ).toBe(60);
  });

  it('clamps to 100 when delta exceeds container', () => {
    expect(
      computeWidthPercent({
        edge: 'right',
        containerWidth: 1000,
        startWidth: 500,
        startX: 600,
        currentX: 5000,
      })
    ).toBe(100);
  });

  it('clamps to a per-source minWidthPx floor instead of the global 10%', () => {
    // minWidthPx 300 on a 1000px container → 30% floor.
    expect(
      computeWidthPercent({
        edge: 'right',
        containerWidth: 1000,
        startWidth: 500,
        startX: 600,
        currentX: 0,
        minWidthPx: 300,
      })
    ).toBe(30);
  });

  it('ignores minWidthPx when the computed width stays above the floor', () => {
    expect(
      computeWidthPercent({
        edge: 'right',
        containerWidth: 1000,
        startWidth: 500,
        startX: 600,
        currentX: 700,
        alignFrac: 0,
        minWidthPx: 300,
      })
    ).toBe(60);
  });
});

describe('computeWidthResult', () => {
  it('flags clampedToMin when the drag wants to shrink below the floor', () => {
    const result = computeWidthResult({
      edge: 'right',
      containerWidth: 1000,
      startWidth: 500,
      startX: 600,
      currentX: 0, // yank far past the wall
      alignFrac: 0,
      minWidthPx: 300,
    });
    expect(result.percent).toBe(30);
    expect(result.clampedToMin).toBe(true);
  });

  it('does not flag clampedToMin while the width stays above the floor', () => {
    const result = computeWidthResult({
      edge: 'right',
      containerWidth: 1000,
      startWidth: 500,
      startX: 600,
      currentX: 700,
      alignFrac: 0,
      minWidthPx: 300,
    });
    expect(result.percent).toBe(60);
    expect(result.clampedToMin).toBe(false);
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
      value: () => makeRect(500, 250),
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

    expect(updates[0]).toBe(50);

    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 850, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 850, bubbles: true }));

    expect(updates[updates.length - 1]).toBe(70);
    expect(committed).toBe(70);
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

    expect(updates[0]).toBe(50);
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
      value: () => makeRect(500, 250),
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
      minWidthPx: 300, // 30% floor on a 1000px container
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
      value: () => makeRect(500, 250),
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
      minWidthPx: () => { resolvedAtDown = true; return 300; }, // 30% floor on 1000px
      onPreview: (p) => updates.push(p),
      onCommit: () => undefined,
    });

    // Thunk is not consulted until a drag begins.
    expect(resolvedAtDown).toBe(false);
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 750, bubbles: true }));
    expect(resolvedAtDown).toBe(true);
    // Yank far past the floor → pinned at 30%, not the global 10%.
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: -2000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: -2000, bubbles: true }));
    expect(updates[updates.length - 1]).toBe(30);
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
      value: () => makeRect(500, 250),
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

    expect(updates[updates.length - 1]).toBe(70);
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
      value: () => makeRect(500, 250),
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
      value: () => makeRect(500, 0),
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

    expect(updates[updates.length - 1]).toBe(60);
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

    // Drag the right edge far left; without a floor this would shrink past 40%.
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 100, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 100, bubbles: true }));

    expect(updates[updates.length - 1]).toBe(40);
    expect(committed).toBe(40);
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


describe('computeWidthResult snapping', () => {
  const base = { edge: 'right' as const, containerWidth: 1000, startWidth: 600, startX: 0, alignFrac: 0 };

  it('without snapPoints the result is unchanged (video and embed path)', () => {
    expect(computeWidthResult({ ...base, currentX: -115 })).toEqual({ percent: 49, clampedToMin: false });
  });

  it('snaps to a point within 2 percent', () => {
    expect(computeWidthResult({ ...base, currentX: -115, snapPoints: [25, 50, 75, 100] }).percent).toBe(50);
    expect(computeWidthResult({ ...base, currentX: -70, snapPoints: [25, 50, 75, 100] }).percent).toBe(53);
  });

  it('snaps at exactly 2 percent away, not at 3', () => {
    expect(computeWidthResult({ ...base, currentX: -80, snapPoints: [50] }).percent).toBe(50);
    expect(computeWidthResult({ ...base, currentX: -70, snapPoints: [50] }).percent).toBe(53);
  });

  it('never snaps below a pixel floor', () => {
    const r = computeWidthResult({ ...base, currentX: -340, minWidthPx: 260, snapPoints: [25] });

    expect(r.percent).toBe(26);
    expect(r.clampedToMin).toBe(false);
  });
});

describe('attachResizeHandle snapping', () => {
  it('previews the snapped width', () => {
    const parent = document.createElement('div');
    const figure = document.createElement('div');
    parent.appendChild(figure);
    const rect = (width: number): DOMRect => ({ left: 0, right: width, width, top: 0, bottom: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) });
    Object.defineProperty(parent, 'getBoundingClientRect', { value: () => rect(1000) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => rect(600) });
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
      snapPoints: [25, 50, 75, 100],
      onPreview: (p) => updates.push(p),
      onCommit: () => undefined,
    });

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 0, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: -80, bubbles: true }));

    expect(updates.at(-1)).toBe(50);
    detach();
  });
});
