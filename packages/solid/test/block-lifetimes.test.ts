/** Solid blocks in `BlokEditor`, on the real core: when they are born, when they go, and which editor they are of. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
import { BlokEditor } from '../src/BlokEditor';
import { createSolidBlock } from '../src/createSolidBlock';
import { solid } from '../src/solid-runtime';
import type { BlokEditorHandle, BlokEditorProps } from '../src/types';
import { ContainerBlock, CounterBlock, type ContainerData, type CounterData } from './fixtures/components';
import { el } from './fixtures/element';
import { cleanup, renderView, settle } from './fixtures/harness';
import { readyEditor, startEditor } from './fixtures/real-editor';

vi.setConfig({ testTimeout: 60_000 });

type Commit = (patch: Partial<CounterData>) => void;

/** How many counter components are alive, and the `commit` of each one ever made. */
const counters: { alive: number; commits: Commit[] } = { alive: 0, commits: [] };
const config = {
  onProps: (props: { commit: Commit }) => {
    counters.alive += 1;
    counters.commits.push(props.commit);
  },
  onGone: () => {
    counters.alive -= 1;
  },
};
const Counter = createSolidBlock<CounterData>({
  type: 'counter',
  propSchema: { count: { default: 0 }, label: { default: 'n' } },
  component: CounterBlock,
  statics: { conversionConfig: { export: 'label', import: 'label' } },
});
const Box = createSolidBlock<ContainerData>({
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
  [...(root.querySelector(`[data-blok-id="${id}"] [data-blok-nested-blocks]`)?.children ?? [])].map((child) =>
    child.getAttribute('data-blok-id')
  );
const texts = (root: ParentNode): (string | null)[] => [...root.querySelectorAll('.view')].map((view) => view.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  counters.alive = 0;
  counters.commits = [];
});

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('block components', () => {
  it('live as long as their block, in nested containers too', async () => {
    const view = await startEditor({ tools, data: nested() });
    const { editor } = view;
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
    view.destroy();
    await settle();
    expect(counters.alive).toBe(0);
  });

  it('stay apart in two editors with the same tools and the same block ids', async () => {
    const doc = (): OutputData => ({ blocks: [box('box', ['in']), counter('in', 'box'), counter('out')] });
    const handles: BlokEditorHandle[] = [];
    const showFirst = solid.cell(true);
    const draw = (id: string): unknown =>
      solid.component(BlokEditor, { id, tools, data: doc(), ref: (handle: BlokEditorHandle) => handles.push(handle) });
    const { target } = renderView(() => el('main', {}, () => [() => (showFirst.get() ? draw('one') : null), draw('two')]));

    expect(handles).toHaveLength(2);
    const editors = [await readyEditor(handles[0]), await readyEditor(handles[1])];
    const part = (id: string): Element => target.querySelector(`#${id}`) ?? document.createElement('i');
    const second = editors.find((editor) => part('two').contains(editor.blocks.getById('in')?.holder ?? null));

    part('one').querySelector<HTMLElement>('[data-blok-id="out"] .add')?.click();
    await settle();
    expect([texts(part('one')), texts(part('two'))]).toEqual([['in:1', 'out:2'], ['in:1', 'out:1']]);

    showFirst.set(false);
    await settle();
    expect(counters.alive).toBe(2);
    await second?.blocks.update('in', { count: 5 });
    await settle();
    expect(texts(part('two'))).toEqual(['in:5', 'out:1']);
    expect(slotIds(part('two'), 'box')).toEqual(['in']);
  });

  it('may commit late, after the block or the editor is gone', async () => {
    const view = await startEditor({ tools, data: { blocks: [counter('a'), counter('b')] } });

    await view.editor.blocks.delete(0);
    await settle();
    expect(() => counters.commits[0]({ count: 9 })).not.toThrow();
    expect((await view.editor.save()).blocks.map(({ id }) => id)).toEqual(['b']);
    view.destroy();
    await settle();
    expect(() => counters.commits.forEach((commit) => commit({ count: 10 }))).not.toThrow();
  });
});
