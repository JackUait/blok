import * as Y from 'yjs';

/** Keys of a block that decide where it sits, or whether it is read at all. */
const STRUCTURAL_KEYS = ['id', 'type', 'data', 'parentId', 'contentIds'];

/** With more added blocks than this in one change, reading the whole tree again is as cheap. */
const FEW_ADDED = 32;

type ChangedType = Y.Transaction['changed'] extends Map<infer T, unknown> ? T : never;

/** The document's blocks in reading order. */
export interface TreeOrder {
  ids: string[];
  /** Every block is well-formed and listed exactly once, by its own parent. Such a tree needs no repair. */
  plain: boolean;
}

/**
 * The order arrays as they stood before a remote update: which ids were in
 * SOME array, and how many copies of each id each array held.
 */
export interface StructuralSnapshot {
  placed: Set<string>;
  counts: Map<Y.Array<string>, Map<string, number>>;
}

/** Ids a change put into one order array, in list order. `ownerId` is null for the root order. */
interface Insertion {
  order: Y.Array<string>;
  ownerId: string | null;
  ids: string[];
}

/**
 * Remembers answers about a document's block tree until the tree changes. A
 * change that only adds blocks adds them to the answers instead.
 *
 * Every remote update asks for the order of the whole document and checks it
 * for damage. Most remote updates are one typed letter or one new block.
 */
export class StructureWatch {
  /** Transactions whose changes are not counted yet: nothing is remembered. */
  private readonly open = new Set<Y.Transaction>();
  private treeOrder: TreeOrder | null = null;
  /** The order as read while a transaction was open, and how much was written by then. */
  private midway: { written: string; order: TreeOrder } | null = null;
  private snapshot: StructuralSnapshot | null = null;
  private checked = false;

  constructor(
    private readonly doc: Y.Doc,
    private readonly blocks: Y.Map<Y.Map<unknown>>,
    private readonly root: Y.Array<string>
  ) {
    doc.on('beforeTransaction', (transaction) => {
      this.open.add(transaction);
      this.midway = null;
    });
    // Before any observer runs, so an observer never reads an old answer.
    doc.on('beforeObserverCalls', (transaction) => {
      this.open.delete(transaction);
      this.midway = null;
      if (Array.from(transaction.changed).some(([type, keys]) => this.isStructural(type, keys)) && !this.grow(transaction)) {
        this.treeOrder = null;
        this.snapshot = null;
        this.checked = false;
      }
    });
  }

  /** Whether this watch belongs to `doc`. A reset swaps the document. */
  public isOf(doc: Y.Doc): boolean {
    return this.doc === doc;
  }

  /**
   * `compute()`, or its answer from before if the tree is still the same.
   * Callers share the answer: they must not change it.
   */
  public keepOrder(compute: () => TreeOrder): TreeOrder {
    if (this.open.size > 0) {
      return this.keepMidway(compute);
    }
    this.treeOrder ??= compute();

    return this.treeOrder;
  }

  private keepMidway(compute: () => TreeOrder): TreeOrder {
    const written = this.written();

    if (this.midway?.written === written) {
      return this.midway.order;
    }

    const order = compute();

    // Read again: a reader may write.
    this.midway = this.written() === written ? { written, order } : null;

    return order;
  }

  /** Changes with every write: Yjs only ever adds items and marks items deleted. */
  private written(): string {
    const clients = Array.from(this.doc.store.clients.keys());
    const added = clients.reduce((sum, client) => sum + Y.getState(this.doc.store, client), 0);
    const deleted = Array.from(this.open)
      .flatMap((transaction) => Array.from(transaction.deleteSet.clients.values()))
      .reduce((sum, items) => sum + items.length, 0);

    return `${added} ${deleted}`;
  }

  /** Same as `keepOrder`, for the order arrays. */
  public keepSnapshot(compute: () => StructuralSnapshot): StructuralSnapshot {
    if (this.open.size > 0) {
      return compute();
    }
    this.snapshot ??= compute();

    return this.snapshot;
  }

  /** Whether this exact tree was already checked and needed no repair. */
  public get isSound(): boolean {
    return this.checked && this.open.size === 0;
  }

  /** The tree as it stands needed no repair. */
  public markSound(): void {
    this.checked = this.open.size === 0;
  }

  private isStructural(type: ChangedType, keys: Set<string | null>): boolean {
    const blocks: unknown = this.blocks;

    // Any array: a block's `contentIds` is one, and few others change often.
    if (type === blocks || type instanceof Y.Array) {
      return true;
    }

    return type.parent === blocks && STRUCTURAL_KEYS.some((key) => keys.has(key));
  }

  /**
   * Add the blocks this change added to the remembered answers.
   * @returns false when the change did anything else to the tree, or the tree was not plain
   */
  private grow(transaction: Y.Transaction): boolean {
    const treeOrder = this.treeOrder;
    const insertions = treeOrder?.plain === true ? this.insertionsOf(transaction, treeOrder.ids) : null;

    if (treeOrder === null || insertions === null) {
      return false;
    }

    insertions.forEach(({ order, ownerId, ids }) => {
      const list = order.toArray();

      ids.forEach((id) => {
        treeOrder.ids.splice(this.slotAfter(list[list.indexOf(id) - 1], ownerId, treeOrder.ids), 0, id);
        this.addToSnapshot(id, order);
      });
    });
    this.checked = true;

    return true;
  }

  /** What the change put where, or null unless all it did was add childless blocks, each listed once by its parent. */
  private insertionsOf(transaction: Y.Transaction, known: readonly string[]): Insertion[] | null {
    const added = new Set<string>();
    const insertions: Insertion[] = [];

    for (const [type, keys] of transaction.changed) {
      const changed: unknown = type;

      if (!this.isStructural(type, keys)) {
        continue;
      }
      if (changed === this.blocks) {
        keys.forEach((key) => added.add(String(key)));
        continue;
      }

      const insertion = changed instanceof Y.Array ? this.insertionInto(changed as Y.Array<string>, transaction) : null;

      if (insertion === null) {
        return null;
      }
      insertions.push(insertion);
    }

    const listed = insertions.flatMap(({ ids }) => ids);
    const isAddOnly = added.size <= FEW_ADDED
      && listed.length === added.size
      && new Set(listed).size === listed.length
      && insertions.every(({ ids, ownerId }) => ids.every((id) =>
        added.has(id) && !known.includes(id) && this.isLeafUnder(id, ownerId)));

    return isAddOnly ? insertions : null;
  }

  private insertionInto(order: Y.Array<string>, transaction: Y.Transaction): Insertion | null {
    const owner = order.parent;
    const ownerId = owner instanceof Y.Map ? owner._item?.parentSub ?? null : null;
    const isOrder = order === this.root || (ownerId !== null && this.blocks.get(ownerId)?.get('contentIds') === order);
    const delta = isOrder ? new Y.YEvent(order, transaction).changes.delta : [];

    if (!isOrder || delta.some((part) => part.delete !== undefined)) {
      return null;
    }

    const ids: unknown[] = delta.flatMap((part) => (Array.isArray(part.insert) ? part.insert as unknown[] : []));

    return ids.every((id): id is string => typeof id === 'string') ? { order, ownerId, ids } : null;
  }

  private isLeafUnder(id: string, ownerId: string | null): boolean {
    const yblock: unknown = this.blocks.get(id);

    if (!(yblock instanceof Y.Map)) {
      return false;
    }

    const contentIds: unknown = yblock.get('contentIds');

    return typeof yblock.get('id') === 'string'
      && typeof yblock.get('type') === 'string'
      && yblock.get('data') instanceof Y.Map
      && this.parentOf(id) === ownerId
      && contentIds instanceof Y.Array
      && contentIds.length === 0;
  }

  /** Where a block goes in `ids`: right after everything under `previous`, or first under its owner. */
  private slotAfter(previous: string | undefined, ownerId: string | null, ids: readonly string[]): number {
    if (previous === undefined) {
      return ownerId === null ? 0 : ids.indexOf(ownerId) + 1;
    }

    const start = ids.indexOf(previous) + 1;
    const under = new Set<string | null>([ previous ]);
    const length = ids.slice(start).findIndex((id) => {
      if (!under.has(this.parentOf(id))) {
        return true;
      }
      under.add(id);

      return false;
    });

    return length === -1 ? ids.length : start + length;
  }

  private parentOf(id: string): string | null {
    const parentId: unknown = this.blocks.get(id)?.get('parentId');

    return typeof parentId === 'string' ? parentId : null;
  }

  private addToSnapshot(id: string, order: Y.Array<string>): void {
    const contentIds: unknown = this.blocks.get(id)?.get('contentIds');

    this.snapshot?.placed.add(id);
    this.snapshot?.counts.get(order)?.set(id, 1);
    if (contentIds instanceof Y.Array) {
      this.snapshot?.counts.set(contentIds as Y.Array<string>, new Map());
    }
  }
}
