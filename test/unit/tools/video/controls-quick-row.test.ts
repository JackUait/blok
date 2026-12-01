import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachControls } from '../../../../src/tools/video/controls';

interface Harness {
  figure: HTMLElement;
  video: HTMLVideoElement;
  resize(width: number): void;
  destroy(): void;
}

const setProp = (el: HTMLElement, key: string, value: unknown): void => {
  Object.defineProperty(el, key, { value, configurable: true, writable: true });
};

const q = <T extends HTMLElement>(root: HTMLElement, sel: string): T => {
  const el = root.querySelector<T>(sel);

  if (!el) throw new Error(`missing ${sel}`);

  return el;
};

const mount = (width: number): Harness => {
  const observer = { callback: (): void => undefined };

  class FakeResizeObserver {
    constructor(callback: () => void) {
      observer.callback = callback;
    }
    public observe(): void {}
    public unobserve(): void {}
    public disconnect(): void {}
  }
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);

  const figure = document.createElement('figure');
  const video = document.createElement('video');

  setProp(video, 'play', vi.fn().mockResolvedValue(undefined));
  setProp(video, 'pause', vi.fn());
  figure.appendChild(video);
  document.body.appendChild(figure);
  setProp(figure, 'clientWidth', width);

  const { element, destroy } = attachControls({ video, figure, storage: null });

  figure.appendChild(element);
  observer.callback();

  return {
    figure,
    video,
    resize(next: number): void {
      setProp(figure, 'clientWidth', next);
      observer.callback();
    },
    destroy,
  };
};

const menuOf = (h: Harness): HTMLElement => q(h.figure, '[data-role="playback-menu"]');
const gearOf = (h: Harness): HTMLButtonElement => q<HTMLButtonElement>(h.figure, '[data-action="gear"]');
const tileActions = (h: Harness): string[] =>
  [...menuOf(h).querySelectorAll('[data-role="menu-tiles"] > button')].map((tile) => tile.getAttribute('data-action') ?? '');

describe('video controls — the quick row of a small player', () => {
  let h: Harness;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    h = mount(300);
  });
  afterEach(() => {
    h.destroy();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('holds nothing but the row of tiles: no list of rows, no second screen', () => {
    expect(h.figure.hasAttribute('data-capsule')).toBe(true);
    expect([...menuOf(h).children].map((child) => child.getAttribute('data-role'))).toEqual(['menu-tiles']);
    expect(h.figure.querySelector('[data-action="open-speed"]')).toBeNull();
    expect(h.figure.querySelector('[data-action="menu-back"]')).toBeNull();
    expect(h.figure.querySelector('[data-action="menu-theater"]')).toBeNull();
    expect(h.figure.querySelector('[data-action="menu-close"]')).toBeNull();
  });

  it('lists speed, loop, sound, theater and close, in that order', () => {
    expect(tileActions(h)).toEqual(['tile-speed', 'tile-loop', 'tile-sound', 'tile-theater', 'tile-close']);
  });

  it('opens from the dots and closes from them again', () => {
    const sheet = q(h.figure, '[data-role="menu-sheet"]');

    expect(menuOf(h).parentElement).toBe(sheet);
    expect(sheet.hidden).toBe(true);

    gearOf(h).click();
    expect(sheet.hidden).toBe(false);
    expect(menuOf(h).hidden).toBe(false);
    expect(gearOf(h).getAttribute('aria-expanded')).toBe('true');

    gearOf(h).click();
    expect(sheet.hidden).toBe(true);
    expect(gearOf(h).getAttribute('aria-expanded')).toBe('false');
  });

  it('steps the speed one preset per press, and starts over after the fastest', () => {
    const speed = q<HTMLButtonElement>(h.figure, '[data-action="tile-speed"]');

    gearOf(h).click();
    expect(speed.textContent).toBe('1×');

    const seen = [1, 2, 3, 4].map(() => {
      speed.click();

      return `${h.video.playbackRate} ${speed.textContent}`;
    });

    expect(seen).toEqual(['1.5 1.5×', '2 2×', '0.25 0.25×', '0.5 0.5×']);
    // A press changes the speed and nothing else: the row stays.
    expect(menuOf(h).hidden).toBe(false);
  });

  it('closes from its own close tile and hands focus back to the dots', () => {
    gearOf(h).click();
    q<HTMLButtonElement>(h.figure, '[data-action="tile-close"]').click();

    expect(menuOf(h).hidden).toBe(true);
    expect(gearOf(h)).toHaveFocus();
  });

  it('closes on Escape', () => {
    gearOf(h).click();
    q(h.figure, '[data-action="tile-loop"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    expect(menuOf(h).hidden).toBe(true);
    expect(gearOf(h)).toHaveFocus();
  });

  it('gives the tiles up for the one card when the player grows, and takes them back when it shrinks', () => {
    h.resize(640);
    expect([...menuOf(h).children].map((child) => child.getAttribute('data-role'))).toEqual(['menu-card']);
    expect(menuOf(h).parentElement).toBe(h.figure);

    h.resize(300);
    expect([...menuOf(h).children].map((child) => child.getAttribute('data-role'))).toEqual(['menu-tiles']);
    expect(h.figure.querySelectorAll('[data-action="tile-loop"]')).toHaveLength(1);
  });

  it('stamps nothing about a sheet layout any more', () => {
    ['data-sheet', 'data-sheet-content', 'data-sheet-rows'].forEach((name) => expect(h.figure.hasAttribute(name)).toBe(false));

    h.resize(150);
    ['data-sheet', 'data-sheet-content', 'data-sheet-rows'].forEach((name) => expect(h.figure.hasAttribute(name)).toBe(false));
    expect(h.figure.getAttribute('data-tier')).toBe('tiny');
  });
});
