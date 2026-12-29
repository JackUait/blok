import { afterEach, describe, expect, it, vi } from 'vitest';
import * as tree from '../../../src/html/tree';
import { htmlToSegmentsNode, parseInlineHtmlNode } from '../../../src/view/rich-text-node';

const outer = (html: string): string[] => parseInlineHtmlNode(html).map((node) => (node.kind === 'element' ? node.outerHtml : node.value));

describe('plain inline markup as runs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds one tree, not two', () => {
    const element = vi.spyOn(tree, 'createElement');

    expect(htmlToSegmentsNode('a <b>b <i>c</i></b>')).toEqual([
      { text: 'a ' },
      { text: 'b ', marks: { bold: true } },
      { text: 'c', marks: { bold: true, italic: true } },
    ]);
    expect(element).not.toHaveBeenCalled();
  });

  it('puts the marks of a run in order once', () => {
    const keys = vi.spyOn(Object, 'keys');

    htmlToSegmentsNode('<b>b</b>');
    // One mark record is made, and looked at once to order it and once to see that it is not empty.
    expect(keys.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('writes an element as the parser does, from its own part of the text', () => {
    const mention = '<span data-blok-person-id="u1">@Ann &amp; <b>Bo</b></span>';

    expect(outer(`x ${mention}<b>y</b>`)).toEqual(['x ', mention, '<b>y</b>']);
    expect(outer('<a href="a&amp;b">x<br></a>')).toEqual(['<a href="a&amp;b">x<br></a>']);
  });
});
