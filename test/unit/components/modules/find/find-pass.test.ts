import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FindSweep } from '../../../../../src/components/modules/find/find-highlight';
import type { Cap } from '../../../../../src/components/modules/find/find-marks';
import type { PassSide } from '../../../../../src/components/modules/find/find-pass';
import { FindPass, PASS_MS, passEase } from '../../../../../src/components/modules/find/find-pass';

/** Every letter is 10px wide. A text node's letters start at the `data-x` of its parent, on the line at its `data-y`. */
const LETTER = 10;

const boxOf = (range: Range): DOMRect => {
  const parent = range.startContainer.parentElement;
  const x = Number(parent?.getAttribute('data-x') ?? 0);
  const y = Number(parent?.getAttribute('data-y') ?? 0);
  const rtl = parent?.getAttribute('dir') === 'rtl';
  const left = rtl ? x - range.endOffset * LETTER : x + range.startOffset * LETTER;

  return new DOMRect(left, y, (range.endOffset - range.startOffset) * LETTER, 18);
};

interface Frame {
  sweep: FindSweep | null;
  caps: Cap[];
}

const textOf = (ranges: Range[]): string[] => ranges.map((range) => range.toString());

describe('FindPass', () => {
  let host: HTMLElement;
  let frames: Frame[];
  let done: ReturnType<typeof vi.fn<() => void>>;
  let queue: FrameRequestCallback[];
  let now: number;

  const line = (text: string, attributes: Record<string, string> = {}): Text => {
    const element = document.createElement('p');
    const node = document.createTextNode(text);

    Object.entries({ 'data-x': '100', 'data-y': '10', ...attributes }).forEach(([name, value]) => element.setAttribute(name, value));
    element.append(node);
    host.append(element);

    return node;
  };

  const sideOver = (node: Text, from: number, to: number, caps = true): PassSide => {
    const range = document.createRange();

    range.setStart(node, from);
    range.setEnd(node, to);
    const box = boxOf(range);

    return {
      range,
      start: caps ? { x: box.left, top: box.top, height: 18, side: 'left', solid: false } : null,
      end: caps ? { x: box.right, top: box.top, height: 18, side: 'right', solid: false } : null,
    };
  };

  /** Run the queued frame at `ms` after the start. */
  const frameAt = (ms: number): Frame => {
    now = ms;
    queue.splice(0).forEach((callback) => callback(ms));

    return frames[frames.length - 1];
  };

  const newPass = (): FindPass => new FindPass((sweep, caps) => frames.push({ sweep, caps }), done);

  beforeEach(() => {
    vi.clearAllMocks();
    host = document.createElement('div');
    document.body.append(host);
    frames = [];
    queue = [];
    now = 0;
    done = vi.fn<() => void>();
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value(this: Range) {
        return boxOf(this);
      },
    });
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => queue.push(callback));
    vi.stubGlobal('cancelAnimationFrame', () => {
      queue = [];
    });
  });

  afterEach(() => {
    host.remove();
    Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('eases out and never passes its place', () => {
    const samples = Array.from({ length: 101 }, (_, index) => passEase(index / 100));

    expect(samples[0]).toBe(0);
    expect(samples[100]).toBe(1);
    expect(samples.every((value, index) => index === 0 || value >= samples[index - 1])).toBe(true);
    expect(Math.max(...samples)).toBe(1);
    // Fast out: most of the way in the first third.
    expect(passEase(0.33)).toBeGreaterThan(0.85);
  });

  it('starts with nothing solid on the new match and everything solid on the old one', () => {
    const node = line('one two');
    const pass = newPass();

    const crossed = pass.run(sideOver(node, 0, 3), sideOver(node, 4, 7), 1);

    expect(textOf(crossed)).toEqual(['one', 'two']);
    expect(textOf(frames[0].sweep?.solid ?? [])).toEqual(['one']);
    expect(textOf(frames[0].sweep?.soft ?? [])).toEqual(['two']);
    expect(frames[0].sweep?.whole).toEqual(crossed);
    // The old match still has both solid ends; the new one has none yet.
    expect(frames[0].caps.map((cap) => [cap.x, cap.show])).toEqual([[100, [0, 2]], [130, [0, 2]]]);
  });

  it('stepping forward, draws the new match from its start and pulls the old one in toward its end', () => {
    const node = line('one two');
    const pass = newPass();

    pass.run(sideOver(node, 0, 3), sideOver(node, 4, 7), 1);

    // Each match is 30px of text and 2px of end on each side: 34px to cross.
    const time = 40;
    const travelled = passEase(time / PASS_MS) * 34;
    const frame = frameAt(time);

    expect(travelled).toBeGreaterThan(17);
    expect(travelled).toBeLessThan(27);
    // 17px in is the first letter and half of the second, plus the 2px end: "o" on the old one is gone, "t" on the new one is in.
    expect(textOf(frame.sweep?.solid ?? [])).toEqual(['e', 'tw']);
    expect(textOf(frame.sweep?.soft ?? [])).toEqual(['on', 'o']);
    // The old match keeps only its end's round end; the new one only its start's.
    expect(frame.caps.map((cap) => [cap.x, cap.show])).toEqual([[130, [0, 2]], [140, [0, 2]]]);
  });

  it('stepping back, draws the new match from its end and pulls the old one in toward its start', () => {
    const node = line('one two');
    const pass = newPass();

    pass.run(sideOver(node, 4, 7), sideOver(node, 0, 3), -1);

    const frame = frameAt(40);

    expect(textOf(frame.sweep?.solid ?? [])).toEqual(['t', 'ne']);
    expect(textOf(frame.sweep?.soft ?? [])).toEqual(['wo', 'o']);
    expect(frame.caps.map((cap) => [cap.x, cap.show])).toEqual([[140, [0, 2]], [130, [0, 2]]]);
  });

  it('grows a round end by the pixel while the stroke is on it', () => {
    const node = line('one two');
    const pass = newPass();

    pass.run(null, sideOver(node, 4, 7), 1);

    const time = 2;
    const travelled = passEase(time / PASS_MS) * 34;
    const frame = frameAt(time);

    expect(travelled).toBeGreaterThan(0);
    expect(travelled).toBeLessThan(2);
    expect(frame.caps).toHaveLength(1);
    // The outer part first: the stroke comes from outside the match.
    expect(frame.caps[0].show?.[1]).toBe(2);
    expect(frame.caps[0].show?.[0]).toBeCloseTo(2 - travelled, 5);
    expect(textOf(frame.sweep?.solid ?? [])).toEqual([]);
  });

  it('lands with every match whole again, and says so once', () => {
    const node = line('one two');
    const pass = newPass();

    pass.run(sideOver(node, 0, 3), sideOver(node, 4, 7), 1);
    frameAt(100);

    expect(pass.isRunning).toBe(true);

    const last = frameAt(PASS_MS);

    expect(last).toEqual({ sweep: null, caps: [] });
    expect(done).toHaveBeenCalledTimes(1);
    expect(pass.isRunning).toBe(false);
    expect(queue).toHaveLength(0);
  });

  it('just before it lands, the new match is all solid and the old one all soft', () => {
    const node = line('one two');
    const pass = newPass();

    pass.run(sideOver(node, 0, 3), sideOver(node, 4, 7), 1);

    const frame = frameAt(PASS_MS - 1);

    expect(textOf(frame.sweep?.solid ?? [])).toEqual(['two']);
    expect(textOf(frame.sweep?.soft ?? [])).toEqual(['one']);
  });

  it('a stopped move ends at once, without the landing call', () => {
    const node = line('one two');
    const pass = newPass();

    pass.run(sideOver(node, 0, 3), sideOver(node, 4, 7), 1);
    pass.stop();

    expect(frames[frames.length - 1]).toEqual({ sweep: null, caps: [] });
    expect(done).not.toHaveBeenCalled();
    expect(pass.isRunning).toBe(false);

    const count = frames.length;

    pass.stop();

    expect(frames).toHaveLength(count);
  });

  it('draws no round end on a side that has none (a seam)', () => {
    const node = line('asdasd');
    const pass = newPass();

    pass.run(sideOver(node, 0, 3, false), sideOver(node, 3, 6, false), 1);

    const frame = frameAt(40);

    expect(frame.caps).toEqual([]);
    expect(textOf(frame.sweep?.solid ?? []).join('|')).toMatch(/^(d\|as|sd\|a|d\|a)$/);
  });

  it('crosses a match that spans two text nodes', () => {
    const element = document.createElement('p');
    const [first, second] = [document.createTextNode('ro'), document.createTextNode('ad')];
    const bold = document.createElement('b');

    element.setAttribute('data-x', '100');
    bold.setAttribute('data-x', '120');
    bold.append(second);
    element.append(first, bold);
    host.append(element);
    const range = document.createRange();

    range.setStart(first, 0);
    range.setEnd(second, 2);
    const pass = newPass();

    pass.run(null, { range, start: null, end: null }, 1);

    const frame = frameAt(PASS_MS - 1);

    expect(textOf(frame.sweep?.solid ?? [])).toEqual(['road']);
  });

  it('runs right-to-left text from its right', () => {
    const node = line('abc', { dir: 'rtl', 'data-x': '200' });
    const range = document.createRange();

    range.setStart(node, 0);
    range.setEnd(node, 3);
    const pass = newPass();

    pass.run(null, {
      range,
      start: { x: 200, top: 10, height: 18, side: 'right', solid: false },
      end: { x: 170, top: 10, height: 18, side: 'left', solid: false },
    }, 1);

    const frame = frameAt(40);

    // The first letters in reading order, which sit on the right.
    expect(textOf(frame.sweep?.solid ?? [])).toEqual(['ab']);
    expect(frame.caps.map((cap) => cap.x)).toEqual([200]);
  });

  it('does not cross a match that wraps onto a second line', () => {
    const element = document.createElement('p');
    const [first, second] = [document.createElement('span'), document.createElement('span')];
    const [a, b] = [document.createTextNode('ro'), document.createTextNode('ad')];

    first.setAttribute('data-x', '300');
    first.setAttribute('data-y', '10');
    second.setAttribute('data-x', '0');
    second.setAttribute('data-y', '40');
    first.append(a);
    second.append(b);
    element.append(first, second);
    host.append(element);
    const range = document.createRange();

    range.setStart(a, 0);
    range.setEnd(b, 2);
    const pass = newPass();

    expect(pass.run(null, { range, start: null, end: null }, 1)).toEqual([]);
    expect(frames).toEqual([]);
    expect(pass.isRunning).toBe(false);
  });

  it('does not cross a match longer than 64 letters', () => {
    const node = line('x'.repeat(80));
    const pass = newPass();

    expect(pass.run(null, sideOver(node, 0, 65), 1)).toEqual([]);
    expect(pass.run(null, sideOver(node, 0, 64), 1)).toHaveLength(1);
  });

  it('crosses the one match it can, when the other cannot be crossed', () => {
    const node = line('one ' + 'x'.repeat(70));
    const pass = newPass();

    const crossed = pass.run(sideOver(node, 4, 74), sideOver(node, 0, 3), -1);

    expect(textOf(crossed)).toEqual(['one']);
  });

  it('keeps an emoji whole', () => {
    const node = line('a😀b');
    const pass = newPass();

    pass.run(null, sideOver(node, 0, 4, false), 1);

    const frame = frameAt(PASS_MS - 1);

    expect(textOf(frame.sweep?.solid ?? [])).toEqual(['a😀b']);
  });
});
