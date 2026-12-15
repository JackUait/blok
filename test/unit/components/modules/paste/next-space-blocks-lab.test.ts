/**
 * BuildIn clipboard shapes read from real captures (paste lab, lane A).
 * Each segment and node below copies the shape BuildIn wrote; ids are fake.
 */
import { describe, expect, it } from 'vitest';

import { parseNextSpaceBlocks, parseNextSpaceRange } from '../../../../../src/components/modules/paste/next-space-blocks';

type Node = Record<string, unknown>;

const PAGE = '00000000-0000-4000-8000-000000000001';

const node = (uuid: string, type: number, extra: Node = {}): Node => ({
  uuid, parentId: PAGE, type, title: '', backgroundColor: '', textColor: '', data: { segments: [] }, subNodes: [], ...extra,
});

const envelope = (...nodes: Node[]): string => JSON.stringify({
  blocks: nodes.map((n) => ({ id: n.uuid, subTree: { [String(n.uuid)]: n } })),
  pageId: PAGE,
  fromType: 'copy',
});

const plain = (text: string): Node => ({ type: 0, text, enhancer: {} });

const textOf = (...segments: Node[]): unknown => parseNextSpaceBlocks(envelope(node('a', 1, { data: { segments } })))?.[0].data.text;

describe('parseNextSpaceBlocks: inline segments', () => {
  it('wraps every enhancer mark, colors as one mark and a type 3 url as a link', () => {
    const text = textOf(plain('Text '), {
      type: 3,
      url: 'https://example.com/page',
      text: 'marked',
      enhancer: { bold: true, italic: true, underline: true, lineThrough: true, code: true, textColor: 'red', backgroundColor: 'yellow' },
      textFormat: { color: '', customs: {} },
    }, plain(' end'));

    expect(text).toBe('Text <a href="https://example.com/page"><mark style="color: var(--blok-red-text-soft); background-color: var(--blok-yellow-fill-soft-overlay)">'
      + '<b><i><u><s><code>marked</code></s></u></i></b></mark></a> end');
  });

  it('maps grey to gray and drops colors Blok has no preset for', () => {
    expect(textOf({ type: 0, text: 'x', enhancer: { backgroundColor: 'grey' } })).toBe('<mark style="background-color: var(--blok-gray-fill-soft-overlay)">x</mark>');
    expect(textOf({ type: 0, text: 'x', enhancer: { backgroundColor: 'blue_purple', textColor: 'black' } })).toBe('x');
  });

  it('never links an unsafe url', () => {
    expect(textOf({ type: 3, url: 'javascript:alert(1)', text: 'x', enhancer: {} })).toBe('x');
  });

  it('turns a type 8 segment into an inline equation', () => {
    expect(textOf({ type: 8, text: 'e^{i\\pi}+1=0', enhancer: {} })).toBe('<span data-latex="e^{i\\pi}+1=0"></span>');
    expect(textOf({ type: 8, text: 'x', enhancer: { bold: true } })).toBe('<b><span data-latex="x"></span></b>');
  });

  it('turns a date segment into a date mention and keeps formats Blok offers', () => {
    const date = { type: 1, text: '‣', endDate: '', enhancer: {}, startDate: '2026/12/12', startTime: '00:00', dateFormat: 'YYYY/MM/DD' };

    expect(textOf(date)).toBe('<time data-blok-date="2026-12-12">December 12, 2026</time>');
    expect(textOf({ ...date, dateFormat: 'DD/MM/YYYY' })).toBe('<time data-blok-date="2026-12-12" data-blok-date-format="day_month_year">December 12, 2026</time>');
    expect(textOf({ ...date, endDate: '2026/12/20' })).toBe('<time data-blok-date="2026-12-12/2026-12-20">December 12, 2026 → December 20, 2026</time>');
  });

  it('keeps the time of a type 6 date and time', () => {
    const text = textOf({ type: 6, text: '‣', endDate: '', enhancer: {}, startDate: '2026/12/12', startTime: '14:30', dateFormat: 'YYYY/MM/DD', timeFormat: 'H:mm' });

    expect(text).toBe('<time data-blok-date="2026-12-12T14:30" data-blok-time-format="24_hour">December 12, 2026 14:30</time>');
  });
});

describe('parseNextSpaceBlocks: block colors', () => {
  it.each([
    [1, 'paragraph'], [4, 'list'], [5, 'list'], [3, 'list'], [6, 'toggle'], [7, 'header'], [38, 'header'],
  ])('keeps the preset colors of a type %i node on its %s', (type, tool) => {
    const out = parseNextSpaceBlocks(envelope(node('a', type, { textColor: 'red', backgroundColor: 'grey', data: { segments: [plain('x')], level: 1 } })));

    expect(out?.[0]).toMatchObject({ tool, data: { textColor: 'red', backgroundColor: 'gray' } });
  });

  it('drops colors Blok has no preset for, and keeps a quote uncolored', () => {
    const [paragraph] = parseNextSpaceBlocks(envelope(node('a', 1, { backgroundColor: 'light_yellow', data: { segments: [plain('x')] } }))) ?? [];
    const [quote] = parseNextSpaceBlocks(envelope(node('q', 12, { backgroundColor: 'blue', data: { segments: [plain('x')] } }))) ?? [];

    expect(paragraph.data).toEqual({ text: 'x' });
    expect(quote.data).toEqual({ text: 'x' });
  });
});

describe('parseNextSpaceBlocks: media, embeds and bookmarks', () => {
  const IMAGE = 'https://example.com/a.jpg';

  it('maps a type 26 image by link with its alignment, border and hidden caption', () => {
    const [image] = parseNextSpaceBlocks(envelope(node('m', 26, { data: {
      link: IMAGE, display: 'image', segments: [plain(IMAGE)],
      format: { contentGravity: 'LEFT', addImageBorder: true, isShowCaption: false },
      caption: [plain('Words')],
    } }))) ?? [];

    expect(image).toEqual({ id: 'm', tool: 'image', data: { url: IMAGE, alignment: 'left', frame: 'border', caption: 'Words', captionVisible: false } });
  });

  it.each(['video', 'audio'])('maps a type 26 %s by link with its caption', (display) => {
    const [media] = parseNextSpaceBlocks(envelope(node('m', 26, { data: {
      link: 'https://example.com/x', display, segments: [], format: { isShowCaption: true }, caption: [plain('Words')],
    } }))) ?? [];

    expect(media).toEqual({ id: 'm', tool: display, data: { url: 'https://example.com/x', caption: 'Words' } });
  });

  it('maps a type 20 embed with the registry size, and a plain file embed to a file block', () => {
    const [embed] = parseNextSpaceBlocks(envelope(node('e', 20, { data: {
      link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', embedType: 'webpage', segments: [], caption: [plain('Words')],
    } }))) ?? [];
    const [file] = parseNextSpaceBlocks(envelope(node('f', 20, { data: { link: 'https://example.com/a.pdf', embedType: 'file', segments: [] } }))) ?? [];
    const [unknown] = parseNextSpaceBlocks(envelope(node('u', 20, { data: { link: 'https://rutube.ru/video/x/', embedType: 'rutube', segments: [] } }))) ?? [];

    expect(embed.data).toMatchObject({ service: 'youtube', caption: 'Words', width: expect.any(Number), height: expect.any(Number) });
    expect(file).toEqual({ id: 'f', tool: 'file', data: { url: 'https://example.com/a.pdf' } });
    expect(unknown).toEqual({ id: 'u', tool: 'bookmark', data: { url: 'https://rutube.ru/video/x/' } });
  });

  it('keeps a bookmark favicon', () => {
    const [bookmark] = parseNextSpaceBlocks(envelope(node('b', 21, { data: {
      link: 'https://example.com/', segments: [], linkInfo: [plain('Example Domain')], icon: { type: 'http', value: 'https://example.com/favicon.ico' },
    } }))) ?? [];

    expect(bookmark.data).toEqual({ url: 'https://example.com/', title: 'Example Domain', favicon: 'https://example.com/favicon.ico' });
  });
});

describe('parseNextSpaceBlocks: synced blocks', () => {
  const subTree = (...nodes: Node[]): string => JSON.stringify({
    blocks: [{ id: nodes[0].uuid, subTree: Object.fromEntries(nodes.map((n) => [String(n.uuid), n])) }],
    pageId: PAGE,
    fromType: 'copy',
  });

  it('drops a synced wrapper (type 31) and keeps its children where it stood', () => {
    const out = parseNextSpaceBlocks(subTree(
      node('w', 31, { subNodes: ['c'] }),
      node('c', 1, { parentId: 'w', data: { segments: [plain('inside')] } }),
    ));

    expect(out).toEqual([{ id: 'c', tool: 'paragraph', data: { text: 'inside' } }]);
  });

  it('shows the source children of a synced reference (type 32)', () => {
    const out = parseNextSpaceBlocks(subTree(
      node('r', 32, { data: { ref: { uuid: 'w' } } }),
      node('w', 31, { parentId: 'elsewhere', subNodes: ['c'] }),
      node('c', 1, { parentId: 'w', data: { segments: [plain('in synced')] } }),
    ));

    expect(out).toEqual([{ id: 'r>c', tool: 'paragraph', data: { text: 'in synced' } }]);
  });
});

describe('parseNextSpaceBlocks: small node options', () => {
  it('gives no emoji to a callout whose icon is a picture or was removed', () => {
    const emojiOf = (icon: unknown): unknown => parseNextSpaceBlocks(envelope(node('c', 13, { data: { segments: [plain('x')], icon } })))?.[0].data.emoji;

    expect(emojiOf({ type: 'emoji', value: '🚀' })).toBe('🚀');
    expect(emojiOf({ type: 'icon', value: '/grey/newspaper-folding.svg' })).toBe('');
    expect(emojiOf({ type: 'http', value: 'https://example.com/i.ico' })).toBe('');
    expect(emojiOf({})).toBe('');
  });

  it('keeps a numbered item start index', () => {
    const [item] = parseNextSpaceBlocks(envelope(node('n', 5, { data: { segments: [plain('x')], format: { listStartIndex: 5 } } }))) ?? [];

    expect(item.data).toEqual({ text: 'x', style: 'ordered', start: 5 });
  });

  it('turns tableBlockRanges into a merged cell', () => {
    const row = (uuid: string, a: string, b: string): Node => node(uuid, 28, {
      parentId: 't', data: { collectionProperties: { A: [plain(a)], B: [plain(b)] } },
    });
    const out = parseNextSpaceBlocks(JSON.stringify({
      blocks: [{ id: 't', subTree: {
        t: node('t', 27, { subNodes: ['r1', 'r2'], data: { format: {
          tableBlockColumnOrder: ['A', 'B'], tableBlockRanges: [{ start: ['r1', 'A'], end: ['r1', 'B'] }],
        } } }),
        r1: row('r1', 'Merged across', ''),
        r2: row('r2', 'A2', 'B2'),
      } }],
      pageId: PAGE,
    })) ?? [];

    expect(out[0].data.content).toEqual([
      [{ blocks: ['r1:A'], colspan: 2 }, { blocks: [], mergedInto: [0, 0] }],
      [{ blocks: ['r2:A'] }, { blocks: ['r2:B'] }],
    ]);
    expect(out.map((block) => block.id)).toEqual(['t', 'r1:A', 'r2:A', 'r2:B']);
  });
});

describe('parseNextSpaceRange', () => {
  const range = (...items: Node[]): string => JSON.stringify({ content: { items, length: 0 } });
  const text = (content: string, format: Node = {}): Node => ({ type: 'text', content, length: content.length, format: { dashed: false, overline: false, color: '', customs: {}, ...format } });

  it('reads marks, colors, code, links and equations of a range copy', () => {
    const html = parseNextSpaceRange(range(
      text('bold', { bold: true }),
      text('red', { color: 'red', backgroundColor: 'blue' }),
      { type: 'element', tag: 'code', props: {}, content: { items: [text('code')] } },
      { type: 'element', tag: 'link', props: { url: 'https://example.com/page' }, content: { items: [text('link')] } },
      { type: 'element', tag: 'inline-equation', props: { text: 'x^2' }, content: null },
    ));

    expect(html).toBe('<b>bold</b><mark style="color: var(--blok-red-text-soft); background-color: var(--blok-blue-fill-soft-overlay)">red</mark>'
      + '<code>code</code><a href="https://example.com/page">link</a><span data-latex="x^2"></span>');
  });

  it('is null for a block copy', () => {
    expect(parseNextSpaceRange(JSON.stringify({ blocks: [] }))).toBeNull();
  });
});

describe('parseNextSpaceBlocks: copied table cells', () => {
  const cells = (...rows: string[][]): string => JSON.stringify({
    records: rows.map((row) => ({ cells: row.map((text) => [{ type: 0, text, enhancer: text === 'Lead' ? { bold: true } : {} }]) })),
  });

  it('pastes one copied cell as a paragraph', () => {
    expect(parseNextSpaceBlocks(cells(['Lead']))).toEqual([{ id: 'cells', tool: 'paragraph', data: { text: '<b>Lead</b>' } }]);
  });

  it('pastes several copied cells as a table', () => {
    const out = parseNextSpaceBlocks(cells(['Ann', 'Lead'], ['Bob', 'Dev'])) ?? [];

    expect(out[0]).toEqual({ id: 'cells', tool: 'table', data: { withHeadings: false, withHeadingColumn: false, content: [
      [{ blocks: ['cells:0:0'] }, { blocks: ['cells:0:1'] }],
      [{ blocks: ['cells:1:0'] }, { blocks: ['cells:1:1'] }],
    ] } });
    expect(out.slice(1).map((block) => block.data.text)).toEqual(['Ann', '<b>Lead</b>', 'Bob', 'Dev']);
  });
});

describe('parseNextSpaceBlocks: one synced source shown twice', () => {
  it('shows the source children once per reference, with their own ids', () => {
    const source = node('w', 31, { parentId: 'elsewhere', subNodes: ['c'] });
    const child = node('c', 1, { parentId: 'w', data: { segments: [plain('in synced')] } });
    const ref = (uuid: string): Node => node(uuid, 32, { data: { ref: { uuid: 'w' } } });
    const out = parseNextSpaceBlocks(JSON.stringify({
      blocks: [
        { id: 'r1', subTree: { r1: ref('r1'), w: source, c: child } },
        { id: 'r2', subTree: { r2: ref('r2'), w: source, c: child } },
      ],
      pageId: PAGE,
    })) ?? [];

    expect(out.map((block) => [block.id, block.data.text])).toEqual([['r1>c', 'in synced'], ['r2>c', 'in synced']]);
  });
});
