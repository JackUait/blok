import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { Paragraph } from '../../../../src/tools/paragraph';
import { Table } from '../../../../src/tools/table';
import type { OutputBlockData } from '../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<{ blocks: OutputBlockData[] }>;
  destroy: () => void;
}

const tables = (count: number): OutputBlockData[] => Array.from({ length: count }, (_, i): OutputBlockData[] => [
  { id: `t${i}`, type: 'table', data: { content: [[{ blocks: [`a${i}`] }, { blocks: [`b${i}`] }]] }, content: [`a${i}`, `b${i}`] },
  { id: `a${i}`, type: 'paragraph', data: { text: 'a' }, parent: `t${i}` },
  { id: `b${i}`, type: 'paragraph', data: { text: 'b' }, parent: `t${i}` },
]).flat();

const editors: TestEditor[] = [];

/** How many list items the save hands to filter callbacks. */
const filteredDuringSave = async (count: number): Promise<number> => {
  const holder = document.createElement('div');

  document.body.append(holder);

  const editor = new Blok({
    holder,
    tools: { paragraph: Paragraph, table: Table },
    data: { blocks: tables(count) },
  }) as unknown as TestEditor;

  editors.push(editor);
  await editor.isReady;

  const work = { items: 0 };
  const filter: unknown = Reflect.get(Array.prototype, 'filter');

  if (typeof filter !== 'function') {
    throw new Error('no filter');
  }

  const spy = vi.spyOn(Array.prototype, 'filter');

  spy.mockImplementation(function counted(this: unknown[], ...args) {
    work.items += this.length;

    const kept: unknown = Reflect.apply(filter, this, args);
    const items: unknown[] = Array.isArray(kept) ? kept : [];

    return items;
  });

  const saved = await editor.save();

  spy.mockRestore();
  expect(saved.blocks).toHaveLength(count * 3);

  return work.items;
};

describe('saving a document with many tables', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('does not walk the document again for each table', async () => {
    const few = await filteredDuringSave(10);
    const many = await filteredDuringSave(40);

    // Four times the tables may cost four times the work, not sixteen.
    expect(many).toBeLessThan(few * 5);
  }, 60_000);
});
