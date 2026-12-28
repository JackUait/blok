import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import type { Saver } from '../../../../src/components/modules/saver';
import { BoldInlineTool } from '../../../../src/components/inline-tools/inline-tool-bold';
import { LastRunMemo } from '../../../../src/components/utils/last-run-memo';
import { createTextCleaner, sanitizeBlocks } from '../../../../src/components/utils/sanitizer';
import { Paragraph } from '../../../../src/tools/paragraph';
import type { BlokConfig, OutputData } from '../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  module: { saver: Saver };
}

const editors: TestEditor[] = [];

const open = async (config: Partial<BlokConfig>): Promise<TestEditor> => {
  const holder = document.createElement('div');

  document.body.append(holder);

  const editor = new Blok({ holder, tools: { paragraph: Paragraph, bold: BoldInlineTool }, ...config }) as unknown as TestEditor;

  editors.push(editor);
  await editor.isReady;

  return editor;
};

const lines = (count: number): OutputData['blocks'] => Array.from({ length: count }, (_, i) => ({
  id: `p${i}`, type: 'paragraph', data: { text: `Line <b>${i}</b> & more` },
}));

/** How many times markup is parsed while `work` runs. */
const parsesDuring = async (work: () => Promise<unknown>): Promise<number> => {
  const count = { parses: 0 };
  const own = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');

  if (own?.set === undefined) {
    throw new Error('innerHTML has no setter to count');
  }

  const write = own.set;

  Object.defineProperty(Element.prototype, 'innerHTML', {
    ...own,
    set(this: Element, html: string) {
      count.parses += 1;
      Reflect.apply(write, this, [ html ]);
    },
  });

  try {
    await work();
  } finally {
    Object.defineProperty(Element.prototype, 'innerHTML', own);
  }

  return count.parses;
};

describe('saving again', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('cleans only the text that changed since the last save', async () => {
    const editor = await open({ data: { blocks: lines(40) } });
    const first = await parsesDuring(() => editor.save());
    const edited = document.querySelector('[data-blok-id="p7"] strong')?.parentElement;

    expect(first).toBeGreaterThan(40);
    if (edited === null || edited === undefined) {
      throw new Error('no text to edit');
    }
    edited.innerHTML = 'Changed <b>text</b> & more';

    const saved: OutputData[] = [];
    const second = await parsesDuring(async () => {
      saved.push(await editor.save());
    });

    expect(saved[0].blocks[7].data).toEqual({ text: [{ text: 'Changed ' }, { text: 'text', marks: { bold: true } }, { text: ' & more' }] });
    // One text of forty, and a little that every save does.
    expect(second).toBeLessThan(first / 10);
  });

  it('still knows the texts of the page after a save of one block', async () => {
    const editor = await open({ data: { blocks: lines(40) } });
    const first = await parsesDuring(() => editor.save());

    await editor.module.saver.savePart(new Set([ 'p7' ]));

    expect(await parsesDuring(() => editor.save())).toBeLessThan(first / 10);
  });

  it('gives the host an answer of its own every time', async () => {
    const editor = await open({ data: { blocks: lines(2) } });
    const first = await editor.save();
    const untouched = structuredClone(first.blocks);

    first.blocks.forEach((block) => {
      const { text } = block.data as { text: Array<{ text: string; marks?: Record<string, unknown> }> };

      text.splice(1);
      text[0].text = 'changed by the host';
    });

    expect((await editor.save()).blocks).toEqual(untouched);
  });

  it('asks a tool that changed without telling anyone', async () => {
    const chart = { value: 'a <b>one</b>' };

    class Chart {
      public render(): HTMLElement {
        return document.createElement('div');
      }

      public save(): { label: string } {
        return { label: chart.value };
      }
    }

    const editor = await open({ tools: { paragraph: Paragraph, chart: Chart as never }, data: { blocks: [{ type: 'chart', data: {} }] } });
    const before = await editor.save();

    chart.value = 'a <b>two</b>';

    const after = await editor.save();

    expect(before.blocks[0].data).toEqual({ label: 'a <b>one</b>' });
    expect(after.blocks[0].data).toEqual({ label: 'a <b>two</b>' });
  });

  it('runs a host rule again: it may answer something new', async () => {
    const link = { rel: 'first' };

    class HostParagraph extends Paragraph {
      public static get sanitize(): never {
        return { text: { a: () => ({ href: true, rel: link.rel }) } } as never;
      }
    }

    const editor = await open({
      tools: { paragraph: HostParagraph as never },
      data: { blocks: [{ type: 'paragraph', data: { text: '<a href="https://example.com">link</a>' } }] },
    });
    const savedRel = async (): Promise<unknown> => {
      const { text } = (await editor.save()).blocks[0].data as { text: Array<{ marks?: { link?: { rel?: string } } }> };

      return text[0].marks?.link?.rel;
    };

    expect(await savedRel()).toBe('first');
    link.rel = 'second';
    expect(await savedRel()).toBe('second');
  });

  it('runs a rule of the host\'s global sanitizer again', () => {
    const rule = vi.fn(() => ({ href: true }));
    const memo = new LastRunMemo<string>();
    const rules = { text: { b: true } };
    const blocks = [{ tool: 'paragraph', data: { text: '<a href="https://example.com">link</a>' } }];
    const asked = (): number => {
      rule.mockClear();
      sanitizeBlocks(blocks, rules, { a: rule }, createTextCleaner(memo));
      memo.endRun();

      return rule.mock.calls.length;
    };
    const first = asked();

    expect(first).toBeGreaterThan(0);
    expect(asked()).toBe(first);
  });
});
