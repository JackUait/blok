import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalizeSegments } from '../../../../src/shared/rich-text/html-to-segments';
import { segmentsToHtml } from '../../../../src/shared/rich-text/segments-to-html';

// JSON.stringify compares marks; the servers' engines pay for each call.
describe('runs without marks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('are written without comparing marks', () => {
    const stringify = vi.spyOn(JSON, 'stringify');

    expect(segmentsToHtml([{ text: 'plain' }, { embed: { html: '<wbr>' } }, { text: 'text' }])).toBe('plain<wbr>text');
    expect(stringify).not.toHaveBeenCalled();
  });

  it('next to a marked run are told apart without comparing marks', () => {
    const stringify = vi.spyOn(JSON, 'stringify');
    const rich = [{ text: 'a' }, { text: 'b', marks: { bold: true as const } }, { text: 'c' }];

    expect(canonicalizeSegments(rich)).toEqual(rich);
    expect(segmentsToHtml(rich)).toBe('a<strong>b</strong>c');
    expect(stringify).not.toHaveBeenCalled();
  });
});
