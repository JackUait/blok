import { describe, expect, it } from 'vitest';

import { textAtOffset } from '../../../../../src/components/utils/caret/text-at-offset';

const withTexts = (texts: string[]): HTMLElement => {
  const container = document.createElement('div');

  texts.forEach((text) => {
    const mark = document.createElement('b');

    mark.append(document.createTextNode(text));
    container.append(mark);
  });

  return container;
};

describe('textAtOffset', () => {
  it.each([
    { offset: 0, text: 'ab', at: 0 },
    { offset: 2, text: 'ab', at: 2 },
    { offset: 3, text: 'cd', at: 1 },
    { offset: 4, text: 'cd', at: 2 },
  ])('finds offset $offset in "$text"', ({ offset, text, at }) => {
    const place = textAtOffset(withTexts(['ab', 'cd']), offset);

    expect(place?.node.data).toBe(text);
    expect(place?.offset).toBe(at);
  });

  it('finds nothing past the end of the text', () => {
    expect(textAtOffset(withTexts(['ab']), 3)).toBeNull();
    expect(textAtOffset(withTexts([]), 0)).toBeNull();
  });

  it('walks more text nodes than nested calls fit', () => {
    const container = withTexts(Array.from({ length: 30_000 }, () => 'a'));

    expect(textAtOffset(container, 30_000)?.node).toBe(container.lastElementChild?.firstChild);
  });
});
