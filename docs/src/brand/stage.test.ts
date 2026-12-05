import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZZZ } from './character/drawing';
import { LOGO } from './logo-geometry';

type Frame = (time: number) => void;

/** A page with a hand-cranked frame clock and an observer the test triggers. */
const makePage = () => {
  const frames: Frame[] = [];
  const cancelled = vi.fn();
  const watchers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
  const clock = { time: 0 };

  vi.stubGlobal('requestAnimationFrame', (frame: Frame) => frames.push(frame));
  vi.stubGlobal('cancelAnimationFrame', cancelled);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      public constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
        watchers.push(callback);
      }
      public observe(): void {}
      public disconnect(): void {}
    },
  );

  return {
    frames,
    cancelled,
    scroll: (onScreen: boolean): void => watchers.forEach((watch) => watch([{ isIntersecting: onScreen }])),
    /** Runs the clock forward at 30 frames a second. */
    run: (seconds: number): void => {
      for (let passed = 0; passed < seconds; passed += 1 / 30) {
        const frame = frames.shift();
        if (frame === undefined) return;
        clock.time += 1000 / 30;
        frame(clock.time);
      }
    },
  };
};

const mount = async (): Promise<{ host: HTMLElement; target: HTMLElement; dispose: () => void }> => {
  const { mountLogoCharacter } = await import('./stage');
  const target = document.createElement('a');
  const host = document.createElement('span');
  target.append(host);
  document.body.append(target);
  return { host, target, dispose: mountLogoCharacter(host, LOGO.lineUnits, target) };
};

/** His widest eye opening over a stretch of time: a single frame could land on a blink. */
const widest = (page: { run: (seconds: number) => void }, host: HTMLElement, seconds: number): number => {
  const seen: number[] = [];
  for (let passed = 0; passed < seconds; passed += 1 / 30) {
    page.run(1 / 30);
    seen.push(eyeHeight(host));
  }
  return Math.max(...seen);
};

const numbers = (text: string | null | undefined): number[] => (text?.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
const eyeHeight = (host: HTMLElement): number => Number(host.querySelector('rect[data-blok-character-part="eye"]')?.getAttribute('height'));
const gazeX = (host: HTMLElement): number => numbers(host.querySelector('[data-blok-character-part="face"]')?.getAttribute('transform'))[0];
const shown = (host: HTMLElement, part: string): boolean =>
  host.querySelector(`path[data-blok-character-part="${part}"]`)?.getAttribute('display') === 'inline';
const move = (on: EventTarget, clientX: number, clientY = 0): boolean =>
  on.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY, bubbles: true }));

describe('the logo comes alive', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The stage is one per page: each test gets a fresh one.
    vi.resetModules();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('draws him with the logo line, sized by the box he is put in', async () => {
    makePage();
    const { host } = await mount();
    const svg = host.querySelector('svg[data-blok-character]');

    expect(Number(svg?.querySelector('[data-blok-character-part="body"] rect')?.getAttribute('stroke-width'))).toBeCloseTo(LOGO.lineUnits, 3);
    expect(svg?.hasAttribute('width')).toBe(false);
    expect(svg?.hasAttribute('height')).toBe(false);
  });

  it('moves only while he is on screen', async () => {
    const page = makePage();
    await mount();
    expect(page.frames).toHaveLength(0);

    page.scroll(true);
    expect(page.frames).toHaveLength(1);

    page.scroll(false);
    expect(page.cancelled).toHaveBeenCalledTimes(1);
  });

  it('turns his eyes to the pointer', async () => {
    const page = makePage();
    const { host } = await mount();
    page.scroll(true);

    move(window, 400);
    page.run(1);
    expect(gazeX(host)).toBeGreaterThan(0.2);

    move(window, -400);
    page.run(1);
    expect(gazeX(host)).toBeLessThan(-0.2);
  });

  it('stops following the pointer once it leaves the page', async () => {
    const page = makePage();
    // 0.2 is under his 0.35 chance to look straight ahead when he has nothing to follow.
    vi.spyOn(Math, 'random').mockReturnValue(0.2);
    const { host } = await mount();
    page.scroll(true);
    move(window, 400);
    page.run(1);
    expect(gazeX(host)).toBeGreaterThan(0.2);

    document.documentElement.dispatchEvent(new MouseEvent('pointerleave'));
    page.run(6);
    expect(Math.abs(gazeX(host))).toBeLessThan(0.2);
  });

  it('opens his eyes wider while the pointer is over his link', async () => {
    const page = makePage();
    const { host, target } = await mount();
    page.scroll(true);
    const rest = widest(page, host, 0.5);

    target.dispatchEvent(new MouseEvent('pointerenter'));
    page.run(1);
    expect(widest(page, host, 0.5)).toBeGreaterThan(rest + 0.2);

    target.dispatchEvent(new MouseEvent('pointerleave'));
    page.run(2);
    expect(widest(page, host, 0.5)).toBeLessThan(rest + 0.2);
  });

  it('shuts his eyes while pressed and is pleased when let go', async () => {
    const page = makePage();
    const { host, target } = await mount();
    page.scroll(true);
    page.run(0.5);

    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    page.run(0.5);
    expect(eyeHeight(host)).toBeLessThan(1.5);

    window.dispatchEvent(new MouseEvent('pointerup'));
    page.run(0.3);
    expect(shown(host, 'joy')).toBe(true);
  });

  it('is pleased by being stroked, not by a pointer that only crosses him', async () => {
    const page = makePage();
    const { host } = await mount();
    page.scroll(true);
    page.run(0.2);

    move(host, 0);
    move(host, 10);
    page.run(0.2);
    expect(shown(host, 'joy')).toBe(false);

    [0, 14, 0, 14, 0, 14].forEach((x) => move(host, x));
    page.run(0.2);
    expect(shown(host, 'joy')).toBe(true);
  });

  it('dozes off after a minute alone and wakes when the pointer moves', async () => {
    const page = makePage();
    const { host } = await mount();
    const doodle = (): string | null | undefined => host.querySelector('[data-blok-character-part="doodle"]')?.getAttribute('d');
    page.scroll(true);

    page.run(70);
    expect(doodle()).toBe(ZZZ);
    expect(widest(page, host, 1)).toBeLessThan(1);

    move(window, 50);
    page.run(3);
    expect(doodle()).not.toBe(ZZZ);
    expect(widest(page, host, 1)).toBeGreaterThan(3);
  });

  it('stands still for people who asked for less motion', async () => {
    const page = makePage();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query }));
    const { host } = await mount();

    page.scroll(true);
    expect(page.frames).toHaveLength(0);
    expect(host.querySelector('svg[data-blok-character]')).not.toBeNull();
  });

  it('shares one frame loop between two logos and stops it when both are gone', async () => {
    const page = makePage();
    const first = await mount();
    const second = await mount();
    page.scroll(true);
    expect(page.frames).toHaveLength(1);

    first.dispose();
    expect(page.cancelled).not.toHaveBeenCalled();
    second.dispose();
    expect(page.cancelled).toHaveBeenCalledTimes(1);
  });

  it('stops listening once he is taken away', async () => {
    const page = makePage();
    const { host, target, dispose } = await mount();
    page.scroll(true);
    page.run(0.5);
    const rest = eyeHeight(host);

    dispose();
    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    page.run(0.5);
    expect(eyeHeight(host)).toBe(rest);
  });
});
