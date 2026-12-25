import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchBlockNeighbors } from '../../../src/components/utils/block-neighbors';
import type { MarkBlock } from '../../../src/shared/neighbor-marks';
import { levelsOf, neighborMarks, placeMark, rowsOfList } from '../../../src/shared/neighbor-marks';

const KINDS: Array<Pick<MarkBlock, 'tool' | 'children' | 'isLayout'>> = [
  { tool: 'paragraph', children: 'none' },
  { tool: 'list', children: 'none' },
  { tool: 'page', children: 'none' },
  { tool: 'page-link', children: 'none' },
  { tool: 'toggle', children: 'body' },
  { tool: 'callout', children: 'body' },
  { tool: 'quote', children: 'slot' },
  { tool: 'column', children: 'slot', isLayout: true },
];

/** A random tree, some blocks selected or just deselected. */
const randomTree = (seed: number): MarkBlock[] => {
  const state = { value: seed * 7919 };
  const random = (below: number): number => {
    state.value = (state.value * 16807) % 2147483647;

    return state.value % below;
  };
  const blocks: MarkBlock[] = [];

  Array.from({ length: 60 }).forEach((_, index) => {
    const parent = random(3) === 0 || blocks.length === 0 ? null : blocks[Math.max(0, blocks.length - 1 - random(5))].id;
    const plates = [null, null, null, 'in', 'out'] as const;

    blocks.push({ ...KINDS[random(KINDS.length)], id: `b${index}`, parent, plate: plates[random(plates.length)] });
  });

  return blocks;
};

/** The holders Blok would draw for these blocks. */
const draw = (blocks: MarkBlock[], owner: string | null, list: HTMLElement): void => {
  rowsOfList(blocks, owner).forEach((row) => {
    const block = blocks.find(({ id }) => id === row.id);
    const holder = document.createElement('div');

    holder.setAttribute('data-blok-element', '');
    holder.setAttribute('data-blok-id', row.id);
    holder.setAttribute('data-blok-component', row.tool ?? '');
    holder.setAttribute('data-blok-depth', String(row.depth));
    if (row.plate === 'in') {
      holder.setAttribute('data-blok-selected', 'true');
    }
    if (row.plate === 'out') {
      holder.setAttribute('data-blok-plate-leaving', '');
    }
    if (row.tool === 'list') {
      const item = document.createElement('div');

      item.setAttribute('data-list-depth', String(row.listIndent()));
      holder.append(item);
    }
    list.append(holder);
    if (block !== undefined && block.children !== 'none') {
      const slot = document.createElement('div');

      slot.setAttribute('data-blok-nested-blocks', '');
      holder.append(slot);
      draw(blocks, row.id, slot);
    }
  });
};

describe('gap marks from block data', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(Array.from({ length: 30 }, (_, index) => index + 1))('are the marks the page gets (seed %i)', (seed) => {
    const blocks = randomTree(seed);
    const root = document.createElement('div');

    root.setAttribute('data-blok-redactor', '');
    draw(blocks, null, root);
    watchBlockNeighbors(root)();

    [null, ...blocks.filter(({ children }) => children !== 'none').map(({ id }) => id)].forEach((owner) => {
      const rows = rowsOfList(blocks, owner);
      const ownerTool = blocks.find(({ id }) => id === owner)?.tool ?? null;

      neighborMarks(rows, levelsOf(rows).levels, ownerTool, [0, rows.length]).forEach((marks, index) => {
        const holder = root.querySelector(`[data-blok-id="${rows[index].id}"]`);
        const place = owner === null ? null : placeMark(index === 0, index === 1, index === rows.length - 1);

        Object.entries({ ...marks, 'data-blok-place': place }).forEach(([name, value]) => {
          expect(`${rows[index].id} ${name} ${holder?.getAttribute(name)}`).toBe(`${rows[index].id} ${name} ${value}`);
        });
      });
    });
  });

  it('counts depths from the page in a toggle, and none in a column or a table cell', () => {
    const block = (id: string, tool: string, children: MarkBlock['children'], parent: string | null, isLayout = false): MarkBlock => ({ id, tool, children, parent, isLayout });
    const blocks = [
      block('t', 'toggle', 'body', null), block('tp', 'paragraph', 'none', 't'), block('tc', 'paragraph', 'none', 'tp'),
      block('cl', 'column_list', 'slot', 'tp', true), block('c', 'column', 'slot', 'cl', true),
      block('l', 'column_list', 'slot', null, true), block('k', 'column', 'slot', 'l', true),
      block('kp', 'paragraph', 'none', 'k'), block('kc', 'paragraph', 'none', 'kp'), block('kl', 'list', 'none', 'kp'),
      block('table', 'table', 'cells', null), block('cell', 'paragraph', 'none', 'table'),
    ];
    const depths = (owner: string): number[] => rowsOfList(blocks, owner).map(({ depth }) => depth);

    expect(depths('t')).toEqual([1, 2, 2]);
    expect(depths('k')).toEqual([0, 0, 3]);
    expect(depths('table')).toEqual([0]);
  });
});
