import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blok, BlockAPI, OutputBlockData, OutputData } from '@/types';
import type { UseBlocksApi } from '@bloklabs/core/adapters';
import type { BlokEditorProps } from '../src/types.js';
import { Paragraph } from '../../../src/tools/paragraph';
import { Table } from '../../../src/tools/table/index';
import { createSvelteBlock } from '../src/createSvelteBlock.js';
import { createSvelteInlineTool } from '../src/createSvelteInlineTool.js';
import {
  BlokEditor,
  ContainerBlock,
  CounterBlock,
  EffectHost,
  InlineIcon,
  ToolIcon,
  ToolTitle,
  type ContainerData,
  type CounterData,
} from './fixtures/components.js';
import { cleanup, renderComponent, settle } from './fixtures/harness.svelte.js';

/** The tool factories against the real core, no mocks. */
const onCreated = vi.fn((block: BlockAPI): string => block.id);
const Counter = createSvelteBlock<CounterData>({
  type: 'counter',
  toolbox: { title: ToolTitle, titleKey: 'counter', icon: ToolIcon },
  propSchema: { count: { default: 0 }, label: { default: 'n' } },
  component: CounterBlock,
  statics: { conversionConfig: { export: 'label', import: 'label' } },
  onCreated,
});
const Box = createSvelteBlock<ContainerData>({
  type: 'box',
  toolbox: { title: 'Box' },
  propSchema: { open: { default: true }, mark: { default: 'a' } },
  component: ContainerBlock,
  statics: { ownsChildren: true, conversionConfig: { export: 'mark', import: 'mark' } },
});
const Marker = createSvelteInlineTool({
  type: 'marker', component: InlineIcon, mark: { tag: 'mark', className: 'hl' },
});
const tools: BlokEditorProps['tools'] = {
  paragraph: Paragraph, table: Table, counter: Counter, box: Box, marker: Marker,
};
const paragraph = (id: string, parent?: string): OutputBlockData => ({
  id, type: 'paragraph', data: { text: id }, ...(parent === undefined ? {} : { parent }),
});
const boxDoc = (): OutputData => ({
  blocks: [{ id: 'box', type: 'box', data: {}, content: ['a', 'b'] }, paragraph('a', 'box'), paragraph('b', 'box'), paragraph('c')],
});

const start = async (props: BlokEditorProps) => {
  const view = renderComponent(BlokEditor, { tools, ...props });

  await vi.waitFor(() => expect(view.app.instance()).not.toBeNull(), { timeout: 10_000 });
  await settle();
  const editor = view.app.instance();

  if (editor === null) {
    throw new Error('not ready');
  }

  return { view, editor };
};

const slotIds = (root: Element, box = 'box'): (string | null)[] =>
  [...(root.querySelector(`[data-blok-id="${box}"] [data-blok-nested-blocks]`)?.children ?? [])].map((el) =>
    el.getAttribute('data-blok-id')
  );
const step = (root: Element, id: string): string | null | undefined =>
  root.querySelector(`[data-blok-id="${id}"]`)?.getAttribute('data-step-index');
const press = async (root: Element, selector: string): Promise<void> => {
  root.querySelector<HTMLElement>(selector)?.click();
  await settle();
};
const savedIds = async (editor: Blok): Promise<(string | undefined)[]> =>
  (await editor.save()).blocks.map(({ id }) => id);

afterEach(async () => {
  await cleanup();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('a Svelte block in the real core', () => {
  it('is drawn, edited and saved', async () => {
    const { view, editor } = await start({ data: { blocks: [{ id: 'n', type: 'counter', data: { count: 1 } }] } });

    expect(view.target.querySelector('.view')?.textContent).toBe('n:1');
    await press(view.target, '.add');

    expect((await editor.save()).blocks[0].data).toEqual({ count: 2, label: 'n' });
    expect(onCreated).not.toHaveBeenCalled();
  }, 30_000);

  it('updates in place and switches to read-only without a new mount', async () => {
    const { view, editor } = await start({ data: { blocks: [{ id: 'n', type: 'counter', data: {} }] } });
    const node = view.target.querySelector<HTMLElement>('.view');

    await editor.blocks.update('n', { count: 5 });
    view.set({ readOnly: true });
    await vi.waitFor(() => expect(node?.dataset.readOnly).toBe('true'));

    expect(node?.textContent).toBe('n:5');
    expect(node?.isConnected).toBe(true);
  }, 30_000);

  it('gets its own text direction once the component is drawn', async () => {
    const { view, editor } = await start({
      data: { blocks: [{ id: 'n', type: 'counter', data: { label: 'مرحبا' } }] },
    });
    const content = view.target.querySelector('[data-blok-id="n"] [data-blok-element-content]');

    expect(content?.getAttribute('dir')).toBe('rtl');
    await editor.blocks.update('n', { label: 'Hello' });
    await settle();
    expect(content?.getAttribute('dir')).not.toBe('rtl');
  }, 30_000);

  it('tells onCreated about an insert', async () => {
    const { editor } = await start({ data: { blocks: [paragraph('c')] } });

    editor.blocks.insert('counter');
    await settle();

    expect(onCreated).toHaveBeenCalledTimes(1);
  }, 30_000);

  it('gets a new tool config in place', async () => {
    const withAccent = (accent: string): BlokEditorProps['tools'] => ({ ...tools, counter: { class: Counter, accent } });
    const { view } = await start({
      tools: withAccent('red'), data: { blocks: [{ id: 'n', type: 'counter', data: {} }] },
    });
    const node = view.target.querySelector<HTMLElement>('.view');

    expect(node?.dataset.accent).toBe('red');
    view.set({ tools: withAccent('blue') });
    await settle();

    expect(node?.dataset.accent).toBe('blue');
  }, 30_000);
});

describe('a Svelte container in the real core', () => {
  it('shows and marks its children after a load', async () => {
    const { view, editor } = await start({ data: boxDoc() });

    expect(slotIds(view.target)).toEqual(['a', 'b']);
    expect([step(view.target, 'a'), step(view.target, 'b')]).toEqual(['0', '1']);
    expect(await savedIds(editor)).toEqual(['box', 'a', 'b', 'c']);
  }, 30_000);

  it('follows an insert, a removal and a move without a change of its own data', async () => {
    const { view, editor } = await start({ data: boxDoc() });

    editor.blocks.insertInsideParent('box', 0);
    await settle();
    expect(slotIds(view.target)).toHaveLength(3);
    expect(step(view.target, 'b')).toBe('2');

    editor.blocks.setBlockParent('b', null);
    await settle();
    expect(slotIds(view.target)).not.toContain('b');
    expect(step(view.target, 'b')).toBeNull();

    await editor.blocks.delete(editor.blocks.getBlockIndex('a'));
    await settle();
    expect(slotIds(view.target)).toHaveLength(1);
  }, 30_000);

  it.each([
    ['useBlocks', (blocks: UseBlocksApi) => void blocks.insert({ type: 'paragraph', parentId: 'box' })],
    ['the editor', (_blocks: UseBlocksApi, editor: Blok) => void editor.blocks.insertInsideParent('box', 1)],
  ] as const)('takes a child that a $effect adds through %s, once', async (_name, add) => {
    const view = renderComponent(EffectHost, { tools, data: boxDoc(), write: null });
    const editor = (): Blok | null => view.app.editor()?.instance() ?? null;

    await vi.waitFor(() => expect(editor()).not.toBeNull(), { timeout: 10_000 });
    await settle();
    const write = vi.fn((blocks: UseBlocksApi) => {
      const current = editor();

      // The limit ends the loop of a broken build.
      if (current !== null && write.mock.calls.length < 5) {
        add(blocks, current);
      }
    });

    view.set({ write });
    await settle();
    expect(write).toHaveBeenCalledTimes(1);
    expect(slotIds(view.target)).toHaveLength(3);
  }, 20_000);

  it('marks its children again after undo and redo of a new order', async () => {
    const { view, editor } = await start({ data: boxDoc() });
    const steps = (): (string | null | undefined)[] => slotIds(view.target).map((id) => step(view.target, String(id)));

    editor.blocks.moveTo('b', { parentId: 'box', position: 'start' });
    await vi.waitFor(() => expect([slotIds(view.target), steps()]).toEqual([['b', 'a'], ['0', '1']]));
    editor.history.undo();
    await vi.waitFor(() => expect([slotIds(view.target), steps()]).toEqual([['a', 'b'], ['0', '1']]));
    editor.history.redo();
    await vi.waitFor(() => expect([slotIds(view.target), steps()]).toEqual([['b', 'a'], ['0', '1']]));
  }, 20_000);

  it('has its children again after undo and redo of a removal', async () => {
    const { view, editor } = await start({ data: boxDoc() });

    await editor.blocks.delete(editor.blocks.getBlockIndex('a'));
    await settle();
    expect(slotIds(view.target)).toEqual(['b']);
    editor.history.undo();
    await vi.waitFor(() => expect(slotIds(view.target)).toEqual(['a', 'b']));
    await vi.waitFor(() => expect(step(view.target, 'b')).toBe('1'));
    editor.history.redo();
    await vi.waitFor(() => expect(slotIds(view.target)).toEqual(['b']));
  }, 30_000);

  it('has its children again after undo of a turn-into', async () => {
    const { view, editor } = await start({ data: boxDoc() });

    await editor.blocks.convert('box', 'counter');
    await settle();
    expect(view.target.querySelector('.fold')).toBeNull();
    editor.history.undo();
    await vi.waitFor(() => expect(slotIds(view.target)).toEqual(['a', 'b']));

    expect([step(view.target, 'a'), step(view.target, 'b')]).toEqual(['0', '1']);
    expect(await savedIds(editor)).toEqual(['box', 'a', 'b', 'c']);
  }, 30_000);

  it('shows a child table again after a fold and an unfold, and saves while folded', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { view, editor } = await start({
      data: {
        blocks: [
          { id: 'box', type: 'box', data: {}, content: ['t'] },
          { id: 't', type: 'table', parent: 'box', content: ['a', 'b'], data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] } },
          paragraph('a', 't'),
          paragraph('b', 't'),
        ],
      },
    });
    const cells = (): string[] =>
      [...view.target.querySelectorAll('[data-blok-table-cell]')].map((cell) => (cell.textContent ?? '').trim());

    await vi.waitFor(() => expect(cells()).toEqual(['a', 'b']));
    await press(view.target, '.fold');
    expect(cells()).toEqual([]);
    expect(await savedIds(editor)).toEqual(['box', 't', 'a', 'b']);
    await press(view.target, '.fold');
    expect(cells()).toEqual(['a', 'b']);
  }, 30_000);
});
