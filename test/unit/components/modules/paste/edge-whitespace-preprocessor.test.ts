import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { trimLineEdgeWhitespace } from '../../../../../src/components/modules/paste/edge-whitespace-preprocessor';

describe('trimLineEdgeWhitespace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('drops the space a paragraph starts with, which a browser does not show', () => {
    expect(trimLineEdgeWhitespace('<p dir="ltr"> I\'m here.</p>')).toBe('<p dir="ltr">I\'m here.</p>');
  });

  it('drops the line break before a nested list in a list item', () => {
    expect(trimLineEdgeWhitespace('<ol><li>Area is:\n<ul><li>w × h</li></ul></li></ol>'))
      .toBe('<ol><li>Area is:<ul><li>w × h</li></ul></li></ol>');
  });

  it('drops edge spaces inside a mark at the edge of the line', () => {
    expect(trimLineEdgeWhitespace('<p><b> bold </b></p>')).toBe('<p><b>bold</b></p>');
  });

  it('keeps spaces between words and marks', () => {
    const html = '<p>a <b>b</b> c</p>';

    expect(trimLineEdgeWhitespace(html)).toBe(html);
  });

  it('keeps a no-break space', () => {
    const html = '<p> indented</p>';

    expect(trimLineEdgeWhitespace(html)).toBe(html);
  });

  it('keeps spaces that pre-wrap text shows', () => {
    const html = '<p><span style="white-space:pre;white-space:pre-wrap;"> label</span></p>';

    expect(trimLineEdgeWhitespace(html)).toBe(html);
  });

  it('keeps code as it is', () => {
    const html = '<p><code> x </code></p><pre>  y\n</pre>';

    expect(trimLineEdgeWhitespace(html)).toBe(html);
  });

  it('returns html with nothing to trim unchanged', () => {
    const html = '<p>a</p>\n<p>b</p>';

    expect(trimLineEdgeWhitespace(html)).toBe(html);
  });
});
