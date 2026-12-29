/**
 * Text in an open cell editor is not in the document yet. When a page takes the
 * place of what is around the cell, that text must not go away with it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import type { BlockToolAdapter } from '../../../../src/components/tools/block';
import { Toggle } from '../../../../src/tools';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import { PageTool } from '../../../../src/tools/page';
import { turnIntoPage } from '../../../../src/tools/page/turn-into-page';
import { Paragraph } from '../../../../src/tools/paragraph';
import type { API, OutputBlockData, OutputData } from '../../../../types';

type Runtime = API & { isReady: Promise<unknown>; destroy: () => void; save: () => Promise<OutputData> };

const VIEW = { id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['n'] };
const BLOCKS: OutputBlockData[] = [
  { id: 'above', type: 'paragraph', data: { text: 'above' } },
  { id: 'fold', type: 'toggle', data: { text: 'Plans', isOpen: true }, content: ['db'] },
  { id: 'db', type: 'database', parent: 'fold', content: ['r1', 'r2'], data: {
    title: 'Tasks',
    schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, { id: 'n', name: 'Notes', type: 'text', position: 'a1' }],
    views: [VIEW],
    activeViewId: 'v',
  } },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One', n: 'old' }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two' }, position: 'a1' } },
];

/** The database stays; only the linked view of it leaves with its toggle. */
const LINKED: OutputBlockData[] = [
  ...BLOCKS.filter(({ id }) => id !== 'fold').map((block) => {
    const { parent, ...rest } = block;

    return parent === 'fold' ? rest : block;
  }),
  { id: 'fold', type: 'toggle', data: { text: 'Plans', isOpen: true }, content: ['view'] },
  { id: 'view', type: 'database', parent: 'fold', data: {
    title: '', schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], views: [{ ...VIEW, id: 'lv' }], activeViewId: 'lv', source: { databaseId: 'db' },
  } },
];

const running: { editor?: Runtime; holder?: HTMLDivElement } = {};

const quiet = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  await new Promise((resolve) => setTimeout(resolve, 60));
};

const field = (): HTMLTextAreaElement | null =>
  document.querySelector<HTMLTextAreaElement>('[data-blok-database-cell-editor] [data-blok-database-cell-input]');

const type = (rowId: string, text: string, inside = ''): void => {
  running.holder?.querySelector(`${inside} [data-blok-database-table-row][data-row-id="${rowId}"] [role="gridcell"][data-property-id="n"]`)
    ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const input = field();

  if (input === null) throw new Error('no cell editor');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const press = async (key: string): Promise<void> => {
  field()?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await quiet();
};

/** Opens the editor; the host answers only after `meanwhile` ran. */
const boot = async (meanwhile: () => void, blocks = BLOCKS): Promise<{ editor: Runtime; discard: ReturnType<typeof vi.fn> }> => {
  const discard = vi.fn();
  const create = async (): Promise<{ pageId: string }> => {
    meanwhile();
    await quiet();

    return { pageId: 'made' };
  };
  const editor = new Blok({
    holder: running.holder,
    dataModel: 'hierarchical',
    tools: {
      paragraph: Paragraph,
      toggle: Toggle,
      database: DatabaseTool,
      'database-row': DatabaseRowTool,
      page: { class: PageTool, config: { databasePages: true, createFromMention: true, turnIntoPage: true, create, discard, rename: vi.fn(), search: () => Promise.resolve([]) } },
    },
    data: { blocks: structuredClone(blocks) },
  } as never) as unknown as Runtime;

  running.editor = editor;
  await editor.isReady;
  await quiet();

  return { editor, discard };
};

const notesOf = async (editor: Runtime, rowId: string): Promise<unknown> => {
  const row = (await editor.save()).blocks.find(({ id }) => id === rowId);

  return (row?.data as { properties?: { n?: unknown } } | undefined)?.properties?.n;
};

const toPage: Array<[string, (editor: Runtime) => unknown]> = [
  ['the toggle around it becomes a page', (editor) => {
    const tool = (editor.tools.getBlockTools() as BlockToolAdapter[]).find(({ name }) => name === 'page');

    if (tool === undefined) throw new Error('no page tool');

    return turnIntoPage(editor, tool, 'fold').catch(() => undefined);
  }],
  ['its row is moved to a page', (editor) => editor.blocks.getById('db')?.call('moveRowToPage', { rowId: 'r1', pageId: 'p', title: 'P' })],
  ['its row is dropped on the page', (editor) => editor.blocks.getById('db')?.call('dropRowOnPage', { rowId: 'r1', afterId: 'above' })],
];

describe('a cell that is being typed in', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    running.holder = document.createElement('div');
    document.body.appendChild(running.holder);
  });

  afterEach(() => {
    running.editor?.destroy();
    running.holder?.remove();
    vi.restoreAllMocks();
  });

  it.each(toPage)('keeps its text when %s', async (_name, act) => {
    const { editor, discard } = await boot(() => type('r1', 'half a word'));

    await act(editor);
    // `call` does not wait for the tool.
    for (let i = 0; i < 4; i++) await quiet();

    expect(field()?.value).toBe('half a word');
    expect(discard.mock.calls).toEqual([['made']]);
    await press('Enter');
    expect(await notesOf(editor, 'r1')).toBe('half a word');
  }, 30_000);

  it('in a linked view keeps its text when the toggle around the view becomes a page', async () => {
    const { editor, discard } = await boot(() => type('r1', 'half a word', '[data-blok-id="view"]'), LINKED);

    await toPage[0][1](editor);
    await quiet();

    expect(discard.mock.calls).toEqual([['made']]);
    await press('Enter');
    expect(await notesOf(editor, 'r1')).toBe('half a word');
  }, 30_000);

  it.each(toPage.slice(1))('of another row keeps its text when %s', async (_name, act) => {
    const { editor } = await boot(() => type('r2', 'half a word'));

    await act(editor);
    // `call` does not wait for the tool.
    for (let i = 0; i < 4; i++) await quiet();

    expect((await editor.save()).blocks.some(({ id }) => id === 'r1')).toBe(false);
    await press('Enter');
    expect(await notesOf(editor, 'r2')).toBe('half a word');
  }, 30_000);
});
