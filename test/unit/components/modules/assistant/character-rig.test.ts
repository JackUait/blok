import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DOODLE_PEN, LINE, LOOPS, TANGLE, ZZZ } from '../../../../../src/components/modules/assistant/character/drawing';
import { CharacterRig, SLEEPY_AFTER, ASLEEP_AFTER } from '../../../../../src/components/modules/assistant/character/rig';
import type { CharacterWorld } from '../../../../../src/components/modules/assistant/character/rig';

const STEP = 1 / 120;

/** A world with no pointer. `activeAt` is when someone last moved or typed. */
const makeWorld = (): CharacterWorld => ({ now: 0, pointer: null, activeAt: 0 });

const run = (rig: CharacterRig, world: CharacterWorld, seconds: number, each?: () => void): void => {
  const steps = Math.round(seconds / STEP);

  Array.from({ length: steps }).forEach(() => {
    // The world is the test's clock: the rig reads it, the test moves it.
    Object.assign(world, { now: world.now + STEP });
    rig.frame(STEP, world);
    each?.();
  });
};

const part = (host: HTMLElement, name: string): SVGElement => {
  const found = host.querySelector<SVGElement>(`[data-blok-character-part="${name}"]`);

  if (found === null) {
    throw new Error(`no part ${name}`);
  }

  return found;
};

const parts = (host: HTMLElement, name: string): SVGElement[] => [...host.querySelectorAll<SVGElement>(`[data-blok-character-part="${name}"]`)];

/** The copies of his face parts inside the mask that cuts them out of a filled body. */
const cuts = (host: HTMLElement, name: string): SVGElement[] => [...host.querySelectorAll<SVGElement>(`[data-blok-character-cut="${name}"]`)];

const num = (element: Element, attribute: string): number => Number(element.getAttribute(attribute));

const eyeHeight = (host: HTMLElement): number => num(parts(host, 'eye')[0], 'height');

/** The pen's place on the doodle line: 0 is fully drawn, 1 not started, below 0 running off. */
const pen = (host: HTMLElement): number | 'drawn' | 'hidden' => {
  const doodle = part(host, 'doodle');

  if (doodle.getAttribute('visibility') === 'hidden') {
    return 'hidden';
  }

  return doodle.getAttribute('stroke-dasharray') === 'none' ? 'drawn' : num(doodle, 'stroke-dashoffset');
};

const scaleOf = (element: Element): [number, number] => {
  const match = /scale\(([-\d.]+) ([-\d.]+)\)/.exec(element.getAttribute('transform') ?? '');

  return match === null ? [1, 1] : [Number(match[1]), Number(match[2])];
};

const rotations = (element: Element): number[] =>
  [...(element.getAttribute('transform') ?? '').matchAll(/rotate\(([-\d.]+)/g)].map((match) => Number(match[1]));

const shown = (element: Element): boolean => element.getAttribute('display') !== 'none';

describe('Blok character: the rig', () => {
  let host: HTMLElement;
  let rig: CharacterRig;
  let world: CharacterWorld;

  beforeEach(() => {
    vi.clearAllMocks();
    host = document.createElement('span');
    document.body.append(host);
    world = makeWorld();
    // A fixed 0.5 keeps blinks and glances away from the moments under test.
    rig = new CharacterRig(host, 20, () => 0.5);
  });

  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  describe('the drawing', () => {
    it('is a rounded square with two tall eyes and three loops over his head', () => {
      const body = part(host, 'body').querySelector('rect');
      const eyes = parts(host, 'eye');

      expect([num(body as Element, 'x'), num(body as Element, 'y'), num(body as Element, 'width'), num(body as Element, 'height'), num(body as Element, 'rx')]).toEqual([3.6, 5.9, 12.8, 12.8, 3.6]);
      expect(eyes.map((eye) => num(eye, 'x') + num(eye, 'width') / 2)).toEqual([7.9, 12.1]);
      expect(eyes.map((eye) => num(eye, 'width'))).toEqual([1.8, 1.8]);
      expect(part(host, 'doodle').getAttribute('d')).toBe(LOOPS);
    });

    it('has no mouth: the only parts are the doodle, the body, the eyes and their two other shapes', () => {
      const names = [...host.querySelectorAll('[data-blok-character-part]')].map((element) => element.getAttribute('data-blok-character-part'));

      expect(names.sort()).toEqual(['all', 'body', 'doodle', 'eye', 'eye', 'face', 'flat', 'flat', 'joy', 'joy']);
      // The mask on his body holds a second, cut copy of his eyes.
      expect([...host.querySelectorAll('rect, path')].filter((shape) => shape.closest('mask') === null)).toHaveLength(8);
    });

    it('keeps the 1.25px line on his body at 20 and at 24 px', () => {
      const big = document.createElement('span');

      new CharacterRig(big, 24, () => 0.5);

      expect(host.querySelector('[data-blok-character-part="body"] rect')?.getAttribute('stroke-width')).toBe('1.25');
      expect(big.querySelector('svg')?.getAttribute('width')).toBe('24');
      expect(Number(big.querySelector('[data-blok-character-part="body"] rect')?.getAttribute('stroke-width'))).toBeCloseTo(1.25 * 20 / 24, 4);
    });

    it('draws his doodle with a finer pen than his body', () => {
      const big = document.createElement('span');
      const bigRig = new CharacterRig(big, 24, () => 0.5);

      expect(num(part(host, 'doodle'), 'stroke-width')).toBeCloseTo(1.25 * DOODLE_PEN, 3);
      expect(num(part(big, 'doodle'), 'stroke-width')).toBeCloseTo(1.25 * 20 / 24 * DOODLE_PEN, 3);

      bigRig.setState('listen', world);

      expect(num(part(big, 'doodle'), 'stroke-width')).toBeCloseTo(1.25 * 20 / 24 * DOODLE_PEN, 3);
      expect(DOODLE_PEN).toBeLessThan(0.75);
    });

    it('carries a cut copy of his face in a mask on his body, so a filled body shows his eyes as holes', () => {
      const other = document.createElement('span');

      new CharacterRig(other, 20, () => 0.5);

      const mask = host.querySelector('mask');
      const body = part(host, 'body').querySelector('rect');

      expect(mask?.id ?? '').not.toBe('');
      expect(body?.getAttribute('mask')).toBe(`url(#${mask?.id})`);
      expect(other.querySelector('mask')?.id).not.toBe(mask?.id);
      expect([cuts(host, 'face'), cuts(host, 'eye'), cuts(host, 'joy'), cuts(host, 'flat')].map((list) => list.length)).toEqual([1, 2, 2, 2]);
      expect(cuts(host, 'eye').every((eye) => mask?.contains(eye))).toBe(true);
      // The face he shows is marked, so a stylesheet can hide it when the cut one does the work.
      expect(part(host, 'face').hasAttribute('data-blok-character-ink')).toBe(true);
    });

    it('moves the cut face with the face he shows: blinks, glances and happy eyes', () => {
      world.pointer = [400, 300];
      world.activeAt = 0;
      rig.press();
      run(rig, world, 0.4);

      expect(cuts(host, 'eye').map((eye) => [eye.getAttribute('y'), eye.getAttribute('height'), eye.getAttribute('rx')])).toEqual(parts(host, 'eye').map((eye) => [eye.getAttribute('y'), eye.getAttribute('height'), eye.getAttribute('rx')]));
      expect(num(cuts(host, 'eye')[0], 'height')).toBeLessThan(0.7);
      expect(cuts(host, 'face')[0].getAttribute('transform')).toBe(part(host, 'face').getAttribute('transform'));
      expect(cuts(host, 'face')[0].getAttribute('transform')).not.toBe('translate(0.000 0.000)');

      rig.release(world);
      rig.setState('done', world);
      run(rig, world, 0.3);

      expect(cuts(host, 'joy').map(shown)).toEqual([true, true]);
      expect(cuts(host, 'eye').map(shown)).toEqual([false, false]);
    });

    it('is hidden from assistive tech and cannot take focus', () => {
      const svg = host.querySelector('svg');

      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.getAttribute('focusable')).toBe('false');
    });
  });

  describe('resting', () => {
    it('shows his loops fully drawn and his eyes 3.4 tall around y 11.6', () => {
      run(rig, world, 1);

      const eye = parts(host, 'eye')[0];

      expect(pen(host)).toBe('drawn');
      expect(eyeHeight(host)).toBeCloseTo(3.4, 2);
      expect(num(eye, 'y') + num(eye, 'height') / 2).toBeCloseTo(11.6, 2);
      expect(shown(parts(host, 'joy')[0])).toBe(false);
      expect(shown(parts(host, 'flat')[0])).toBe(false);
    });

    it('perks up when the pointer is over him: wider eyes, taller loops', () => {
      rig.hover = true;
      run(rig, world, 1);

      expect(eyeHeight(host)).toBeCloseTo(3.4 * 1.16, 2);
      expect(scaleOf(part(host, 'doodle'))[1]).toBeCloseTo(1.3, 2);
    });

    it('squashes while pressed, then looks pleased for 0.9s', () => {
      rig.press();
      run(rig, world, 0.6);

      const [sx, sy] = scaleOf(part(host, 'all'));

      expect(sx).toBeCloseTo(1.1, 1);
      expect(sy).toBeCloseTo(0.84, 1);
      expect(eyeHeight(host)).toBeLessThan(0.7);
      expect(scaleOf(part(host, 'doodle'))[1]).toBeCloseTo(0.5, 1);

      rig.release(world);
      run(rig, world, 0.3);
      expect(shown(parts(host, 'joy')[0])).toBe(true);
      expect(shown(parts(host, 'eye')[0])).toBe(false);

      run(rig, world, 0.8);
      expect(shown(parts(host, 'joy')[0])).toBe(false);
    });

    it('gets sleepy, then falls asleep and writes zzz in a finer pen', () => {
      run(rig, world, SLEEPY_AFTER + 1);
      expect(eyeHeight(host)).toBeCloseTo(3.4 * 0.42, 1);
      expect(scaleOf(part(host, 'doodle'))[1]).toBeCloseTo(0.65, 1);

      run(rig, world, ASLEEP_AFTER - SLEEPY_AFTER + 3);

      const doodle = part(host, 'doodle');

      expect(eyeHeight(host)).toBeLessThan(0.7);
      expect(doodle.getAttribute('d')).toBe(ZZZ);
      expect(doodle.getAttribute('transform')).not.toContain('skew');
      expect(scaleOf(doodle)).toEqual([1, 1]);
      expect(num(doodle, 'stroke-width')).toBeCloseTo(1.25 * 0.62, 3);
      expect(pen(host)).toBe('drawn');
    });

    it('wakes when someone moves: eyes open and his loops come back', () => {
      run(rig, world, ASLEEP_AFTER + 3);
      Object.assign(world, { activeAt: world.now });
      run(rig, world, 2);

      expect(eyeHeight(host)).toBeGreaterThan(3);
      expect(part(host, 'doodle').getAttribute('d')).toBe(LOOPS);
      expect(pen(host)).toBe('drawn');
    });
  });

  describe('listening', () => {
    beforeEach(() => {
      rig.setState('listen', world);
    });

    it('opens his eyes wide, stands taller and tilts his head 7 degrees', () => {
      run(rig, world, 1.5);

      const [sx, sy] = scaleOf(part(host, 'all'));

      expect(eyeHeight(host)).toBeCloseTo(3.4 * 1.22, 1);
      expect(sx).toBeCloseTo(0.975, 2);
      expect(sy).toBeCloseTo(1.055, 1);
      expect(rotations(part(host, 'all')).at(-1)).toBeCloseTo(7, 0);
    });

    it('tips his head to the other side after 2.8s', () => {
      run(rig, world, 2.8 + 1.5);

      expect(rotations(part(host, 'all')).at(-1)).toBeCloseTo(-7, 0);
    });

    it('swaps his loops for a line that is written, rests, runs off and is written again', () => {
      const seen: Array<number | 'drawn' | 'hidden'> = [];

      // Loops leave in 0.3s, then the line starts from nothing.
      run(rig, world, 0.32);
      expect(part(host, 'doodle').getAttribute('d')).toBe(LINE);
      expect(pen(host)).toBe('hidden');

      run(rig, world, 0.75);
      expect(pen(host)).toBeCloseTo(0.5, 1);

      run(rig, world, 0.75 + 0.4);
      expect(pen(host)).toBe(0);

      run(rig, world, 0.4 + 0.3);
      expect(pen(host)).toBeLessThan(0);

      run(rig, world, 0.3 + 0.2);
      expect(pen(host)).toBe('hidden');

      run(rig, world, 0.2 + 0.75, () => seen.push(pen(host)));
      expect(pen(host)).toBeCloseTo(0.5, 1);
      expect(seen).toContain('hidden');
    });

    it('writes the line with a pen that starts slowly, speeds up and slows to a stop', () => {
      run(rig, world, 0.3);

      const drawn: number[] = [];

      run(rig, world, 1.5, () => {
        const at = pen(host);

        drawn.push(typeof at === 'number' ? 1 - at : 0);
      });

      const speed = (from: number, to: number): number => drawn[to] - drawn[from];
      const quarter = Math.floor(drawn.length / 4);

      expect(speed(quarter, 3 * quarter)).toBeGreaterThan(4 * speed(0, quarter));
      expect(speed(quarter, 3 * quarter)).toBeGreaterThan(4 * speed(3 * quarter, drawn.length - 1));
    });

    it('never jumps: the line always moves a little between two frames', () => {
      const seen: number[] = [];

      // His loops leave faster; the line's own motion starts after them.
      run(rig, world, 0.4);
      run(rig, world, 8, () => {
        const at = pen(host);

        // Hidden is the same at +1 and -1, so the fold is not a jump.
        seen.push(typeof at === 'number' ? Math.abs(at) : Number(at === 'hidden'));
      });

      const jumps = seen.slice(1).map((value, index) => Math.abs(value - seen[index]));

      expect(Math.max(...jumps)).toBeLessThan(0.05);
    });
  });

  describe('thinking', () => {
    beforeEach(() => {
      rig.setState('think', world);
    });

    it('knots his line into a tangle, with the same pen as the listening line', () => {
      run(rig, world, 0.32);
      expect(part(host, 'doodle').getAttribute('d')).toBe(TANGLE);

      run(rig, world, 1.9);
      expect(pen(host)).toBe(0);

      run(rig, world, 1);
      expect(pen(host)).toBe('hidden');
    });

    it('narrows his eyes a little and looks up', () => {
      run(rig, world, 1);

      const lift = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(part(host, 'face').getAttribute('transform') ?? '');

      expect(eyeHeight(host)).toBeCloseTo(3.4 * 0.82, 1);
      expect(Number(lift?.[2])).toBeLessThan(-0.3);
    });

    it('rocks 5 degrees to one side, then to the other, and never turns over', () => {
      const leans: number[] = [];

      run(rig, world, 6, () => leans.push(rotations(part(host, 'all')).at(-1) ?? 0));

      expect(Math.max(...leans)).toBeGreaterThan(4);
      expect(Math.min(...leans)).toBeLessThan(-4);
      expect(Math.max(...leans.map(Math.abs))).toBeLessThan(9);
    });

    it('names his state on the drawing, for the stylesheet that colours his ink while he works', () => {
      expect(host.querySelector('svg')?.getAttribute('data-blok-character')).toBe('think');

      rig.setState('write', world);
      expect(host.querySelector('svg')?.getAttribute('data-blok-character')).toBe('write');
    });
  });

  describe('writing', () => {
    beforeEach(() => {
      rig.setState('write', world);
    });

    it('reads along two rows: eyes sweep left to right, then again lower', () => {
      const gaze = (): [number, number] => {
        const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(part(host, 'face').getAttribute('transform') ?? '');

        return [Number(match?.[1]), Number(match?.[2])];
      };

      run(rig, world, 0.15);
      const startOfRowOne = gaze();

      run(rig, world, 1);
      const endOfRowOne = gaze();

      run(rig, world, 1.4);
      const endOfRowTwo = gaze();

      expect(endOfRowOne[0]).toBeGreaterThan(startOfRowOne[0] + 1);
      expect(endOfRowTwo[0]).toBeGreaterThan(startOfRowOne[0] + 1);
      expect(endOfRowTwo[1]).toBeGreaterThan(endOfRowOne[1] + 0.3);
    });

    it('keeps his own loops and writes them again along each row', () => {
      run(rig, world, 0.1);
      expect(part(host, 'doodle').getAttribute('d')).toBe(LOOPS);
      expect(pen(host)).toBeGreaterThan(0.6);

      run(rig, world, 1.1);
      expect(pen(host)).toBeLessThan(0.05);

      // The next row starts 1.4s in.
      run(rig, world, 0.35);
      expect(pen(host)).toBeGreaterThan(0.5);
    });

    it('fills his loops back in without a jump when the writing ends mid-row', () => {
      const seen: number[] = [];

      run(rig, world, 0.4);
      rig.setState('done', world);
      run(rig, world, 1, () => {
        const at = pen(host);

        seen.push(typeof at === 'number' ? at : 0);
      });

      expect(seen[0]).toBeGreaterThan(0.3);
      expect(seen.at(-1)).toBe(0);
      seen.slice(1).forEach((value, index) => expect(value).toBeLessThanOrEqual(seen[index]));
    });
  });

  describe('done', () => {
    it('shows happy eyes and no mark: his loops stand tall, then settle', () => {
      rig.setState('done', world);
      run(rig, world, 0.5);

      expect(shown(parts(host, 'joy')[0])).toBe(true);
      expect(shown(parts(host, 'joy')[1])).toBe(true);
      expect(shown(parts(host, 'eye')[0])).toBe(false);
      expect(part(host, 'doodle').getAttribute('d')).toBe(LOOPS);
      expect(scaleOf(part(host, 'doodle'))[1]).toBeCloseTo(1.45, 1);

      run(rig, world, 1.5);
      expect(scaleOf(part(host, 'doodle'))[1]).toBeCloseTo(1.15, 2);
      expect(pen(host)).toBe('drawn');
    });

    it('comes from thinking with the tangle run off and the loops written in', () => {
      rig.setState('think', world);
      run(rig, world, 2);
      rig.setState('done', world);
      run(rig, world, 1.2);

      expect(part(host, 'doodle').getAttribute('d')).toBe(LOOPS);
      expect(pen(host)).toBe('drawn');
    });
  });

  describe('stopped', () => {
    it('leans 7 degrees with flat eyes and his loops pressed low', () => {
      rig.setState('stop', world);
      run(rig, world, 1.5);

      expect(shown(parts(host, 'flat')[0])).toBe(true);
      expect(shown(parts(host, 'eye')[0])).toBe(false);
      expect(rotations(part(host, 'all')).at(-1)).toBeCloseTo(7, 1);
      expect(scaleOf(part(host, 'doodle'))[1]).toBeCloseTo(0.35, 2);
    });
  });

  describe('feelings', () => {
    it('is pleased for 1.1s after cheer()', () => {
      rig.cheer(world);
      run(rig, world, 0.5);
      expect(shown(parts(host, 'joy')[0])).toBe(true);
      expect(scaleOf(part(host, 'doodle'))[1]).toBeCloseTo(1.45, 1);

      run(rig, world, 0.8);
      expect(shown(parts(host, 'joy')[0])).toBe(false);
    });

    it('is pleased while he is stroked, and a brush past him does nothing', () => {
      // A brush: a few px, once.
      rig.stroke(8, world);
      run(rig, world, 0.2);
      expect(shown(parts(host, 'joy')[0])).toBe(false);

      // Stroked back and forth: 8px every 50ms.
      Array.from({ length: 12 }).forEach(() => {
        rig.stroke(8, world);
        run(rig, world, 0.05);
      });
      expect(shown(parts(host, 'joy')[0])).toBe(true);

      // Left alone, it wears off.
      run(rig, world, 1.5);
      expect(shown(parts(host, 'joy')[0])).toBe(false);
    });

    it('stays awake while he is stroked', () => {
      run(rig, world, SLEEPY_AFTER - 1);
      Array.from({ length: 12 }).forEach(() => {
        rig.stroke(8, world);
        run(rig, world, 0.05);
      });
      run(rig, world, 3);

      expect(eyeHeight(host)).toBeGreaterThan(3);
    });

    it('looks down with his loops low for 1.1s after sadden()', () => {
      const drop = (): number => Number(/translate\(([-\d.]+) ([-\d.]+)\)/.exec(part(host, 'face').getAttribute('transform') ?? '')?.[2]);

      run(rig, world, 0.5);
      const before = drop();

      rig.sadden(world);
      run(rig, world, 0.5);
      expect(drop()).toBeCloseTo(before + 0.9, 1);
      expect(scaleOf(part(host, 'doodle'))[1]).toBeCloseTo(0.35, 1);

      run(rig, world, 1.2);
      expect(drop()).toBeCloseTo(before, 1);
    });
  });

  describe('motion', () => {
    it('lands once: nothing flies past its target and comes back', () => {
      const heights: number[] = [];

      run(rig, world, 0.5);
      rig.hover = true;
      run(rig, world, 1, () => heights.push(eyeHeight(host)));

      const target = 3.4 * 1.16;

      heights.slice(1).forEach((value, index) => expect(value).toBeGreaterThanOrEqual(heights[index] - 1e-9));
      expect(Math.max(...heights)).toBeLessThanOrEqual(target + 1e-6);
    });

    it('lands once at 30 frames a second too, the longest frame the stage hands him', () => {
      const frame = 0.033;
      const heights: number[] = [];

      rig.setState('listen', world);
      Array.from({ length: 45 }).forEach(() => {
        Object.assign(world, { now: world.now + frame });
        rig.frame(frame, world);
        heights.push(eyeHeight(host));
      });

      expect(heights.at(-1)).toBeCloseTo(3.4 * 1.22, 1);
      heights.slice(1).forEach((value, index) => expect(value).toBeGreaterThanOrEqual(heights[index] - 1e-9));
      expect(scaleOf(part(host, 'all'))[1]).toBeCloseTo(1.055, 1);
    });

    it('writes to the page only what changes', () => {
      const repeats: string[] = [];
      const realWrite = Element.prototype.setAttribute;

      vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function setAttribute(this: Element, name: string, value: string): void {
        if (this.getAttribute(name) === value) {
          repeats.push(`${name}=${value}`);
        }
        realWrite.call(this, name, value);
      });
      run(rig, world, 2);

      expect(repeats).toEqual([]);
    });

    it('leaves most frames without a write while he only breathes', () => {
      // Every draw commits a frame of the whole page.
      const writes = vi.spyOn(Element.prototype, 'setAttribute');
      const drawn = { frames: 0, all: 0 };

      run(rig, world, 0.5);
      run(rig, world, 0.5, () => {
        drawn.all += 1;
        drawn.frames += writes.mock.calls.length > 0 ? 1 : 0;
        writes.mockClear();
      });

      expect(drawn.frames).toBeGreaterThan(0);
      expect(drawn.frames).toBeLessThan(drawn.all / 4);
    });

    it('settle() puts him in a still pose for the state, with the mark fully drawn', () => {
      rig.setState('listen', world);
      rig.settle(world);

      expect(part(host, 'doodle').getAttribute('d')).toBe(LINE);
      expect(pen(host)).toBe('drawn');
      expect(eyeHeight(host)).toBeCloseTo(3.4 * 1.22, 2);

      rig.setState('think', world);
      rig.settle(world);
      expect(part(host, 'doodle').getAttribute('d')).toBe(TANGLE);
      expect(pen(host)).toBe('drawn');

      rig.setState('write', world);
      rig.settle(world);
      expect(part(host, 'doodle').getAttribute('d')).toBe(LOOPS);
      expect(pen(host)).toBe('drawn');
    });
  });
});
