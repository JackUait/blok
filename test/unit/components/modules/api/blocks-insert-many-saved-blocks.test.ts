import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import { createBlocksApiForEditor } from '../../../../../src/components/utils/blocks-api';
import { Database, DatabaseRow, Paragraph, Table, Toggle } from '../../../../../src/tools';
import type { Blok as BlokType, BlokConfig, OutputBlockData } from '../../../../../types';

const editors: BlokType[] = [];

const boot = async (blocks: OutputBlockData[], config: Partial<BlokConfig> = {}): Promise<BlokType> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const editor = new Blok({
    holder,
    tools: { paragraph: Paragraph, toggle: Toggle, table: Table, database: Database, 'database-row': DatabaseRow },
    data: { blocks },
    ...config,
  });
  const ready = await editor.isReady as unknown as BlokType;

  editors.push(ready);

  return ready;
};

const paragraph = (id: string, parent?: string): OutputBlockData => ({
  id,
  type: 'paragraph',
  data: { text: id },
  ...(parent === undefined ? {} : { parent }),
});

const toggle = (id: string, content: string[]): OutputBlockData => ({
  id,
  type: 'toggle',
  data: { text: id, isOpen: true },
  content,
});

/** save() throws in tests when ids repeat or the tree is broken. */
const savedBlocks = async (editor: BlokType): Promise<OutputBlockData[]> => (await editor.save()).blocks;

const byId = (blocks: OutputBlockData[], id: string | undefined): OutputBlockData | undefined =>
  blocks.find((block) => block.id === id);

describe('re-inserting saved blocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('keeps who created a block and when', async () => {
    const stamp = { createdAt: 5, createdBy: 'ann', createdWith: 'agent-1' };
    const editor = await boot([paragraph('z')], { user: { id: 'bob', name: 'Bob' } });

    createBlocksApiForEditor(editor).insertOutputData([{ ...paragraph('m'), ...stamp }]);

    expect(byId(await savedBlocks(editor), 'm')).toMatchObject(stamp);
  });

  it('keeps ids that are free', async () => {
    const editor = await boot([paragraph('z')]);

    const created = createBlocksApiForEditor(editor).insertOutputData([toggle('p', ['c']), paragraph('c', 'p')]);

    expect(created.map(({ id }) => id)).toEqual(['p', 'c']);
  });

  it('gives a block a new id when its id is already in the document', async () => {
    const editor = await boot([paragraph('a')]);

    const created = createBlocksApiForEditor(editor).insertOutputData([paragraph('a')]);
    const blocks = await savedBlocks(editor);

    expect(created).toHaveLength(1);
    expect(created[0].id).not.toBe('a');
    expect(blocks.map(({ id }) => id)).toEqual(['a', created[0].id]);
  });

  it('keeps the nesting of a copied fragment inside the copy', async () => {
    const fragment = [toggle('p', ['c']), paragraph('c', 'p')];
    const editor = await boot(fragment);

    const [parent, child] = createBlocksApiForEditor(editor).insertOutputData(fragment);
    const blocks = await savedBlocks(editor);

    expect(byId(blocks, 'p')?.content).toEqual(['c']);
    expect(byId(blocks, parent.id)?.content).toEqual([child.id]);
    expect(byId(blocks, child.id)?.parent).toBe(parent.id);
  });

  it('undo takes the copy away and leaves the original as it was', async () => {
    const fragment = [toggle('p', ['c']), paragraph('c', 'p')];
    const editor = await boot(fragment);
    const before = await savedBlocks(editor);

    createBlocksApiForEditor(editor).insertOutputData(fragment);
    expect(await savedBlocks(editor)).toHaveLength(4);
    editor.history.undo();

    await vi.waitFor(async () => expect(await savedBlocks(editor)).toEqual(before));
  });

  it('keeps both copies apart when one batch holds a fragment twice', async () => {
    const fragment = [toggle('p', ['c']), paragraph('c', 'p')];
    const editor = await boot([paragraph('z')]);

    const created = createBlocksApiForEditor(editor).insertOutputData([...fragment, ...fragment]);
    const blocks = await savedBlocks(editor);

    expect(created.map(({ parentId }) => parentId)).toEqual([null, created[0].id, null, created[2].id]);
    expect(new Set(blocks.map(({ id }) => id)).size).toBe(5);
  });

  it('still nests a new block under a parent that is only in the document', async () => {
    const editor = await boot([toggle('p', ['c']), paragraph('c', 'p')]);

    const [copy] = createBlocksApiForEditor(editor).insertOutputData([paragraph('c', 'p')]);

    expect(copy.parentId).toBe('p');
    expect(byId(await savedBlocks(editor), 'p')?.content).toEqual(expect.arrayContaining(['c', copy.id]));
  });

  it('points the cells of a copied table at the copied cell blocks', async () => {
    const table: OutputBlockData = {
      id: 't',
      type: 'table',
      data: { withHeadings: false, content: [[{ blocks: ['c'] }]] },
      content: ['c'],
    };
    const editor = await boot([table, paragraph('c', 't'), paragraph('z')]);

    const [copy] = createBlocksApiForEditor(editor).insertOutputData([table, paragraph('c', 't')]);
    const blocks = await savedBlocks(editor);
    const copiedCell = blocks.find(({ parent }) => parent === copy.id);

    expect(copiedCell?.data).toEqual(byId(blocks, 'c')?.data);
    expect(byId(blocks, copy.id)?.data).toMatchObject({ content: [[{ blocks: [copiedCell?.id] }]] });
    expect(byId(blocks, 't')?.data).toMatchObject({ content: [[{ blocks: ['c'] }]] });
  });

  it('gives a copied database its own view ids and row order', async () => {
    const database: OutputBlockData = {
      id: 'db',
      type: 'database',
      data: {
        title: 'Tasks',
        schema: [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }],
        views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['title'], rowOrder: { r: 'a0' } }],
        activeViewId: 'v',
      },
      content: ['r'],
    };
    const row: OutputBlockData = { id: 'r', type: 'database-row', data: { properties: { title: 'One' }, position: 'a0' }, parent: 'db' };
    const editor = await boot([database, row]);

    const created = createBlocksApiForEditor(editor).insertOutputData([database, row]);
    const copy = byId(await savedBlocks(editor), created[0].id);
    const [view] = copy?.data.views as Array<{ id: string; rowOrder?: Record<string, string> }>;

    expect(view.id).not.toBe('v');
    expect(copy?.data.activeViewId).toBe(view.id);
    expect(Object.keys(view.rowOrder ?? {})).toEqual([created[1].id]);
  });
});
