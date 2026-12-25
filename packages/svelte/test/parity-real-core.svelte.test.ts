import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import type { CreateSvelteBlockSpec } from '../src/block-types.js';
import type { BlokEditorProps } from '../src/types.js';
import { Database, DatabaseRow } from '../../../src/tools';
import { Paragraph } from '../../../src/tools/paragraph';
import { createSvelteBlock } from '../src/createSvelteBlock.js';
import { BlocksProbe, BlokEditor, ListBlock, ViewBlock, type ListData } from './fixtures/components.js';
import { cleanup, renderComponent, settle } from './fixtures/harness.svelte.js';

const List = createSvelteBlock<ListData>({
  type: 'rows',
  propSchema: { rows: { default: [] } },
  component: ListBlock,
  viewComponent: ViewBlock as unknown as CreateSvelteBlockSpec<ListData>['viewComponent'],
  validate: (_context, data) => data.rows.length > 0,
});
const tools: BlokEditorProps['tools'] = {
  paragraph: Paragraph,
  rows: List,
  database: Database,
  'database-row': DatabaseRow,
} as BlokEditorProps['tools'];

const start = async (data: OutputData) => {
  const view = renderComponent(BlokEditor, { tools, data });

  await vi.waitFor(() => expect(view.app.instance()).not.toBeNull(), { timeout: 10_000 });
  await settle();
  const editor = view.app.instance();

  if (editor === null) {
    throw new Error('not ready');
  }

  return { editor, view, blocks: renderComponent(BlocksProbe, { editor, parent: null }).app.blocks() };
};

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('useBlocks writes with $state values', () => {
  it('saves each edit of one list the host keeps changing in place', async () => {
    const { editor, blocks } = await start({ blocks: [{ id: 'list', type: 'rows', data: { rows: [] } }] });
    const rows = $state([{ name: 'one' }]);

    blocks.update('list', { rows });
    await settle();
    rows.push({ name: 'two' });
    blocks.update('list', { rows });
    await settle();

    const saved = await editor.save();

    expect(saved.blocks[0].data).toEqual({ rows: [{ name: 'one' }, { name: 'two' }] });
    expect(() => structuredClone(saved)).not.toThrow();
  }, 30_000);

  it('saves a database made of $state values', async () => {
    const { editor, blocks } = await start({ blocks: [{ id: 'p', type: 'paragraph', data: { text: 'p' } }] });
    const data = $state({
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'] }],
      activeViewId: 'v',
    });

    blocks.insert({ id: 'db', type: 'database', data });
    data.title = 'changed later';
    await settle();

    const saved = await editor.save();

    expect(() => structuredClone(saved)).not.toThrow();
    expect(saved.blocks.find(({ id }) => id === 'db')?.data).toMatchObject({ title: 'Tasks', schema: [{ id: 't', name: 'Name' }] });
  }, 30_000);

  it('keeps a later edit of the host out of what it inserted', async () => {
    const { editor, blocks } = await start({ blocks: [{ id: 'p', type: 'paragraph', data: { text: 'p' } }] });
    const data = $state({ rows: [{ name: 'one' }] });

    blocks.insert({ id: 'one', type: 'rows', data });
    blocks.insertMany([{ id: 'many', type: 'rows', data }]);
    blocks.insertTree({ id: 'tree', type: 'rows', data });
    data.rows[0].name = 'changed later';
    await settle();

    const saved = await editor.save();

    expect(() => structuredClone(saved)).not.toThrow();
    expect(saved.blocks.filter(({ type }) => type === 'rows').map((block) => block.data)).toEqual(
      Array.from({ length: 3 }, () => ({ rows: [{ name: 'one' }] }))
    );
  }, 30_000);
});

describe('a Svelte block in the real core', () => {
  it('stays out of the saved document when validate says so', async () => {
    const { editor } = await start({
      blocks: [{ id: 'empty', type: 'rows', data: { rows: [] } }, { id: 'full', type: 'rows', data: { rows: [{ name: 'one' }] } }],
    });

    expect((await editor.save()).blocks.map(({ id }) => id)).toEqual(['full']);
  }, 30_000);

  it('swaps in viewComponent and back through setReadOnly()', async () => {
    const { view } = await start({ blocks: [{ id: 'full', type: 'rows', data: { rows: [{ name: 'one' }] } }] });
    const drawn = (): boolean[] => ['.push', '.read-view'].map((selector) => view.target.querySelector(selector) !== null);

    expect(drawn()).toEqual([true, false]);
    expect(await view.app.setReadOnly()).toBe(true);
    await settle();
    expect(drawn()).toEqual([false, true]);
    expect(await view.app.setReadOnly()).toBe(false);
    await settle();
    expect(drawn()).toEqual([true, false]);
  }, 30_000);

  it('goes with clear(), and the same data brings it back', async () => {
    const data: OutputData = { blocks: [{ id: 'full', type: 'rows', data: { rows: [{ name: 'one' }] } }] };
    const { view } = await start(data);

    await view.app.clear();
    await settle();
    expect(view.target.querySelector('.push')).toBeNull();
    view.set({ data: { ...data } });
    await vi.waitFor(() => expect(view.target.querySelector('.push')).not.toBeNull());
  }, 30_000);
});
