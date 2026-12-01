import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { IconListNumbered20 } from '../../../../src/components/icons';

describe('IconListNumbered20', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should be a valid SVG string with 20x20 viewBox', () => {
    expect(IconListNumbered20).toContain('viewBox="0 0 20 20"');
    expect(IconListNumbered20).toContain('<svg');
    expect(IconListNumbered20).toContain('</svg>');
  });

  it('should draw the list rules on the two numbered-list rows', () => {
    expect(IconListNumbered20).toContain('M10 5.75h6.5M10 14.25h6.5');
  });

  it('should render digit glyphs as stroked paths, never as text', () => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(IconListNumbered20, 'image/svg+xml');
    const svg = doc.querySelector('svg');

    expect(svg).not.toBeNull();
    expect(svg?.querySelectorAll('text').length).toBe(0);

    // Digits are stroked hairlines (not solid glyphs) so they match the rule weight.
    const digitPaths = Array.from(svg?.querySelectorAll('path') ?? []).filter(
      (p) => p.getAttribute('stroke') === 'currentColor' && !(p.getAttribute('d') ?? '').startsWith('M10 5.75')
    );

    expect(digitPaths).toHaveLength(1);
    expect(digitPaths[0]?.getAttribute('fill')).toBeNull();
  });
});
