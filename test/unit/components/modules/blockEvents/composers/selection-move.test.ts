import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Block } from '../../../../../../src/components/block';
import { SelectionTree } from '../../../../../../src/components/utils/selection-tree';
import { planSelectionMove } from '../../../../../../src/components/modules/blockEvents/composers/selection-move';

interface Spec {
  id: string;
  parent?: string;
  name?: string;
  /** A toggle: true open, false closed. */
  open?: boolean;
}

const LAYOUT = new Set(['column_list', 'column', 'tab', 'database-row']);
const OWNS = new Set(['column_list', 'tabs', 'table']);

/**
 * A flat block model with Blok's moveTo: a block moves with its subtree to
 * `afterId` (null = first child of the parent).
 */
const build = (specs: Spec[]): {
  blocks: Block[];
  get: (id: string) => Block;
  move: (ids: string[], down: boolean) => string;
} => {
  const blocks: Block[] = specs.map((spec) => {
    const holder = document.createElement('div');
    const name = spec.name ?? 'paragraph';

    holder.setAttribute('data-blok-element', '');

    if (spec.open !== undefined) {
      const marker = document.createElement('div');

      marker.setAttribute('data-blok-toggle-open', String(spec.open));
      holder.appendChild(marker);
    }

    return {
      id: spec.id,
      name,
      parentId: spec.parent ?? null,
      holder,
      isAnnotation: false,
      tool: { isLayout: LAYOUT.has(name), ownsChildren: OWNS.has(name) },
    } as unknown as Block;
  });
  const byId = (id: string): Block | undefined => blocks.find((block) => block.id === id);
  const get = (id: string): Block => {
    const block = byId(id);

    if (block === undefined) {
      throw new Error(id);
    }

    return block;
  };

  // A closed toggle hides its children.
  for (const block of blocks) {
    const parent = block.parentId === null ? undefined : byId(block.parentId);

    if (parent?.holder.querySelector('[data-blok-toggle-open="false"]') != null) {
      block.holder.classList.add('hidden');
    }
  }

  const isUnder = (block: Block, ancestor: Block): boolean => {
    const parent = block.parentId === null ? undefined : byId(block.parentId);

    return parent !== undefined && (parent === ancestor || isUnder(parent, ancestor));
  };
  const source = {
    blocks,
    getBlockById: byId,
    isSelectionUnit: (block: Block): boolean => !block.tool.isLayout && !(block.parentId !== null && byId(block.parentId)?.name === 'table'),
  };
  const tree = new SelectionTree(source);

  const moveTo = (block: Block, parentId: string | null, afterId: string | null): void => {
    const subtree = blocks.filter((candidate) => candidate === block || isUnder(candidate, block));

    for (const member of subtree) {
      blocks.splice(blocks.indexOf(member), 1);
    }

    // eslint-disable-next-line no-param-reassign
    (block as { parentId: string | null }).parentId = parentId;

    const after = afterId === null ? undefined : get(afterId);
    const anchor = after ?? (parentId === null ? undefined : get(parentId));
    const anchorEnd = anchor === undefined
      ? -1
      : blocks.reduce((end, candidate, index) => (candidate === anchor || isUnder(candidate, anchor) ? index : end), -1);
    const at = after === undefined && anchor !== undefined ? blocks.indexOf(anchor) + 1 : anchorEnd + 1;

    blocks.splice(at, 0, ...subtree);
  };

  const describeTree = (): string => blocks
    .map((block) => block.parentId === null ? block.id : `${block.parentId}>${block.id}`)
    .join(' ');

  return {
    blocks,
    get,
    move: (ids: string[], down: boolean): string => {
      const steps = planSelectionMove(source, tree, ids.map(get), down);

      for (const step of steps ?? []) {
        const { parentId, afterId } = step.placement();

        moveTo(step.block, parentId, afterId);
      }

      return describeTree();
    },
  };
};

describe('Cmd+Shift+Arrow on a block selection (RULES K25)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('swaps top-level siblings', () => {
    expect(build([{ id: 'a' }, { id: 'b' }, { id: 'c' }]).move(['a'], true)).toBe('b a c');
    expect(build([{ id: 'a' }, { id: 'b' }, { id: 'c' }]).move(['b', 'c'], false)).toBe('b c a');
  });

  it('does nothing at the page\'s first and last block', () => {
    expect(build([{ id: 'a' }, { id: 'b' }]).move(['a'], false)).toBe('a b');
    expect(build([{ id: 'a' }, { id: 'b' }]).move(['b'], true)).toBe('a b');
  });

  const toggle = (): ReturnType<typeof build> => build([
    { id: 'a' },
    { id: 'T', name: 'toggle', open: true },
    { id: 'c1', parent: 'T' },
    { id: 'c2', parent: 'T' },
    { id: 'b' },
  ]);

  it('a first child goes out above its container', () => {
    expect(toggle().move(['c1'], false)).toBe('a c1 T T>c2 b');
  });

  it('a last child goes out below its container', () => {
    expect(toggle().move(['c2'], true)).toBe('a T T>c1 c2 b');
  });

  it('the block above an open container goes in as its first child', () => {
    expect(toggle().move(['a'], true)).toBe('T T>a T>c1 T>c2 b');
  });

  it('the block below an open container goes in as its last child', () => {
    expect(toggle().move(['b'], false)).toBe('a T T>c1 T>c2 T>b');
  });

  it('a closed toggle is hopped over both ways', () => {
    const closed = (): ReturnType<typeof build> => build([
      { id: 'a' },
      { id: 'T', name: 'toggle', open: false },
      { id: 'c1', parent: 'T' },
      { id: 'b' },
    ]);

    expect(closed().move(['a'], true)).toBe('T T>c1 a b');
    expect(closed().move(['b'], false)).toBe('a b T T>c1');
  });

  const columns = (): ReturnType<typeof build> => build([
    { id: 'p' },
    { id: 'CL', name: 'column_list' },
    { id: 'L', name: 'column', parent: 'CL' },
    { id: 'l1', parent: 'L' },
    { id: 'l2', parent: 'L' },
    { id: 'R', name: 'column', parent: 'CL' },
    { id: 'r1', parent: 'R' },
    { id: 'q' },
  ]);

  it('the left column\'s last block moves to the top of the right column', () => {
    expect(columns().move(['l2'], true)).toBe('p CL CL>L L>l1 CL>R R>l2 R>r1 q');
  });

  it('the right column\'s first block moves to the bottom of the left column', () => {
    expect(columns().move(['r1'], false)).toBe('p CL CL>L L>l1 L>l2 L>r1 CL>R q');
  });

  it('a column\'s first block goes out above the column list, the last block of the last column below it', () => {
    expect(columns().move(['l1'], false)).toBe('p l1 CL CL>L L>l2 CL>R R>r1 q');
    expect(columns().move(['r1'], true)).toBe('p CL CL>L L>l1 L>l2 CL>R r1 q');
  });

  it('the block above a column list goes to the top of the first column; the block below to the bottom of the last', () => {
    expect(columns().move(['p'], true)).toBe('CL CL>L L>p L>l1 L>l2 CL>R R>r1 q');
    expect(columns().move(['q'], false)).toBe('p CL CL>L L>l1 L>l2 CL>R R>r1 R>q');
  });

  it('C9: a tab\'s edge block goes out of the tabs block', () => {
    const tabs = (): ReturnType<typeof build> => build([
      { id: 'a' },
      { id: 'TB', name: 'tabs' },
      { id: 't1', name: 'tab', parent: 'TB' },
      { id: 'x1', parent: 't1' },
      { id: 'b' },
    ]);

    expect(tabs().move(['x1'], true)).toBe('a TB TB>t1 x1 b');
    expect(tabs().move(['x1'], false)).toBe('a x1 TB TB>t1 b');
  });

  it('K26: a non-adjacent set gathers next to its last block on Down, its first block on Up', () => {
    const page = (): ReturnType<typeof build> => build([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }]);

    expect(page().move(['a', 'c', 'e'], true)).toBe('b d a c e');
    expect(page().move(['a', 'c', 'e'], false)).toBe('a c e b d');
  });

  it('hops over a database both ways, never into a row\'s page', () => {
    const page = (): ReturnType<typeof build> => build([
      { id: 'a' },
      { id: 'db', name: 'database' },
      { id: 'row', name: 'database-row', parent: 'db' },
      { id: 'body', parent: 'row' },
      { id: 'b' },
    ]);

    expect(page().move(['a'], true)).toBe('db db>row row>body a b');
    expect(page().move(['b'], false)).toBe('a b db db>row row>body');
  });

  it('leaves blocks inside a table cell to the table, however deep', () => {
    const { blocks, get } = build([
      { id: 'tbl', name: 'table' },
      { id: 'T', name: 'toggle', parent: 'tbl', open: true },
      { id: 'c1', parent: 'T' },
    ]);
    const source = { blocks, getBlockById: (id: string) => blocks.find((block) => block.id === id), isSelectionUnit: () => true };

    expect(planSelectionMove(source, new SelectionTree(source), [get('c1')], false)).toBeNull();
  });

  it('leaves a table\'s cell lines to the table', () => {
    const { blocks, get } = build([{ id: 'tbl', name: 'table' }, { id: 'cell', parent: 'tbl' }]);
    const source = { blocks, getBlockById: (id: string) => blocks.find((block) => block.id === id), isSelectionUnit: () => true };

    expect(planSelectionMove(source, new SelectionTree(source), [get('cell')], true)).toBeNull();
  });
});
