import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Html from '../../../src/html';

const parsed = vi.hoisted(() => vi.fn<(html: string) => void>());

vi.mock('../../../src/html', async (importActual) => {
  const actual = await importActual<typeof Html>();

  return {
    ...actual,
    parseFragment: (html: string) => {
      parsed(html);

      return actual.parseFragment(html);
    },
  };
});

const { blocksToPlainText } = await import('../../../src/view/blocks-to-plain-text');

const paragraph = (text: unknown): unknown => ({ blocks: [{ id: 'p', type: 'paragraph', data: { text } }] });
const read = (text: unknown, options = {}): string => blocksToPlainText(paragraph(text) as never, options);

describe('the plain text of saved runs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is read without parsing the marks', () => {
    const rich = [
      { text: 'a ' },
      { text: 'b\n', marks: { bold: true, link: { href: 'https://c.d' }, color: 'red' } },
      { text: 'c', marks: { annotation: { text: 'hint' } } },
    ];

    expect(read(rich)).toBe('a b\nc');
    expect(parsed).not.toHaveBeenCalled();
  });

  it('still reads what only the tags can tell', () => {
    expect(read([{ text: 'a' }, { embed: { equation: { expression: 'x<y' } } }])).toBe('ax<y');
    expect(read([{ text: 'a\r', marks: { bold: true } }, { text: '\nb' }])).toBe('a\n\nb');
    expect(read([{ text: 'gone', marks: { 'tag:script': {} } }])).toBe(read('<script>gone</script>'));
    expect(read([{ text: 'a\n' }])).toBe('a\n\n');
    expect(read([{ text: 'a & <b>' }])).toBe('a & <b>');
  });

  it('gives a custom renderer the marks', () => {
    const paragraphs = { paragraph: (data: { text?: unknown }) => `<p>${String(data.text).replace(/<strong>/g, '[').replace(/<\/strong>/g, ']')}</p>` };

    expect(read([{ text: 'a', marks: { bold: true } }], { renderers: paragraphs })).toBe('[a]');
  });
});
