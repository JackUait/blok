import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../../src/components/block';
import { isUnder, moveAllChecker, resolveMoveTo, type BlockTree } from '../../../../../src/components/modules/api/block-placement';

interface Spec {
  name: string;
  parent: number | null;
  /** The table cell its holder sits in: a new one, its parent's, or none. */
  cell: boolean;
}

const OWNERS = new Set(['table', 'column_list']);

/** Every answer comes from doing the moves one by one on a copy: the rule the checker must match. */
const movesInTurn = (tree: BlockTree, roots: readonly Block[], parentId: string): boolean => {
  const byId = new Map(tree.blocks.map((block) => [block.id, block]));
  const state = { order: [...tree.blocks] };
  const view: BlockTree = {
    get blocks() {
      return state.order;
    },
    getBlockById: (id) => byId.get(id),
  };

  try {
    roots.forEach((root) => {
      const placement = resolveMoveTo(view, root, { parentId, position: 'end' });
      const members = state.order.filter((candidate) => candidate === root || isUnder(view, candidate, root.id));
      const moved = Object.create(root, { parentId: { value: placement.parentId } }) as Block;
      const kept = state.order.filter((candidate) => !members.includes(candidate));
      const at = state.order.slice(0, placement.index).filter((candidate) => !members.includes(candidate)).length;

      byId.set(root.id, moved);
      state.order = [...kept.slice(0, at), ...members.map((member) => (member === root ? moved : member)), ...kept.slice(at)];
    });

    return true;
  } catch {
    return false;
  }
};

const build = (specs: readonly Spec[]): BlockTree => {
  const blocks: Block[] = [];
  const cells: Array<HTMLElement | null> = [];

  specs.forEach((spec, index) => {
    const holder = document.createElement('div');
    const parentCell = spec.parent === null ? null : cells[spec.parent];
    const own = document.createElement('div');

    own.setAttribute('data-blok-table-cell-blocks', '');
    const cell = spec.cell ? own : parentCell;

    cell?.appendChild(holder);
    cells.push(cell);
    blocks.push({
      id: `b${index}`,
      name: spec.name,
      parentId: spec.parent === null ? null : `b${spec.parent}`,
      holder,
      tool: { ownsChildren: OWNERS.has(spec.name) },
    } as unknown as Block);
  });

  const byId = new Map(blocks.map((block) => [block.id, block]));

  return { blocks, getBlockById: (id) => byId.get(id) };
};

const randomFrom = (seed: number): ((below: number) => number) => {
  const state = { value: seed };

  return (below) => {
    state.value = (state.value * 1103515245 + 12345) % 2147483648;

    return Math.floor(state.value / 65536) % below;
  };
};

const NAMES = ['paragraph', 'header', 'header', 'toggle', 'table', 'column_list', 'column', 'database-row', 'list'];

const randomSpecs = (next: (below: number) => number, size: number): Spec[] => {
  const specs: Spec[] = [];

  for (const index of Array.from({ length: size }, (_, at) => at)) {
    // Up from the previous block, so the array stays in tree order.
    const chain: number[] = [];

    for (const cursor = { at: index - 1 as number | null }; cursor.at !== null && cursor.at >= 0; cursor.at = specs[cursor.at].parent) {
      chain.push(cursor.at);
    }
    const parent = next(3) === 0 || chain.length === 0 ? null : chain[next(chain.length)];

    specs.push({ name: NAMES[next(NAMES.length)], parent, cell: parent !== null && specs[parent].name === 'table' });
  }

  return specs;
};

describe('moveAllChecker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('answers as the moves would, one after another, for any tree and selection', () => {
    const next = randomFrom(7);
    const answers = { yes: 0, no: 0 };

    for (const round of Array.from({ length: 1500 }, (_, at) => at)) {
      const tree = build(randomSpecs(next, 4 + next(10)));
      const picked = tree.blocks.filter(() => next(3) === 0);
      const roots = picked.filter((block) => !picked.some((other) => isUnder(tree, block, other.id)));

      if (roots.length === 0) {
        continue;
      }
      const canMoveInto = moveAllChecker(tree, roots);

      tree.blocks.forEach((target) => {
        const expected = movesInTurn(tree, roots, target.id);

        answers[expected ? 'yes' : 'no']++;
        expect(
          canMoveInto(target.id),
          `round ${round}: ${tree.blocks.map((b) => `${b.id}:${b.name}<${b.parentId}`).join(' ')} | ${roots.map((b) => b.id).join(',')} -> ${target.id}`
        ).toBe(expected);
      });
    }

    expect(answers.yes).toBeGreaterThan(500);
    expect(answers.no).toBeGreaterThan(500);
  });

  it('refuses a page that is not there', () => {
    const tree = build([{ name: 'paragraph', parent: null, cell: false }]);

    expect(moveAllChecker(tree, tree.blocks)('missing')).toBe(false);
  });

  it('reads each block a fixed number of times, however many are selected', () => {
    const readsPerBlock = (size: number): number => {
      const tree = build([
        ...Array.from({ length: size }, (): Spec => ({ name: 'paragraph', parent: null, cell: false })),
        ...Array.from({ length: 20 }, (): Spec => ({ name: 'database-row', parent: null, cell: false })),
      ]);
      const reads = { count: 0 };
      const counted: BlockTree = { blocks: tree.blocks, getBlockById: (id) => {
        reads.count++;

        return tree.getBlockById(id);
      } };
      const canMoveInto = moveAllChecker(counted, tree.blocks.slice(0, size));

      expect(tree.blocks.slice(size).every((row) => canMoveInto(row.id))).toBe(true);

      return reads.count / size;
    };

    expect(readsPerBlock(800)).toBeLessThanOrEqual(readsPerBlock(200));
  });
});
