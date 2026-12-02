import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { paintFindHighlights, clearFindHighlights, sweepFindHighlights } from '../../../../../src/components/modules/find/find-highlight';

class FakeHighlight extends Set<Range> {
  public priority = 0;
  constructor(...ranges: Range[]) {
    super(ranges);
  }
}

const registry = new Map<string, FakeHighlight>();

const rangeOver = (text: string): Range => {
  const node = document.createTextNode(text);
  const range = document.createRange();

  document.body.appendChild(node);
  range.selectNodeContents(node);

  return range;
};

describe('find highlights', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registry.clear();
    vi.stubGlobal('Highlight', FakeHighlight);
    vi.stubGlobal('CSS', { highlights: registry });
  });

  afterEach(() => {
    clearFindHighlights('a');
    clearFindHighlights('b');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('paints the active match apart from the others, above them', () => {
    const [one, two] = [rangeOver('one'), rangeOver('two')];

    paintFindHighlights('a', [one, two], two);

    expect([...registry.get('blok-find-match') ?? []]).toEqual([one]);
    expect([...registry.get('blok-find-match-active') ?? []]).toEqual([two]);
    expect(registry.get('blok-find-match-active')?.priority).toBeGreaterThan(registry.get('blok-find-match')?.priority ?? 0);
  });

  it('keeps each editor\'s paint when another editor paints or clears', () => {
    const [one, two] = [rangeOver('one'), rangeOver('two')];

    paintFindHighlights('a', [one], null);
    paintFindHighlights('b', [two], null);

    expect(registry.get('blok-find-match')?.size).toBe(2);

    clearFindHighlights('b');

    expect([...registry.get('blok-find-match') ?? []]).toEqual([one]);
  });

  it('removes the registry entries once nobody paints', () => {
    paintFindHighlights('a', [rangeOver('one')], null);
    clearFindHighlights('a');

    expect(registry.has('blok-find-match')).toBe(false);
    expect(registry.has('blok-find-match-active')).toBe(false);
  });

  it('does nothing on an engine without the Highlight API', () => {
    vi.stubGlobal('CSS', {});

    expect(() => paintFindHighlights('a', [rangeOver('one')], null)).not.toThrow();
  });

  describe('a stroke on its way between two matches', () => {
    const soft = (): Range[] => [...registry.get('blok-find-match') ?? []];
    const solid = (): Range[] => [...registry.get('blok-find-match-active') ?? []];

    it('paints the swept parts solid and the rest soft, in place of the two whole matches', () => {
      const [other, from, to] = [rangeOver('other'), rangeOver('from'), rangeOver('to')];
      const [fromLeft, fromRest, toDone, toLeft] = [rangeOver('f'), rangeOver('rom'), rangeOver('t'), rangeOver('o')];

      paintFindHighlights('a', [other, from, to], to);
      sweepFindHighlights('a', { whole: [from, to], soft: [fromLeft, toLeft], solid: [fromRest, toDone] });

      expect(solid()).toEqual([fromRest, toDone]);
      expect(soft()).toEqual([other, fromLeft, toLeft]);
    });

    it('moves the stroke without rebuilding the highlights', () => {
      const [other, from, to] = [rangeOver('other'), rangeOver('from'), rangeOver('to')];
      const whole = [from, to];
      const [first, second] = [rangeOver('t'), rangeOver('to')];

      paintFindHighlights('a', [other, from, to], to);
      sweepFindHighlights('a', { whole, soft: [from], solid: [first] });
      const kept = registry.get('blok-find-match-active');

      sweepFindHighlights('a', { whole, soft: [], solid: [second] });

      expect(registry.get('blok-find-match-active')).toBe(kept);
      expect(solid()).toEqual([second]);
      expect(soft()).toEqual([other]);
    });

    it('goes back to the whole matches when the sweep ends', () => {
      const [from, to] = [rangeOver('from'), rangeOver('to')];

      paintFindHighlights('a', [from, to], to);
      sweepFindHighlights('a', { whole: [from, to], soft: [from], solid: [rangeOver('t')] });
      sweepFindHighlights('a', null);

      expect(solid()).toEqual([to]);
      expect(soft()).toEqual([from]);
    });

    it('a new paint ends the sweep', () => {
      const [from, to] = [rangeOver('from'), rangeOver('to')];

      paintFindHighlights('a', [from, to], to);
      sweepFindHighlights('a', { whole: [from, to], soft: [from], solid: [rangeOver('t')] });
      paintFindHighlights('a', [from, to], from);

      expect(solid()).toEqual([from]);
      expect(soft()).toEqual([to]);
    });

    it('keeps another editor\'s sweep when this one repaints', () => {
      const [from, to, mine] = [rangeOver('from'), rangeOver('to'), rangeOver('mine')];
      const part = rangeOver('t');

      paintFindHighlights('a', [from, to], to);
      sweepFindHighlights('a', { whole: [from, to], soft: [from], solid: [part] });
      paintFindHighlights('b', [mine], null);

      expect(solid()).toEqual([part]);
      expect(soft()).toEqual([from, mine]);
    });

    it('ignores a sweep for an editor that paints nothing', () => {
      sweepFindHighlights('a', { whole: [], soft: [rangeOver('x')], solid: [] });

      expect(registry.has('blok-find-match')).toBe(false);
    });
  });
});
