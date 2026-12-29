import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { CalloutTool } from '../../../../../src/tools/callout';
import { Header } from '../../../../../src/tools/header';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { TabTool } from '../../../../../src/tools/tab';
import { Table } from '../../../../../src/tools/table';
import { TabsTool } from '../../../../../src/tools/tabs';
import { ToggleItem } from '../../../../../src/tools/toggle';
import type { OutputBlockData } from '../../../../../types';

const opened: { editor?: Core; holder?: HTMLElement } = {};

const settle = async (): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, 60);
});

const boot = async (blocks: OutputBlockData[]): Promise<Core> => {
  const editor = new Core({
    holder: opened.holder,
    tools: { paragraph: Paragraph, header: Header, toggle: ToggleItem, callout: CalloutTool, tabs: TabsTool, tab: TabTool, table: Table },
    data: { blocks },
  });

  opened.editor = editor;
  await editor.isReady;
  await settle();

  return editor;
};

const lineOf = (id: string): HTMLElement | null => document.querySelector(`[data-blok-id="${id}"]`);

/** A browser gives a hidden line no focus: the line is the current one, but its keys go to the page. */
const enterOnThePage = async (editor: Core, id: string): Promise<void> => {
  const { BlockManager } = editor.moduleInstances;

  BlockManager.currentBlock = BlockManager.getBlockById(id);
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await settle();
};

const P = (id: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text: id }, ...(parent === undefined ? {} : { parent }) });

/** Each block as "parent/id", in order; the added one is called "new". */
const outline = (editor: Core, before: OutputBlockData[]): string[] => {
  const known = new Set(before.map(block => block.id));
  const name = (id: string): string => (known.has(id) ? id : 'new');

  return editor.moduleInstances.BlockManager.blocks
    .map(block => `${block.parentId === null ? '' : name(block.parentId)}/${name(block.id)}`);
};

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

const toggle = (id: string, isOpen: boolean, content: string[], parent?: string): OutputBlockData =>
  ({ id, type: 'toggle', data: { text: id, isOpen }, content, ...(parent === undefined ? {} : { parent }) });

describe('Enter while the page, not the line, has the focus', () => {
  it.each<{ where: string; at: string; blocks: OutputBlockData[]; order: string[] }>([
    {
      where: 'a line of a folded toggle', at: 'a',
      blocks: [toggle('t', false, ['a', 'b']), P('a', 't'), P('b', 't'), P('z')],
      order: ['/t', 't/a', 't/new', 't/b', '/z'],
    },
    {
      where: 'the last line of a folded toggle', at: 'b',
      blocks: [toggle('t', false, ['a', 'b']), P('a', 't'), P('b', 't'), P('z')],
      order: ['/t', 't/a', 't/b', 't/new', '/z'],
    },
    {
      where: 'a line of a toggle in a folded toggle', at: 'a',
      blocks: [toggle('t', false, ['u', 'b']), toggle('u', false, ['a'], 't'), P('a', 'u'), P('b', 't'), P('z')],
      order: ['/t', 't/u', 'u/a', 'u/new', 't/b', '/z'],
    },
    {
      where: 'a line with lines of its own in a folded toggle', at: 'a',
      blocks: [toggle('t', false, ['a', 'b']), { ...P('a', 't'), content: ['c'] }, P('c', 'a'), P('b', 't'), P('z')],
      order: ['/t', 't/a', 'a/c', 't/new', 't/b', '/z'],
    },
    {
      where: 'a line of a folded toggle heading', at: 'a',
      blocks: [
        { id: 'h', type: 'header', data: { text: 'h', level: 2, isToggleable: true, isOpen: false }, content: ['a', 'b'] },
        P('a', 'h'), P('b', 'h'), P('z'),
      ],
      order: ['/h', 'h/a', 'h/new', 'h/b', '/z'],
    },
    {
      where: 'a line of a tab that is not open', at: 'q',
      blocks: [
        { id: 'tabs', type: 'tabs', data: {}, content: ['t1', 't2'] },
        { id: 't1', type: 'tab', data: { title: 'A' }, parent: 'tabs', content: ['p'] }, P('p', 't1'),
        { id: 't2', type: 'tab', data: { title: 'B' }, parent: 'tabs', content: ['q', 'r'] }, P('q', 't2'), P('r', 't2'),
        P('z'),
      ],
      order: ['/tabs', 'tabs/t1', 't1/p', 'tabs/t2', 't2/q', 't2/new', 't2/r', '/z'],
    },
    {
      where: 'a line of an open toggle', at: 'a',
      blocks: [toggle('t', true, ['a', 'b']), P('a', 't'), P('b', 't'), P('z')],
      order: ['/t', 't/a', 't/new', 't/b', '/z'],
    },
    {
      where: 'a line of a callout', at: 'a',
      blocks: [{ id: 'c', type: 'callout', data: {}, content: ['a', 'b'] }, P('a', 'c'), P('b', 'c'), P('z')],
      order: ['/c', 'c/a', 'c/new', 'c/b', '/z'],
    },
    {
      where: 'the folded toggle itself', at: 't',
      blocks: [toggle('t', false, ['a', 'b']), P('a', 't'), P('b', 't'), P('z')],
      order: ['/t', 't/a', 't/b', '/new', '/z'],
    },
    {
      where: 'a line at the top level', at: 'y',
      blocks: [P('y'), P('z')],
      order: ['/y', '/new', '/z'],
    },
    {
      where: 'a table cell', at: 'a',
      blocks: [
        { id: 'g', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] }, content: ['a', 'b'] },
        P('a', 'g'), P('b', 'g'), P('z'),
      ],
      order: ['/g', 'g/a', 'g/new', 'g/b', '/z'],
    },
    {
      where: 'a line of a folded toggle in a table cell', at: 'a',
      blocks: [
        { id: 'g', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['t'] }, { blocks: ['y'] }]] }, content: ['t', 'y'] },
        toggle('t', false, ['a', 'b'], 'g'), P('a', 't'), P('b', 't'), P('y', 'g'), P('z'),
      ],
      order: ['/g', 'g/t', 't/a', 't/new', 't/b', 'g/y', '/z'],
    },
  ])('puts the new line beside $where', async ({ at, blocks, order }) => {
    const editor = await boot(blocks);

    await enterOnThePage(editor, at);

    expect(outline(editor, blocks)).toEqual(order);
    // Throws when the order and the parents do not fit.
    await expect(editor.moduleInstances.Saver.save()).resolves.toBeDefined();
  });

  it('leaves the toggle folded and the new line hidden', async () => {
    const blocks = [toggle('t', false, ['a', 'b']), P('a', 't'), P('b', 't')];
    const editor = await boot(blocks);

    await enterOnThePage(editor, 'a');
    const added = editor.moduleInstances.BlockManager.getBlockByIndex(2);

    expect(lineOf('t')?.querySelector('[data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open')).toBe('false');
    expect(added?.holder.classList.contains('hidden')).toBe(true);
  });
});
