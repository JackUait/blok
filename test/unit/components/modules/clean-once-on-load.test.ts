import { afterEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { clean, createTextCleaner, sanitizeBlocks, stripUnsafeUrlsDeep } from '../../../../src/components/utils/sanitizer';
import { LastRunMemo } from '../../../../src/components/utils/last-run-memo';
import { ParsedMarkup } from '../../../../src/components/utils/parsed-markup';
import { INLINE_TEXT_SANITIZE } from '../../../../src/shared/inline-text-sanitize';
import { Paragraph } from '../../../../src/tools';

const LINKED = 'Line <strong>bold</strong> <a href="https://example.com/">link</a> &amp; <i>more</i>';

/** The texts written to innerHTML while `work` runs. */
const parsedDuring = async (work: () => unknown): Promise<string[]> => {
  const parsed: string[] = [];
  const own = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  const write = own?.set;

  if (own === undefined || write === undefined) {
    throw new Error('innerHTML has no setter to count');
  }
  Object.defineProperty(Element.prototype, 'innerHTML', {
    ...own,
    set(this: Element, html: string) {
      parsed.push(html);
      Reflect.apply(write, this, [html]);
    },
  });
  try {
    await work();
  } finally {
    Object.defineProperty(Element.prototype, 'innerHTML', own);
  }

  return parsed;
};

describe('cleaning a text once', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('parses a field with ordinary marks once', async () => {
    const texts = [LINKED, 'old <b>bold</b><b> run</b> <a href="javascript:x">x</a>', '<mark style="color: red;">a</mark><u></u>b'];

    for (const text of texts) {
      const parsed = await parsedDuring(() => sanitizeBlocks([{ tool: 'paragraph', data: { text } }], { text: INLINE_TEXT_SANITIZE }));

      expect(parsed).toHaveLength(1);
    }
  });

  it('looks for unsafe addresses in the cleaned text without a parse, and still in any other', async () => {
    const cleaner = createTextCleaner();
    const [{ data }] = sanitizeBlocks([{ tool: 'paragraph', data: { text: LINKED } }], { text: INLINE_TEXT_SANITIZE }, {}, cleaner);

    expect(await parsedDuring(() => stripUnsafeUrlsDeep(data, undefined, cleaner.safeTexts))).toEqual([]);
    expect(stripUnsafeUrlsDeep({ text: '<a href="javascript:x">x</a>' }, undefined, cleaner.safeTexts)).toEqual({ text: '<a>x</a>' });
  });

  it('never cleans a text from memory where a host function could answer anew', () => {
    const answer = { keep: true };
    const rules = { text: { a: { title: () => answer.keep } } } as never;
    const cleaner = createTextCleaner(new LastRunMemo());
    const cleaned = (): unknown => sanitizeBlocks([{ tool: 'x', data: { text: '<a title="t">x</a>' } }], rules, {}, cleaner)[0].data;

    expect(cleaned()).toEqual({ text: '<a title="t">x</a>' });
    answer.keep = false;
    expect(cleaned()).toEqual({ text: '<a>x</a>' });
  });

  it('gives a host that cleans nothing its value back', () => {
    expect(Reflect.apply(clean, undefined, [undefined, {}])).toBeUndefined();
  });

  it('opening a page cleans a text that Blok saved once, though it saves each block again', async () => {
    const steps = vi.spyOn(ParsedMarkup.prototype, 'settle');
    const settledToOpen = async (count: number): Promise<number> => {
      const holder = document.createElement('div');

      document.body.append(holder);
      steps.mockClear();
      const editor = new Blok({
        holder,
        tools: { paragraph: Paragraph },
        data: { blocks: Array.from({ length: count }, (_, at) => ({ id: `p${at}`, type: 'paragraph', data: { text: `${LINKED} ${at}` } })) },
      });

      await editor.isReady;
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
      const settled = steps.mock.calls.length;

      editor.destroy();

      return settled;
    };
    const few = await settledToOpen(2);
    const many = await settledToOpen(12);

    // One clean and one round of forced attributes.
    expect((many - few) / 10).toBe(2);
  });
});
