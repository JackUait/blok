import type { Block } from '../../block';
import { insertAll } from '../../../shared/large-arrays';
import type { IndexMoveNeighbours } from '../../utils/index-move-neighbours';

/** One index move as `Blocks.move` ran it. */
export interface IndexMoveReport {
  block: Block;
  fromIndex: number;
  /** The index asked for. */
  toIndex: number;
  /** Where the block landed: `Blocks.move` re-sorts the blocks nested in its holder after it. */
  resolvedIndex: number;
  /** The parent the flat slot implies. */
  slotParentId: string | null;
}

/** A replayed index move and the blocks it left the moved one between. */
export interface ReplayedMove {
  report: IndexMoveReport;
  neighbours: IndexMoveNeighbours;
  /** For a root whose slot is under the parent it leaves: the child of that parent it comes after. */
  previousSiblingId?: string | null;
}

/** How many of the added indices are below a given one. Costs log(n) and no array. */
class IndexCounter {
  private readonly sums = new Map<number, number>();

  constructor(private readonly size: number) {}

  public add(index: number): void {
    for (const cursor = { at: index + 1 }; cursor.at <= this.size; cursor.at += cursor.at & -cursor.at) {
      this.sums.set(cursor.at, (this.sums.get(cursor.at) ?? 0) + 1);
    }
  }

  public below(index: number): number {
    const total = { count: 0 };

    for (const cursor = { at: index }; cursor.at > 0; cursor.at -= cursor.at & -cursor.at) {
      total.count += this.sums.get(cursor.at) ?? 0;
    }

    return total.count;
  }
}

/**
 * The index moves that carry several subtrees, one after another, to one slot:
 * `Blocks.move` of each root, then each descendant it did not carry moved
 * after the member before it. Reports the indices and neighbours each of
 * those moves would have had, without moving anything and without a copy of
 * the array per move.
 *
 * The array it stands for is always: the blocks before the slot that have not
 * left, the blocks that landed, the blocks after the slot that have not left.
 */
export class MoveReplay {
  private readonly left: IndexCounter;
  private readonly landed: Block[] = [];
  /** Where each block that left sits in `landed`. */
  private readonly places = new Map<Block, number>();
  /** The roots of the earlier subtrees: under the target by now. */
  private readonly roots = new Set<Block>();
  /** The nearest blocks around the slot that have not left. */
  private readonly edge: { before: number; after: number };
  /** For a parent, where the last search for its nearest child before the slot ended. */
  private readonly searched = new Map<string | null, number>();

  /**
   * @param blocks - the flat array, not changed while this is in use
   * @param slot - the index the blocks go to, before anything moves
   * @param targetId - the parent the roots go under
   * @param indexOf - a block's index in `blocks`
   */
  constructor(
    private readonly blocks: readonly Block[],
    private readonly slot: number,
    private readonly targetId: string | null,
    private readonly indexOf: (block: Block) => number
  ) {
    this.left = new IndexCounter(blocks.length);
    this.edge = { before: slot - 1, after: slot };
  }

  /**
   * Moves one more subtree to the end of the landed blocks.
   * @param members - the subtree, root first, in flat order
   * @returns its index moves (none when it already ends at the slot), and the root's index after them
   */
  public move(members: readonly Block[]): { moves: ReplayedMove[]; index: number } {
    const root = members[0];
    const from = this.positionOf(root);
    const slot = this.landedStart() + this.landed.length;

    if (slot > from && slot <= from + members.length) {
      this.roots.add(root);

      return { moves: [], index: from };
    }

    const carried = carriedBy(members);
    const moves = members.flatMap((member, at) => {
      const anchor = at === 0 ? undefined : members[at - 1];

      if (anchor === undefined || this.positionOf(member) !== this.positionOf(anchor) + 1) {
        return [ this.relocate(member, anchor, carried(member)) ];
      }
      if (!this.places.has(member)) {
        // Already right after it, but the next subtree lands after this one too.
        this.land([ member ], anchor);
      }

      return [];
    });

    this.roots.add(root);
    if (moves[0].report.slotParentId === root.parentId) {
      moves[0].previousSiblingId = this.childBeforeSlot(root.parentId);
    }

    return { moves, index: this.positionOf(root) };
  }

  /**
   * One `Blocks.move`.
   * @param block - the block to move
   * @param anchor - the landed block it goes after; none = after every landed block
   * @param nested - the blocks inside its holder, in flat order
   */
  private relocate(block: Block, anchor: Block | undefined, nested: readonly Block[]): ReplayedMove {
    const fromIndex = this.positionOf(block);
    const before = anchor === undefined ? this.landedStart() + this.landed.length : this.positionOf(anchor) + 1;
    const toIndex = fromIndex < before ? before - 1 : before;
    const slotParentId = this.slotParent(toIndex, fromIndex);

    const at = this.land([ block, ...nested ], anchor);

    return {
      report: { block, fromIndex, toIndex, resolvedIndex: this.landedStart() + at, slotParentId },
      neighbours: { previous: this.at(toIndex - 1), next: this.at(toIndex + 1) },
    };
  }

  /**
   * Puts blocks among the landed ones.
   * @param blocks - the blocks, in order
   * @param anchor - the landed block they go after; none = after every landed block
   * @returns the place of the first
   */
  private land(blocks: readonly Block[], anchor: Block | undefined): number {
    blocks.forEach(block => this.take(block));

    const at = anchor === undefined ? this.landed.length : this.placeOf(anchor) + 1;

    insertAll(this.landed, at, blocks);
    this.renumber(at);

    return at;
  }

  /**
   * The parent of the block at `toIndex` before the move. A forward move lands
   * AFTER that block, so when the next one is its first child, the slot is inside it.
   */
  private slotParent(toIndex: number, fromIndex: number): string | null {
    const neighbor = this.at(toIndex);

    if (neighbor === undefined) {
      return null;
    }

    const next = toIndex > fromIndex ? this.at(toIndex + 1) : undefined;

    return next !== undefined && this.parentOf(next) === neighbor.id ? neighbor.id : this.parentOf(neighbor);
  }

  /**
   * The nearest child of `parentId` before the landed blocks, or null when the
   * parent comes first. Goes on where the last search for it ended.
   */
  private childBeforeSlot(parentId: string | null): string | null {
    const cursor = { index: Math.min(this.searched.get(parentId) ?? this.edge.before, this.edge.before) };
    const passes = (block: Block): boolean =>
      this.places.has(block) || (block.id !== parentId && this.parentOf(block) !== parentId);

    while (cursor.index >= 0 && passes(this.blocks[cursor.index])) {
      cursor.index--;
    }
    this.searched.set(parentId, cursor.index);

    const found = cursor.index < 0 ? undefined : this.blocks[cursor.index];

    return found === undefined || found.id === parentId ? null : found.id;
  }

  private parentOf(block: Block): string | null {
    return this.roots.has(block) ? this.targetId : block.parentId;
  }

  private take(block: Block): void {
    const place = this.places.get(block);

    if (place !== undefined) {
      this.landed.splice(place, 1);
      this.renumber(place);

      return;
    }
    // Its place is written once the whole move landed.
    this.places.set(block, -1);
    this.left.add(this.indexOf(block));

    while (this.edge.before >= 0 && this.places.has(this.blocks[this.edge.before])) {
      this.edge.before--;
    }
    while (this.edge.after < this.blocks.length && this.places.has(this.blocks[this.edge.after])) {
      this.edge.after++;
    }
  }

  private placeOf(block: Block): number {
    return this.places.get(block) ?? -1;
  }

  private renumber(from: number): void {
    for (const cursor = { at: from }; cursor.at < this.landed.length; cursor.at++) {
      this.places.set(this.landed[cursor.at], cursor.at);
    }
  }

  private landedStart(): number {
    return this.slot - this.left.below(this.slot);
  }

  private positionOf(block: Block): number {
    if (this.places.has(block)) {
      return this.landedStart() + this.placeOf(block);
    }

    const index = this.indexOf(block);

    return index - this.left.below(index) + (index >= this.slot ? this.landed.length : 0);
  }

  /** The block at a position next to the landed ones or among them. */
  private at(position: number): Block | undefined {
    const at = position - this.landedStart();

    if (at >= 0 && at < this.landed.length) {
      return this.landed[at];
    }

    const cursor = { index: at < 0 ? this.edge.before : this.edge.after, skip: at < 0 ? -1 - at : at - this.landed.length };
    const step = at < 0 ? -1 : 1;

    while (cursor.skip > 0 && this.blocks[cursor.index] !== undefined) {
      cursor.index += step;
      cursor.skip -= this.places.has(this.blocks[cursor.index]) ? 0 : 1;
    }

    return this.blocks[cursor.index];
  }
}

/**
 * For a member, the other members whose holders sit inside its holder, in flat
 * order. Each holder's way up is walked once.
 * @param members - a subtree, in flat order
 */
const carriedBy = (members: readonly Block[]): (member: Block) => readonly Block[] => {
  if (members.length === 1) {
    return () => [];
  }

  const owners = new Map<Element, Block>(members.map(member => [ member.holder, member ]));
  const inside = new Map<Block, Block[]>();

  members.forEach(member => {
    const cursor = { element: member.holder.parentElement };

    while (cursor.element !== null) {
      const owner = owners.get(cursor.element);
      const held = owner === undefined ? undefined : inside.get(owner);

      if (held !== undefined) {
        held.push(member);
      } else if (owner !== undefined) {
        inside.set(owner, [ member ]);
      }
      cursor.element = cursor.element.parentElement;
    }
  });

  return member => inside.get(member) ?? [];
};
