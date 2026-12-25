/**
 * What only a whole editor shows of the blocks API and of a Solid block. The
 * switch to `viewComponent` is in `solid-block-real-core.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
import { createSolidBlock } from '../src/createSolidBlock';
import { solid } from '../src/solid-runtime';
import type { BlokEditorProps } from '../src/types';
import { useBlocks } from '../src/useBlocks';
import { ListBlock, type ListData } from './fixtures/components';
import { cleanup, renderView, settle } from './fixtures/harness';
import { makeStore } from './fixtures/make-store';
import { startEditor } from './fixtures/real-editor';

vi.setConfig({ testTimeout: 60_000 });

const List = createSolidBlock<ListData>({
  type: 'rows',
  propSchema: { rows: { default: [] } },
  component: ListBlock,
  validate: (_context, data) => data.rows.length > 0,
});
const tools: BlokEditorProps['tools'] = { paragraph: Paragraph, rows: List };
const listDoc = (): OutputData => ({ blocks: [{ id: 'full', type: 'rows', data: { rows: [{ name: 'one' }] } }] });

const start = async (data: OutputData) => {
  const view = await startEditor({ tools, data });
  const box: { blocks?: ReturnType<typeof useBlocks> } = {};

  renderView(() =>
    solid.component(() => {
      box.blocks = useBlocks(() => view.editor);

      return null;
    }, {})
  );
  if (box.blocks === undefined) {
    throw new Error('no blocks');
  }

  return { ...view, blocks: box.blocks };
};

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('useBlocks writes with store values', () => {
  it('saves each edit of one list the host keeps changing in place', async () => {
    const { editor, blocks } = await start({ blocks: [{ id: 'list', type: 'rows', data: { rows: [] } }] });
    const live = makeStore({ rows: [{ name: 'one' }] });
    const update = async (): Promise<void> => {
      solid.untrack(() => blocks.update('list', { rows: live.store.rows }));
      await settle();
    };

    await update();
    live.edit((draft) => {
      draft.rows.push({ name: 'two' });
    });
    solid.settle();
    await update();

    const saved = await editor.save();

    expect(saved.blocks[0].data).toEqual({ rows: [{ name: 'one' }, { name: 'two' }] });
    expect(() => structuredClone(saved)).not.toThrow();
  });

  it('keeps a later edit of the host out of what it inserted', async () => {
    const { editor, blocks } = await start({ blocks: [{ id: 'p', type: 'paragraph', data: { text: 'p' } }] });
    const live = makeStore({ rows: [{ name: 'one' }] });

    solid.untrack(() => {
      blocks.insert({ id: 'one', type: 'rows', data: live.store });
      blocks.insertMany([{ id: 'many', type: 'rows', data: live.store }]);
      blocks.insertTree({ id: 'tree', type: 'rows', data: live.store });
    });
    live.edit((draft) => {
      Object.assign(draft.rows[0], { name: 'changed later' });
    });
    await settle();

    const saved = await editor.save();

    expect(() => structuredClone(saved)).not.toThrow();
    expect(saved.blocks.filter(({ type }) => type === 'rows').map((block) => block.data)).toEqual(
      Array.from({ length: 3 }, () => ({ rows: [{ name: 'one' }] }))
    );
  });
});

describe('a Solid block in a whole editor', () => {
  it('stays out of the saved document when validate says so', async () => {
    const { editor } = await start({
      blocks: [{ id: 'empty', type: 'rows', data: { rows: [] } }, ...listDoc().blocks],
    });

    expect((await editor.save()).blocks.map(({ id }) => id)).toEqual(['full']);
  });

  it('goes with clear(), and the same data brings it back', async () => {
    const view = await start(listDoc());

    await view.handle.clear();
    await settle();
    expect(view.target.querySelector('li')).toBeNull();
    view.set({ data: listDoc() });
    await vi.waitFor(() => expect(view.target.querySelector('li')?.textContent).toBe('one'));
  });
});
