import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { attachWaveform } from '../../../../src/tools/audio/waveform';

const frames: FrameRequestCallback[] = [];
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

const rect = (width: number, height: number): DOMRect =>
  ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) });

/** What a browser hands the observer: the border box, 0 x 0 under display:none. */
const report = (canvas: Element, width: number, height: number): void => {
  const observer = observers.find((o) => o.targets.includes(canvas));
  if (!observer) throw new Error('canvas is not observed');
  const entry = {
    target: canvas,
    contentRect: rect(width, height),
    borderBoxSize: [ { inlineSize: width, blockSize: height } ],
    contentBoxSize: [ { inlineSize: width, blockSize: height } ],
    devicePixelContentBoxSize: [ { inlineSize: width, blockSize: height } ],
  } as unknown as ResizeObserverEntry;
  observer.cb([ entry ], {} as ResizeObserver);
};

const runFrames = (times: number[]): void => {
  times.forEach((t) => frames.splice(0).forEach((cb) => cb(t)));
};

const setup = (): { canvas: HTMLCanvasElement; media: HTMLAudioElement; stage: HTMLElement; destroy: () => void } => {
  const stage = document.createElement('figure');
  const mount = document.createElement('div');
  const media = document.createElement('audio');
  Object.defineProperty(media, 'duration', { value: 40, configurable: true });
  const handle = attachWaveform({ mount, media, peaks: new Array<number>(40).fill(0.9), stage });
  const canvas = mount.querySelector<HTMLCanvasElement>('[data-role="audio-waveform-canvas"]');
  if (!canvas) throw new Error('canvas was not mounted');
  return { canvas, media, stage, destroy: () => handle.destroy() };
};

describe('attachWaveform in a container that is not rendered', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    frames.length = 0;
    observers.length = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.stubGlobal('cancelAnimationFrame', () => { frames.length = 0; });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('ResizeObserver', StubResizeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reads no geometry or style on its frames while its box is 0 x 0', () => {
    const { canvas, media, stage, destroy } = setup();
    const readRect = vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() => rect(0, 0));
    const readStyle = vi.spyOn(globalThis, 'getComputedStyle');
    report(canvas, 0, 0);

    media.currentTime = 10;
    media.dispatchEvent(new Event('play'));
    runFrames([ 16, 32, 48, 64 ]);

    expect(readRect).not.toHaveBeenCalled();
    expect(readStyle).not.toHaveBeenCalled();
    // The loop still runs, so the cover keeps its timeline.
    expect(Number(stage.style.getPropertyValue('--blok-audio-level'))).toBeGreaterThan(0);
    destroy();
  });

  it('draws every frame once it has a box', () => {
    const { canvas, media, destroy } = setup();
    const readRect = vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() => rect(200, 40));
    report(canvas, 200, 40);
    readRect.mockClear();

    media.dispatchEvent(new Event('play'));
    runFrames([ 16, 32, 48 ]);

    expect(readRect).toHaveBeenCalledTimes(3);
    destroy();
  });

  it('paints in the frame it is shown, without waiting for the next one', () => {
    const { canvas, media, destroy } = setup();
    vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() => rect(200, 40));
    report(canvas, 0, 0);
    media.dispatchEvent(new Event('play'));
    runFrames([ 16, 32 ]);
    expect(canvas.width).toBe(300);

    report(canvas, 200, 40);

    expect(canvas.width).toBe(200 * (globalThis.devicePixelRatio || 1));
    destroy();
  });

  it('writes nothing on the stage while the stage has no box, and shows what a stage never hidden shows once it has one', () => {
    const hidden = setup();
    const twin = setup();
    const writes = new MutationObserver(() => undefined);
    const stageVars = (stage: HTMLElement): string[] =>
      [ '--blok-audio-level', '--blok-audio-kick' ].map((name) => stage.style.getPropertyValue(name));

    report(hidden.stage, 0, 0);
    writes.observe(hidden.stage, { attributes: true });
    hidden.media.currentTime = 10;
    twin.media.currentTime = 10;
    hidden.media.dispatchEvent(new Event('play'));
    twin.media.dispatchEvent(new Event('play'));
    runFrames([ 16, 32, 48, 64 ]);

    expect(writes.takeRecords()).toEqual([]);

    report(hidden.stage, 300, 120);

    expect(stageVars(hidden.stage)).toEqual(stageVars(twin.stage));
    expect(Number(hidden.stage.style.getPropertyValue('--blok-audio-level'))).toBeGreaterThan(0);

    runFrames([ 80, 96 ]);

    expect(stageVars(hidden.stage)).toEqual(stageVars(twin.stage));
    writes.disconnect();
    hidden.destroy();
    twin.destroy();
  });

  it('leaves the stage untouched on reveal when nothing was held back', () => {
    const { stage, destroy } = setup();

    report(stage, 0, 0);
    report(stage, 300, 120);

    expect(stage.getAttribute('style')).toBeNull();
    destroy();
  });

  it('keeps drawing when the observer never reports a size', () => {
    const { canvas, media, destroy } = setup();
    const readRect = vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() => rect(200, 40));

    media.dispatchEvent(new Event('play'));
    runFrames([ 16, 32 ]);

    expect(readRect).toHaveBeenCalledTimes(2);
    destroy();
  });
});
