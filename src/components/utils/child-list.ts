/** After this many changes a new walk over the document costs less than fixing the list. */
const MOST_CHANGES = 64;

/** How far a block may be from where it was last seen before the whole array is searched. */
const NEAR = 32;

/**
 * `items.indexOf(item)`, looking first around the place `hints` names.
 * @param hints - where each item was last seen; only a hint
 * @param items - the list
 * @param item - the item to find
 */
export const seek = <T extends WeakKey>(hints: WeakMap<WeakKey, number>, items: readonly T[], item: T): number => {
  const hint = hints.get(item);
  const step = { distance: hint === undefined ? NEAR + 1 : 0 };
  const start = hint ?? 0;

  while (step.distance <= NEAR && items[start + step.distance] !== item && items[start - step.distance] !== item) {
    step.distance++;
  }

  const ahead = start + step.distance;
  const near = items[ahead] === item ? ahead : start - step.distance;
  const index = step.distance <= NEAR ? near : items.indexOf(item);

  if (index !== -1 && index !== hint) {
    hints.set(item, index);
  }

  return index;
};

/** One change to a list: a block came to `at`, or the one there left. */
export interface ListEdit {
  readonly at: number;
  readonly added: boolean;
}

interface Placed {
  readonly parentId: string | null;
}

const seats = new WeakMap<WeakKey, number>();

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
      seats.set(block, at);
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
    const range = { low: 0, high: this.blocks.length };

    while (range.low < range.high) {
      const middle = Math.floor((range.low + range.high) / 2);

      if (indexOf(this.blocks[middle]) < index) {
        range.low = middle + 1;
      } else {
        range.high = middle;
      }
    }

    return range.low;
  }
}
