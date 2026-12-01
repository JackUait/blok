import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  IconH120, IconH220, IconH320, IconH420, IconH520, IconH620,
  IconToggleH120, IconToggleH220, IconToggleH320, IconToggleH420, IconToggleH520, IconToggleH620,
  IconText20,
} from '../../../../src/components/icons';

const parse = (icon: string): SVGPathElement[] =>
  Array.from(new DOMParser().parseFromString(icon, 'image/svg+xml').querySelectorAll('path'));

// Toggle headings lead with a solid disclosure triangle; the H and digit follow it.
const letterformsOf = (name: string, icon: string): SVGPathElement[] =>
  name.startsWith('IconToggle') ? parse(icon).slice(1) : parse(icon);

describe('heading icon weight', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const family = {
    IconH120, IconH220, IconH320, IconH420, IconH520, IconH620,
    IconToggleH120, IconToggleH220, IconToggleH320, IconToggleH420, IconToggleH520, IconToggleH620,
  };

  it('IconText20 is the 1.25 hairline reference', () => {
    expect(parse(IconText20)[0]?.getAttribute('stroke-width')).toBe('1.25');
  });

  it.each(Object.entries(family))('%s has only stroked letterforms', (name, icon) => {
    const paths = letterformsOf(name, icon);

    expect(paths.length).toBeGreaterThanOrEqual(1);

    for (const path of paths) {
      expect(path.getAttribute('fill')).not.toBe('currentColor');
      expect(path.getAttribute('stroke')).toBe('currentColor');
      expect(path.getAttribute('stroke-linecap')).toBe('round');
      expect(path.getAttribute('stroke-linejoin')).toBe('round');
    }
  });

  it.each(Object.entries(family))('%s draws the H and its digit at the 1.25 house stroke', (name, icon) => {
    const shapes = Array.from(new DOMParser().parseFromString(icon, 'image/svg+xml').querySelectorAll('path, circle'))
      .slice(name.startsWith('IconToggle') ? 1 : 0);

    expect(shapes.length).toBeGreaterThanOrEqual(1);

    for (const shape of shapes) {
      expect(shape.getAttribute('stroke-width')).toBe('1.25');
    }
  });
});
