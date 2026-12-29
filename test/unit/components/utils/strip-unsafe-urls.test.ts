import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseUntrustedHtml } from '../../../../src/components/utils/inert-html';
import { stripUnsafeUrls } from '../../../../src/components/utils/sanitizer';
import { hasUnsafeUrlProtocol, mayHoldUrlAttribute } from '../../../../src/shared/url-policy';
import { hostileHtml } from '../../helpers/hostile-html';

/** The full check, which parses every text with a `<`. */
const stripByParsing = (html: string): string => {
  if (!html.includes('<')) {
    return html;
  }

  const root = parseUntrustedHtml(html);
  const unsafe = Array.from(root.querySelectorAll('*')).flatMap((element) => Array.from(element.attributes)
    .filter(({ localName, value }) => (localName === 'href' || localName === 'src') && hasUnsafeUrlProtocol(value, localName))
    .map((attribute) => ({ element, attribute })));

  unsafe.forEach(({ element, attribute }) => element.removeAttributeNode(attribute));

  return unsafe.length === 0 ? html : root.innerHTML;
};

describe('stripUnsafeUrls', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not parse text that cannot hold an address', () => {
    const parse = vi.spyOn(Element.prototype, 'innerHTML', 'set');

    expect(stripUnsafeUrls('<b>bold</b> <mark style="color: red">x</mark> & <i>')).toBe('<b>bold</b> <mark style="color: red">x</mark> & <i>');
    expect(parse).not.toHaveBeenCalled();
  });

  it('gives what the full check gives, on hostile markup', () => {
    const texts = hostileHtml(4000);
    const expected = texts.map(stripByParsing);

    expect(texts.map(stripUnsafeUrls)).toEqual(expected);
    // Both sides of the quick test were reached.
    expect(texts.filter((text) => text.includes('<') && !mayHoldUrlAttribute(text)).length).toBeGreaterThan(400);
    expect(texts.filter((text, at) => text !== expected[at]).length).toBeGreaterThan(40);
  });
});
