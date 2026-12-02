import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCompare, type Compare } from '../../../../../src/tools/image/darkroom/compare';
import { IDENTITY } from '../../../../../src/tools/image/geometry';
import { fakeFrameClock } from '../../../helpers/fake-frame-clock';
import { cssValue } from '../../../helpers/css-value';

const VIEW = { x: 100, y: 50, w: 400, h: 300, round: 0, spin: 0, tx: 80, ty: 20, s: 0.5 };

describe('createCompare', () => {
  let compare: Compare;
  let advance: (ms: number) => void;

  const make = (reducedMotion = false): Compare => {
    const frame = fakeFrameClock();

    advance = frame.advance;
    compare = createCompare({ url: 'x.png', clock: frame.clock, reducedMotion: () => reducedMotion });
    document.body.append(...compare.els);
    compare.fit({ w: 800, h: 600 }, IDENTITY);
    compare.paint(VIEW);

    return compare;
  };
  const part = (role: string): HTMLElement => {
    const el = document.querySelector<HTMLElement>(`[data-role="${role}"]`);

    if (el === null) throw new Error(`no ${role}`);

    return el;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    compare.destroy();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('starts off, with nothing on the picture', () => {
    make();

    expect(compare.on).toBe(false);
    expect(part('compare').hidden).toBe(true);
    expect(part('compare-grip').hidden).toBe(true);
    expect(part('compare-tags').hidden).toBe(true);
  });

  it('turning it on sweeps the line from the left edge to the middle', () => {
    make();

    compare.set(true);
    expect(part('compare').hidden).toBe(false);
    expect(part('compare-line').style.left).toBe('0%');
    advance(3000);

    expect(compare.on).toBe(true);
    expect(part('compare-line').style.left).toBe('50%');
  });

  it('the original shows on the left of the line only', () => {
    make();

    compare.set(true);
    advance(3000);

    expect(part('compare-clip').style.clipPath).toBe(cssValue('clip-path', 'inset(0 50% 0 0)'));
  });

  it('turning it off sweeps the line back out, then clears the picture', () => {
    make();
    compare.set(true);
    advance(3000);

    compare.set(false);
    expect(compare.on).toBe(false);
    expect(part('compare').hidden).toBe(false);
    advance(3000);

    expect(part('compare').hidden).toBe(true);
    expect(part('compare-grip').hidden).toBe(true);
    expect(part('compare-tags').hidden).toBe(true);
  });

  it('with reduced motion the line is simply there, then gone', () => {
    make(true);

    compare.set(true);
    expect(part('compare-line').style.left).toBe('50%');
    compare.set(false);

    expect(part('compare').hidden).toBe(true);
  });

  it('aim() eases the line to a point across the frame, and reaches both edges', () => {
    make();
    compare.set(true);
    advance(3000);

    compare.aim(0.8);
    expect(part('compare-line').style.left).toBe('50%');
    advance(3000);
    expect(part('compare-line').style.left).toBe('80%');
    compare.aim(3);
    advance(3000);
    expect(part('compare-line').style.left).toBe('100%');
    compare.aim(-1);
    advance(3000);

    expect(part('compare-line').style.left).toBe('0%');
  });

  it('centre() puts the line back in the middle', () => {
    make();
    compare.set(true);
    compare.aim(0.9);
    advance(3000);

    compare.centre();
    advance(3000);

    expect(part('compare-line').style.left).toBe('50%');
  });

  it('sits exactly on the crop frame and takes its round corners', () => {
    make();
    compare.paint({ ...VIEW, round: 1, spin: 90 });
    const box = part('compare');

    expect(box.style.width).toBe('400px');
    expect(box.style.height).toBe('300px');
    expect(box.style.transform).toBe(cssValue('transform', 'translate(100px, 50px) rotate(90deg)'));
    expect(box.style.getPropertyValue('--blok-radius-darkroom-frame')).toBe('50%');
  });

  it('draws the original under the same camera as the photo, moved into the frame', () => {
    make();
    const plane = part('compare-clip').firstElementChild as HTMLElement;

    expect(plane.style.transform).toBe(cssValue('transform', 'translate(-20px, -30px) scale(0.5)'));
    expect(plane.style.width).toBe('800px');
    expect(plane.style.height).toBe('600px');
  });

  it('the original carries no look, and follows the photo\'s turn', () => {
    make();
    const img = part('compare-clip').querySelector('img');

    compare.turn('rotate(5deg) scale(1.2)');

    expect(img?.style.filter).toBe('');
    expect(img?.style.transform).toBe(cssValue('transform', 'rotate(5deg) scale(1.2)'));
    expect(img?.getAttribute('src')).toBe('x.png');
    expect(img?.alt).toBe('');
  });

  it('the grip rides the line at mid height', () => {
    make();
    compare.set(true);
    advance(3000);

    expect(part('compare-grip').style.transform).toBe(cssValue('transform', 'translate(300px, 200px)'));
  });

  it('labels the two sides, Original in the top left corner and Edited in the top right', () => {
    make();
    const tags = part('compare-tags');

    expect(Array.from(tags.children).map((t) => t.textContent)).toEqual(['Original', 'Edited']);
    expect(tags.children[0].getAttribute('data-side')).toBe('start');
    expect(tags.children[1].getAttribute('data-side')).toBe('end');
    expect(tags.style.width).toBe('400px');
    expect(tags.style.transform).toBe(cssValue('transform', 'translate(100px, 50px)'));
  });

  it('a label goes when the line leaves it no room, and comes back', () => {
    make();
    const [original, edited] = Array.from(part('compare-tags').children) as HTMLElement[];

    vi.spyOn(original, 'offsetWidth', 'get').mockReturnValue(70);
    vi.spyOn(edited, 'offsetWidth', 'get').mockReturnValue(60);
    compare.set(true);
    advance(3000);
    expect(original.hasAttribute('data-off')).toBe(false);
    expect(edited.hasAttribute('data-off')).toBe(false);

    // 400 wide: 0.2 leaves 80px on the left, under the 70 + 24 the label needs.
    compare.aim(0.2);
    advance(3000);
    expect(original.hasAttribute('data-off')).toBe(true);
    expect(edited.hasAttribute('data-off')).toBe(false);
    compare.aim(0.9);
    advance(3000);

    expect(original.hasAttribute('data-off')).toBe(false);
    expect(edited.hasAttribute('data-off')).toBe(true);
  });

  it('the grip is a slider a keyboard can move, five points a key', () => {
    make();
    compare.set(true);
    advance(3000);
    const grip = part('compare-grip');

    expect(grip.getAttribute('role')).toBe('slider');
    expect(grip.getAttribute('aria-label')).toBe('Compare with the original');
    expect(grip.getAttribute('aria-valuenow')).toBe('50');
    expect(grip.tabIndex).toBe(0);
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    advance(3000);

    expect(grip.getAttribute('aria-valuenow')).toBe('55');
  });

  it('hold() marks the grip as held, so it can swell', () => {
    make();

    compare.hold(true);
    expect(part('compare-grip').hasAttribute('data-held')).toBe(true);
    compare.hold(false);

    expect(part('compare-grip').hasAttribute('data-held')).toBe(false);
  });

  it('hide() clears the picture at once and turns it off', () => {
    make();
    compare.set(true);
    advance(3000);

    compare.hide();

    expect(compare.on).toBe(false);
    expect(part('compare').hidden).toBe(true);
  });
});
