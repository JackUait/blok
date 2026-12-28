import { afterEach, describe, expect, it, vi } from 'vitest';

import { textOffsetOf } from '../../../../../src/components/utils/caret/selection';
import { renderLatex } from '../../../../../src/shared/katex';

const pointsIn = (root: Node): Array<[Node, number]> => {
  const length = root instanceof Text ? root.length : root.childNodes.length;

  return [
    ...Array.from({ length: length + 1 }, (_, offset): [Node, number] => [root, offset]),
    ...Array.from(root.childNodes).flatMap(pointsIn),
  ];
};

const expectSameAsRange = (input: HTMLElement): void => {
  document.body.append(input);

  const points = pointsIn(input);
  const byRange = points.map(([node, offset]) => {
    const range = document.createRange();

    range.selectNodeContents(input);
    range.setEnd(node, offset);

    return range.toString().length;
  });
  const made = vi.spyOn(document, 'createRange');

  expect(points.map(([node, offset]) => textOffsetOf(input, node, offset))).toEqual(byRange);
  expect(made).not.toHaveBeenCalled();
};

describe('textOffsetOf', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it.each([
    'plain',
    'a <b>bold <i>slanted</i></b> word<br>two<!-- note --> lines',
    '<span contenteditable="false">chip</span><b></b>',
    '',
    'smile 😀 family 👨‍👩‍👧 <img alt="🎉" src="data:,"> end',
    'see <a href="/p" data-blok-page-id="p1" contenteditable="false"><svg><title>Page</title></svg><span>Roadmap 😀</span></a> now',
  ])('counts the same text as a range, without making one: %s', (html) => {
    const input = document.createElement('div');

    input.innerHTML = html;
    expectSameAsRange(input);
  });

  it('counts the same text as a range at every place in a drawn formula', async () => {
    const input = document.createElement('div');
    const formula = document.createElement('span');

    formula.setAttribute('contenteditable', 'false');
    formula.innerHTML = await renderLatex('\\frac{a^2}{\\sqrt{b}} + \\sum_{i=1}^n x_i');
    input.append('area ', formula, ' done');

    expect(formula.childElementCount).toBeGreaterThan(0);
    expectSameAsRange(input);
  });
});
