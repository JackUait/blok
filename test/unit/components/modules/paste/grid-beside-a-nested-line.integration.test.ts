import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { CalloutTool } from '../../../../../src/tools/callout';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { Table } from '../../../../../src/tools/table';
import { buildClipboardHtml } from '../../../../../src/tools/table/table-cell-clipboard';
import { ToggleItem } from '../../../../../src/tools/toggle';
import type { OutputBlockData } from '../../../../../types';

const opened: { editor?: Core; holder?: HTMLElement } = {};

const P = (id: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text: id }, ...(parent === undefined ? {} : { parent }) });

const boot = async (blocks: OutputBlockData[]): Promise<Core> => {
  const editor = new Core({
    holder: opened.holder,
    tools: { paragraph: Paragraph, toggle: ToggleItem, callout: CalloutTool, table: Table },
    data: { blocks },
  });

  opened.editor = editor;
  await editor.isReady;

  return editor;
};

const paste = async (editor: Core, id: string, clipboard: Record<string, string>): Promise<void> => {
  const line = Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-id="${id}"] *`))
    .find(element => element.contentEditable === 'true');

  if (line === undefined) {
    throw new Error(`no text in ${id}`);
  }
  // jsdom does not reflect the property to the attribute; a browser does.
  line.setAttribute('contenteditable', 'true');
  line.focus();
  window.getSelection()?.selectAllChildren(line);
  window.getSelection()?.collapseToEnd();
  line.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
    clipboardData: { getData: (type: string): string => clipboard[type] ?? '', types: Object.keys(clipboard), files: [], items: [] },
  }));
  await vi.waitFor(() => {
    expect(editor.moduleInstances.BlockManager.blocks.some(block => block.name === 'table')).toBe(true);
  });
  await new Promise(resolve => {
    setTimeout(resolve, 60);
  });
};

/** Each block outside the pasted table as "parent/id", in order. */
const outline = (editor: Core): string[] => {
  const { blocks } = editor.moduleInstances.BlockManager;
  const table = blocks.find(block => block.name === 'table');

  return blocks.filter(block => block.parentId !== table?.id)
    .map(block => `${block.parentId ?? ''}/${block === table ? 'table' : block.id}`);
};

const cell = (text: string): { blocks: Array<{ tool: string; data: Record<string, unknown> }> } =>
  ({ blocks: [{ tool: 'paragraph', data: { text } }] });

const GRID = { 'text/plain': 'one\ttwo\nthree\tfour' };
const CELLS = {
  'text/html': buildClipboardHtml({ rows: 1, cols: 2, cells: [[cell('one'), cell('two')]] }),
  'text/plain': 'one\ttwo',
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

describe.each([
  { what: 'a grid of text', clipboard: GRID },
  { what: 'copied table cells', clipboard: CELLS },
])('$what pasted in a line with text', ({ clipboard }) => {
  it.each<{ where: string; at: string; blocks: OutputBlockData[]; order: string[] }>([
    {
      where: 'a toggle', at: 'a',
      blocks: [{ id: 't', type: 'toggle', data: { text: 't', isOpen: true }, content: ['a', 'b'] }, P('a', 't'), P('b', 't'), P('z')],
      order: ['/t', 't/a', 't/table', 't/b', '/z'],
    },
    {
      where: 'a callout', at: 'a',
      blocks: [{ id: 'c', type: 'callout', data: {}, content: ['a', 'b'] }, P('a', 'c'), P('b', 'c'), P('z')],
      order: ['/c', 'c/a', 'c/table', 'c/b', '/z'],
    },
    {
      where: 'a line with a line of its own', at: 'y',
      blocks: [{ ...P('y'), content: ['a'] }, P('a', 'y'), P('z')],
      order: ['/y', 'y/a', '/table', '/z'],
    },
    { where: 'the top level', at: 'y', blocks: [P('y'), P('z')], order: ['/y', '/table', '/z'] },
  ])('puts the table after the line, in $where', async ({ at, blocks, order }) => {
    const editor = await boot(blocks);

    await paste(editor, at, clipboard);

    expect(outline(editor)).toEqual(order);
    // Throws when the order and the parents do not fit.
    await expect(editor.moduleInstances.Saver.save()).resolves.toBeDefined();
  });
});
