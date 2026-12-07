import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { moveCellContent } from '../../../../src/tools/table/table-cell-placement-motion';

interface Flight {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  cancel: ReturnType<typeof vi.fn>;
}

describe('moveCellContent', () => {
  let container: HTMLElement;
  let lines: HTMLElement[];
  let flights: Map<HTMLElement, Flight[]>;
  /** Where each line sits; the change under test rewrites it. */
  let boxes: DOMRect[];

  const setReducedMotion = (reduced: boolean): void => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduce') }));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    setReducedMotion(false);
    container = document.createElement('div');
    flights = new Map();
    boxes = [new DOMRect(10, 10, 80, 20), new DOMRect(10, 30, 60, 20)];
    lines = boxes.map((_, index) => {
      const line = document.createElement('div');

      vi.spyOn(line, 'getBoundingClientRect').mockImplementation(() => boxes[index]);
      line.animate = ((keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
        const flight = { keyframes, options, cancel: vi.fn() };

        flights.set(line, [...(flights.get(line) ?? []), flight]);

        return flight as unknown as Animation;
      });
      container.appendChild(line);

      return line;
    });
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('glides every line from where it was to where the change put it', () => {
    moveCellContent([container], () => {
      boxes = [new DOMRect(110, 50, 80, 20), new DOMRect(130, 70, 60, 20)];
    });

    expect(flights.get(lines[0])?.[0].keyframes).toEqual([{ transform: 'translate(-100px, -40px)' }, { transform: 'none' }]);
    expect(flights.get(lines[1])?.[0].keyframes).toEqual([{ transform: 'translate(-120px, -40px)' }, { transform: 'none' }]);
  });

  it('moves all lines as one: same start, same length, no line waits for another', () => {
    moveCellContent([container], () => {
      boxes = [new DOMRect(110, 50, 80, 20), new DOMRect(130, 70, 60, 20)];
    });

    const options = lines.map(line => flights.get(line)?.[0].options);

    expect(options[0]).toEqual({ duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    expect(options[1]).toEqual(options[0]);
  });

  it('applies the change even when nothing moves, and starts no motion for it', () => {
    const change = vi.fn();

    moveCellContent([container], change);

    expect(change).toHaveBeenCalledTimes(1);
    expect(flights.size).toBe(0);
  });

  it('drops a move still in flight before starting the next', () => {
    moveCellContent([container], () => {
      boxes = [new DOMRect(110, 10, 80, 20), new DOMRect(130, 30, 60, 20)];
    });
    moveCellContent([container], () => {
      boxes = [new DOMRect(10, 10, 80, 20), new DOMRect(10, 30, 60, 20)];
    });

    expect(flights.get(lines[0])?.[0].cancel).toHaveBeenCalledTimes(1);
    expect(flights.get(lines[0])).toHaveLength(2);
  });

  it('jumps without motion when the user asks for reduced motion', () => {
    const change = vi.fn(() => {
      boxes = [new DOMRect(110, 50, 80, 20), new DOMRect(130, 70, 60, 20)];
    });

    setReducedMotion(true);
    moveCellContent([container], change);

    expect(change).toHaveBeenCalledTimes(1);
    expect(flights.size).toBe(0);
  });
});
