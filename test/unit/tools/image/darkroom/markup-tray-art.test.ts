import { describe, expect, it } from 'vitest';
import {
  chiselRise,
  instrumentArt,
  sizeCellArt,
  stepTip,
  TIP_HALF_WIDTHS,
  tipGeometry,
} from '../../../../../src/tools/image/darkroom/markup-tray-art';
import type { SizeCellKind, TrayTool } from '../../../../../src/tools/image/darkroom/markup-tray-art';

const TOOLS: TrayTool[] = ['pen', 'highlighter', 'eraser'];
const SIZES = [0, 1, 2] as const;

const svg = (inner: string): SVGSVGElement => {
  const host = document.createElement('div');

  host.innerHTML = `<svg viewBox="0 0 40 96">${inner}</svg>`;
  const el = host.querySelector('svg');

  if (el === null) throw new Error('no svg');

  return el;
};

/** Every x a path names with an absolute M, L or H, which is all the straight-edged parts use. */
const xs = (d: string): number[] => {
  const out: number[] = [];

  for (const m of d.matchAll(/([MLH])\s*(-?[\d.]+)/g)) out.push(Number(m[2]));

  return out;
};

const halfWidth = (el: Element | null): number => {
  const all = xs(el?.getAttribute('d') ?? '');

  return (Math.max(...all) - Math.min(...all)) / 2;
};

describe('markup tray art', () => {
  describe('tip widths', () => {
    it.each(TOOLS)('%s gets wider from Thin to Thick', (tool) => {
      const [thin, medium, thick] = TIP_HALF_WIDTHS[tool];

      expect(thin).toBeLessThan(medium);
      expect(medium).toBeLessThan(thick);
    });
  });

  describe('a tool is a holder with an insert', () => {
    it.each(TOOLS.flatMap((tool) => SIZES.map((size) => ({ tool, size }))))('$tool at size $size: the holder is wider than what it holds', ({ tool, size }) => {
      // The defect this pins: a thick highlighter felt wider than its neck, an eraser head wider than its band.
      const g = tipGeometry(tool, TIP_HALF_WIDTHS[tool][size]);

      expect(g.mouth).toBeGreaterThan(g.insert);
    });

    it.each(SIZES)('draws the highlighter neck wider than its felt at size %i', (size) => {
      const art = svg(instrumentArt('highlighter', TIP_HALF_WIDTHS.highlighter[size]));
      const felt = halfWidth(art.querySelector('[data-part="insert"]'));
      const neck = halfWidth(art.querySelector('[data-part="holder"]'));

      expect(neck).toBeGreaterThan(felt);
    });

    it.each(SIZES)('draws the eraser sleeve wider than its rubber at size %i', (size) => {
      const art = svg(instrumentArt('eraser', TIP_HALF_WIDTHS.eraser[size]));
      const rubber = halfWidth(art.querySelector('[data-part="insert"]'));
      const sleeve = halfWidth(art.querySelector('[data-part="holder"]'));

      expect(sleeve).toBeGreaterThan(rubber);
    });

    it('cuts the highlighter chisel at one angle at every width', () => {
      const slopes = TIP_HALF_WIDTHS.highlighter.map((w) => chiselRise(w) / (2 * w));

      expect(new Set(slopes.map((s) => s.toFixed(6))).size).toBe(1);
    });

    it('gives the eraser a flat top, not a dome', () => {
      // A domed rubber on a white barrel read as a lipstick.
      const d = svg(instrumentArt('eraser', TIP_HALF_WIDTHS.eraser[1])).querySelector('[data-part="insert"]')?.getAttribute('d') ?? '';

      expect(d).toMatch(/H/);
      expect(d).not.toMatch(/a[\d.]+ [\d.]+ 0 0 1/);
    });

    it.each(['pen', 'highlighter'] as const)('paints the %s tip and its band in the tool ink', (tool) => {
      const art = svg(instrumentArt(tool, TIP_HALF_WIDTHS[tool][1]));

      expect(art.querySelectorAll('.blok-darkroom__markup-art-ink').length).toBe(2);
    });

    it('gives the eraser no ink', () => {
      expect(svg(instrumentArt('eraser', 9.5)).querySelector('.blok-darkroom__markup-art-ink')).toBeNull();
    });

    it('writes no colour into the drawing, so the stylesheet owns every one', () => {
      TOOLS.forEach((tool) => {
        const art = instrumentArt(tool, TIP_HALF_WIDTHS[tool][1]);

        expect(art).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
      });
    });
  });

  describe('stepTip', () => {
    const run = (from: number, to: number): number[] => {
      const seen: number[] = [];
      const state = { x: from, v: 0 };

      for (let i = 0; i < 240; i++) {
        Object.assign(state, stepTip(state.x, state.v, to, 1 / 60));
        seen.push(state.x);
      }

      return seen;
    };

    it('never goes past the new width on the way up', () => {
      // The user's words: "miss the target and then hop back to it".
      expect(Math.max(...run(1.6, 5.2))).toBeLessThanOrEqual(5.2);
    });

    it('never goes past the new width on the way down', () => {
      expect(Math.min(...run(5.2, 1.6))).toBeGreaterThanOrEqual(1.6);
    });

    it('arrives', () => {
      expect(run(1.6, 5.2).at(-1)).toBeCloseTo(5.2, 2);
    });

    it('stays stable on a long frame', () => {
      const state = { x: 1.6, v: 0 };

      for (let i = 0; i < 60; i++) Object.assign(state, stepTip(state.x, state.v, 5.2, 0.032));

      expect(state.x).toBeLessThanOrEqual(5.2);
      expect(state.x).toBeCloseTo(5.2, 1);
    });
  });

  describe('size cells', () => {
    const cell = (kind: SizeCellKind, i: 0 | 1 | 2, wipe?: number): SVGSVGElement => {
      const host = document.createElement('div');

      host.innerHTML = sizeCellArt(kind, i, wipe);
      const el = host.querySelector('svg');

      if (el === null) throw new Error('no cell');

      return el;
    };
    const widthOf = (el: Element | null): number => Number(el?.getAttribute('stroke-width'));

    it.each(['pen', 'highlighter', 'eraser', 'text'] as const)('%s cells are 36 by 28 drawings hidden from assistive tech', (kind) => {
      const el = cell(kind, 1);

      expect(el.getAttribute('viewBox')).toBe('0 0 36 28');
      expect(el.getAttribute('aria-hidden')).toBe('true');
    });

    it('draws the pen line thicker at each size, in the current colour', () => {
      const widths = SIZES.map((i) => widthOf(cell('pen', i).querySelector('[data-part="mark"]')));

      expect(widths[0]).toBeLessThan(widths[1]);
      expect(widths[1]).toBeLessThan(widths[2]);
      expect(cell('pen', 1).querySelector('[data-part="mark"]')?.getAttribute('stroke')).toBe('currentColor');
    });

    it('draws the highlighter as a wider, see-through band of the same line', () => {
      const pen = cell('pen', 1).querySelector('[data-part="mark"]');
      const band = cell('highlighter', 1).querySelector('[data-part="mark"]');

      expect(band?.getAttribute('d')).toBe(pen?.getAttribute('d'));
      expect(widthOf(band)).toBeGreaterThan(widthOf(pen));
      expect(Number(band?.getAttribute('stroke-opacity'))).toBeLessThan(1);
    });

    it('draws the text size as a letter that grows', () => {
      const sizes = SIZES.map((i) => Number(cell('text', i).querySelector('text')?.getAttribute('font-size')));

      expect(sizes[0]).toBeLessThan(sizes[1]);
      expect(sizes[1]).toBeLessThan(sizes[2]);
    });

    it('draws the eraser as three ruled lines with one band cleared across them', () => {
      const el = cell('eraser', 1);
      const lines = el.querySelector('[data-part="lines"]')?.getAttribute('d') ?? '';

      expect(lines.match(/M/g)?.length).toBe(3);
      expect(el.querySelector('mask [data-part="band"]')).not.toBeNull();
    });

    it('clears a wider band at each eraser size', () => {
      expect(SIZES.map((i) => widthOf(cell('eraser', i).querySelector('[data-part="band"]')))).toEqual([4, 6.8, 10.5]);
    });

    it('leaves a faint ghost of the erased ink behind', () => {
      const ghost = cell('eraser', 2).querySelector('[data-part="ghost"]');

      expect(Number(ghost?.getAttribute('opacity'))).toBeGreaterThan(0);
      expect(Number(ghost?.getAttribute('opacity'))).toBeLessThan(0.3);
    });

    it('gives each eraser cell its own mask, so one cell never clips another', () => {
      const ids = SIZES.map((i) => cell('eraser', i).querySelector('mask')?.id);

      expect(new Set(ids).size).toBe(3);
    });

    it('stands still unless asked to wipe', () => {
      expect(cell('eraser', 1).querySelector('.blok-darkroom__markup-wipe')).toBeNull();
    });

    it('wipes the band on after the given delay', () => {
      const band = cell('eraser', 1, 70).querySelector<SVGElement>('.blok-darkroom__markup-wipe');

      expect(band?.getAttribute('data-part')).toBe('band');
      expect(band?.getAttribute('pathLength')).toBe('1');
      expect(band?.style.getPropertyValue('--blok-markup-wipe-delay')).toBe('70ms');
    });

    it('writes no colour into a cell, so the stylesheet owns every one', () => {
      (['pen', 'highlighter', 'eraser', 'text'] as const).forEach((kind) => {
        // A mask is black and white by definition; those two are its alphabet, not colours.
        const art = sizeCellArt(kind, 1).replace(/<mask[\s\S]*?<\/mask>/g, '');

        expect(art).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
      });
    });
  });
});
