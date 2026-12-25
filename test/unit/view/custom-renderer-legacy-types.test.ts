import { describe, expect, it } from 'vitest';

import { blocksToHtml, blocksToPlainText, blocksToViewNodes } from '../../../src/view';
import type { ViewBlockRenderer } from '../../../src/view/blocks-to-html';
import type { LooseOutputData } from '../../../types';

/** Legacy types the view turns into another type before it renders. */
const RENAMED: Array<[string, Record<string, unknown>]> = [
  ['raw', { html: '<b>hi</b>' }],
  ['linkTool', { link: 'https://example.com', meta: { title: 'Example' } }],
  ['attaches', { file: { url: 'https://example.com/a.pdf' }, title: 'A' }],
  ['warning', { title: 'Careful', message: 'Hot' }],
  ['checklist', { items: [{ text: 'One', checked: true }] }],
  ['toggleList', { title: 'More', body: { blocks: [{ type: 'paragraph', data: { text: 'Inside' } }] } }],
];

const seeData: ViewBlockRenderer = (data, ctx) => `<x-own>${JSON.stringify(data)}${ctx.renderChildren()}</x-own>`;

const inCell = (type: string, data: Record<string, unknown> | undefined): LooseOutputData => ({
  blocks: [
    { id: 't', type: 'table', data: { content: [[{ blocks: ['a'] }]] } },
    { id: 'a', type, data, parent: 't' },
  ],
});

describe('a custom renderer for a legacy type', () => {
  it.each(RENAMED)('wins over the built-in for `%s` and gets the saved data', (type, data) => {
    const html = blocksToHtml({ blocks: [{ id: 'a', type, data }] }, { renderers: { [type]: seeData } });

    expect(html.startsWith(`<x-own>${JSON.stringify(data)}`)).toBe(true);
    expect(html.endsWith('</x-own>')).toBe(true);
  });

  it('draws the blocks a toggle list holds through renderChildren', () => {
    const [, data] = RENAMED[5];
    const html = blocksToHtml({ blocks: [{ type: 'toggleList', data }] }, { renderers: { toggleList: (_data, ctx) => ctx.renderChildren() } });

    expect(html).toBe('<p>Inside</p>');
  });

  it('reads the text of a warning and a checklist once', () => {
    const text = blocksToPlainText({
      blocks: [
        { type: 'warning', data: { title: 'Careful', message: 'Hot' } },
        { type: 'checklist', data: { items: [{ text: 'One' }] } },
      ],
    }, { renderers: { warning: (data) => `<p>${String(data.title)}</p>`, checklist: () => '<p>list</p>' } });

    expect(text).toBe('Careful\n\nlist');
  });

  it('reaches plain text, view nodes and a block nested in a legacy container', () => {
    const renderers = { raw: (data: Record<string, unknown>): string => `<p>own ${String(data.html)}</p>` };
    const nested = { blocks: [{ type: 'columns', data: { cols: [{ blocks: [{ type: 'raw', data: { html: 'x' } }] }] } }] };

    expect(blocksToPlainText({ blocks: [{ type: 'raw', data: { html: 'x' } }] }, { renderers })).toBe('own x');
    expect(blocksToViewNodes({ blocks: [{ type: 'raw', data: { html: 'x' } }] }, { renderers }))
      .toEqual(blocksToViewNodes({ blocks: [{ type: 'paragraph', data: { text: 'own x' } }] }));
    expect(blocksToHtml(nested, { renderers })).toContain('<p>own x</p>');
  });

  it.each<[string, string]>([
    ['raw', 'own hi'],
    ['linkTool', 'own Example'],
    ['attaches', 'own A'],
    ['warning', 'own Careful'],
    ['checklist', 'own One'],
    ['toggleList', 'own More\nInside'],
  ])('reads the text of `%s` inside a table cell', (type, expected) => {
    const own: Record<string, ViewBlockRenderer> = {
      raw: (data) => `<p>own ${String(data.html)}</p>`,
      linkTool: () => '<p>own Example</p>',
      attaches: (data) => `<p>own ${String(data.title)}</p>`,
      warning: (data) => `<p>own ${String(data.title)}</p>`,
      checklist: () => '<p>own One</p>',
      toggleList: (data) => `<p>own ${String(data.title)}</p>`,
    };
    const data = RENAMED.find(([name]) => name === type)?.[1];

    expect(blocksToPlainText(inCell(type, data), { renderers: { [type]: own[type] } })).toBe(expected);
  });

  it('keeps the built-in cell text for a type that is not legacy', () => {
    const renderers = { paragraph: (): string => '<p>own</p>' };

    expect(blocksToPlainText(inCell('paragraph', { text: 'saved' }), { renderers })).toBe('saved');
  });

  it.each(RENAMED)('changes nothing for `%s` when the host has renderers for other types only', (type, data) => {
    const document = { blocks: [{ id: 'a', type, data }] };

    expect(blocksToHtml(document, { renderers: { mine: seeData } })).toBe(blocksToHtml(document));
    expect(blocksToHtml(document)).not.toBe('');
  });

  it('still hands a legacy image to a custom image renderer in its current shape', () => {
    const html = blocksToHtml(
      { blocks: [{ type: 'image', data: { file: { url: 'https://example.com/a.png' }, caption: 'A' } }] },
      { renderers: { image: (data) => String(data.url) } }
    );

    expect(html).toBe('https://example.com/a.png');
  });
});
