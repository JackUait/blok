import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Block } from '../../../../../../src/components/block';
import { SelectionTree } from '../../../../../../src/components/utils/selection-tree';
import { extendSelection, rangeSelection } from '../../../../../../src/components/modules/blockEvents/composers/selection-extend';

interface Spec {
  id: string;
  parent?: string;
  name?: string;
  hidden?: boolean;
}

const LAYOUT = new Set(['column_list', 'column', 'tab']);
const OWNS = new Set(['column_list', 'tabs', 'table']);

/** Blocks in flat order, each `{ id, parent }`. */
const build = (specs: Spec[]): { tree: SelectionTree; get: (id: string) => Block } => {
  const blocks = specs.map((spec) => {
    const holder = document.createElement('div');

    if (spec.hidden === true) {
      holder.classList.add('hidden');
    }

    const name = spec.name ?? 'paragraph';

    return {
      id: spec.id,
      name,
      parentId: spec.parent ?? null,
      holder,
      tool: { isLayout: LAYOUT.has(name), ownsChildren: OWNS.has(name) },
    } as unknown as Block;
  });
  const byId = (id: string): Block | undefined => blocks.find((block) => block.id === id);
  const isSelectionUnit = (block: Block): boolean => {
    const parent = block.parentId === null ? undefined : byId(block.parentId);

    // A column list is a unit (RULES C5, Q1); a column or a tab is not.
    const group = block.tool.isLayout && block.tool.ownsChildren && parent?.tool.ownsChildren !== true;

    return (group || !block.tool.isLayout) && !(parent !== undefined && parent.tool.ownsChildren && !parent.tool.isLayout && parent.name === 'table');
  };
  const tree = new SelectionTree({ blocks, getBlockById: byId, isSelectionUnit });

  return {
    tree,
    get: (id: string): Block => {
      const block = byId(id);

      if (block === undefined) {
        throw new Error(id);
      }

      return block;
    },
  };
};

const ids = (blocks: Block[]): string[] => blocks.map((block) => block.id);

describe('Shift+Arrow on a block selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // a, T(c1, c2, c3), b
  const container = (): ReturnType<typeof build> => build([
    { id: 'a' },
    { id: 'T', name: 'toggle' },
    { id: 'c1', parent: 'T' },
    { id: 'c2', parent: 'T' },
    { id: 'c3', parent: 'T' },
    { id: 'b' },
  ]);

  it('K19: Shift+Down from a last child adds the block after the container, not the container', () => {
    const { tree, get } = container();
    const next = extendSelection(tree, { nodes: [get('c3')], pivot: get('c3') }, true);

    expect(next === null ? null : ids(next.nodes)).toEqual(['c3', 'b']);
    expect(next?.pivot.id).toBe('b');
  });

  it('K19: Shift+Down from a container adds its next sibling, never its first child', () => {
    const { tree, get } = container();
    const next = extendSelection(tree, { nodes: [get('T')], pivot: get('T') }, true);

    expect(next === null ? null : ids(next.nodes)).toEqual(['T', 'b']);
  });

  it('K20: Shift+Up from a first child selects the parent alone, then the block above', () => {
    const { tree, get } = container();
    const first = extendSelection(tree, { nodes: [get('c1'), get('c2')], pivot: get('c1') }, false);

    expect(first === null ? null : ids(first.nodes)).toEqual(['T']);

    const second = first === null ? null : extendSelection(tree, first, false);

    expect(second === null ? null : ids(second.nodes)).toEqual(['a', 'T']);
  });

  it('K18: the key away from the pivot shrinks from the pivot', () => {
    const { tree, get } = container();
    const down = extendSelection(tree, { nodes: [get('a'), get('T'), get('b')], pivot: get('b') }, false);

    expect(down === null ? null : ids(down.nodes)).toEqual(['a', 'T']);
    expect(down?.pivot.id).toBe('T');

    const up = extendSelection(tree, { nodes: [get('a'), get('T'), get('b')], pivot: get('a') }, true);

    expect(up === null ? null : ids(up.nodes)).toEqual(['T', 'b']);
    expect(up?.pivot.id).toBe('T');
  });

  it('Shift+Up from the block below an open container adds the container', () => {
    const { tree, get } = container();
    const next = extendSelection(tree, { nodes: [get('b')], pivot: get('b') }, false);

    expect(next === null ? null : ids(next.nodes)).toEqual(['T', 'b']);
  });

  it('Shift+Up from the block below a closed toggle adds the toggle', () => {
    const { tree, get } = build([
      { id: 'T', name: 'toggle' },
      { id: 'c1', parent: 'T', hidden: true },
      { id: 'b' },
    ]);
    const next = extendSelection(tree, { nodes: [get('b')], pivot: get('b') }, false);

    expect(next === null ? null : ids(next.nodes)).toEqual(['T', 'b']);
  });

  it('does nothing at the page edges', () => {
    const { tree, get } = container();

    expect(extendSelection(tree, { nodes: [get('a')], pivot: get('a') }, false)).toBeNull();
    expect(extendSelection(tree, { nodes: [get('b')], pivot: get('b') }, true)).toBeNull();
  });

  // p, CL(L(l1, l2), R(r1, r2)), q
  const columns = (): ReturnType<typeof build> => build([
    { id: 'p' },
    { id: 'CL', name: 'column_list' },
    { id: 'L', name: 'column', parent: 'CL' },
    { id: 'l1', parent: 'L' },
    { id: 'l2', parent: 'L' },
    { id: 'R', name: 'column', parent: 'CL' },
    { id: 'r1', parent: 'R' },
    { id: 'r2', parent: 'R' },
    { id: 'q' },
  ]);

  it('K21: Shift+Down from the left column\'s last block adds the right column\'s first block', () => {
    const { tree, get } = columns();
    const next = extendSelection(tree, { nodes: [get('l2')], pivot: get('l2') }, true);

    expect(next === null ? null : ids(tree.toSelection(next.nodes))).toEqual(['l2', 'r1']);
  });

  it('K21: Shift+Up from the right column\'s first block adds the left column\'s last block', () => {
    const { tree, get } = columns();
    const next = extendSelection(tree, { nodes: [get('r1')], pivot: get('r1') }, false);

    expect(next === null ? null : ids(tree.toSelection(next.nodes))).toEqual(['l2', 'r1']);
  });

  it('K21: Shift+Up from a column\'s first block selects the column list itself, then the block above', () => {
    const { tree, get } = columns();
    const first = extendSelection(tree, { nodes: [get('l1')], pivot: get('l1') }, false);

    expect(first === null ? null : ids(tree.toSelection(first.nodes))).toEqual(['CL']);

    const roots = first === null ? [] : tree.roots(tree.toSelection(first.nodes));

    expect(ids(roots)).toEqual(['CL']);

    const second = first === null ? null : extendSelection(tree, first, false);

    expect(second === null ? null : ids(tree.toSelection(second.nodes))).toEqual(['p', 'CL']);
  });

  it('K21: Shift+Down from the right column\'s last block leaves the column list', () => {
    const { tree, get } = columns();
    const next = extendSelection(tree, { nodes: [get('r2')], pivot: get('r2') }, true);

    expect(next === null ? null : ids(next.nodes)).toEqual(['r2', 'q']);
  });

  // TB(tab1(x1, x2), tab2 hidden (y1)), z
  const tabs = (): ReturnType<typeof build> => build([
    { id: 'TB', name: 'tabs' },
    { id: 't1', name: 'tab', parent: 'TB' },
    { id: 'x1', parent: 't1' },
    { id: 'x2', parent: 't1' },
    { id: 't2', name: 'tab', parent: 'TB', hidden: true },
    { id: 'y1', parent: 't2' },
    { id: 'z' },
  ]);

  it('C9: Shift+Up from a tab\'s first block selects the tabs block', () => {
    const { tree, get } = tabs();
    const next = extendSelection(tree, { nodes: [get('x1')], pivot: get('x1') }, false);

    expect(next === null ? null : ids(next.nodes)).toEqual(['TB']);
  });

  it('C9: Shift+Down from the open tab\'s last block leaves the tabs block, skipping the hidden tab', () => {
    const { tree, get } = tabs();
    const next = extendSelection(tree, { nodes: [get('x2')], pivot: get('x2') }, true);

    expect(next === null ? null : ids(next.nodes)).toEqual(['x2', 'z']);
  });

  it('never steps into a table\'s cell lines', () => {
    const { tree, get } = build([
      { id: 'tbl', name: 'table' },
      { id: 'cell1', parent: 'tbl' },
      { id: 'after' },
    ]);
    const next = extendSelection(tree, { nodes: [get('after')], pivot: get('after') }, false);

    expect(next === null ? null : ids(next.nodes)).toEqual(['tbl', 'after']);
  });
});

describe('Shift+click range (RULES C1)', () => {
  const page = (): ReturnType<typeof build> => build([
    { id: 'a' },
    { id: 'T', name: 'toggle' },
    { id: 'c1', parent: 'T' },
    { id: 'c2', parent: 'T' },
    { id: 'b' },
    { id: 'CL', name: 'column_list' },
    { id: 'L', name: 'column', parent: 'CL' },
    { id: 'l1', parent: 'L' },
    { id: 'R', name: 'column', parent: 'CL' },
    { id: 'r1', parent: 'R' },
  ]);
  const range = (from: string, to: string): string[] => {
    const { tree, get } = page();
    const blocks = ['a', 'T', 'c1', 'c2', 'b', 'CL', 'L', 'l1', 'R', 'r1'].map(get);

    return ids(tree.toSelection(rangeSelection(tree, get(from), get(to), blocks)));
  };

  it('from a child to the block after its container: the remaining siblings and that block', () => {
    expect(range('c1', 'b')).toEqual(['c1', 'c2', 'b']);
  });

  it('from a block to a child of the next container: stops at the container', () => {
    expect(range('a', 'c2')).toEqual(['a', 'T']);
  });

  it('upward from a child to a block above its container: the container covers the child', () => {
    expect(range('c2', 'a')).toEqual(['a', 'T']);
  });

  it('across columns: reading order', () => {
    expect(range('l1', 'r1')).toEqual(['l1', 'r1']);
  });

  it('a click in a child of the anchor keeps the anchor', () => {
    expect(range('T', 'c2')).toEqual(['T']);
  });

  it('takes a range of any length, and checks each block a fixed number of times', () => {
    const lines = Array.from({ length: 12_000 }, (_, at) => `p${at}`);
    const { tree, get } = build([{ id: 'T', name: 'toggle' }, { id: 'c1', parent: 'T' }, ...lines.map((id) => ({ id }))]);
    const blocks = ['T', 'c1', ...lines].map((id, at) => at < 2 ? get(id) : tree.childrenOf(null)[at - 1]);
    const last = blocks[blocks.length - 1];
    const asked = vi.spyOn(SelectionTree.prototype, 'parentOf');

    expect(ids(rangeSelection(tree, blocks[1], last, blocks))).toEqual(['c1', ...lines]);
    expect(ids(rangeSelection(tree, last, blocks[0], blocks))).toEqual(['T', ...lines]);
    expect(asked.mock.calls.length).toBeLessThan(blocks.length * 10);
  });
});
