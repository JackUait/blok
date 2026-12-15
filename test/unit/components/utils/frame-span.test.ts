import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchFrameSpan } from '../../../../src/components/utils/frame-span';

type Entry = { target: Element; contentRect: { width: number }; borderBoxSize: Array<{ inlineSize: number }> };

const observers: Array<{ callback: (entries: Entry[]) => void; targets: Element[]; disconnected: boolean }> = [];

class FakeResizeObserver {
  private readonly record: { callback: (entries: Entry[]) => void; targets: Element[]; disconnected: boolean };

  constructor(callback: (entries: Entry[]) => void) {
    this.record = { callback, targets: [], disconnected: false };
    observers.push(this.record);
  }

  public observe(target: Element): void {
    this.record.targets.push(target);
  }

  public disconnect(): void {
    this.record.disconnected = true;
  }
}

const resize = (sizes: Array<[Element, number]>): void => {
  observers.at(-1)?.callback(sizes.map(([target, width]) => ({ target, contentRect: { width }, borderBoxSize: [ { inlineSize: width } ] })));
};

describe('watchFrameSpan', () => {
  let root: HTMLElement;
  let frame: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    observers.length = 0;
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    root = document.createElement('div');
    frame = document.createElement('div');
    root.appendChild(frame);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('marks the root while the frame is as wide as the root', () => {
    watchFrameSpan(root, frame);
    resize([ [ root, 704 ], [ frame, 704 ] ]);

    expect(root.hasAttribute('data-blok-frame-spans')).toBe(true);
  });

  it('drops the mark when the frame is narrower than the root', () => {
    watchFrameSpan(root, frame);
    resize([ [ root, 704 ], [ frame, 704 ] ]);
    resize([ [ frame, 320 ] ]);

    expect(root.hasAttribute('data-blok-frame-spans')).toBe(false);
  });

  it('waits until both sizes are known', () => {
    watchFrameSpan(root, frame);
    resize([ [ frame, 704 ] ]);

    expect(root.hasAttribute('data-blok-frame-spans')).toBe(false);
  });

  it('does nothing where the browser has no ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);

    expect(() => watchFrameSpan(root, frame)()).not.toThrow();
    expect(root.hasAttribute('data-blok-frame-spans')).toBe(false);
  });

  it('stops watching and clears the mark', () => {
    const stop = watchFrameSpan(root, frame);

    resize([ [ root, 704 ], [ frame, 704 ] ]);
    stop();

    expect(observers.at(-1)?.disconnected).toBe(true);
    expect(root.hasAttribute('data-blok-frame-spans')).toBe(false);
  });
});
