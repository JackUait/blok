import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  IconListBulleted20,
  IconUnderline20,
  IconUploadFailed20,
  IconText20,
  IconBold20,
  IconPaintRoller20,
} from '../../../../src/components/icons';

const parseSvg = (icon: string): SVGSVGElement => {
  const doc = new DOMParser().parseFromString(icon, 'image/svg+xml');
  const svg = doc.querySelector('svg');

  if (svg === null) {
    throw new Error('invalid svg');
  }

  return svg;
};

describe('icon house-spec fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('IconListBulleted20', () => {
    it('should draw two dots, like its 16, and no row rects', () => {
      expect(parseSvg(IconListBulleted20).querySelectorAll('circle')).toHaveLength(2);
      expect(parseSvg(IconListBulleted20).querySelectorAll('rect')).toHaveLength(0);
    });
  });

  describe('IconUnderline20', () => {
    it('should keep the bottom rule centred inside the 3-17 content inset, on the type baseline', () => {
      const rule = parseSvg(IconUnderline20).querySelectorAll('path')[1];
      const line = rule?.getAttribute('d')?.match(/^M([\d.]+) ([\d.]+)h([\d.]+)$/);

      expect(line).toBeTruthy();

      const [left, baseline, width] = line?.slice(1).map(Number) ?? [];
      const halfStroke = Number(rule?.getAttribute('stroke-width')) / 2;

      expect(baseline).toBe(16.5);
      expect(left - halfStroke).toBeGreaterThanOrEqual(3);
      expect(left + width + halfStroke).toBeLessThanOrEqual(17);
      expect(left + width / 2).toBe(10);
    });
  });

  describe('IconUploadFailed20', () => {
    it('should use a single stroke width for body and failure mark', () => {
      const svg = parseSvg(IconUploadFailed20);
      const paths = Array.from(svg.querySelectorAll('path'));

      expect(paths.length).toBeGreaterThanOrEqual(2);

      for (const path of paths) {
        expect(path.getAttribute('stroke')).toBe('currentColor');
        expect(path.getAttribute('stroke-width')).toBe('1.25');
      }
    });
  });

  describe('IconText20', () => {
    it('should center the T stem on its cap and keep the heading height (3.5-16.5)', () => {
      const path = parseSvg(IconText20).querySelector('path');
      const geometry = path?.getAttribute('d')?.match(/^M([\d.]+) ([\d.]+)V([\d.]+)h([\d.]+)V([\d.]+)M([\d.]+) ([\d.]+)v([\d.]+)$/);

      expect(geometry).toBeTruthy();

      const [left, terminalY, capY, width, otherTerminalY, stemX, stemY, stemHeight] = geometry?.slice(1).map(Number) ?? [];

      expect(capY).toBe(3.5);
      expect(stemY).toBe(capY);
      expect(stemY + stemHeight).toBe(16.5);
      expect(stemX).toBe(left + width / 2);
      expect(otherTerminalY).toBe(terminalY);
      expect(terminalY).toBeGreaterThan(capY);
      expect(terminalY).toBeLessThan(stemY + stemHeight / 2);
    });
  });

  describe('IconBold20', () => {
    it('should bake coordinates into the path instead of a transform', () => {
      expect(IconBold20).not.toContain('transform');
    });
  });

  describe('IconPaintRoller20', () => {
    it('should start at the 3-unit left inset', () => {
      expect(IconPaintRoller20).not.toContain('x="2.5"');
      expect(IconPaintRoller20).toContain('x="3"');
    });
  });
});
