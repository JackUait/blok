import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { CalloutTool } from '../../../../../src/tools/callout';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';
import { ToggleItem } from '../../../../../src/tools/toggle';
import type { OutputBlockData } from '../../../../../types';

/** A list that keeps all its items in one block. */
class OldList {
  public static readonly toolbox = { title: 'Old list', icon: '' };
  public static readonly conversionConfig = {
    export: (data: { items: Array<{ content: string }> }): string => data.items.map(item => item.content).join('\n'),
    import: (text: string): { items: Array<{ content: string }> } => ({ items: text.split('\n').map(content => ({ content })) }),
  };

  private readonly data: { items: Array<{ content: string }> };

  constructor({ data }: { data: { items: Array<{ content: string }> } }) {
    this.data = data;
  }

  public render(): HTMLElement {
    return document.createElement('ul');
  }

  public save(): { items: Array<{ content: string }> } {
    return this.data;
  }
}

const opened: { editor?: Core; holder?: HTMLElement } = {};

const P = (id: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text: id }, ...(parent === undefined ? {} : { parent }) });
const LIST = (parent?: string): OutputBlockData =>
  ({ id: 'l', type: 'old', data: { items: [{ content: 'one' }, { content: 'two' }] }, ...(parent === undefined ? {} : { parent }) });

const boot = async (blocks: OutputBlockData[]): Promise<Core> => {
  const editor = new Core({
    holder: opened.holder,
    i18n: { locale: 'en' },
    tools: { paragraph: Paragraph, toggle: ToggleItem, callout: CalloutTool, table: Table, old: OldList },
    data: { blocks },
  });

  opened.editor = editor;
  await editor.isReady;

  return editor;
};

const row = (name: string): Promise<HTMLElement> => vi.waitFor(() => {
  const found = document.querySelector<HTMLElement>(`[data-blok-item-name="${name}"]`);

  if (found === null) {
    throw new Error(`no row ${name} among ${[...document.querySelectorAll('[data-blok-item-name]')].map(item => item.getAttribute('data-blok-item-name')).join(' ')}`);
  }

  return found;
});

/** Each block as "parent/id", in order; a new line is named by its text. */
const outline = (editor: Core, known: string[]): string[] => editor.moduleInstances.BlockManager.blocks
  .map(block => `${block.parentId ?? ''}/${known.includes(block.id) ? block.id : `${block.holder.textContent ?? ''}`}`);

beforeEach(() => {
  vi.clearAllMocks();
  opened.holder = document.createElement('div');
  document.body.appendChild(opened.holder);
});

afterEach(() => {
  opened.editor?.moduleInstances.UI.destroy();
  opened.holder?.remove();
  delete opened.editor;
  delete opened.holder;
  vi.restoreAllMocks();
});

describe('a list of several items turned into text from its menu', () => {
  it.each<{ where: string; blocks: OutputBlockData[]; order: string[] }>([
    {
      where: 'a toggle',
      blocks: [{ id: 't', type: 'toggle', data: { text: 't', isOpen: true }, content: ['a', 'l', 'b'] }, P('a', 't'), LIST('t'), P('b', 't'), P('z')],
      order: ['/t', 't/a', 't/one', 't/two', 't/b', '/z'],
    },
    {
      where: 'a toggle, as its first line',
      blocks: [{ id: 't', type: 'toggle', data: { text: 't', isOpen: true }, content: ['l', 'b'] }, LIST('t'), P('b', 't'), P('z')],
      order: ['/t', 't/one', 't/two', 't/b', '/z'],
    },
    {
      where: 'a callout, as its last line',
      blocks: [{ id: 'c', type: 'callout', data: {}, content: ['a', 'l'] }, P('a', 'c'), LIST('c'), P('z')],
      order: ['/c', 'c/a', 'c/one', 'c/two', '/z'],
    },
    { where: 'the top level', blocks: [P('a'), LIST(), P('z')], order: ['/a', '/one', '/two', '/z'] },
    { where: 'the top level, under a toggle', blocks: [{ id: 't', type: 'toggle', data: { text: 't', isOpen: true }, content: ['a'] }, P('a', 't'), LIST(), P('z')], order: ['/t', 't/a', '/one', '/two', '/z'] },
  ])('keeps the new lines in its place, in $where', async ({ blocks, order }) => {
    const editor = await boot(blocks);
    const { BlockManager, BlockSettings, Saver } = editor.moduleInstances;

    await BlockSettings.open(BlockManager.getBlockById('l'));
    (await row('convert-to')).click();
    (await row('paragraph')).click();
    await vi.waitFor(() => {
      expect(BlockManager.getBlockById('l')).toBeUndefined();
      expect(BlockManager.blocks).toHaveLength(order.length);
    });

    expect(outline(editor, blocks.map(({ id }) => id ?? ''))).toEqual(order);
    // Throws when the order and the parents do not fit.
    await expect(Saver.save()).resolves.toBeDefined();
  });
});
