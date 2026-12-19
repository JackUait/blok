import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Blok } from '../../../../src/blok';
import type { BlockSelection } from '../../../../src/components/modules/blockSelection';
import { Paragraph } from '../../../../src/tools/paragraph';
import { Quote } from '../../../../src/tools/quote';
import type { OutputBlockData, OutputData } from '../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  caret: { setToBlock: (id: string, position: string) => void };
  module: {
    blockSelection: BlockSelection;
    paste: { processDataTransfer: (dataTransfer: DataTransfer) => Promise<void> };
  };
}

const editors: TestEditor[] = [];
const holders: HTMLDivElement[] = [];

const boot = async (blocks: OutputBlockData[]): Promise<TestEditor> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  holders.push(holder);

  const instance = new Blok({ holder, tools: { paragraph: Paragraph, quote: Quote }, data: { blocks } }) as unknown as TestEditor;

  editors.push(instance);
  await instance.isReady;

  return instance;
};

const settle = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 0);
});

const copyAll = async (instance: TestEditor): Promise<Map<string, string>> => {
  const written = new Map<string, string>();
  const event = {
    preventDefault: () => undefined,
    clipboardData: { setData: (type: string, value: string): void => void written.set(type, value) },
  } as unknown as ClipboardEvent;

  const { blockSelection } = instance.module;

  blockSelection.allBlocksSelected = true;
  await blockSelection.copySelectedBlocks(event);

  return written;
};

/** The html and plain flavours only, as another app hands them back. */
const htmlClipboard = (written: Map<string, string>): DataTransfer => ({
  types: ['text/html', 'text/plain'],
  getData: (type: string): string => (type === 'text/html' || type === 'text/plain' ? written.get(type) ?? '' : ''),
}) as unknown as DataTransfer;

beforeEach(() => {
  editors.length = 0;
  holders.length = 0;
});

afterEach(() => {
  editors.forEach((instance) => instance.destroy());
  holders.forEach((holder) => holder.remove());
});

describe('quote with children: copy as html, paste back', () => {
  it('rebuilds the quote with its child inside it', async () => {
    const source = await boot([
      { id: 'q', type: 'quote', data: { text: 'A quote', size: 'default' }, content: ['c'] },
      { id: 'c', type: 'paragraph', data: { text: 'Child' }, parent: 'q' },
      { id: 't', type: 'paragraph', data: { text: 'Tail' } },
    ]);
    const written = await copyAll(source);
    const target = await boot([{ id: 'p', type: 'paragraph', data: { text: '' } }]);

    target.caret.setToBlock('p', 'start');
    await target.module.paste.processDataTransfer(htmlClipboard(written));
    await settle();

    const { blocks } = await target.save();
    const quote = blocks.find((block) => block.type === 'quote');

    expect(blocks.map((block) => [block.type, block.parent === quote?.id ? 'quote' : block.parent ?? null])).toEqual([
      ['quote', null],
      ['paragraph', 'quote'],
      ['paragraph', null],
    ]);
    expect(quote?.data.text).toEqual([{ text: 'A quote' }]);
  });

  it('keeps the quote text in the copy after a save', async () => {
    const source = await boot([
      { id: 'q', type: 'quote', data: { text: 'Saved <i>quote</i>', size: 'default' }, content: ['c'] },
      { id: 'c', type: 'paragraph', data: { text: 'Child' }, parent: 'q' },
    ]);

    await source.save();

    expect((await copyAll(source)).get('text/html')).toBe('<blockquote>Saved <i>quote</i><p>Child</p></blockquote>');
  });
});
