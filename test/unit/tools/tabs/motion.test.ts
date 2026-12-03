import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TABS_ATTR } from '../../../../src/tools/tabs/constants';
import { measurePill, moveIndicator } from '../../../../src/tools/tabs/motion';

interface Call {
  target: HTMLElement;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  animation: Animation;
}

let calls: Call[] = [];

const stubAnimate = (): void => {
  Object.assign(HTMLElement.prototype, {
    animate(this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions): Animation {
      const animation = { cancel: vi.fn(), finish: vi.fn(), onfinish: null, oncancel: null } as unknown as Animation;

      calls.push({ target: this, frames, options, animation });

      return animation;
    },
    getAnimations(this: HTMLElement): Animation[] {
      return calls.filter(call => call.target === this).map(call => call.animation);
    },
  });
};

describe('tabs switch motion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calls = [];
    stubAnimate();
  });

  afterEach(() => {
    delete (HTMLElement.prototype as Partial<{ animate: unknown }>).animate;
    delete (HTMLElement.prototype as Partial<{ getAnimations: unknown }>).getAnimations;
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('moveIndicator', () => {
    const strip = (): { scroller: HTMLElement; indicator: HTMLElement } => {
      const scroller = document.createElement('div');
      const indicator = document.createElement('div');

      indicator.setAttribute(TABS_ATTR.indicator, '');
      indicator.setAttribute('aria-hidden', 'true');
      scroller.append(indicator);
      document.body.append(scroller);

      return { scroller, indicator };
    };

    it('places the indicator under the open pill', () => {
      const { indicator } = strip();

      moveIndicator(indicator, { start: 0, width: 80 }, { start: 120, width: 60 });

      expect(indicator.style.insetInlineStart).toBe('120px');
      expect(indicator.style.width).toBe('60px');
    });

    // The slide is a CSS transition on the position: one sheet, never a copy.
    it('slides the one sheet to the new tab, without a second copy', () => {
      const { scroller, indicator } = strip();

      indicator.setAttribute('data-still', '');
      moveIndicator(indicator, { start: 0, width: 80 }, { start: 120, width: 60 });

      expect(indicator.hasAttribute('data-still')).toBe(false);
      expect(scroller.querySelectorAll(`[${TABS_ATTR.indicator}]`)).toHaveLength(1);
      expect(calls).toHaveLength(0);
    });

    it('puts the tab in place without motion the first time', () => {
      const { indicator } = strip();

      moveIndicator(indicator, null, { start: 120, width: 60 });

      expect(indicator.hasAttribute('data-still')).toBe(true);
      expect(indicator.style.insetInlineStart).toBe('120px');
    });

    it('stays still when the tab does not move', () => {
      const { indicator } = strip();

      moveIndicator(indicator, { start: 120, width: 60 }, { start: 120, width: 60 });

      expect(indicator.hasAttribute('data-still')).toBe(true);
    });

    it('tells the strip to re-measure its overflow', () => {
      const { indicator } = strip();
      const settled = vi.fn();

      moveIndicator(indicator, { start: 0, width: 80 }, { start: 120, width: 60 }, settled);

      expect(settled).toHaveBeenCalledTimes(1);
    });

    // On its side the sheet spans the column: only its top and height are written.
    it('places the indicator beside the open pill in a column', () => {
      const { indicator } = strip();

      moveIndicator(indicator, { start: 8, width: 32 }, { start: 42, width: 32 }, undefined, 'block');

      expect(indicator.style.insetBlockStart).toBe('42px');
      expect(indicator.style.height).toBe('32px');
      expect(indicator.style.insetInlineStart).toBe('');
      expect(indicator.style.width).toBe('');
    });

    // A position left over from the other view would pin the sheet in the wrong place.
    it('drops the other view\'s position when the strip turns', () => {
      const { indicator } = strip();

      moveIndicator(indicator, null, { start: 120, width: 60 });
      moveIndicator(indicator, null, { start: 42, width: 32 }, undefined, 'block');

      expect(indicator.style.insetInlineStart).toBe('');
      expect(indicator.style.width).toBe('');

      moveIndicator(indicator, null, { start: 120, width: 60 });

      expect(indicator.style.insetBlockStart).toBe('');
      expect(indicator.style.height).toBe('');
    });
  });

  describe('measurePill', () => {
    it('reads the pill box along the column when the strip is on its side', () => {
      const pill = document.createElement('button');

      Object.defineProperties(pill, {
        offsetTop: { value: 42 },
        offsetHeight: { value: 32 },
        offsetLeft: { value: 0 },
        offsetWidth: { value: 168 },
      });

      expect(measurePill(pill, 'block')).toEqual({ start: 42, width: 32 });
      expect(measurePill(pill)).toEqual({ start: 0, width: 168 });
    });
  });
});
