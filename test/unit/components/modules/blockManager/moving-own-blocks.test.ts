import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../../src/components/block';
import { Blocks } from '../../../../../src/components/blocks';
import { BlockHierarchy } from '../../../../../src/components/modules/blockManager/hierarchy';
import { BlockRepository } from '../../../../../src/components/modules/blockManager/repository';
import type { BlocksStore } from '../../../../../src/components/modules/blockManager/types';
import { childrenIn, noteParentChange, registerBlockHolder } from '../../../../../src/components/utils/block-structure';
import type { TreePlacement } from '../../../../../src/components/utils/tree-order';

interface Work {
  holders: number;
  /** Array items walked, copied, taken out or put in. */
  items: number;
}

interface Page {
  store: Blocks;
  hierarchy: BlockHierarchy;
  get: (id: string) => Block;
  ids: () => string[];
  workOf: (action: () => void) => Work;
}

const makeBlock = (id: string, parentId: string | null, onHolderRead: () => void): Block => {
  const holder = document.createElement('div');
  const at = { parentId };

  holder.setAttribute('data-blok-element', '');
  holder.appendChild(document.createElement('div')).setAttribute('data-blok-toggle-children', '');

  const block = {
    id,
    name: 'toggle',
    get holder(): HTMLElement {
      onHolderRead();

      return holder;
    },
    get parentId(): string | null {
      return at.parentId;
    },
    set parentId(next: string | null) {
      const previous = at.parentId;

      at.parentId = next;
      noteParentChange(block, previous);
    },
    contentIds: [],
    call: vi.fn(),
    tool: { isLayout: false },
  } as unknown as Block;

  registerBlockHolder(holder, block);

  return block;
};

/** A page of `[id, parentId]` in depth-first order, every block with a child slot. */
const build = (rows: Array<[string, string | null]>): Page => {
  const work: Work = { holders: 0, items: 0 };
  const workingArea = document.body.appendChild(document.createElement('div'));
  const store = new Blocks(workingArea);

  rows.forEach(([ id, parentId ]) => {
    const block = makeBlock(id, parentId, () => {
      work.holders++;
    });
    const parent = parentId === null ? undefined : store.getById(parentId);

    store.addToArray(store.length, block);
    parent?.contentIds.push(id);
    (parent?.holder.firstElementChild ?? workingArea).appendChild(block.holder);
  });

  const { blocks } = store;
  const splice = blocks.splice.bind(blocks);
  const slice = blocks.slice.bind(blocks);

  vi.spyOn(blocks, 'splice').mockImplementation((start, count = 0, ...items) => {
    const taken = splice(start, count, ...items);

    work.items += taken.length + items.length;

    return taken;
  });
  vi.spyOn(blocks, 'slice').mockImplementation((from, to) => {
    const part = slice(from, to);

    work.items += part.length;

    return part;
  });
  ([ 'filter', 'forEach', 'map', Symbol.iterator ] as const).forEach((name) => {
    const real = Reflect.get(blocks, name) as (...args: unknown[]) => unknown;

    Object.defineProperty(blocks, name, {
      configurable: true,
      value: (...args: unknown[]): unknown => {
        work.items += blocks.length;

        return real.apply(blocks, args);
      },
    });
  });

  const repository = new BlockRepository();

  repository.initialize(store as BlocksStore);

  return {
    store,
    hierarchy: new BlockHierarchy(repository, undefined, undefined, store),
    get: (id) => {
      const block = store.getById(id);

      if (block === undefined) {
        throw new Error(`no block ${id}`);
      }

      return block;
    },
    ids: () => Array.from({ length: store.length }, (_, at) => store.blocks[at].id),
    workOf: (action) => {
      work.holders = 0;
      work.items = 0;
      action();

      return { ...work };
    },
  };
};

/** A toggle with three blocks in it, `size` lines, and a second toggle with one. */
const longPage = (size: number): Page => build([
  [ 't', null ], [ 't1', 't' ], [ 't2', 't1' ], [ 't3', 't' ],
  ...Array.from({ length: size }, (_, at): [string, null] => [ `p${at}`, null ]),
  [ 'u', null ], [ 'u1', 'u' ],
]);

describe('moving blocks in a long document', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const placements: Array<[string, string, TreePlacement]> = [
    [ 'one line down', 'p5', { parentId: null, afterId: 'p90' } ],
    [ 'one line into a container', 'p90', { parentId: 't', afterId: 't1' } ],
    [ 'a container down', 't', { parentId: null, afterId: 'p90' } ],
    [ 'a container into another', 't', { parentId: 'u', afterId: 'u1' } ],
    [ 'a container up', 'u', { parentId: null, afterId: null } ],
  ];

  it.each(placements)('places %s with the same work at any length', (_, id, placement) => {
    const workAt = (size: number): Work => {
      const page = longPage(size);

      return page.workOf(() => page.hierarchy.placeBlock(page.get(id), placement));
    };

    expect(workAt(1000)).toEqual(workAt(100));
    expect(workAt(1000).items).toBeLessThan(20);
  });

  it('moves a container by index with the same work at any length', () => {
    const workAt = (size: number): Work => {
      const page = longPage(size);
      const work = page.workOf(() => page.store.move(50, 0));

      expect(page.ids().slice(page.ids().indexOf('t'), page.ids().indexOf('t') + 4)).toEqual([ 't', 't1', 't2', 't3' ]);

      return work;
    };

    expect(workAt(1000)).toEqual(workAt(100));
    expect(workAt(1000).items).toBeLessThan(20);
  });

  it('searches a long list of children at most once to leave each child where it is', () => {
    const ids = Array.from({ length: 300 }, (_, at) => `c${at}`);
    const page = build([[ 't', null ], ...ids.map((id): [string, string] => [ id, 't' ])]);
    const { contentIds } = page.get('t');
    const searches = [vi.spyOn(contentIds, 'indexOf'), vi.spyOn(contentIds, 'lastIndexOf')];

    ids.forEach((id, at) => page.hierarchy.placeBlock(page.get(id), { parentId: 't', afterId: ids[at - 1] ?? null }));

    expect(page.get('t').contentIds).toBe(contentIds);
    expect(searches[0].mock.calls.length + searches[1].mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('still drops a second mention of a child from a long list', () => {
    const ids = Array.from({ length: 300 }, (_, at) => `c${at}`);
    const page = build([[ 't', null ], ...ids.map((id): [string, string] => [ id, 't' ])]);
    const place = (at: number): void => page.hierarchy.placeBlock(page.get(ids[at]), { parentId: 't', afterId: ids[at - 1] });

    [ 1, 2, 3 ].forEach(place);
    page.get('t').contentIds.push('c4');
    place(4);

    expect(page.get('t').contentIds).toEqual(ids);
  });

  it('checks each moved holder against its own ancestors, not against every other moved block', () => {
    const holdersFor = (children: number): number => {
      const page = build([
        [ 't', null ],
        ...Array.from({ length: children }, (_, at): [string, string] => [ `c${at}`, 't' ]),
        [ 'p', null ],
      ]);

      return page.workOf(() => page.hierarchy.placeBlock(page.get('t'), { parentId: null, afterId: 'p' })).holders;
    };

    expect(holdersFor(200)).toBeLessThan(holdersFor(20) * 15);
  });

  /** What placeBlock must do to the order: take the subtree out, put it after the sibling's subtree. */
  const expectedOrder = (page: Page, id: string, { parentId, afterId }: TreePlacement): string[] => {
    const parents = new Map(page.ids().map((each) => [ each, page.get(each).parentId ]));
    const isIn = (each: string | null, top: string): boolean => each !== null && (each === top || isIn(parents.get(each) ?? null, top));
    const walk = (each: string): string[] => [ each, ...page.get(each).contentIds.flatMap(walk) ];
    const rest = page.ids().filter((each) => !isIn(each, id));
    const start = afterId === null ? rest.indexOf(parentId ?? '') + 1 : rest.indexOf(afterId) + 1;
    const past = afterId === null ? 0 : rest.slice(start).findIndex((each) => !isIn(each, afterId));

    rest.splice(past === -1 ? rest.length : start + past, 0, ...walk(id));

    return rest;
  };

  it.each(Array.from({ length: 30 }, (_, seed) => seed + 1))('keeps the order and the children right through random placements (seed %i)', (seed) => {
    const state = { value: seed * 7919 };
    const random = (below: number): number => {
      state.value = (state.value * 16807) % 2147483647;

      return state.value % below;
    };
    const rows: Array<[string, string | null]> = [];
    const open: string[] = [];

    Array.from({ length: 40 }).forEach((_, at) => {
      open.length = random(open.length + 1);
      rows.push([ `b${at}`, open.at(-1) ?? null ]);
      open.push(`b${at}`);
    });

    const page = build(rows);

    Array.from({ length: 60 }).forEach((_, round) => {
      const ids = page.ids();
      const id = ids[random(ids.length)];
      const isIn = (each: string | null): boolean => each !== null && (each === id || isIn(page.get(each).parentId));
      const others = ids.filter((each) => !isIn(each));
      const parentId = random(3) === 0 || others.length === 0 ? null : others[random(others.length)];
      const siblings = others.filter((each) => page.get(each).parentId === parentId);
      const afterId = random(3) === 0 || siblings.length === 0 ? null : siblings[random(siblings.length)];

      if (random(4) === 0) {
        // Alone, as a drag does before it gathers the children.
        page.store.move(random(ids.length), random(ids.length), true, true);
      }
      if (random(4) === 0) {
        // The block leaves its subtree behind.
        page.store.reorder([ page.get(id), ...ids.filter((each) => each !== id).map(page.get) ]);
      }

      const expected = expectedOrder(page, id, { parentId, afterId });

      page.hierarchy.placeBlock(page.get(id), { parentId, afterId });

      expect(page.ids(), `round ${round}`).toEqual(expected);
      expect(page.store.idIndexViolations()).toEqual([]);
      [ null, ...page.ids() ].forEach((parent) => {
        expect(childrenIn(page.store.blocks, parent).map((block) => block.id), `children of ${String(parent)}`)
          .toEqual(expected.filter((each) => page.get(each).parentId === parent));
      });
    });
  });

  it('refuses a sibling that moves along, and changes nothing', () => {
    const page = longPage(100);
    const before = page.ids();

    expect(() => page.hierarchy.placeBlock(page.get('t'), { parentId: 't1', afterId: 't2' })).toThrow('cycle');
    expect(() => page.hierarchy.placeBlock(page.get('t'), { parentId: null, afterId: 't2' })).toThrow('not in the block array');
    expect(page.ids()).toEqual(before);
  });
});
