import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  IconText20, IconH120, IconH220, IconH320, IconH420, IconH520, IconH620,
  IconToggleH120, IconToggleH220, IconToggleH320, IconToggleH420, IconToggleH520, IconToggleH620,
  IconListBulleted20, IconListNumbered20, IconListChecklist20, IconToggleList20,
  IconCallout20, IconQuote20, IconCode20,
} from '../../../../src/components/icons';

const menuIcons = {
  IconText20, IconH120, IconH220, IconH320, IconH420, IconH520, IconH620,
  IconToggleH120, IconToggleH220, IconToggleH320, IconToggleH420, IconToggleH520, IconToggleH620,
  IconListBulleted20, IconListNumbered20, IconListChecklist20, IconToggleList20,
  IconCallout20, IconQuote20, IconCode20,
};

const svgOf = (icon: string): Document => new DOMParser().parseFromString(icon, 'image/svg+xml');

describe('convert-menu icon weight', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // IconQuote20 is solid punctuation with no stroke at all.
  const strokedMenuIcons = Object.entries(menuIcons).filter(([name]) => name !== 'IconQuote20');

  it.each(strokedMenuIcons)('%s draws strokes at or below the house hairline', (_name, icon) => {
    const stroked = Array.from(svgOf(icon).querySelectorAll('[stroke="currentColor"]'));

    expect(stroked.length).toBeGreaterThan(0);

    for (const element of stroked) {
      const width = Number(element.getAttribute('stroke-width'));

      expect(width).toBeGreaterThan(0);
      expect(width).toBeLessThanOrEqual(1.25);
    }
  });

  it.each(Object.entries(menuIcons))('%s has no solid structural bars', (_name, icon) => {
    const filledRects = Array.from(svgOf(icon).querySelectorAll('rect')).filter(
      (rect) => rect.getAttribute('fill') === 'currentColor',
    );

    expect(filledRects).toHaveLength(0);
  });

  it('numbered-list markers match their text lines and are never filled', () => {
    const paths = Array.from(svgOf(IconListNumbered20).querySelectorAll('path'));

    expect(paths).toHaveLength(2);
    expect(paths[0]?.getAttribute('stroke-width')).toBe('1.25');
    expect(paths[1]?.getAttribute('stroke-width')).toBe('1.25');

    for (const path of paths) {
      expect(path.getAttribute('fill')).not.toBe('currentColor');
      expect(path.getAttribute('stroke')).toBe('currentColor');
    }
  });
});
