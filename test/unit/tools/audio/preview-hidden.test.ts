import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderAudioPreview } from '../../../../src/tools/audio/preview';

const observers: Array<{ cb: ResizeObserverCallback; targets: Element[] }> = [];

class StubResizeObserver {
  private entry: { cb: ResizeObserverCallback; targets: Element[] };
  public constructor(cb: ResizeObserverCallback) {
    this.entry = { cb, targets: [] };
    observers.push(this.entry);
  }
  public observe(target: Element): void { this.entry.targets.push(target); }
  public unobserve(): void {}
  public disconnect(): void { this.entry.targets = []; }
}

/** What a browser hands every observer of `root` and its descendants: 0 x 0 under display:none. */
const report = (root: Element, width: number, height: number): void => {
  observers.forEach((observer) => {
    const entries = observer.targets.filter((target) => root === target || root.contains(target)).map((target) => ({
      target,
      contentRect: { left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) },
      borderBoxSize: [ { inlineSize: width, blockSize: height } ],
      contentBoxSize: [ { inlineSize: width, blockSize: height } ],
      devicePixelContentBoxSize: [ { inlineSize: width, blockSize: height } ],
    }));

    if (entries.length > 0) observer.cb(entries, {} as ResizeObserver);
  });
};

const query = (root: Element, selector: string): HTMLElement => {
  const el = root.querySelector(selector);

  if (!(el instanceof HTMLElement)) throw new Error(`missing ${selector}`);

  return el;
};

/** Everything the card shows that follows the track clock. */
const shown = (root: Element): Record<string, string | null> => {
  const seek = query(root, '[data-role="audio-seek"]');

  return {
    time: query(root, '[data-role="audio-time"]').textContent,
    seekValue: (seek as HTMLInputElement).value,
    seekPct: seek.style.getPropertyValue('--blok-audio-seek-pct'),
    seekText: seek.getAttribute('aria-valuetext'),
    waveSeek: query(root, '[data-role="audio-waveform"]').style.getPropertyValue('--blok-audio-seek-pct'),
    playing: query(root, 'figure').getAttribute('data-playing'),
    level: query(root, 'figure').style.getPropertyValue('--blok-audio-level'),
    kick: query(root, 'figure').style.getPropertyValue('--blok-audio-kick'),
  };
};

describe('audio toolbox preview inside a container that is not rendered', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    observers.length = 0;
    vi.useFakeTimers({ toFake: [ 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date' ] });
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query }));
    vi.stubGlobal('ResizeObserver', StubResizeObserver);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends no time updates while it has no box, and shows the same card as one never hidden once it has one', () => {
    const panel = document.createElement('div');
    const hidden = renderAudioPreview();
    const twin = renderAudioPreview();

    panel.appendChild(hidden);
    document.body.append(panel, twin);
    report(document.body, 300, 120);
    vi.advanceTimersByTime(500);

    const audio = hidden.querySelector('audio');

    if (audio === null) throw new Error('missing audio');
    const updates = vi.fn();

    audio.addEventListener('timeupdate', updates);
    report(panel, 0, 0);
    vi.advanceTimersByTime(3000);

    expect(updates).not.toHaveBeenCalled();

    report(panel, 300, 120);

    expect(shown(hidden)).toEqual(shown(twin));
    expect(shown(hidden).time).toBe('01:14 / 03:48');

    vi.advanceTimersByTime(5000);

    expect(shown(hidden)).toEqual(shown(twin));
  });
});
