import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../src/components/block';
import {
  blockAtHolder, byIdIn, childListIn, childrenIn, indexIn, knownChildren, liveArrayOf, nearestChildBefore, noteBlockAdded, noteBlockRemoved, noteBlocksCleared, noteBlocksMoved, noteParentChange, noteStructureChange,
  registerBlockArray, registerBlockHolder, structureStamp,
} from '../../../../src/components/utils/block-structure';

type Fake = { id: string; parentId: string | null };

const list = (...pairs: Array<[string, string | null]>): Fake[] => pairs.map(([id, parentId]) => ({ id, parentId }));

describe('liveArrayOf', () => {
  it('gives the array of the editor that holds the block, and null once it left', () => {
    const [first, second] = [list(['a', null]), list(['b', null])];

    [first, second].forEach((blocks) => {
      registerBlockArray(blocks);
      noteBlockAdded(blocks, blocks[0]);
    });
    const [a] = first;

    expect(liveArrayOf(a)).toBe(first);
    expect(liveArrayOf(second[0])).toBe(second);
    first.splice(0, 1);
    expect(liveArrayOf(a)).toBeNull();
  });
});

describe('childrenIn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns the children in array order, and the root blocks for null', () => {
    const blocks = list(['a', null], ['a1', 'a'], ['b', null], ['a2', 'a']);

    registerBlockArray(blocks);

    expect(childrenIn(blocks, 'a').map((block) => block.id)).toEqual(['a1', 'a2']);
    expect(childrenIn(blocks, null).map((block) => block.id)).toEqual(['a', 'b']);
    expect(childrenIn(blocks, 'missing')).toEqual([]);
  });

  it('sees a write after noteStructureChange, and a length change even without it', () => {
    const blocks = list(['a', null], ['b', null]);

    registerBlockArray(blocks);
    expect(childrenIn(blocks, 'a')).toEqual([]);

    blocks[1].parentId = 'a';
    noteStructureChange();
    expect(childrenIn(blocks, 'a')).toEqual([blocks[1]]);

    blocks.push({ id: 'c', parentId: 'a' });
    expect(childrenIn(blocks, 'a')).toHaveLength(2);
  });

  it('scans a list no store registered', () => {
    const blocks = list(['a', null], ['b', null]);

    expect(childrenIn(blocks, 'a')).toEqual([]);
    blocks[1].parentId = 'a';
    expect(childrenIn(blocks, 'a')).toEqual([blocks[1]]);
  });

  it('walks the document once for any number of lookups', () => {
    const reads = { count: 0 };
    const blocks = Array.from({ length: 200 }, (_, index) => ({
      id: `b${index}`,
      get parentId(): string | null {
        reads.count++;

        return null;
      },
    }));

    registerBlockArray(blocks);
    childrenIn(blocks, 'b0');
    const afterOne = reads.count;

    blocks.forEach((block) => childrenIn(blocks, block.id));

    expect(reads.count).toBe(afterOne);
  });
});

describe('indexIn', () => {
  it('finds a block after others moved in front of it', () => {
    const blocks = list(...Array.from({ length: 200 }, (_, index): [string, null] => [`b${index}`, null]));

    expect(blocks.every((block, index) => indexIn(blocks, block) === index)).toBe(true);

    blocks.unshift(...list(['x', null], ['y', null]));
    expect(blocks.every((block, index) => indexIn(blocks, block) === index)).toBe(true);

    const [moved] = blocks.splice(5, 1);

    blocks.push(moved);
    expect(blocks.every((block, index) => indexIn(blocks, block) === index)).toBe(true);
  });

  it('finds a block at the index it was added at without a search', () => {
    const blocks = [live('a', null), live('b', null)];

    registerBlockArray(blocks);
    blocks.forEach((block, index) => noteBlockAdded(blocks, block, index));
    const search = vi.spyOn(blocks, 'indexOf');

    expect(blocks.map((block) => indexIn(blocks, block))).toEqual([0, 1]);
    expect(search).not.toHaveBeenCalled();
  });

  it('searches the list once for many blocks that all slid the same way', () => {
    const blocks = Array.from({ length: 300 }, (_, at) => live(`b${at}`, null));

    registerBlockArray(blocks);
    blocks.forEach((block, index) => noteBlockAdded(blocks, block, index));
    const slid = [...blocks];
    const search = vi.spyOn(blocks, 'indexOf');

    // One more block comes in above each time, as when a page opens and each callout gets a line.
    slid.slice(100, 200).forEach((block, step) => {
      const extra = live(`new${step}`, null);

      blocks.splice(0, 0, ...(step === 0 ? Array.from({ length: 50 }, (_, at) => live(`first${at}`, null)) : []), extra);

      expect(blocks[indexIn(blocks, block)]).toBe(block);
    });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('answers -1 for a block that left', () => {
    const blocks = list(['a', null], ['b', null]);
    const [gone] = [blocks[1]];

    expect(indexIn(blocks, gone)).toBe(1);
    blocks.pop();
    expect(indexIn(blocks, gone)).toBe(-1);
  });
});

/** A block that registered its holder, as a real one does. */
const live = (id: string, parentId: string | null): Fake & { holder: HTMLElement } => {
  const block = { id, parentId, holder: document.createElement('div') };

  registerBlockHolder(block.holder, block as unknown as Block);

  return block;
};

/** A store's array that counts whole-array searches. */
const store = <T extends Fake>(blocks: T[]): { blocks: T[]; searches: () => number } => {
  const spies = (['includes', 'indexOf', 'find'] as const).map((method) => vi.spyOn(blocks, method));

  registerBlockArray(blocks);
  blocks.forEach((block) => noteBlockAdded(blocks, block));

  return { blocks, searches: () => spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0) };
};

describe('childrenIn after a write', () => {
  it('answers about a few children without a walk over the document', () => {
    const { blocks } = store([live('a', null), live('a1', 'a'), live('a2', 'a'), ...Array.from({ length: 40 }, (_, at) => live(`b${at}`, 'b'))]);
    const [first] = blocks.splice(1, 1);

    noteBlockRemoved(blocks, first);
    blocks.push(first);
    noteBlockAdded(blocks, first);
    noteStructureChange();
    const walk = vi.spyOn(blocks, 'forEach');
    const step = vi.spyOn(blocks, Symbol.iterator);

    expect(childrenIn(blocks, 'a').map(({ id }) => id)).toEqual(['a2', 'a1']);
    expect(childrenIn(blocks, 'missing')).toEqual([]);
    expect(walk).not.toHaveBeenCalled();
    expect(step).not.toHaveBeenCalled();
    expect(childrenIn(blocks, 'b')).toHaveLength(40);
  });

  it('counts every copy of a block that the store holds twice', () => {
    const twice = live('a1', 'a');
    const { blocks } = store([live('a', null), twice, twice]);

    expect(childrenIn(blocks, 'a')).toEqual([twice, twice]);
  });
});

describe('childrenIn in a long document', () => {
  /** A store whose blocks count how often their parent is read. */
  const longStore = (size: number): { blocks: Fake[]; make: (id: string, parentId: string | null) => Fake; reads: { count: number }; walks: () => number } => {
    const reads = { count: 0 };
    const make = (id: string, parentId: string | null): Fake => {
      const at = { parentId };
      const block = {
        id,
        holder: document.createElement('div'),
        get parentId(): string | null {
          reads.count++;

          return at.parentId;
        },
        set parentId(next: string | null) {
          const previous = at.parentId;

          at.parentId = next;
          noteParentChange(block, previous);
        },
      };

      registerBlockHolder(block.holder, block as unknown as Block);

      return block;
    };
    const blocks = Array.from({ length: size }, (_, at) => make(`b${at}`, at % 4 === 3 ? 'b0' : null));
    const walks = [ vi.spyOn(blocks, Symbol.iterator), vi.spyOn(blocks, 'forEach') ];

    registerBlockArray(blocks);
    blocks.forEach((block, at) => noteBlockAdded(blocks, block, at));

    return { blocks, make, reads, walks: () => walks.reduce((sum, spy) => sum + spy.mock.calls.length, 0) };
  };

  /** Parent reads for one change and the question after it. */
  const workFor = (size: number): number[] => {
    const { blocks, make, reads, walks } = longStore(size);
    const middle = size / 2;
    const added = make('new', null);
    const ask = (): void => {
      childrenIn(blocks, null);
      childrenIn(blocks, 'b0');
      childrenIn(blocks, 'b1');
    };
    const changes: Array<() => void> = [
      () => {
        blocks.splice(middle, 0, added);
        noteBlockAdded(blocks, added, middle);
      },
      () => {
        blocks[middle + 5].parentId = 'b1';
      },
      () => {
        const [ moved ] = blocks.splice(middle, 1);

        blocks.splice(2, 0, moved);
        noteBlocksMoved(blocks, [ moved ]);
      },
      () => {
        const [ gone ] = blocks.splice(middle + 9, 1);

        noteBlockRemoved(blocks, gone);
      },
    ];

    ask();
    const before = walks();
    const work = changes.map((change) => {
      noteStructureChange();
      reads.count = 0;
      change();
      ask();

      return reads.count;
    });

    expect(walks()).toBe(before);

    return work;
  };

  it('does the same work for one change at any size', () => {
    const short = workFor(1_000);

    expect(workFor(8_000)).toEqual(short);
    expect(Math.max(...short)).toBeLessThan(40);
  });

  it.each(Array.from({ length: 40 }, (_, seed) => seed + 1))('answers as a walk over the document does after any changes (seed %i)', (seed) => {
    const state = { value: seed * 7919 };
    const random = (below: number): number => {
      state.value = (state.value * 16807) % 2147483647;

      return state.value % below;
    };
    const { blocks, make } = longStore(20 + random(300));
    const parents = [ null, 'b0', 'b1', 'b2', 'missing' ];
    const lists = new Map(parents.map((id) => [ id, { list: childListIn(blocks, id), version: 0, copy: [ ...childrenIn(blocks, id) ] } ]));

    lists.forEach((known) => Object.assign(known, { version: known.list?.version ?? 0 }));

    Array.from({ length: 150 }).forEach((_, round) => {
      const kind = random(7);
      const at = random(blocks.length);
      const to = random(blocks.length);

      if (kind === 0) {
        const added = make(`n${round}`, parents[random(4)]);

        blocks.splice(at, 0, added);
        noteBlockAdded(blocks, added, at);
      } else if (kind === 1 && blocks.length > 5) {
        const [ gone ] = blocks.splice(at, 1);

        noteBlockRemoved(blocks, gone);
      } else if (kind === 2) {
        blocks[at].parentId = parents[random(4)];
      } else if (kind < 5) {
        const run = blocks.splice(at, 1 + random(kind === 3 ? 1 : 90));

        blocks.splice(Math.min(to, blocks.length), 0, ...run);
        noteBlocksMoved(blocks, run);
      } else if (kind === 5) {
        const part = blocks.splice(at, 6).reverse();

        blocks.splice(at, 0, ...part);
        noteBlocksMoved(blocks, part, false);
      }
      noteStructureChange();

      // Not every change is followed by a question.
      parents.filter(() => random(3) > 0).forEach((id) => {
        const children = childrenIn(blocks, id);

        expect(children).toEqual(blocks.filter(({ parentId }) => parentId === id));

        const known = lists.get(id);
        const list = childListIn(blocks, id);
        const edits = list !== null && known?.list === list ? list.since(known.version) : null;

        // The list's own record of its changes leads to the same length and places.
        if (edits !== null && known !== undefined) {
          edits.forEach(({ at: place, added }) => (added ? known.copy.splice(place, 0, { id: '?', parentId: null }) : known.copy.splice(place, 1)));
          expect(known.copy).toHaveLength(children.length);
          known.copy.forEach((one, index) => expect([ '?', children[index].id ]).toContain(one.id));
        }
        lists.set(id, { list, version: list?.version ?? 0, copy: [ ...children ] });
      });
    });
  });
});

describe('noteBlockRemoved', () => {
  it('forgets the block without a search over the document', () => {
    const { blocks, searches } = store([live('a', null), live('b', 'a')]);
    const [gone] = blocks.splice(1, 1);

    noteBlockRemoved(blocks, gone);

    expect(knownChildren(blocks, 'a')?.size).toBe(0);
    expect(searches()).toBe(0);
  });

  it('keeps a block that the store holds twice until its last copy leaves', () => {
    const twice = live('a', null);
    const { blocks } = store([twice, twice]);

    blocks.pop();
    noteBlockRemoved(blocks, twice);
    expect([...knownChildren(blocks, null) ?? []]).toEqual([twice]);

    blocks.pop();
    noteBlockRemoved(blocks, twice);
    expect(knownChildren(blocks, null)?.size).toBe(0);
  });

  it('starts from nothing after every block left at once', () => {
    const twice = live('a', null);
    const { blocks } = store([twice, twice]);

    noteBlocksCleared(blocks);
    blocks.length = 0;
    blocks.push(twice);
    noteBlockAdded(blocks, twice);
    blocks.pop();
    noteBlockRemoved(blocks, twice);

    expect(knownChildren(blocks, null)?.size).toBe(0);
  });
});

describe('blockAtHolder', () => {
  it('finds a block of the store without a search over the document', () => {
    const { blocks, searches } = store([live('a', null), live('b', 'a')]);

    expect(blockAtHolder(blocks, blocks[1].holder)).toBe(blocks[1]);
    expect(blockAtHolder(blocks, null)).toBeUndefined();
    expect(searches()).toBe(0);
    expect(blockAtHolder(blocks, document.createElement('div'))).toBeUndefined();
  });

  it('knows nothing about a block of another store, or one that left', () => {
    const { blocks } = store([live('a', null), live('b', null)]);
    const other = store([live('c', null)]);
    const [gone] = blocks.splice(1, 1);

    noteBlockRemoved(blocks, gone);

    expect(blockAtHolder(blocks, gone.holder)).toBeUndefined();
    expect(blockAtHolder(blocks, other.blocks[0].holder)).toBeUndefined();
  });

  it('searches a list no store registered', () => {
    const block = { id: 'a', parentId: null, holder: document.createElement('div') };

    expect(blockAtHolder([block], block.holder)).toBe(block);
    expect(blockAtHolder([block], document.createElement('div'))).toBeUndefined();
  });
});

describe('knownChildren', () => {
  const reparent = (block: Fake, parentId: string | null): void => {
    const previous = block.parentId;

    Object.assign(block, { parentId });
    noteParentChange(block, previous);
  };

  it('follows blocks as they join, change parents and leave', () => {
    const blocks = [live('a', null), live('b', 'a')];

    registerBlockArray(blocks);
    blocks.forEach((block) => noteBlockAdded(blocks, block));
    expect([...knownChildren(blocks, 'a') ?? []]).toEqual([blocks[1]]);

    const late = live('c', null);

    blocks.push(late);
    noteBlockAdded(blocks, late);
    reparent(late, 'a');
    expect(knownChildren(blocks, 'a')?.size).toBe(2);

    reparent(blocks[1], null);
    expect([...knownChildren(blocks, 'a') ?? []]).toEqual([late]);

    blocks.pop();
    noteBlockRemoved(blocks, late);
    expect(knownChildren(blocks, 'a')?.size).toBe(0);

    reparent(late, 'b');
    expect(knownChildren(blocks, 'b')?.size).toBe(0);
  });

  it('knows nothing once a block that does not report its parent joined', () => {
    const blocks: Fake[] = [live('a', null)];

    registerBlockArray(blocks);
    noteBlockAdded(blocks, blocks[0]);

    const [foreign] = list(['f', 'a']);

    blocks.push(foreign);
    noteBlockAdded(blocks, foreign);
    expect(knownChildren(blocks, 'a')).toBeNull();
  });
});

describe('nearestChildBefore', () => {
  it('finds the nearest earlier block with that parent', () => {
    const blocks = list(['a', null], ['a1', 'a'], ['a2', 'a'], ['b', null]);

    expect(nearestChildBefore(blocks, 'a', 4)).toBe(blocks[2]);
    expect(nearestChildBefore(blocks, 'a', 2)).toBe(blocks[1]);
    expect(nearestChildBefore(blocks, null, 3)).toBe(blocks[0]);
    expect(nearestChildBefore(blocks, null, 99)).toBe(blocks[3]);
    expect(nearestChildBefore(blocks, 'a', 1)).toBeUndefined();
    expect(nearestChildBefore(blocks, 'b', 4)).toBeUndefined();
  });

  it('reads as many blocks before the first child with 4,000 blocks in front as with 100', () => {
    const readsFor = (before: number): number => {
      const reads = { count: 0 };
      const blocks: Fake[] = [];
      const pairs: Array<[string, string | null]> = [
        ...Array.from({ length: before }, (_, i): [string, null] => [`p${i}`, null]),
        ['box', null],
        ...Array.from({ length: 40 }, (_, i): [string, string] => [`c${i}`, 'box']),
      ];

      registerBlockArray(blocks);
      pairs.forEach(([id, parentId]) => {
        const block = live(id, parentId);

        Object.defineProperty(block, 'parentId', {
          get: () => {
            reads.count++;

            return parentId;
          },
        });
        blocks.push(block);
        noteBlockAdded(blocks, block);
      });

      // The first question makes the list of children.
      expect(nearestChildBefore(blocks, 'box', before + 1)).toBeUndefined();
      reads.count = 0;
      expect(nearestChildBefore(blocks, 'box', before + 1)).toBeUndefined();
      expect(nearestChildBefore(blocks, 'box', before + 2)?.id).toBe('c0');

      expect(nearestChildBefore(blocks, 'nobody', before + 2)).toBeUndefined();

      return reads.count;
    };

    expect(readsFor(4000)).toBe(readsFor(100));
  });
});

describe('nearestChildBefore while the tree and the array disagree', () => {
  /** The answer by the book: a walk back to the start. */
  const walked = (blocks: readonly Fake[], parentId: string | null, end: number): string | undefined =>
    blocks.slice(0, end).filter((block) => block.parentId === parentId).pop()?.id;

  const random = (seed: number): ((below: number) => number) => {
    const state = { value: seed };

    return (below) => {
      state.value = (state.value * 48271) % 2147483647;

      return state.value % below;
    };
  };

  it.each(Array.from({ length: 12 }, (_, at) => at + 1))('answers as a walk over the array does, run %i', (seed) => {
    const below = random(seed * 7919);
    const parents = [null, 'a', 'b', 'gone'];
    const blocks: Fake[] = [];
    const compare = (moment: string): void => {
      const ends = [0, 1, blocks.length, ...Array.from({ length: 6 }, () => below(blocks.length + 1))];

      parents.forEach((parentId) => {
        expect([moment, ...ends.map((end) => nearestChildBefore(blocks, parentId, end)?.id)])
          .toEqual([moment, ...ends.map((end) => walked(blocks, parentId, end))]);
      });
    };
    const add = (id: string, parentId: string | null, index: number): void => {
      const block = live(id, parentId);

      blocks.splice(index, 0, block);
      compare('in the array, not reported yet');
      noteStructureChange();
      noteBlockAdded(blocks, block, index);
    };
    const steps = [
      // A paste or a peer: the block is in the array before it has its parent.
      (at: number): void => add(`n${blocks.length}-${at}`, parents[below(4)], below(blocks.length + 1)),
      // A new parent, while the block still stands at its old place.
      (): void => {
        const block = blocks[below(blocks.length)];
        const previous = block.parentId;

        block.parentId = parents[below(4)];
        noteParentChange(block, previous);
      },
      // A new place under the same parent, among the blocks of another one.
      (): void => {
        const [ block ] = blocks.splice(below(blocks.length), 1);

        blocks.splice(below(blocks.length + 1), 0, block);
        noteStructureChange();
        noteBlocksMoved(blocks, [ block ]);
      },
      // An undo: the block left the array, its children did not.
      (): void => {
        const [ block ] = blocks.splice(below(blocks.length), 1);

        compare('out of the array, not reported yet');
        noteStructureChange();
        noteBlockRemoved(blocks, block);
      },
    ];

    registerBlockArray(blocks);
    ['a', 'b', ...Array.from({ length: 90 }, (_, at) => `p${at}`)].forEach((id, at) => add(id, parents[below(12)] ?? null, at));
    Array.from({ length: 200 }).forEach((_, at) => {
      const step = below(steps.length);

      steps[step](at);
      // Many writes between two questions happen too.
      if (below(3) > 0) {
        compare(`after step ${at}, kind ${step}`);
      }
    });
  });
});

describe('byIdIn', () => {
  it('answers from one map until the array is written to', () => {
    const blocks = list(['a', null], ['b', 'a']);

    registerBlockArray(blocks);

    const first = byIdIn(blocks);

    expect(first.get('b')).toBe(blocks[1]);
    expect(byIdIn(blocks)).toBe(first);

    blocks.splice(1, 1, { id: 'c', parentId: null });
    noteStructureChange();
    expect(byIdIn(blocks).get('b')).toBeUndefined();
    expect(byIdIn(blocks).get('c')).toBe(blocks[1]);
  });

  it('remembers nothing about a list no store registered', () => {
    const blocks = list(['a', null]);

    expect(structureStamp(blocks)).toBeNull();
    expect(byIdIn(blocks).get('a')).toBe(blocks[0]);
    blocks[0] = { id: 'b', parentId: null };
    expect(byIdIn(blocks).get('a')).toBeUndefined();
  });
});
