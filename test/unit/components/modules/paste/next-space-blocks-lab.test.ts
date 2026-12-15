/**
 * BuildIn clipboard shapes read from real captures (paste lab, lane A).
 * Each segment and node below copies the shape BuildIn wrote; ids are fake.
 */
import { describe, expect, it } from 'vitest';

import { parseNextSpaceBlocks } from '../../../../../src/components/modules/paste/next-space-blocks';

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

    expect(text).toBe('Text <a href="https://example.com/page"><mark style="color: var(--blok-color-red-text); background-color: var(--blok-color-yellow-bg)">'
      + '<b><i><u><s><code>marked</code></s></u></i></b></mark></a> end');
  });

  it('maps grey to gray and drops colors Blok has no preset for', () => {
    expect(textOf({ type: 0, text: 'x', enhancer: { backgroundColor: 'grey' } })).toBe('<mark style="background-color: var(--blok-color-gray-bg)">x</mark>');
    expect(textOf({ type: 0, text: 'x', enhancer: { backgroundColor: 'blue_purple', textColor: 'black' } })).toBe('x');
  });

  it('never links an unsafe url', () => {
    expect(textOf({ type: 3, url: 'javascript:alert(1)', text: 'x', enhancer: {} })).toBe('x');
  });

  it('turns a type 8 segment into an inline equation', () => {
    expect(textOf({ type: 8, text: 'e^{i\\pi}+1=0', enhancer: {} })).toBe('<span data-latex="e^{i\\pi}+1=0"></span>');
    expect(textOf({ type: 8, text: 'x', enhancer: { bold: true, textColor: 'red' } })).toBe('<span data-latex="x"></span>');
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
