import { describe, expect, it } from 'vitest';

import { splitIsSubjects } from '../../../scripts/scope-utilities/split-is-subjects.mjs';

const split = (selector: string): string => (splitIsSubjects(`${selector}{color:red}`) as string).replace(/\s*\{[\s\S]*$/, '');

/**
 * Chrome files a rule under a class, attribute or tag of its last part and only
 * tries it on elements that carry it. It cannot file `:is(a, b)`, so it tries
 * that rule on every element of the page.
 */
describe('splitIsSubjects', () => {
  it.each([
    ['[a] :is([b], [c]):hover', '[a] [b]:hover, [a] [c]:hover'],
    [':is([b], [c])[d]', '[b][d], [c][d]'],
    ['[a] > :is(h1, h2)', '[a] > h1, [a] > h2'],
    [':is([a] > [b], [c] [d])::after', '[a] > [b]::after, [c] [d]::after'],
    [':is([a], [b]):is(:first-child, :last-child)', '[a]:first-child, [a]:last-child, [b]:first-child, [b]:last-child'],
    ['[x], [a] :is([b], [c])', '[x], [a] [b], [a] [c]'],
  ])('splits %s', (selector, expected) => {
    expect(split(selector)).toBe(expected);
  });

  it.each([
    ['the parts differ in specificity', ':is([a], [b][c])'],
    ['one part is a selector a browser may not know', '[x] :is([a]:has([b]), [c]:has([d]))'],
    ['a part has a combinator and something stands before it', '[x] :is([a] [b], [c] [d])'],
    ['a tag would land behind another part', '[x]:is(h1, h2)'],
    ['it is not in the last part, where Chrome files the rule', ':is([a], [b]) [c]'],
    ['it sits inside :not()', '[x]:not(:is([a], [b]))'],
  ])('leaves a selector alone when %s', (_, selector) => {
    expect(split(selector)).toBe(selector);
  });

  it('leaves nested rules and keyframes alone', () => {
    const css = '.a{&:is([b], [c]){color:red}}@keyframes x{from{opacity:0}}';

    expect(splitIsSubjects(css)).toBe(css);
  });
});
