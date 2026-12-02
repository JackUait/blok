// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { htmlToBlocks, htmlToBlocksWithReport } from '../../../src/view/html-to-blocks';
import { htmlToSegmentsNode } from '../../../src/view/rich-text-node';
import { sanitizeHtmlFragment } from '../../../src/view/sanitize';
import { INLINE_TEXT_SANITIZE } from '../../../src/shared/inline-text-sanitize';

/*
 * The servers run these on stored documents. Each case is a shape that once
 * cost the square of its size while the output stayed linear.
 */
const SLOW = { timeout: 300_000 };

const IMG = '<img src="https://example.com/a.png">';

interface Case {
  name: string;
  build: (n: number) => string;
  run: (html: string) => unknown;
  /** Where calibration starts: a few quadratic paths only show past a few thousand levels. */
  from?: number;
}

const toBlocks = (html: string): unknown => htmlToBlocksWithReport(html);

const CASES: Case[] = [
  { name: 'images between nested bold wrappers', build: (n) => `<p>${`<b>x${IMG}`.repeat(n)}`, run: toBlocks },
  { name: 'images between nested links', build: (n) => `<p>${`<a href="https://example.com/">x${IMG}`.repeat(n)}`, run: toBlocks },
  { name: 'an image under a deep bold chain', build: (n) => `<p>${'<b>'.repeat(n)}x${IMG}y`, run: toBlocks, from: 2000 },
  { name: 'nested details', build: (n) => `${'<details><summary>t</summary>'.repeat(n)}x`, run: toBlocks, from: 4000 },
  {
    name: 'distinct unknown tags around text',
    build: (n) => `${Array.from({ length: n }, (_, i) => `<x-t${i}>`).join('')}x`,
    run: (html) => htmlToSegmentsNode(html),
  },
  {
    name: 'nested equation spans',
    build: (n) => `${'<span data-latex="x">'.repeat(n)}x`,
    run: (html) => sanitizeHtmlFragment(html, INLINE_TEXT_SANITIZE),
    from: 2000,
  },
];

/** Best of five: the time of `times` runs over `html`. */
const best = (testCase: Case, html: string, times: number): number =>
  Math.min(
    ...Array.from({ length: 5 }, () => {
      const begin = performance.now();

      Array.from({ length: times }).forEach(() => testCase.run(html));

      return performance.now() - begin;
    })
  );

/** The smallest n (from 125 or the case's own start, doubling) whose input takes at least 0.5 ms, so timer noise stays small next to it. */
const calibrate = (testCase: Case): number => {
  const from = testCase.from ?? 125;

  return [from, 2 * from, 4 * from, 8 * from].find((n) => best(testCase, testCase.build(n), 1) >= 0.5) ?? 16 * from;
};

describe('view converters on adversarial input', SLOW, () => {
  // One run over 8n must cost about eight runs over n; a quadratic path costs
  // 8x more. Eight small runs against one large keeps the work, and the GC, alike.
  it.each(CASES)('stays linear on $name', (testCase) => {
    const n = calibrate(testCase);
    const small = testCase.build(n);
    const large = testCase.build(8 * n);
    const ratios = Array.from({ length: 3 }).reduce<number[]>((seen) => {
      if (seen.length > 0 && seen[seen.length - 1] < 24) {
        return seen;
      }

      return [...seen, (8 * best(testCase, large, 1)) / best(testCase, small, 8)];
    }, []);

    expect(ratios[ratios.length - 1], `n ${n}, ratios ${ratios.map((r) => r.toFixed(1)).join(', ')}`).toBeLessThan(24);
  });
});

// A wrapper split around an image is cloned around each text part; a repeated
// clone is left out only where the sanitizer would merge it away.
describe('htmlToBlocks around images in repeated wrappers', () => {
  const read = (html: string): unknown => htmlToBlocks(html).map((block) => ({ type: block.type, data: block.data }));

  it('keeps each part bold between images in nested bold', () => {
    expect(read(`<p><b>x${IMG}<b>y${IMG}<b>z`)).toEqual([
      { type: 'paragraph', data: { text: [ { text: 'x', marks: { bold: true } } ] } },
      { type: 'image', data: { url: 'https://example.com/a.png' } },
      { type: 'paragraph', data: { text: [ { text: 'y', marks: { bold: true } } ] } },
      { type: 'image', data: { url: 'https://example.com/a.png' } },
      { type: 'paragraph', data: { text: [ { text: 'z', marks: { bold: true } } ] } },
    ]);
  });

  // The sanitizer unwraps an inline element that holds a block, so a repeated
  // wrapper around one keeps the mark where a single wrapper loses it.
  it('keeps the mark of a repeated wrapper around a block', () => {
    expect(read(`<em><i><em>${IMG}<p></i>x`)).toEqual([
      { type: 'image', data: { url: 'https://example.com/a.png' } },
      { type: 'paragraph', data: { text: [ { text: 'x', marks: { italic: true } } ] } },
    ]);
    expect(read('<sup><img src="https://example.com/a.png" alt="a"><sup><h2><span data-latex="x^2">')).toEqual([
      { type: 'image', data: { url: 'https://example.com/a.png', caption: 'a', alt: 'a' } },
      { type: 'paragraph', data: { text: [ { embed: { equation: { expression: 'x^2' } }, marks: { sup: true } } ] } },
    ]);
  });
});
