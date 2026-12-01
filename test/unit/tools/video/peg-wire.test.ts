import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createPegWire } from '../../../../src/tools/video/peg-wire';
import type { PegWire } from '../../../../src/tools/video/peg-wire';

const LEFT = 100;
const WIDTH = 228;
// The end pegs sit a bead's half-width in, so the bead never leaves the wire's box.
const EDGE = 7;
const SPAN = WIDTH - 2 * EDGE;

interface Harness {
  wire: PegWire;
  rates: number[];
}

const mount = (): Harness => {
  const rates: number[] = [];
  // The wire reports a rate and the player echoes it back, as controls.ts does.
  const wire: PegWire = createPegWire({
    label: 'Playback speed',
    onRate: (rate) => { rates.push(rate); wire.sync(rate); },
  });

  document.body.appendChild(wire.element);
  vi.spyOn(wire.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(LEFT, 50, WIDTH, 28));

  return { wire, rates };
};

/** A pointer event at a share of the way from the first peg to the last. */
const at = (type: string, fraction: number): MouseEvent =>
  new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: LEFT + EDGE + fraction * SPAN, clientY: 64 });
const where = (h: Harness): string => h.wire.element.style.getPropertyValue('--blok-speed-at');
const passed = (h: Harness): string[] =>
  [...h.wire.element.querySelectorAll('[data-role="peg"][data-passed]')].map((peg) => peg.getAttribute('data-rate') ?? '');

describe('peg wire', () => {
  let h: Harness;

  beforeEach(() => {
    vi.clearAllMocks();
    h = mount();
    h.wire.sync(1);
  });
  afterEach(() => {
    h.wire.destroy();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('draws one peg per preset, evenly spaced', () => {
    const pegs = [...h.wire.element.querySelectorAll<HTMLElement>('[data-role="peg"]')];

    expect(pegs.map((peg) => peg.getAttribute('data-rate'))).toEqual(['0.25', '0.5', '1', '1.5', '2']);
    expect(pegs.map((peg) => peg.style.getPropertyValue('--blok-speed-at'))).toEqual(['0', '0.25', '0.5', '0.75', '1']);
  });

  it('ends at its first and last pegs: nothing fades out past them', () => {
    expect(h.wire.element.querySelector('[data-end]')).toBeNull();
    expect([...h.wire.element.children].map((part) => part.className).filter((name) => name.includes('tail'))).toEqual([]);
  });

  it('rests the bead on the peg of the current speed and lights the pegs up to it', () => {
    expect(where(h)).toBe('0.5');
    expect(passed(h)).toEqual(['0.25', '0.5', '1']);
  });

  it('jumps to the nearest peg on a press, never in between', () => {
    h.wire.element.dispatchEvent(at('pointerdown', 0.6));

    expect(h.rates).toEqual([]);
    expect(where(h)).toBe('0.5');

    h.wire.element.dispatchEvent(at('pointerdown', 0.7));

    expect(h.rates).toEqual([1.5]);
    expect(where(h)).toBe('0.75');
  });

  it('changes the speed during a drag, peg by peg, without waiting for the release', () => {
    h.wire.element.dispatchEvent(at('pointerdown', 0.5));
    h.wire.element.dispatchEvent(at('pointermove', 0.8));
    h.wire.element.dispatchEvent(at('pointermove', 0.84));
    h.wire.element.dispatchEvent(at('pointermove', 1));

    expect(h.rates).toEqual([1.5, 2]);
    expect(where(h)).toBe('1');
  });

  it('ignores pointer moves when nothing is held', () => {
    h.wire.element.dispatchEvent(at('pointermove', 0));

    expect(h.rates).toEqual([]);
  });

  it('stops following once the pointer is released', () => {
    h.wire.element.dispatchEvent(at('pointerdown', 0.5));
    h.wire.element.dispatchEvent(at('pointerup', 0.5));
    h.wire.element.dispatchEvent(at('pointermove', 0));

    expect(h.rates).toEqual([]);
  });

  it('clamps a press past either end to the end peg', () => {
    h.wire.element.dispatchEvent(at('pointerdown', -0.4));
    h.wire.element.dispatchEvent(at('pointerup', -0.4));
    h.wire.element.dispatchEvent(at('pointerdown', 1.6));

    expect(h.rates).toEqual([0.25, 2]);
  });

  it('ignores a press with a secondary button', () => {
    h.wire.element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2, clientX: LEFT + EDGE }));

    expect(h.rates).toEqual([]);
  });

  it('steps one peg per arrow key through a real range input', () => {
    const slider = h.wire.slider;

    expect(slider.type).toBe('range');
    expect([slider.min, slider.max, slider.step]).toEqual(['0', '4', '1']);
    expect(slider.getAttribute('aria-label')).toBe('Playback speed');
    expect(slider.getAttribute('aria-valuetext')).toBe('1×');

    slider.value = '3';
    slider.dispatchEvent(new Event('input', { bubbles: true }));

    expect(h.rates).toEqual([1.5]);
    expect(slider.getAttribute('aria-valuetext')).toBe('1.5×');
  });

  it('rests a speed that is not a preset on the nearest peg', () => {
    h.wire.sync(1.3);

    expect(where(h)).toBe('0.75');
    expect(h.wire.slider.value).toBe('3');
  });

  it('reads left to right in a right-to-left page', () => {
    expect(h.wire.element.dir).toBe('ltr');
  });
});
