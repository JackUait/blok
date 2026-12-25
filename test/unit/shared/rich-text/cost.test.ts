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

describe('a single run', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is written without comparing its marks to another', () => {
    const stringify = vi.spyOn(JSON, 'stringify');

    expect(segmentsToHtml([{ text: 'a', marks: { link: { href: 'https://b.c' }, bold: true } }])).toBe('<a href="https://b.c"><strong>a</strong></a>');
    expect(stringify).not.toHaveBeenCalled();
  });

  it('without marks skips the search for them', () => {
    const search = vi.spyOn(Array.prototype, 'flatMap');

    expect(segmentsToHtml([{ text: 'a < b\nc' }])).toBe('a &lt; b<br>c');
    expect(search).not.toHaveBeenCalled();
  });

  it('keeps the rules of a list of runs', () => {
    expect(segmentsToHtml([{ text: 'a\n' }])).toBe('a<br><br>');
    expect(segmentsToHtml([null] as never)).toBe('');
    expect(segmentsToHtml([{ text: 'a', marks: null }] as never)).toBe('a');
  });
});

describe('a run with one mark', () => {
  it('is not looked up under every mark there is', () => {
    const read: string[] = [];
    const marks = new Proxy({ bold: true as const }, {
      get: (target, key) => {
        read.push(String(key));

        return Reflect.get(target, key) as unknown;
      },
    });

    expect(canonicalizeSegments([{ text: 'a', marks }])).toEqual([{ text: 'a', marks: { bold: true } }]);
    expect(new Set(read)).toEqual(new Set(['bold']));
  });

  it('still drops a mark that is off or malformed', () => {
    const marks = [{ bold: false }, { link: { target: 'x' } }, { color: 5 }, { bold: null }, { other: null }];

    expect(marks.map((one) => canonicalizeSegments([{ text: 'a', marks: one } as never]))).toEqual(marks.map(() => [{ text: 'a' }]));
    expect(canonicalizeSegments([{ text: 'a', marks: { other: { b: 1 } } } as never])).toEqual([{ text: 'a', marks: { other: { b: 1 } } }]);
  });
});
