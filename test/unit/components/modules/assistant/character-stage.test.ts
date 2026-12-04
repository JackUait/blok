import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LINE, LOOPS } from '../../../../../src/components/modules/assistant/character/drawing';
import { mountCharacter } from '../../../../../src/components/modules/assistant/character';
import type { Character } from '../../../../../src/components/modules/assistant/character';

type FrameCallback = (time: number) => void;

class FakeObserver {
  public static all: FakeObserver[] = [];

  public readonly targets = new Set<Element>();

  public disconnected = false;

  public constructor(private readonly callback: IntersectionObserverCallback) {
    FakeObserver.all.push(this);
  }

  public observe(target: Element): void {
    this.targets.add(target);
  }

  public unobserve(target: Element): void {
    this.targets.delete(target);
  }

  public disconnect(): void {
    this.disconnected = true;
    this.targets.clear();
  }

  public takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  public show(target: Element, visible: boolean): void {
    const entry = { target, isIntersecting: visible };

    // Only the two fields the stage reads.
    this.callback([entry as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

const eye = (host: HTMLElement): SVGElement | null => host.querySelector<SVGElement>('[data-blok-character-part="eye"]');
const doodle = (host: HTMLElement): SVGElement | null => host.querySelector<SVGElement>('[data-blok-character-part="doodle"]');
const joy = (host: HTMLElement): SVGElement | null => host.querySelector<SVGElement>('[data-blok-character-part="joy"]');

describe('Blok character: on the page', () => {
  let frames: Map<number, FrameCallback>;
  let clock: number;
  let host: HTMLElement;
  let reduced: boolean;
  const made: Character[] = [];

  /** Runs animation frames for `seconds`, 60 a second. */
  const play = (seconds: number): void => {
    Array.from({ length: Math.round(seconds * 60) }).forEach(() => {
      const due = [...frames.values()];

      frames.clear();
      clock += 1000 / 60;
      due.forEach((callback) => callback(clock));
    });
  };

  const mount = (size: 20 | 24 | 28 = 20): Character => {
    const character = mountCharacter(host, size);

    made.push(character);

    return character;
  };

  const show = (visible: boolean): void => FakeObserver.all.forEach((observer) => observer.targets.forEach((target) => observer.show(target, visible)));

  beforeEach(() => {
    vi.clearAllMocks();
    // A fixed 0.5 keeps blinks away from the moments under test.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    frames = new Map();
    clock = 0;
    reduced = false;
    FakeObserver.all = [];

    const ids = { next: 1 };

    vi.stubGlobal('requestAnimationFrame', (callback: FrameCallback): number => {
      const id = ids.next;

      ids.next += 1;
      frames.set(id, callback);

      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number): void => {
      frames.delete(id);
    });
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduce'), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    host = document.createElement('span');
    document.body.append(host);
  });

  afterEach(() => {
    made.splice(0).forEach((character) => character.destroy());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('draws him in the host at the asked size', () => {
    mount(24);

    expect(host.querySelector('svg')?.getAttribute('width')).toBe('24');
    expect(doodle(host)?.getAttribute('d')).toBe(LOOPS);
  });

  it('asks for no frames until he is on screen, and stops when he leaves', () => {
    mount();
    expect(frames.size).toBe(0);

    show(true);
    expect(frames.size).toBe(1);
    play(0.5);
    expect(frames.size).toBe(1);

    show(false);
    expect(frames.size).toBe(0);
  });

  it('moves once he is on screen: Done turns his eyes happy', () => {
    const character = mount();

    show(true);
    character.setState('done');
    play(0.3);

    expect(joy(host)?.getAttribute('display')).toBe('inline');
  });

  it('is pleased when the pointer strokes him from side to side', () => {
    mount(28);
    show(true);
    play(0.2);

    const move = (clientX: number): void => {
      host.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY: 10, bubbles: true }));
      play(0.05);
    };

    [0, 9, 0, 9, 0, 9, 0, 9, 0, 9, 0, 9].forEach(move);

    expect(joy(host)?.getAttribute('display')).toBe('inline');
    expect(host.querySelector('svg')?.getAttribute('width')).toBe('28');
    // The stage keeps one pointer for every test in this file.
    document.documentElement.dispatchEvent(new Event('pointerleave'));
  });

  it('is not moved by a pointer that only crosses him', () => {
    mount();
    show(true);
    play(0.2);
    host.dispatchEvent(new MouseEvent('pointermove', { clientX: 0, clientY: 10, bubbles: true }));
    host.dispatchEvent(new MouseEvent('pointermove', { clientX: 20, clientY: 10, bubbles: true }));
    play(0.2);

    expect(joy(host)?.getAttribute('display')).not.toBe('inline');
    document.documentElement.dispatchEvent(new Event('pointerleave'));
  });

  it('squashes when his spot is pressed and is pleased when the press ends anywhere', () => {
    const character = mount();
    const row = document.createElement('button');

    document.body.append(row);
    character.pressOn(row);
    show(true);
    play(0.2);

    row.dispatchEvent(new Event('pointerdown'));
    play(0.5);
    expect(Number(eye(host)?.getAttribute('height'))).toBeLessThan(0.7);

    window.dispatchEvent(new Event('pointerup'));
    play(0.3);
    expect(joy(host)?.getAttribute('display')).toBe('inline');
    row.remove();
  });

  it('perks up while the pointer is over his spot', () => {
    const character = mount();
    const row = document.createElement('button');

    document.body.append(row);
    character.pressOn(row);
    show(true);

    row.dispatchEvent(new Event('pointerenter'));
    play(1);
    expect(Number(eye(host)?.getAttribute('height'))).toBeCloseTo(3.4 * 1.16, 1);

    row.dispatchEvent(new Event('pointerleave'));
    play(1);
    expect(Number(eye(host)?.getAttribute('height'))).toBeCloseTo(3.4, 1);
    row.remove();
  });

  it('stands still for reduced motion: no frames, each state shown at once with its mark drawn', () => {
    reduced = true;

    const character = mount();

    show(true);
    expect(frames.size).toBe(0);

    character.setState('listen');
    expect(doodle(host)?.getAttribute('d')).toBe(LINE);
    expect(doodle(host)?.getAttribute('stroke-dasharray')).toBe('none');
    expect(frames.size).toBe(0);

    character.setState('done');
    expect(joy(host)?.getAttribute('display')).toBe('inline');
  });

  it('stands still where the browser cannot tell him he is on screen', () => {
    vi.stubGlobal('IntersectionObserver', undefined);

    const character = mount();

    character.setState('listen');

    expect(frames.size).toBe(0);
    expect(doodle(host)?.getAttribute('d')).toBe(LINE);
  });

  it('lets go of everything on destroy: frames, the observer and the window listeners', () => {
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const character = mount();

    show(true);
    play(0.1);

    const listened = added.mock.calls.map(([type]) => type).sort();

    character.destroy();

    expect(listened).toEqual(['pointercancel', 'pointermove', 'pointerup']);
    expect(removed.mock.calls.map(([type]) => type).sort()).toEqual(listened);
    expect(frames.size).toBe(0);
    expect(FakeObserver.all.every((observer) => observer.disconnected)).toBe(true);
  });

  it('two of him share one frame loop', () => {
    const other = document.createElement('span');

    document.body.append(other);
    mount();
    made.push(mountCharacter(other, 24));
    show(true);
    play(0.2);

    expect(frames.size).toBe(1);
    other.remove();
  });
});
