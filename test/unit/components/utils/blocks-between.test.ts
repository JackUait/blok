import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../src/components/block';
import { noteBlockAdded, noteBlockRemoved, noteStructureChange, registerBlockArray, registerBlockHolder } from '../../../../src/components/utils/block-structure';
import { blocksBetween, outsideCells } from '../../../../src/components/utils/blocks-between';

interface Row {
  height: number;
  /** Nested blocks, drawn inside this one. */
  children?: number;
}

const measured = { count: 0 };

const rectOf = (top: number, height: number): DOMRect => new DOMRect(0, height === 0 ? 0 : top, height === 0 ? 0 : 100, height);

const block = (id: string, parentId: string | null, rect: DOMRect): Block => {
  const holder = document.createElement('div');

  vi.spyOn(holder, 'getBoundingClientRect').mockImplementation(() => {
    measured.count++;

    return rect;
  });

  const made = { id, parentId, holder } as unknown as Block;

  registerBlockHolder(holder, made);

  return made;
};

/** Registers the array and reports every block in it, as a store does. */
const register = (blocks: Block[]): void => {
  registerBlockArray(blocks);
  blocks.forEach((one, at) => noteBlockAdded(blocks, one, at));
};

/** Rows stacked from y = 100 with a 2px gap; a row of height 0 is hidden. */
const page = (rows: Row[]): Block[] => {
  const cursor = { top: 100 };

  const blocks = rows.flatMap(({ height, children = 0 }, index) => {
    const { top } = cursor;
    const id = `root${index}`;

    cursor.top += height === 0 ? 0 : height + 2;

    return [
      block(id, null, rectOf(top, height)),
      ...Array.from({ length: children }, (_, child) =>
        block(`${id}-${child}`, id, rectOf(top + child * (height / children), height / children))),
    ];
  });

  document.body.replaceChildren(...blocks.filter(({ parentId }) => parentId === null).map(({ holder }) => holder));
  register(blocks);

  return blocks;
};

const ids = (blocks: Block[], top: number, bottom: number, counts?: (block: Block, rect: DOMRect) => boolean): string[] => {
  const { from, to } = blocksBetween(blocks, top, bottom, counts);

  return blocks.slice(from, to).map(({ id }) => id);
};

describe('blocksBetween', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    measured.count = 0;
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('gives the block at a height with its shown neighbors, children included', () => {
    const blocks = page([{ height: 20 }, { height: 20 }, { height: 40, children: 2 }, { height: 20 }, { height: 20 }]);

    expect(ids(blocks, 150, 150)).toEqual(['root1', 'root2', 'root2-0', 'root2-1', 'root3']);
  });

  it('passes over hidden blocks to the next shown one', () => {
    const blocks = page([{ height: 20 }, { height: 20 }, { height: 0 }, { height: 0 }, { height: 20 }, { height: 20 }]);

    expect(ids(blocks, 143, 143)).toEqual(['root0', 'root1', 'root2', 'root3', 'root4']);
  });

  it('passes over blocks that do not count', () => {
    const blocks = page([{ height: 20 }, { height: 20 }, { height: 20 }, { height: 20 }, { height: 20 }]);

    expect(ids(blocks, 150, 150, ({ id }) => id !== 'root2' && id !== 'root3')).toEqual(['root0', 'root1', 'root2', 'root3', 'root4']);
  });

  it('gives the ends for heights past them', () => {
    const blocks = page(Array.from({ length: 9 }, () => ({ height: 20 })));

    expect(ids(blocks, -Infinity, -Infinity)).toEqual(['root0']);
    expect(ids(blocks, Infinity, Infinity)).toEqual(['root7', 'root8']);
    expect(ids([], 5, 5)).toEqual([]);
  });

  it('gives everything while the page is not in array order', () => {
    const blocks = page(Array.from({ length: 9 }, () => ({ height: 20 })));

    blocks[8].holder.after(blocks[0].holder);
    noteStructureChange();

    expect(ids(blocks, 150, 150)).toHaveLength(9);
  });

  it('measures a handful of blocks in a long document', () => {
    const blocks = page(Array.from({ length: 4000 }, () => ({ height: 20 })));

    blocksBetween(blocks, 40_000, 40_000);

    expect(measured.count).toBeLessThan(10);
  });

  it('then measures only the blocks at the height: the pointer moves, the page scrolls, a block comes', () => {
    const rows = Array.from({ length: 4000 }, (_, index) => ({ height: index % 7 === 0 ? 0 : 20 + (index * 37) % 90 }));
    const blocks = page(rows);
    const readsAt = (y: number): number => {
      measured.count = 0;
      blocksBetween(blocks, y, y);

      return measured.count;
    };

    readsAt(100_000);

    // Two above, one below, and a hidden one between them.
    expect(readsAt(100_000)).toBeLessThanOrEqual(5);
    expect(readsAt(100_100)).toBeLessThanOrEqual(7);
    const compared = vi.spyOn(Node.prototype, 'compareDocumentPosition');
    const [ gone ] = blocks.splice(10, 1);

    gone.holder.remove();
    noteStructureChange();
    noteBlockRemoved(blocks, gone);
    expect(readsAt(100_100)).toBeLessThanOrEqual(8);
    // The page's order is checked beside the change, not again for every block.
    blocks[20].holder.before(gone.holder);
    blocks.splice(20, 0, gone);
    noteStructureChange();
    noteBlockAdded(blocks, gone, 20);
    expect(readsAt(100_100)).toBeLessThanOrEqual(8);
    expect(compared.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('answers as a look at every block does while heights change, blocks come and go, and the page scrolls', () => {
    const seed = { value: 41 };
    const random = (below: number): number => {
      seed.value = (seed.value * 16807) % 2147483647;

      return seed.value % below;
    };
    const rows = new Map<Block, number>();
    const scroll = { y: 0 };
    const make = (id: number): Block => {
      const holder = document.createElement('div');
      const made = { id: `b${id}`, parentId: null, holder } as unknown as Block;

      registerBlockHolder(holder, made);
      rows.set(made, random(4) === 0 ? 0 : 5 + random(60));
      vi.spyOn(holder, 'getBoundingClientRect').mockImplementation(() => {
        const above = blocks.slice(0, blocks.indexOf(made)).reduce((total, one) => total + (rows.get(one) ?? 0), 0);

        return rectOf(above - scroll.y, rows.get(made) ?? 0);
      });

      return made;
    };
    const blocks: Block[] = [];

    blocks.push(...Array.from({ length: 120 }, (_, id) => make(id)));
    document.body.replaceChildren(...blocks.map(({ holder }) => holder));
    register(blocks);

    /** The same answer from every rect. */
    const plain = (top: number, bottom: number): { from: number; to: number } => {
      const shown = blocks.map(({ holder }, at) => ({ at, rect: holder.getBoundingClientRect() })).filter(({ rect }) => rect.height > 0);
      const above = shown.filter(({ rect }) => rect.top <= top);
      const below = shown.find(({ rect }) => rect.top > bottom);

      return { from: above.at(-2)?.at ?? 0, to: below === undefined ? blocks.length : Math.min(below.at + 1, blocks.length) };
    };

    Array.from({ length: 400 }).forEach((_, round) => {
      const kind = random(6);
      const at = random(blocks.length);

      if (kind === 0) {
        rows.set(blocks[at], random(3) === 0 ? 0 : 5 + random(200));
      } else if (kind === 1) {
        const added = make(1000 + round);

        blocks[at].holder.before(added.holder);
        blocks.splice(at, 0, added);
        noteStructureChange();
        noteBlockAdded(blocks, added, at);
      } else if (kind === 2) {
        const [ gone ] = blocks.splice(at, 1);

        gone.holder.remove();
        noteStructureChange();
        noteBlockRemoved(blocks, gone);
      } else if (kind === 3) {
        scroll.y = random(4000);
      }
      const top = random(4000) - 200;
      const bottom = top + (round % 2 === 0 ? 0 : random(500));

      expect(blocksBetween(blocks, top, bottom)).toEqual(plain(top, bottom));
    });
  });

  it('never leaves out a block that the heights touch', () => {
    // A fixed sequence, so a failure repeats.
    const seed = { value: 7 };
    const random = (below: number): number => {
      seed.value = (seed.value * 1103515245 + 12345) % 2147483648;

      return seed.value % below;
    };

    for (const round of Array.from({ length: 60 }, (_, index) => index)) {
      const blocks = page(Array.from({ length: 1 + random(30) }, () => ({ height: random(3) === 0 ? 0 : 10 + random(40), children: random(4) })));
      const top = 60 + random(900);
      const bottom = top + (round % 2 === 0 ? 0 : random(200));
      const found = new Set(ids(blocks, top, bottom));
      const touched = blocks.filter(({ holder }) => {
        const rect = holder.getBoundingClientRect();

        return rect.height > 0 && rect.top <= bottom && rect.bottom >= top;
      });

      expect(touched.filter(({ id }) => !found.has(id)).map(({ id }) => id)).toEqual([]);
    }
  });
});

describe('outsideCells', () => {
  it('drops what sits in a table cell at any depth and measures nothing', () => {
    const named = (id: string, parent: Element, inCell = false): Block => {
      const made = block(id, null, rectOf(0, 10));
      const slot = document.createElement('div');

      if (inCell) {
        slot.setAttribute('data-blok-table-cell-blocks', '');
      }
      parent.appendChild(slot).appendChild(made.holder);

      return made;
    };

    measured.count = 0;

    const column = named('column', document.body);
    const table = named('table', column.holder);
    const callout = named('callout', table.holder, true);
    const inCallout = named('in callout', callout.holder);
    const nestedTable = named('nested table', table.holder, true);
    const nestedCell = named('nested cell', nestedTable.holder, true);
    const loose = named('a child of the table outside its cells', table.holder);
    const beside = named('beside', column.holder);

    expect(outsideCells([column, table, callout, inCallout, nestedTable, nestedCell, loose, beside]))
      .toEqual([column, table, loose, beside]);
    expect(measured.count).toBe(0);
  });
});
