/** After this many changes a new walk over the document costs less than fixing the list. */
const MOST_CHANGES = 64;

/** How far a block may be from where it was last seen before the whole array is searched. */
const NEAR = 32;

/** Where items were last seen. Only a hint: {@link seek} checks it. */
export class Hints {
  public readonly places = new WeakMap<WeakKey, number>();
  /** How far the last item that was not {@link NEAR} its hint had moved. Its neighbors moved about as far. */
  public drift = 0;
}

/** The index of `item` if it is at most {@link NEAR} away from `start`, else -1. */
const findNear = <T>(items: readonly T[], item: T, start: number): number => {
  const step = { distance: 0 };

  while (step.distance <= NEAR && items[start + step.distance] !== item && items[start - step.distance] !== item) {
    step.distance++;
  }
  if (step.distance > NEAR) {
    return -1;
  }

  return items[start + step.distance] === item ? start + step.distance : start - step.distance;
};

const findDrifted = <T>(items: readonly T[], item: T, hint: number, hints: Hints): number => {
  const guess = findNear(items, item, hint + hints.drift);
  const index = guess === -1 ? items.indexOf(item) : guess;

  if (index !== -1) {
    // eslint-disable-next-line no-param-reassign
    hints.drift = index - hint;
  }

  return index;
};

/**
 * `items.indexOf(item)`, looking first around the place `hints` names.
 * @param hints - where each item was last seen
 * @param items - the list
 * @param item - the item to find
 */
export const seek = <T extends WeakKey>(hints: Hints, items: readonly T[], item: T): number => {
  const hint = hints.places.get(item);
  const near = hint === undefined ? items.indexOf(item) : findNear(items, item, hint);
  const index = near === -1 && hint !== undefined ? findDrifted(items, item, hint, hints) : near;

  if (index !== -1 && index !== hint) {
    hints.places.set(item, index);
  }

  return index;
};

/** The first place in the ordered `items` where `isBefore` no longer holds. */
export const firstAfter = <T>(items: readonly T[], isBefore: (item: T, at: number) => boolean): number => {
  const range = { low: 0, high: items.length };

  while (range.low < range.high) {
    const middle = Math.floor((range.low + range.high) / 2);

    if (isBefore(items[middle], middle)) {
      range.low = middle + 1;
    } else {
      range.high = middle;
    }
  }

  return range.low;
};

/**
 * A copy of `items` without `item`. Copies whole parts: a filter would run a
 * callback for every sibling each time one of thousands of children leaves.
 * @param items - the list
 * @param item - leaves at every place it is listed
 */
export const listWithout = <T>(items: readonly T[], item: T): T[] => {
  const at = items.indexOf(item);

  if (at !== -1 && items.includes(item, at + 1)) {
    return items.filter((other) => other !== item);
  }

  return at === -1 ? [ ...items ] : items.slice(0, at).concat(items.slice(at + 1));
};

/** Up to this many ids, a search costs less than remembering them. */
const FEW_IDS = 64;

/** The ids in long lists that ids join one by one, and where the last one went. */
const joining = new WeakMap<readonly string[], { ids: Set<string> | null; last: number }>();

/** Call it for a new list that one more id may join: {@link joinAfter} then searches it no more. */
export const expectJoins = (list: readonly string[], last: number): void => {
  if (list.length > FEW_IDS) {
    joining.set(list, { ids: null, last });
  }
};

/**
 * A copy of `list` with `id` right after `afterId` (null = first), or null when
 * a search must tell: the list is new here, or it names `id`, or not `afterId`.
 */
export const joinAfter = (list: readonly string[], id: string, afterId: string | null): string[] | null => {
  const known = joining.get(list);

  if (known === undefined) {
    return null;
  }
  // Made on the second join: for a single one a search costs less.
  const ids = known.ids ?? new Set(list);

  joining.delete(list);
  // Another size: an id is named twice, or some were added in place.
  if (ids.size !== list.length || ids.has(id) || (afterId !== null && !ids.has(afterId))) {
    return null;
  }

  const before = list[known.last] === afterId ? known.last : list.lastIndexOf(afterId ?? '');
  const slot = afterId === null ? 0 : before + 1;
  const next = list.slice(0, slot).concat(id, list.slice(slot));

  joining.set(next, { ids: ids.add(id), last: slot });

  return next;
};

/** One change to a list: a block came to `at`, or the one there left. */
export interface ListEdit {
  readonly at: number;
  readonly added: boolean;
}

interface Placed {
  readonly parentId: string | null;
}

const seats = new Hints();

/**
 * The children of one parent in array order. Blocks that join, leave or move are
 * only written down; {@link settle} puts them in place when somebody asks.
 */
export class ChildList<T extends Placed> {
  private readonly blocks: T[];
  /** Blocks to place again, each with whether it is in the list now. */
  private pending: Map<T, boolean> | null = null;
  private edits: ListEdit[] | null = null;
  private forgotten = 0;

  constructor(blocks: T[]) {
    this.blocks = blocks;
  }

  /** Live: never change it, and copy it before you move blocks. */
  public get rows(): readonly T[] {
    return this.blocks;
  }

  /** Pass it to {@link since} later. */
  public get version(): number {
    return this.forgotten + (this.edits?.length ?? 0);
  }

  /** The changes after `version`, oldest first, or null when they are forgotten. */
  public since(version: number): readonly ListEdit[] | null {
    return version < this.forgotten ? null : this.edits?.slice(version - this.forgotten) ?? [];
  }

  /**
   * Notes a block to place again.
   * @param block - it joined, left, or changed its place in the array
   * @param isListed - false when it just joined
   * @returns false when there are too many: the list is then useless
   */
  public mark(block: T, isListed: boolean): boolean {
    this.pending ??= new Map();
    if (!this.pending.has(block)) {
      this.pending.set(block, isListed);
    }

    return this.pending.size <= MOST_CHANGES;
  }

  /**
   * Puts the noted blocks in place.
   * @param all - the store's live array
   * @param indexOf - the index of a block in it
   * @param belongs - whether a block is a child of this parent now
   */
  public settle(all: readonly T[], indexOf: (block: T) => number, belongs: (block: T) => boolean): void {
    if (this.pending === null) {
      return;
    }

    const edits = this.edits ?? [];
    const { pending } = this;
    const waiting = new Set([ ...pending.keys() ].filter(belongs));

    this.edits = edits;
    this.pending = null;
    pending.forEach((isListed, block) => {
      const at = isListed ? seek(seats, this.blocks, block) : -1;

      if (at !== -1) {
        this.blocks.splice(at, 1);
        edits.push({ at, added: false });
      }
    });

    [ ...waiting ].forEach((block) => {
      const at = this.placeFor(block, all, indexOf, waiting);

      this.blocks.splice(at, 0, block);
      seats.places.set(block, at);
      waiting.delete(block);
      edits.push({ at, added: true });
    });

    const extra = Math.max(0, edits.length - 2 * MOST_CHANGES);

    edits.splice(0, extra);
    this.forgotten += extra;
  }

  private placeFor(block: T, all: readonly T[], indexOf: (block: T) => number, waiting: ReadonlySet<T>): number {
    const index = indexOf(block);
    const isSibling = (other: T | undefined): other is T =>
      other !== undefined && other.parentId === block.parentId && !waiting.has(other);
    const step = { distance: 1 };

    while (step.distance <= NEAR && !isSibling(all[index - step.distance]) && !isSibling(all[index + step.distance])) {
      step.distance++;
    }

    const before = all[index - step.distance];
    const after = all[index + step.distance];

    if (step.distance <= NEAR) {
      return isSibling(before) ? seek(seats, this.blocks, before) + 1 : seek(seats, this.blocks, after);
    }

    // The next sibling is far away, past a long subtree or in it.
    return firstAfter(this.blocks, (sibling) => indexOf(sibling) < index);
  }
}
