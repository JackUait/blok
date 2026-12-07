/**
 * A Vue container that renders `h(BlockChildren)` only while open must give its
 * children back after collapse then expand, and must still save while
 * collapsed. Boots the REAL core.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineComponent, h } from 'vue';
import { mount } from '@vue/test-utils';
import { BlokEditor, createVueBlock } from '../../../packages/vue/src';
import type { Blok, OutputData, OutputBlockData } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
import { Table } from '../../../src/tools/table/index';

interface FoldData { open: boolean }

const Fold = createVueBlock<FoldData>({
  type: 'fold',
  propSchema: { open: { default: true } },
  setup({ data, commit, BlockChildren }) {
    return () => h('div', [
      h('button', { type: 'button', 'data-testid': 'fold-btn', onClick: () => commit({ open: !data.value.open }) }, 'fold'),
      data.value.open ? h(BlockChildren) : null,
    ]);
  },
});

const TOOLS = { paragraph: { class: Paragraph }, table: { class: Table }, fold: Fold };

const TABLE_DOC: OutputData = { blocks: [
  { id: 'f', type: 'fold', data: { open: true }, content: ['t'] },
  { id: 't', type: 'table', parent: 'f', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] }, content: ['a', 'b'] },
  { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
  { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
] as OutputBlockData[] };

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const cellTexts = (root: Element): string[] =>
  Array.from(root.querySelectorAll('[data-blok-table-cell]')).map((c) => (c.textContent ?? '').trim());

const unmounts: Array<() => void> = [];

const boot = async (doc: OutputData): Promise<{ editor: Blok; root: Element; toggle: () => Promise<void> }> => {
  const holder: { current: Blok | null } = { current: null };
  const Host = defineComponent({
    setup() {
      return () => h(BlokEditor, {
        tools: TOOLS,
        data: doc,
        onReady: (e: unknown) => {
          holder.current = e as Blok;
        },
      });
    },
  });
  const wrapper = mount(Host, { attachTo: document.body });

  unmounts.push(() => wrapper.unmount());

  const start = Date.now();

  while (holder.current === null && Date.now() - start < 5000) {
    await wait(20);
  }
  await wait(300);

  const editor = holder.current;

  if (editor === null) {
    throw new Error('editor did not boot');
  }

  const root = wrapper.element as Element;

  return {
    editor,
    root,
    toggle: async () => {
      root.querySelector<HTMLButtonElement>('[data-testid="fold-btn"]')?.click();
      await wait(300);
    },
  };
};

describe('children of a collapsible Vue container (real core)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    unmounts.splice(0).forEach((unmount) => unmount());
    await wait(0);
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('shows a child table again after collapse then expand', async () => {
    const { root, toggle, editor } = await boot(TABLE_DOC);

    expect(cellTexts(root)).toStrictEqual(['A', 'B']);

    await toggle();
    expect(cellTexts(root)).toStrictEqual([]);
    await toggle();

    expect(cellTexts(root)).toStrictEqual(['A', 'B']);
    expect((await editor.save()).blocks.map((b) => b.id)).toStrictEqual(['f', 't', 'a', 'b']);
  });

  it('saves every block while collapsed in a development build', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { toggle, editor } = await boot(TABLE_DOC);

    await toggle();

    const saved = await editor.save();

    expect(saved.blocks.map((b) => b.id)).toStrictEqual(['f', 't', 'a', 'b']);
  });
});
