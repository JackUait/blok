/**
 * Tests for ColumnDropAnimation — Notion's motion when a drag adds a column:
 * the new column is in place at once, only the old columns shrink.
 */

import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import {
  COLUMN_DROP_ANIMATION_MS,
  COLUMN_DROP_ANIMATING_ATTR,
  animateColumnWidths,
  finishColumnDropAnimations,
} from '../../../../../../src/components/modules/drag/utils/ColumnDropAnimation';

/** matchMedia stub: both guard queries (reduced motion, stacked layout) say no. */
const stubMatchMedia = (matchesByQuery: Record<string, boolean> = {}): void => {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: matchesByQuery[query] ?? false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
};

const makeHolder = (finalWidth: number, flexGrow = '1'): HTMLElement => {
  const holder = document.createElement('div');

  holder.setAttribute('data-blok-element', '');
  holder.style.flexGrow = flexGrow;
  vi.spyOn(holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, finalWidth, 40));

  return holder;
};

const makeRow = (holders: HTMLElement[]): HTMLElement => {
  const container = document.createElement('div');

  container.setAttribute('data-blok-columns', '');
  holders.forEach(holder => container.appendChild(holder));
  document.body.appendChild(container);

  return container;
};

/** Two old columns (337 → 209) and a new third one at 209. */
const threeColumns = (): { a: HTMLElement; b: HTMLElement; added: HTMLElement; row: HTMLElement } => {
  const a = makeHolder(209);
  const b = makeHolder(209);
  const added = makeHolder(209);
  const row = makeRow([a, b, added]);

  return { a, b, added, row };
};

const run = (a: HTMLElement, b: HTMLElement, added: HTMLElement): void => {
  animateColumnWidths({ holders: [a, b, added], startWidths: [337, 337, 0], newColumnHolder: added });
};

describe('ColumnDropAnimation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    stubMatchMedia();
  });

  afterEach(() => {
    finishColumnDropAnimations();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  describe('animateColumnWidths', () => {
    it('puts the new column at its final width at once, with no fade and no motion', () => {
      const { a, b, added } = threeColumns();

      run(a, b, added);

      expect(added.style.transition).toBe('');
      expect(added.style.opacity).toBe('');
      expect(added.style.minWidth).toBe('209px');
      expect(added.style.maxWidth).toBe('209px');
    });

    it('shrinks the old columns from their pre-drop widths to the new split', () => {
      const { a, b, added } = threeColumns();
      const widths: string[] = [];
      const offsetWidth = vi.spyOn(a, 'offsetWidth', 'get').mockImplementation(() => {
        widths.push(a.style.maxWidth);

        return 0;
      });

      run(a, b, added);

      expect(offsetWidth).toHaveBeenCalled();
      expect(widths).toEqual(['337px']);
      expect(a.style.maxWidth).toBe('209px');
      expect(b.style.minWidth).toBe('209px');
      expect(a.style.transition).toContain('max-width');
      expect(a.style.transition).toContain(`${COLUMN_DROP_ANIMATION_MS}ms`);
    });

    it('never touches the persisted flex-grow', () => {
      const a = makeHolder(209, '2');
      const b = makeHolder(209, '1');
      const added = makeHolder(209, '1');

      makeRow([a, b, added]);
      run(a, b, added);

      expect(a.style.flexGrow).toBe('2');
      expect(b.style.flexGrow).toBe('1');
    });

    it('marks the row while it runs and cleans up on the moving column transitionend', () => {
      const { a, b, added, row } = threeColumns();

      run(a, b, added);

      expect(row.hasAttribute(COLUMN_DROP_ANIMATING_ATTR)).toBe(true);

      a.dispatchEvent(new Event('transitionend'));

      for (const holder of [a, b, added]) {
        expect(holder.style.transition).toBe('');
        expect(holder.style.minWidth).toBe('');
        expect(holder.style.maxWidth).toBe('');
      }
      expect(row.hasAttribute(COLUMN_DROP_ANIMATING_ATTR)).toBe(false);
    });

    it('keeps the overflowing row on one line only while it runs', () => {
      const { a, b, added, row } = threeColumns();

      run(a, b, added);
      expect(row.style.flexWrap).toBe('nowrap');

      a.dispatchEvent(new Event('transitionend'));
      expect(row.style.flexWrap).toBe('');
    });

    it('ignores transitionend bubbling from a holder child', () => {
      const { a, b, added } = threeColumns();
      const child = document.createElement('div');

      a.appendChild(child);
      run(a, b, added);
      child.dispatchEvent(new Event('transitionend', { bubbles: true }));

      expect(a.style.transition).not.toBe('');
    });

    it('cleans up via the fallback timer when transitionend never fires', () => {
      const { a, b, added, row } = threeColumns();

      run(a, b, added);
      vi.advanceTimersByTime(COLUMN_DROP_ANIMATION_MS + 200);

      expect(a.style.maxWidth).toBe('');
      expect(row.hasAttribute(COLUMN_DROP_ANIMATING_ATTR)).toBe(false);
    });

    it.each([
      ['prefers-reduced-motion is set', { '(prefers-reduced-motion: reduce)': true }],
      ['the layout is stacked (mobile)', { '(max-width: 650px)': true }],
    ])('does nothing when %s', (_label, queries) => {
      stubMatchMedia(queries);
      const { a, b, added } = threeColumns();

      run(a, b, added);

      expect(a.style.maxWidth).toBe('');
      expect(added.style.maxWidth).toBe('');
    });

    it('does nothing when start widths are all zero (no layout)', () => {
      const { a, b, added } = threeColumns();

      animateColumnWidths({ holders: [a, b, added], startWidths: [0, 0, 0], newColumnHolder: added });

      expect(a.style.maxWidth).toBe('');
    });

    it('does nothing when holders and startWidths lengths mismatch', () => {
      const { a } = threeColumns();

      animateColumnWidths({ holders: [a], startWidths: [600, 0], newColumnHolder: null });

      expect(a.style.maxWidth).toBe('');
    });
  });

  describe('finishColumnDropAnimations', () => {
    it('instantly completes every in-flight animation', () => {
      const { a, b, added, row } = threeColumns();

      run(a, b, added);
      finishColumnDropAnimations();

      expect(a.style.transition).toBe('');
      expect(row.hasAttribute(COLUMN_DROP_ANIMATING_ATTR)).toBe(false);
    });

    it('is safe to call with nothing in flight', () => {
      expect(() => finishColumnDropAnimations()).not.toThrow();
    });
  });
});
