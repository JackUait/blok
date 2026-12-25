import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '@/types';
import type { BlokEditorProps } from '../src/types.js';
import { Paragraph } from '../../../src/tools/paragraph';
import { createSvelteBlock } from '../src/createSvelteBlock.js';
import {
  BlokEditor,
  ContainerBlock,
  CounterBlock,
  TwoEditors,
  type ContainerData,
  type CounterData,
} from './fixtures/components.js';
import { cleanup, renderComponent, settle } from './fixtures/harness.svelte.js';

/** How many counter components are alive, and the `commit` of each one ever made. */
const counters: { alive: number; commits: ((patch: Partial<CounterData>) => void)[] } = { alive: 0, commits: [] };
const config = {
  onProps: (props: { commit: (patch: Partial<CounterData>) => void }) => {
    counters.alive += 1;
    counters.commits.push(props.commit);
  },
  onGone: () => {
    counters.alive -= 1;
  },
};
const Counter = createSvelteBlock<CounterData>({
  type: 'counter',
  propSchema: { count: { default: 0 }, label: { default: 'n' } },
  component: CounterBlock,
  statics: { conversionConfig: { export: 'label', import: 'label' } },
});
const Box = createSvelteBlock<ContainerData>({
  type: 'box',
  propSchema: { open: { default: true }, mark: { default: 'a' } },
  component: ContainerBlock,
  statics: { ownsChildren: true, conversionConfig: { export: 'mark', import: 'mark' } },
});
const tools: BlokEditorProps['tools'] = { paragraph: Paragraph, box: Box, counter: { class: Counter, ...config } };

const under = (parent?: string): Partial<OutputBlockData> => (parent === undefined ? {} : { parent });
const counter = (id: string, parent?: string): OutputBlockData => ({
  id, type: 'counter', data: { count: 1, label: id }, ...under(parent),
});
const box = (id: string, content: string[], parent?: string): OutputBlockData => ({
  id, type: 'box', data: {}, content, ...under(parent),
});
const nested = (): OutputData => ({
  blocks: [box('out', ['in', 'c']), box('in', ['a', 'b'], 'out'), counter('a', 'in'), counter('b', 'in'), counter('c', 'out'), counter('d')],
});

const slotIds = (root: ParentNode, id: string): (string | null)[] =>
  [...(root.querySelector(`[data-blok-id="${id}"] [data-blok-nested-blocks]`)?.children ?? [])].map((el) =>
    el.getAttribute('data-blok-id')
  );
const texts = (root: ParentNode): (string | null)[] => [...root.querySelectorAll('.view')].map((el) => el.textContent);

const start = async (data: OutputData) => {
  const view = renderComponent(BlokEditor, { tools, data });

  await vi.waitFor(() => expect(view.app.instance()).not.toBeNull(), { timeout: 10_000 });
  await settle();
  const editor = view.app.instance();

  if (editor === null) {
    throw new Error('not ready');
  }

  return { view, editor };
};

beforeEach(() => {
  vi.clearAllMocks();
  counters.alive = 0;
  counters.commits = [];
});

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('block components in the real core', () => {
  it('live as long as their block, in nested containers too', async () => {
    const { view, editor } = await start(nested());
    const expectAll = async (alive: number): Promise<void> => {
      await vi.waitFor(() => expect(counters.alive).toBe(alive));
      await vi.waitFor(() => expect(slotIds(view.target, 'in')).toEqual(['a', 'b']));
    };

    await expectAll(4);
    await editor.blocks.delete(editor.blocks.getBlockIndex('out'));
    await expectAll(4);
    editor.history.undo();
    await expectAll(4);
    await vi.waitFor(() => expect(slotIds(view.target, 'out')).toEqual(['in', 'c']));
    await editor.blocks.convert('d', 'box');
    await expectAll(3);
    editor.history.undo();
    await expectAll(4);
    await editor.render(nested());
    await expectAll(4);
    view.set({ data: { blocks: [counter('only')] } });
    await vi.waitFor(() => expect(counters.alive).toBe(1));
    await view.destroy();
    expect(counters.alive).toBe(0);
  }, 30_000);

  it('stay apart in two editors with the same tools and the same block ids', async () => {
    const doc = (): OutputData => ({ blocks: [box('box', ['in']), counter('in', 'box'), counter('out')] });
    const view = renderComponent(TwoEditors, { tools, first: doc(), second: doc() });

    await vi.waitFor(() => expect(view.app.editors().map((editor) => editor?.instance() ?? null)).not.toContain(null), {
      timeout: 10_000,
    });
    await settle();
    const part = (id: string): Element => view.target.querySelector(`#${id}`) ?? document.createElement('i');

    part('one').querySelector<HTMLElement>('[data-blok-id="out"] .add')?.click();
    await settle();
    expect([texts(part('one')), texts(part('two'))]).toEqual([['in:1', 'out:2'], ['in:1', 'out:1']]);

    view.set({ showFirst: false });
    await settle();
    expect(counters.alive).toBe(2);
    await view.app.editors()[1]?.instance()?.blocks.update('in', { count: 5 });
    await settle();
    expect(texts(part('two'))).toEqual(['in:5', 'out:1']);
    expect(slotIds(part('two'), 'box')).toEqual(['in']);
  }, 30_000);

  it('may commit late, after the block or the editor is gone', async () => {
    const { view, editor } = await start({ blocks: [counter('a'), counter('b')] });

    await editor.blocks.delete(0);
    await settle();
    expect(() => counters.commits[0]({ count: 9 })).not.toThrow();
    expect((await editor.save()).blocks.map(({ id }) => id)).toEqual(['b']);
    await view.destroy();
    expect(() => counters.commits.forEach((commit) => commit({ count: 10 }))).not.toThrow();
  }, 30_000);
});
