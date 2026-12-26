import { describe, expect, it } from 'vitest';

import { composeOldShapeData, holdsWordsOfOthers } from '../../../../src/components/utils/old-shape';

describe('holdsWordsOfOthers', () => {
  it.each([
    ['a list', 'list', { style: 'unordered', items: [{ content: 'One', items: [] }] }],
    ['a callout with a title', 'callout', { title: 'One', body: { blocks: [] } }],
    ['a toggle without a body', 'toggleList', { title: 'One' }],
    ['a quote with a caption', 'quote', { text: 'One', caption: 'Two' }],
  ])('is true for %s', (_name, type, data) => {
    expect(holdsWordsOfOthers({ type, data })).toBe(true);
  });

  it.each([
    ['a list item of today', 'list', { text: 'One', style: 'unordered' }],
    ['a callout of today', 'callout', { emoji: '', textColor: null, backgroundColor: null }],
    ['an emptied old callout, which can hold real children', 'callout', { title: '', body: { blocks: [] } }],
    ['a callout whose body is null', 'callout', { body: null }],
    ['a quote with an empty caption', 'quote', { text: 'One', caption: '' }],
    ['a table with plain cells, whose tool writes its own blocks', 'table', { content: [['One']] }],
    ['an old image, which stays one block', 'image', { file: { url: 'https://a.test/b.png' } }],
    ['a block nobody knows', 'mystery', { items: ['One'] }],
  ])('is false for %s', (_name, type, data) => {
    expect(holdsWordsOfOthers({ type, data })).toBe(false);
  });
});

describe('composeOldShapeData', () => {
  it('reads words from HTML and from segments, with the depth of each line', () => {
    const data = { style: 'ordered', items: [{ content: 'a &lt; <b>b</b>', items: [{ content: [{ text: 'c < ' }, { text: 'd', marks: { bold: true } }], items: [] }] }] };

    expect(composeOldShapeData('list', data, 'old-1')).toEqual({
      savedData: { id: 'old-1', type: 'list', data },
      title: 'List',
      titleKey: 'toolNames.numberedList',
      words: [{ text: 'a < b', depth: 0 }, { text: 'c < d', depth: 1 }],
    });
  });

  it('keeps the code of a body as it is written', () => {
    const data = { title: 'Fold', body: { blocks: [{ id: 'c', type: 'code', data: { code: '<i>x</i>' } }] } };

    expect(composeOldShapeData('toggleList', data).words).toEqual([{ text: 'Fold', depth: 0 }, { text: '<i>x</i>', depth: 1 }]);
  });
});
