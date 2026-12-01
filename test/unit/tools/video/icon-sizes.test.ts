/**
 * Each icon of the video player is the drawing made for the size it is shown
 * at: the 16 drawing at 16 px, the 20 drawing at 20 and 24 px. The sizes
 * themselves are pinned in test/unit/styles/media-icon-sizes.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachControls } from '../../../../src/tools/video/controls';
import { renderVideoPreview } from '../../../../src/tools/video/preview';
import { renderErrorState } from '../../../../src/tools/video/ui';

const SMALL = '0 0 16 16';
const FULL = '0 0 20 20';

const setProp = (el: HTMLElement, key: string, value: unknown): void => {
  Object.defineProperty(el, key, { value, configurable: true, writable: true });
};

interface Harness {
  figure: HTMLElement;
  resize(width: number): void;
  /** The canvas of every icon that matches `selector`. */
  canvases(selector: string): (string | null)[];
  destroy(): void;
}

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
  const { element, destroy } = attachControls({ video, figure });
  figure.appendChild(element);
  observer.callback();

  return {
    figure,
    resize(next: number): void {
      setProp(figure, 'clientWidth', next);
      observer.callback();
    },
    canvases: (selector) => [...figure.querySelectorAll(selector)].map((svg) => svg.getAttribute('viewBox')),
    destroy,
  };
};

const CORNER = ['fullscreen', 'mute-toggle', 'gear'].map((action) => `.blok-video-controls__btn[data-action="${action}"] svg`);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('video player — the drawing fits the size', () => {
  it('draws the bar buttons from the 20 set', () => {
    const h = mount(640);
    const found = h.canvases('.blok-video-controls__bar .blok-video-controls__btn svg');

    expect(found.length).toBeGreaterThanOrEqual(4);
    expect(new Set(found)).toEqual(new Set([FULL]));
    h.destroy();
  });

  it('draws the centre play from the 20 set', () => {
    const h = mount(640);

    expect(h.canvases('.blok-video-controls__center svg')).toEqual([FULL]);
    h.destroy();
  });

  it('draws the hold-to-speed badge from the 16 set', () => {
    const h = mount(640);

    expect(h.canvases('.blok-video-controls__speed svg')).toEqual([SMALL]);
    h.destroy();
  });

  it('draws the card row icons from the 20 set and their chevrons from the 16 set on the full bar', () => {
    const h = mount(640);
    const icon = '.blok-video-controls__menu-icon:not(.blok-video-controls__menu-chevron) svg';

    expect(h.canvases(`[data-action="open-speed"] ${icon}`)).toEqual([FULL]);
    expect(h.canvases(`[data-action="loop"] ${icon}`)).toEqual([FULL]);
    expect(h.canvases('[data-action="open-speed"] .blok-video-controls__menu-chevron svg')).toEqual([SMALL]);
    expect(h.canvases('[data-action="menu-back"] .blok-video-controls__menu-chevron svg')).toEqual([SMALL]);
    expect(h.canvases('.blok-video-controls__menu-chevron svg')).toEqual([SMALL, SMALL]);
    h.destroy();
  });

  it('draws the sheet row icons from the 20 set and their chevrons from the 16 set', () => {
    const h = mount(320);
    const rows = h.canvases('.blok-video-controls__menu-icon:not(.blok-video-controls__menu-chevron) svg');

    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(new Set(rows)).toEqual(new Set([FULL]));
    expect(h.canvases('[data-action="open-speed"] .blok-video-controls__menu-chevron svg')).toEqual([SMALL]);
    expect(h.canvases('[data-action="menu-back"] .blok-video-controls__menu-chevron svg')).toEqual([SMALL]);
    expect(h.canvases('.blok-video-controls__menu-chevron svg')).toEqual([SMALL, SMALL]);
    h.destroy();
  });

  // The tiles are in the DOM only in a capsule.
  it('draws the sheet tiles and the sheet close from the 16 set', () => {
    const h = mount(320);
    const tiles = h.canvases('.blok-video-controls__tile svg');

    expect(tiles.length).toBeGreaterThanOrEqual(3);
    expect(new Set(tiles)).toEqual(new Set([SMALL]));
    expect(h.canvases('.blok-video-controls__sheet-close svg')).toEqual([SMALL]);
    h.destroy();
  });

  it('keeps the sound tile on the 16 set when the volume changes', () => {
    const h = mount(320);
    const video = h.figure.querySelector('video');

    if (video === null) throw new Error('no video');
    video.muted = true;
    video.dispatchEvent(new Event('volumechange'));

    expect(h.canvases('.blok-video-controls__tile[data-action="tile-sound"] svg')).toEqual([SMALL]);
    h.destroy();
  });

  it('draws the seek flash from the 16 set', () => {
    const h = mount(640);
    const video = h.figure.querySelector('video');

    if (video === null) throw new Error('no video');
    setProp(video, 'duration', 100);
    video.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));

    expect(h.canvases('.blok-video-controls__seek-flash svg')).toEqual([SMALL]);
    h.destroy();
  });

  it('swaps the corner buttons to the 16 set in a capsule, and back on the full bar', () => {
    const h = mount(640);

    for (const selector of CORNER) expect(h.canvases(selector)).toEqual([FULL]);

    h.resize(320);
    for (const selector of CORNER) expect(h.canvases(selector)).toEqual([SMALL]);

    h.resize(640);
    for (const selector of CORNER) expect(h.canvases(selector)).toEqual([FULL]);
    h.destroy();
  });

  it('keeps the capsule mute button on the 16 set when the volume changes', () => {
    const h = mount(320);
    const video = h.figure.querySelector('video');

    if (video === null) throw new Error('no video');
    video.muted = true;
    video.dispatchEvent(new Event('volumechange'));

    expect(h.canvases(CORNER[1])).toEqual([SMALL]);
    h.destroy();
  });

  it('keeps the capsule full screen button on the 16 set when full screen changes', () => {
    const h = mount(320);

    document.dispatchEvent(new Event('fullscreenchange'));

    expect(h.canvases(CORNER[0])).toEqual([SMALL]);
    h.destroy();
  });
});

describe('video error screen — the drawing fits the size', () => {
  it('draws the upload button icon from the 16 set', () => {
    const screen = renderErrorState({
      title: 'Gone',
      upload: { label: 'Upload', accept: 'video/*', onFile: () => undefined },
    });

    expect([...screen.querySelectorAll('.blok-video-error-state__upload svg')].map((svg) => svg.getAttribute('viewBox'))).toEqual([SMALL]);
  });
});

describe('video toolbox preview — the drawing fits the size', () => {
  it('draws the bar icons from the 16 set and the disc from the 20 set', () => {
    const preview = renderVideoPreview();
    const drawn = (part: string): (string | null)[] =>
      [...preview.querySelectorAll(`[data-part="${part}"] > svg`)].map((svg) => svg.getAttribute('viewBox'));

    expect(drawn('play')).toEqual([SMALL]);
    expect(drawn('icon')).toEqual([SMALL, SMALL]);
    expect(drawn('disc')).toEqual([FULL]);
  });
});
