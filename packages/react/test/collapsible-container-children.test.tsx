/**
 * A React container that renders `<BlockChildren />` only while open must give
 * its children back after collapse then expand, and must still save while
 * collapsed. Boots the REAL core.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor, fireEvent } from '@testing-library/react';
import { BlokEditor, createReactBlock } from '../src';
import type { UseBlokConfig, ReactBlockRenderProps } from '../src';
import type { Blok, OutputData, OutputBlockData } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
import { Table } from '../../../src/tools/table/index';

interface FoldData { open: boolean }

const Fold = createReactBlock<FoldData>({
  type: 'fold',
  propSchema: { open: { default: true } },
  component: ({ data, commit, BlockChildren }: ReactBlockRenderProps<FoldData>) => (
    <div>
      <button type="button" data-testid="fold-btn" onClick={() => commit({ open: !data.open })}>fold</button>
      {data.open ? <BlockChildren /> : null}
    </div>
  ),
});

const TOOLS: UseBlokConfig['tools'] = { paragraph: { class: Paragraph }, table: { class: Table }, fold: Fold };

interface StepsData { count: number }

const Steps = createReactBlock<StepsData>({
  type: 'steps',
  propSchema: { count: { default: 0 } },
  component: ({ data, commit, BlockChildren }: ReactBlockRenderProps<StepsData>) => (
    <div>
      <button type="button" data-testid="steps-btn" onClick={() => commit({ count: data.count + 1 })}>{data.count}</button>
      <BlockChildren />
    </div>
  ),
});

const NESTED_DOC: OutputData = { blocks: [
  { id: 's', type: 'steps', data: { count: 0 }, content: ['f'] },
  { id: 'f', type: 'fold', parent: 's', data: { open: true }, content: ['t'] },
  { id: 't', type: 'table', parent: 'f', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] }, content: ['a', 'b'] },
  { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
  { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
] as OutputBlockData[] };

const TABLE_DOC: OutputData = { blocks: [
  { id: 'f', type: 'fold', data: { open: true }, content: ['t'] },
  { id: 't', type: 'table', parent: 'f', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] }, content: ['a', 'b'] },
  { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
  { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
] as OutputBlockData[] };

const PARAGRAPH_DOC: OutputData = { blocks: [
  { id: 'f', type: 'fold', data: { open: true }, content: ['p'] },
  { id: 'p', type: 'paragraph', parent: 'f', data: { text: 'P' } },
] as OutputBlockData[] };

const flush = async (ms: number): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};

const cellTexts = (root: HTMLElement): string[] =>
  Array.from(root.querySelectorAll('[data-blok-table-cell]')).map((c) => (c.textContent ?? '').trim());

const boot = async (doc: OutputData): Promise<{ editor: Blok; root: HTMLElement; toggle: () => Promise<void> }> => {
  const holder: { current: Blok | null } = { current: null };
  const r = render(<BlokEditor data-testid="ed" tools={TOOLS} data={doc} onReady={(e) => {
    holder.current = e;
  }} />);

  await waitFor(() => expect(holder.current).not.toBeNull(), { timeout: 5000 });
  await flush(300);

  const editor = holder.current;

  if (editor === null) {
    throw new Error('editor did not boot');
  }

  return {
    editor,
    root: r.getByTestId('ed'),
    toggle: async () => {
      fireEvent.click(r.getByTestId('fold-btn'));
      await flush(300);
    },
  };
};

describe('children of a collapsible React container (real core)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await flush(0);
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('shows a child table again after collapse then expand', async () => {
    const { root, toggle, editor } = await boot(TABLE_DOC);

    expect(cellTexts(root)).toStrictEqual(['A', 'B']);

    await toggle();
    await toggle();

    expect(cellTexts(root)).toStrictEqual(['A', 'B']);
    expect((await editor.save()).blocks.map((b) => b.id)).toStrictEqual(['f', 't', 'a', 'b']);
  });

  it('shows a child paragraph again after collapse then expand', async () => {
    const { root, toggle } = await boot(PARAGRAPH_DOC);

    await toggle();
    await toggle();

    const slot = root.querySelector('[data-blok-id="f"] [data-blok-nested-blocks]');

    expect(slot?.querySelector('[data-blok-id="p"]')?.textContent).toBe('P');
  });

  it('shows the table again after a read-only round trip while collapsed', async () => {
    const { root, toggle, editor } = await boot(TABLE_DOC);

    await toggle();
    await act(async () => {
      await editor.readOnly.set(true);
      await editor.readOnly.set(false);
    });
    await flush(300);
    await toggle();

    expect(cellTexts(root)).toStrictEqual(['A', 'B']);
  });

  it('keeps a collapsed inner container\'s table out of the outer container\'s slot', async () => {
    const holder: { current: Blok | null } = { current: null };
    const r = render(<BlokEditor data-testid="ed" tools={{ ...TOOLS, steps: Steps }} data={NESTED_DOC} onReady={(e) => {
      holder.current = e;
    }} />);

    await waitFor(() => expect(holder.current).not.toBeNull(), { timeout: 5000 });
    await flush(300);
    fireEvent.click(r.getByTestId('fold-btn'));
    await flush(300);
    // Re-renders the outer container, so it mounts its children again.
    fireEvent.click(r.getByTestId('steps-btn'));
    await flush(300);

    expect(cellTexts(r.getByTestId('ed'))).toStrictEqual([]);
  });

  it('saves every block while collapsed in a development build', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { toggle, editor } = await boot(TABLE_DOC);

    await toggle();

    const saved = await editor.save();

    expect(saved.blocks.map((b) => b.id)).toStrictEqual(['f', 't', 'a', 'b']);
  });
});
