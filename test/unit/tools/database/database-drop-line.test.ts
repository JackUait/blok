import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { DatabaseDropLine, DROP_LINE_FADE_MS } from '../../../../src/tools/database/database-drop-line';

const line = (): HTMLElement | null => document.body.querySelector<HTMLElement>('[data-blok-database-drop-line]');

const reduceMotion = (reduce: boolean): void => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
};

describe('DatabaseDropLine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    reduceMotion(false);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('draws a 4px horizontal line centred on the given y, on the page, outside the board', () => {
    const drop = new DatabaseDropLine();

    drop.showHorizontal({ left: 10, centerY: 100, width: 260 });

    const el = line();

    expect(el?.parentElement).toBe(document.body);
    expect(el?.style.position).toBe('fixed');
    expect(el?.style.left).toBe('10px');
    expect(el?.style.top).toBe('98px');
    expect(el?.style.width).toBe('260px');
    expect(el?.style.height).toBe('4px');
    expect(el?.style.pointerEvents).toBe('none');
  });

  // A top-layer dialog paints over body, so a line for it must mount inside it.
  it('mounts in the given host instead of body', () => {
    const host = document.createElement('div');

    document.body.appendChild(host);
    new DatabaseDropLine(undefined, host).showHorizontal({ left: 0, centerY: 10, width: 100 });

    expect(line()?.parentElement).toBe(host);
    expect(line()?.getAttribute('data-blok-testid')).toBe('database-drop-line');
  });

  it('draws a 4px vertical line centred on the given x', () => {
    const drop = new DatabaseDropLine();

    drop.showVertical({ centerX: 50, top: 20, height: 300 });

    expect(line()?.style.left).toBe('48px');
    expect(line()?.style.top).toBe('20px');
    expect(line()?.style.width).toBe('4px');
    expect(line()?.style.height).toBe('300px');
  });

  it('moves one line instead of drawing a second', () => {
    const drop = new DatabaseDropLine();

    drop.showHorizontal({ left: 10, centerY: 100, width: 260 });
    drop.showHorizontal({ left: 10, centerY: 200, width: 260 });

    expect(document.body.querySelectorAll('[data-blok-database-drop-line]')).toHaveLength(1);
    expect(line()?.style.top).toBe('198px');
  });

  it('takes a fading line back when it shows again, so two lines never show at once', () => {
    const drop = new DatabaseDropLine();

    drop.showHorizontal({ left: 10, centerY: 100, width: 260 });
    drop.hide();
    drop.showHorizontal({ left: 300, centerY: 100, width: 260 });

    expect(document.body.querySelectorAll('[data-blok-database-drop-line]')).toHaveLength(1);
    expect(line()?.style.opacity).toBe('');
    expect(line()?.style.left).toBe('300px');

    vi.advanceTimersByTime(DROP_LINE_FADE_MS);

    expect(line()).not.toBeNull();
  });

  it('fades the line out and removes it after the fade', () => {
    const drop = new DatabaseDropLine();

    drop.showHorizontal({ left: 10, centerY: 100, width: 260 });
    drop.hide();

    expect(line()?.style.opacity).toBe('0');

    vi.advanceTimersByTime(DROP_LINE_FADE_MS);

    expect(line()).toBeNull();
  });

  it('removes the line at once when the user asks for reduced motion', () => {
    reduceMotion(true);
    const drop = new DatabaseDropLine();

    drop.showHorizontal({ left: 10, centerY: 100, width: 260 });
    drop.hide();

    expect(line()).toBeNull();
  });

  // notion-live/motion-r14-listdrag.json, motion-carddrag.json: the layer that fades 0→1, 200ms ease, at pickup has its
  // origin at the line's centre (346px 2px for the 692×4 list line, 130px 2px for the 260×4 card line).
  describe('with a slot', () => {
    const lines = (): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]')];

    it('fades a new line in from 0, with the 0 resolved before it goes to full', () => {
      const seen: string[] = [];
      const real = window.getComputedStyle.bind(window);

      vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
        if (el instanceof HTMLElement && el.hasAttribute('data-blok-database-drop-line')) {
          seen.push(el.style.opacity);
        }

        return real(el, pseudo);
      });

      new DatabaseDropLine().showHorizontal({ left: 10, centerY: 100, width: 260, slot: 'a' });

      expect(seen).toContain('0');
      expect(line()?.style.opacity).toBe('');
    });

    it('moves the line in place while the slot stays the same', () => {
      const drop = new DatabaseDropLine();

      drop.showHorizontal({ left: 10, centerY: 100, width: 260, slot: 'a' });
      drop.showHorizontal({ left: 10, centerY: 90, width: 260, slot: 'a' });

      expect(lines()).toHaveLength(1);
      expect(line()?.style.top).toBe('88px');
    });

    // motion-r14-listdrag.json 2327/2334, motion-carddrag.json 4456/4464, motion-rowdrag.json 4536/4546: the old line
    // fades 1→0 where it was while a new one fades 0→1 at the new slot.
    it('crossfades to a new line when the slot changes', () => {
      const drop = new DatabaseDropLine();

      drop.showHorizontal({ left: 10, centerY: 100, width: 260, slot: 'a' });
      drop.showHorizontal({ left: 10, centerY: 200, width: 260, slot: 'b' });

      const [old, next] = lines();

      expect(lines()).toHaveLength(2);
      expect(old.style.top).toBe('98px');
      expect(old.style.opacity).toBe('0');
      expect(next.style.top).toBe('198px');
      expect(next.style.opacity).toBe('');

      vi.advanceTimersByTime(DROP_LINE_FADE_MS);

      expect(lines()).toEqual([next]);
    });

    it('moves one line without a fade under reduced motion', () => {
      reduceMotion(true);
      const drop = new DatabaseDropLine();

      drop.showHorizontal({ left: 10, centerY: 100, width: 260, slot: 'a' });
      drop.showHorizontal({ left: 10, centerY: 200, width: 260, slot: 'b' });

      expect(lines()).toHaveLength(1);
      expect(line()?.style.top).toBe('198px');
    });

    it('leaves no line behind on destroy mid-crossfade', () => {
      const drop = new DatabaseDropLine();

      drop.showHorizontal({ left: 10, centerY: 100, width: 260, slot: 'a' });
      drop.showHorizontal({ left: 10, centerY: 200, width: 260, slot: 'b' });
      drop.destroy();

      expect(lines()).toHaveLength(0);
    });
  });

  it('removes every line at once on destroy', () => {
    const drop = new DatabaseDropLine();

    drop.showHorizontal({ left: 10, centerY: 100, width: 260 });
    drop.hide();
    drop.showHorizontal({ left: 10, centerY: 300, width: 260 });
    drop.destroy();

    expect(document.body.querySelectorAll('[data-blok-database-drop-line]')).toHaveLength(0);
  });
});

describe('DatabaseDropLine colour', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('copies the colour token the board resolves, since the line sits outside the editor', () => {
    const board = document.createElement('div');

    board.style.setProperty('--blok-database-drop-line', 'rgb(1, 2, 3)');
    document.body.appendChild(board);

    new DatabaseDropLine(board).showHorizontal({ left: 0, centerY: 10, width: 10 });

    expect(line()?.style.backgroundColor).toBe('rgb(1, 2, 3)');
  });

  // Notion's database lines carry a 2x4 notch in the page colour at their start (research/live-db-views-1.md).
  it('cuts a 2px notch in the page colour at the start of a horizontal line', () => {
    const board = document.createElement('div');

    board.style.setProperty('--blok-bg-primary', 'rgb(9, 8, 7)');
    document.body.appendChild(board);
    const drop = new DatabaseDropLine(board);

    drop.showHorizontal({ left: 0, centerY: 10, width: 10 });
    // jsdom serializes the shadow colour first.
    expect(line()?.style.boxShadow).toBe('rgb(9, 8, 7) -2px 0px');

    drop.showVertical({ centerX: 10, top: 0, height: 10 });
    expect(line()?.style.boxShadow).toBe('');
  });
});
