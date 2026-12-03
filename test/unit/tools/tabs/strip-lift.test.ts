import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { attachPillGestures } from '../../../../src/tools/tabs/pill-gestures';

type View = 'top' | 'side';

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) });

/** A 720px block at the page origin: a 32px strip over a card, or a 168px column beside it. */
const setup = (view: View = 'top', options: { canLift?: boolean; readOnly?: boolean } = {}): {
  root: HTMLElement;
  strip: HTMLElement;
  scroller: HTMLElement;
  add: HTMLElement;
  pills: HTMLElement[];
  onReorder: ReturnType<typeof vi.fn>;
  onDock: ReturnType<typeof vi.fn>;
  tray: () => HTMLElement | null;
} => {
  const root = document.createElement('div');
  const strip = document.createElement('div');
  const scroller = document.createElement('div');
  const add = document.createElement('button');
  const side = view === 'side';
  const pills = ['a', 'b', 'c'].map((id, index) => {
    const pill = document.createElement('button');

    pill.setAttribute('data-blok-tabs-pill', '');
    pill.setAttribute('data-tab-id', id);
    pill.getBoundingClientRect = (): DOMRect => (side ? rect(0, 24 + index * 34, 168, 32) : rect(24 + index * 54, 0, 50, 32));
    scroller.appendChild(pill);

    return pill;
  });

  add.setAttribute('data-blok-tabs-add', '');
  root.getBoundingClientRect = (): DOMRect => rect(0, 0, 720, 300);
  strip.getBoundingClientRect = (): DOMRect => (side ? rect(0, 0, 168, 300) : rect(0, 0, 720, 32));
  scroller.getBoundingClientRect = (): DOMRect => (side ? rect(0, 16, 168, 118) : rect(16, 0, 180, 32));
  strip.append(scroller, add);
  root.appendChild(strip);
  document.body.appendChild(root);

  const onReorder = vi.fn();
  const onDock = vi.fn();

  attachPillGestures({
    strip,
    scroller,
    pills: () => pills,
    isReadOnly: () => options.readOnly === true,
    onReorder,
    onDwell: vi.fn(),
    axis: () => (side ? 'block' : 'inline'),
    dock: {
      root,
      view: () => view,
      canLift: () => options.canLift !== false,
      onDock,
    },
  });

  return { root, strip, scroller, add, pills, onReorder, onDock, tray: () => strip.querySelector<HTMLElement>('[data-blok-tabs-tray]') };
};

const pointer = (target: EventTarget, type: string, clientX: number, clientY: number): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX, clientY }));
};

describe('tab strip: lifting the tabs off', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('lifts every tab once a tab is pulled 28px away from the strip', () => {
    const { strip, pills } = setup();

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 42, 44);
    expect(strip.hasAttribute('data-lifted')).toBe(false);

    pointer(document, 'pointermove', 42, 46);
    expect(strip.hasAttribute('data-lifted')).toBe(true);
    expect(pills[0].hasAttribute('data-dragging')).toBe(false);
  });

  it('keeps reordering while the tab moves along the strip', () => {
    const { strip, pills, onReorder, onDock } = setup();

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 110, 30);
    pointer(document, 'pointerup', 110, 30);

    expect(strip.hasAttribute('data-lifted')).toBe(false);
    expect(onReorder).toHaveBeenCalledWith('a', 'c');
    expect(onDock).not.toHaveBeenCalled();
  });

  it('carries the lifted tabs under the pointer', () => {
    const { scroller, pills } = setup();

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 40, 60);
    pointer(document, 'pointermove', 140, 160);

    // The hold is kept, pulled inside the card: 24px in, 8px up from its bottom edge.
    expect(scroller.style.transform).toBe('translate(100px, 136px)');
  });

  it('shows the tray where the column will stand, and lights it under the pointer', () => {
    const { pills, tray } = setup();

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 400, 80);

    expect(tray()?.getAttribute('data-to')).toBe('side');
    expect(tray()?.hasAttribute('data-on')).toBe(false);
    expect(tray()?.style.insetInlineStart).toBe('5px');
    expect(tray()?.style.top).toBe('36px');
    expect(tray()?.style.width).toBe('158px');
    expect(tray()?.style.height).toBe('259px');

    pointer(document, 'pointermove', 100, 120);
    expect(tray()?.hasAttribute('data-on')).toBe(true);
  });

  it('moves the tabs to the side when let go over the tray', () => {
    const { strip, scroller, pills, onDock, onReorder, tray } = setup();

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 100, 120);
    pointer(document, 'pointerup', 100, 120);

    expect(onDock).toHaveBeenCalledWith('side');
    expect(onReorder).not.toHaveBeenCalled();
    expect(strip.hasAttribute('data-lifted')).toBe(false);
    expect(scroller.style.transform).toBe('');
    expect(tray()?.hasAttribute('data-on')).toBe(false);
  });

  it('puts the tabs back when let go anywhere else', () => {
    const { strip, scroller, pills, onDock } = setup();

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 500, 200);
    pointer(document, 'pointerup', 500, 200);

    expect(onDock).not.toHaveBeenCalled();
    expect(strip.hasAttribute('data-lifted')).toBe(false);
    expect(scroller.style.transform).toBe('');
  });

  it('puts the tabs back when the drag is cancelled over the tray', () => {
    const { strip, pills, onDock } = setup();

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 100, 120);
    pointer(document, 'pointercancel', 100, 120);

    expect(onDock).not.toHaveBeenCalled();
    expect(strip.hasAttribute('data-lifted')).toBe(false);
  });

  it('lifts at once from an empty part of the strip', () => {
    const { strip } = setup();

    pointer(strip, 'pointerdown', 600, 16);
    pointer(document, 'pointermove', 600, 24);

    expect(strip.hasAttribute('data-lifted')).toBe(true);
  });

  it('never lifts from the add button', () => {
    const { strip, add } = setup();

    pointer(add, 'pointerdown', 220, 16);
    pointer(document, 'pointermove', 220, 120);

    expect(strip.hasAttribute('data-lifted')).toBe(false);
  });

  it('never lifts in a block too narrow for a column', () => {
    const { strip, pills } = setup('top', { canLift: false });

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 40, 120);
    expect(strip.hasAttribute('data-lifted')).toBe(false);

    pointer(document, 'pointerup', 40, 120);
    pointer(strip, 'pointerdown', 600, 16);
    pointer(document, 'pointermove', 600, 120);
    expect(strip.hasAttribute('data-lifted')).toBe(false);
  });

  it('never lifts while read-only', () => {
    const { strip } = setup('top', { readOnly: true });

    pointer(strip, 'pointerdown', 600, 16);
    pointer(document, 'pointermove', 600, 120);

    expect(strip.hasAttribute('data-lifted')).toBe(false);
  });

  it('swallows the click that ends a lift', () => {
    const { pills } = setup();
    const onClick = vi.fn();

    pills[0].addEventListener('click', onClick);
    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 500, 200);
    pointer(document, 'pointerup', 500, 200);
    pills[0].click();

    expect(onClick).not.toHaveBeenCalled();
  });
});

// Core selects a range of blocks when a press in one block is dragged over another.
describe('tab strip: a drag is never a block selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  const hearsMouse = (type: string): boolean => {
    const heard = vi.fn();
    const outside = document.createElement('p');

    document.body.appendChild(outside);
    document.addEventListener(type, heard);
    outside.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    document.removeEventListener(type, heard);

    return heard.mock.calls.length > 0;
  };

  const nextTask = (): Promise<void> => new Promise(resolve => {
    setTimeout(resolve, 0);
  });

  // The mouseup of the release comes after pointerup, in the same task: core would act on it.
  it('keeps the release itself from core', async () => {
    const { pills } = setup();

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 400, 120);
    pointer(document, 'pointerup', 400, 120);

    expect(hearsMouse('mouseup')).toBe(false);
    await nextTask();
  });

  it('keeps the pointer from core while the tabs are lifted, and gives it back after', async () => {
    const { pills } = setup();

    expect(hearsMouse('mouseover')).toBe(true);

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 400, 120);
    expect(hearsMouse('mouseover')).toBe(false);
    expect(hearsMouse('mousemove')).toBe(false);

    pointer(document, 'pointerup', 400, 120);
    await nextTask();
    expect(hearsMouse('mouseover')).toBe(true);
    expect(hearsMouse('mousemove')).toBe(true);
    expect(hearsMouse('mouseup')).toBe(true);
  });

  it('keeps the pointer from core while a tab is reordered', async () => {
    const { pills } = setup();

    pointer(pills[0], 'pointerdown', 40, 16);
    pointer(document, 'pointermove', 110, 20);
    expect(hearsMouse('mouseover')).toBe(false);

    pointer(document, 'pointercancel', 110, 20);
    await nextTask();
    expect(hearsMouse('mouseover')).toBe(true);
  });

  it('leaves the pointer alone for a plain click on a tab', () => {
    const { pills } = setup();

    pointer(pills[0], 'pointerdown', 40, 16);
    expect(hearsMouse('mouseover')).toBe(true);
    pointer(document, 'pointerup', 40, 16);
  });
});

describe('tab strip on the side', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('reorders a tab by dragging it down the column', () => {
    const { pills, onReorder } = setup('side');

    pointer(pills[0], 'pointerdown', 40, 40);
    pointer(document, 'pointermove', 44, 80);
    pointer(document, 'pointerup', 44, 80);

    expect(pills[0].style.transform === '' || pills[0].style.transform.startsWith('translateY')).toBe(true);
    expect(onReorder).toHaveBeenCalledWith('a', 'c');
  });

  it('slides the dragged tab down, never sideways', () => {
    const { pills } = setup('side');

    pointer(pills[0], 'pointerdown', 40, 40);
    pointer(document, 'pointermove', 44, 60);

    expect(pills[0].style.transform).toBe('translateY(20px)');
  });

  it('lifts every tab once a tab is pulled 28px sideways', () => {
    const { strip, pills } = setup('side');

    pointer(pills[0], 'pointerdown', 40, 40);
    pointer(document, 'pointermove', 70, 44);

    expect(strip.hasAttribute('data-lifted')).toBe(true);
  });

  it('shows the tray above the card, and docks on top when let go over it', () => {
    const { pills, tray, onDock } = setup('side');

    pointer(pills[0], 'pointerdown', 40, 40);
    pointer(document, 'pointermove', 300, 20);

    expect(tray()?.getAttribute('data-to')).toBe('top');
    expect(tray()?.hasAttribute('data-on')).toBe(true);
    expect(tray()?.style.insetInlineStart).toBe('172px');
    expect(tray()?.style.top).toBe('-12px');
    expect(tray()?.style.width).toBe('543px');
    expect(tray()?.style.height).toBe('34px');

    pointer(document, 'pointerup', 300, 20);
    expect(onDock).toHaveBeenCalledWith('top');
  });
});
