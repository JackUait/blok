import { afterEach, describe, expect, it } from 'vitest';

import { Blok } from '../../../../src/blok';
import { sanitizeBlocks } from '../../../../src/components/utils/sanitizer';
import { Paragraph } from '../../../../src/tools';
import type { SanitizerConfig } from '../../../../types';

/** An allowlist that counts how often its `b` rule is read. */
const countedRules = (): { rules: SanitizerConfig; reads: () => number } => {
  const counter = { reads: 0 };
  const rules = {
    i: {},
    get b() {
      counter.reads += 1;

      return {};
    },
  };

  return { rules, reads: () => counter.reads };
};

const paragraphs = (count: number): Array<{ id: string; type: string; data: { text: string } }> =>
  Array.from({ length: count }, (_, at) => ({ id: `p${at}`, type: 'paragraph', data: { text: `<b>bold</b> <i>${at}</i><u>x</u>` } }));

const readsToOpen = async (count: number): Promise<number> => {
  const { rules, reads } = countedRules();
  const holder = document.createElement('div');

  document.body.append(holder);
  const editor = new Blok({ holder, tools: { paragraph: Paragraph }, sanitizer: rules, data: { blocks: paragraphs(count) } });

  await editor.isReady;
  const total = reads();

  expect(holder.querySelectorAll('[data-blok-element] :is(b, strong)')).toHaveLength(count);
  expect(holder.querySelector('u')).not.toBeNull();
  editor.destroy();

  return total;
};

describe('merging cleaning rules', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('merges the rules of a field once for all blocks cleaned together', () => {
    const readsFor = (count: number): number => {
      const { rules, reads } = countedRules();
      const cleaned = sanitizeBlocks(paragraphs(count).map(({ type, data }) => ({ tool: type, data })), { text: rules }, { b: {}, i: {} });

      expect(cleaned.map(({ data }) => data)).toEqual(Array.from({ length: count }, (_, at) => ({ text: `<b>bold</b> <i>${at}</i>x` })));

      return reads();
    };

    expect(readsFor(20)).toBe(readsFor(1));
  });

  it('opening a page merges the rules of a field once, however long the page is', async () => {
    expect(await readsToOpen(20)).toBe(await readsToOpen(2));
  });
});
