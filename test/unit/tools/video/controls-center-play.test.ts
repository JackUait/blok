import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachControls } from '../../../../src/tools/video/controls';

interface Harness {
  figure: HTMLElement;
  video: HTMLVideoElement;
  centre: HTMLButtonElement;
  burst: HTMLElement;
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

/** A player of this width. 0 is unmeasured and counts as full size; under 400 is a capsule. */
const mount = (width = 0): Harness => {
  const figure = document.createElement('figure');
  const video = document.createElement('video');

  setProp(video, 'play', vi.fn().mockResolvedValue(undefined));
  setProp(video, 'pause', vi.fn());
  figure.appendChild(video);
  document.body.appendChild(figure);
  setProp(figure, 'clientWidth', width);

  const { element, destroy } = attachControls({ video, figure, storage: null });

  figure.appendChild(element);

  return {
    figure,
    video,
    centre: q<HTMLButtonElement>(element, '[data-role="center-play"]'),
    burst: q(element, '[data-role="play-burst"]'),
    destroy,
  };
};

const fire = (h: Harness, type: 'play' | 'pause'): void => {
  h.video.dispatchEvent(new Event(type));
};

describe('video controls — the centre play button on a full-size player', () => {
  let h: Harness;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    h = mount();
  });
  afterEach(() => {
    h.destroy();
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is there from the start, with no entrance to play', () => {
    expect(h.centre.hidden).toBe(false);
    expect(h.centre.classList.contains('is-entering')).toBe(false);
    expect(h.centre.classList.contains('is-leaving')).toBe(false);
  });

  it('shrinks away when the video starts, and is gone 200ms later', () => {
    fire(h, 'play');

    expect(h.centre.hidden).toBe(false);
    expect(h.centre.classList.contains('is-leaving')).toBe(true);

    vi.advanceTimersByTime(199);
    expect(h.centre.hidden).toBe(false);

    vi.advanceTimersByTime(1);
    expect(h.centre.hidden).toBe(true);
    expect(h.centre.classList.contains('is-leaving')).toBe(false);
  });

  it('stays on its way out while the video keeps playing', () => {
    fire(h, 'play');
    h.video.dispatchEvent(new Event('timeupdate'));
    h.video.dispatchEvent(new Event('playing'));

    expect(h.centre.hidden).toBe(false);
    expect(h.centre.classList.contains('is-leaving')).toBe(true);
  });

  it('springs back on pause', () => {
    fire(h, 'play');
    vi.advanceTimersByTime(200);
    fire(h, 'pause');

    expect(h.centre.hidden).toBe(false);
    expect(h.centre.classList.contains('is-entering')).toBe(true);

    h.centre.dispatchEvent(new Event('animationend'));
    expect(h.centre.classList.contains('is-entering')).toBe(false);
  });

  it('comes back at once when the video is paused before it has gone', () => {
    fire(h, 'play');
    vi.advanceTimersByTime(80);
    fire(h, 'pause');

    expect(h.centre.hidden).toBe(false);
    expect(h.centre.classList.contains('is-leaving')).toBe(false);
    expect(h.centre.classList.contains('is-entering')).toBe(true);

    // The cancelled exit never hides it later.
    vi.advanceTimersByTime(500);
    expect(h.centre.hidden).toBe(false);
  });

  it('flashes no second disc when playback is toggled', () => {
    h.video.click();

    expect(h.burst.classList.contains('is-active')).toBe(false);

    fire(h, 'play');
    h.video.click();

    expect(h.burst.classList.contains('is-active')).toBe(false);
  });

  it('leaves no timer behind when the player is destroyed mid-exit', () => {
    fire(h, 'play');
    h.destroy();
    vi.advanceTimersByTime(500);

    expect(h.centre.hidden).toBe(false);
  });
});

describe('video controls — the centre play button elsewhere', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('goes at once in a capsule, which keeps the centre flash', () => {
    const h = mount(300);

    expect(h.figure.hasAttribute('data-capsule')).toBe(true);
    h.video.click();
    expect(h.burst.classList.contains('is-active')).toBe(true);

    fire(h, 'play');
    expect(h.centre.hidden).toBe(true);
    expect(h.centre.classList.contains('is-leaving')).toBe(false);

    fire(h, 'pause');
    expect(h.centre.hidden).toBe(false);
    h.destroy();
  });

  it('goes at once when the reader asked for less motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener: vi.fn(), removeEventListener: vi.fn() }));

    const h = mount();

    fire(h, 'play');
    expect(h.centre.hidden).toBe(true);
    expect(h.centre.classList.contains('is-leaving')).toBe(false);

    fire(h, 'pause');
    expect(h.centre.hidden).toBe(false);
    expect(h.centre.classList.contains('is-entering')).toBe(false);
    h.destroy();
  });
});

describe('video controls — the settings card heading', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('names the widest speed on the value, for the stylesheet to reserve its room', () => {
    const h = mount();
    const value = q(h.figure, '[data-role="speed-head"] [data-role="speed-value"]');

    expect(value.getAttribute('data-widest')).toBe('0.25×');
    expect(value.textContent).toBe('1×');
    h.destroy();
  });
});

