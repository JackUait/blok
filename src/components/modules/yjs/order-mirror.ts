import * as Y from 'yjs';

type ChangedType = Y.Transaction['changed'] extends Map<infer T, unknown> ? T : never;

/**
 * A plain copy of every order array (the root order and each block's
 * `contentIds`), and for each id the arrays that hold it. Placing one block
 * asks where its id sits; without this each answer reads the whole document.
 *
 * Every local write to an order array goes through here. A write that did not
 * (undo, a peer, a rewrite) is seen when its transaction ends and drops the copy.
 */
export class OrderMirror {
  private lists: Map<Y.Array<string>, string[]> | null = null;
  private places = new Map<string, Set<Y.Array<string>>>();
  /** What this class wrote in the open transaction. */
  private readonly written = new Set<unknown>();

  constructor(
    doc: Y.Doc,
    private readonly blocks: Y.Map<Y.Map<unknown>>,
    private readonly root: Y.Array<string>
  ) {
    doc.on('beforeTransaction', (transaction) => {
      if (isForeign(transaction)) {
        this.drop();
      }
    });
    // Before any observer runs, so an observer never reads an old answer.
    doc.on('beforeObserverCalls', (transaction) => {
      if (isForeign(transaction) || Array.from(transaction.changed).some(([type, keys]) => this.missed(type, keys))) {
        this.drop();
      }
      this.written.clear();
    });
  }

  /** Forget the copy. Call it after a write to an order array that went around this class. */
  public drop(): void {
    this.lists = null;
    this.places.clear();
  }

  /**
   * The arrays that hold `id`, root order first. The list is a copy.
   * @param id - Block id
   */
  public holding(id: string): Y.Array<string>[] {
    this.read();

    const held = [...this.places.get(id) ?? []];

    // Several arrays may hold one id after a merge. The document's own order decides.
    return held.length > 1 ? this.arrays().filter((order) => held.includes(order)) : held;
  }

  /**
   * The ids in `order`. The list is live: never change it.
   * @param order - An order array
   */
  public idsIn(order: Y.Array<string>): readonly string[] {
    return this.read().get(order) ?? order.toArray();
  }

  /** `order.insert`, for an order array. */
  public insert(order: Y.Array<string>, index: number, ids: string[]): void {
    order.insert(index, ids);
    this.written.add(order);

    const list = this.lists?.get(order);

    if (list === undefined) {
      this.drop();

      return;
    }
    list.splice(index, 0, ...ids);
    ids.forEach((id) => this.place(id, order));
  }

  /**
   * Delete every occurrence of `ids` from `order`: back to front, one delete
   * per run. Never one per occurrence: concurrent moves can leave thousands of
   * duplicates in one array.
   */
  public remove(order: Y.Array<string>, ids: ReadonlySet<string>): void {
    const list = this.read().get(order);

    if (list === undefined) {
      return;
    }

    for (const run of runsOf(list, ids)) {
      order.delete(run.start, run.length);
      list.splice(run.start, run.length);
      this.written.add(order);
    }
    ids.forEach((id) => this.places.get(id)?.delete(order));
  }

  /** Must follow `blocks.set(id, …)`: the new block brings its own `contentIds`. */
  public blockSet(id: string): void {
    this.written.add(id);
    this.adopt(this.blocks.get(id)?.get('contentIds'));
  }

  /** `blocks.delete(id)`, with the block's own `contentIds`. */
  public deleteBlock(id: string): void {
    const yblock: unknown = this.blocks.get(id);
    const order: unknown = yblock instanceof Y.Map ? yblock.get('contentIds') : undefined;
    const list = order instanceof Y.Array ? this.lists?.get(order as Y.Array<string>) : undefined;

    this.blocks.delete(id);
    this.written.add(id);
    list?.forEach((child) => this.places.get(child)?.delete(order as Y.Array<string>));
    this.lists?.delete(order as Y.Array<string>);
  }

  /** Every order array in the doc, root order first. */
  public arrays(): Y.Array<string>[] {
    const arrays = [ this.root ];

    this.blocks.forEach((yblock: unknown) => {
      const contentIds: unknown = yblock instanceof Y.Map ? yblock.get('contentIds') : undefined;

      if (contentIds instanceof Y.Array) {
        arrays.push(contentIds as Y.Array<string>);
      }
    });

    return arrays;
  }

  private read(): Map<Y.Array<string>, string[]> {
    if (this.lists !== null) {
      return this.lists;
    }
    this.lists = new Map();
    this.arrays().forEach((order) => this.adopt(order));

    return this.lists;
  }

  private adopt(order: unknown): void {
    if (this.lists === null || !(order instanceof Y.Array)) {
      return;
    }

    const list = (order as Y.Array<string>).toArray();

    this.lists.set(order as Y.Array<string>, list);
    list.forEach((id) => this.place(id, order as Y.Array<string>));
  }

  private place(id: string, order: Y.Array<string>): void {
    const held = this.places.get(id);

    if (held === undefined) {
      this.places.set(id, new Set([ order ]));
    } else {
      held.add(order);
    }
  }

  /** Whether a change touched an order array without this class. */
  private missed(type: ChangedType, keys: Set<string | null>): boolean {
    const changed: unknown = type;

    if (changed === this.blocks) {
      return Array.from(keys).some((id) => !this.written.has(id));
    }
    if (changed instanceof Y.Array) {
      return (changed === this.root || changed._item?.parentSub === 'contentIds') && !this.written.has(changed);
    }

    return type.parent === (this.blocks as unknown) && keys.has('contentIds');
  }
}

const isForeign = (transaction: Y.Transaction): boolean =>
  !transaction.local || transaction.origin instanceof Y.UndoManager;

/** The runs of `ids` in `list`, last run first, so earlier indices stay valid. */
const runsOf = (list: readonly string[], ids: ReadonlySet<string>): Array<{ start: number; length: number }> => {
  const [only] = ids;
  // One id, held once: the usual case, and `indexOf` is far faster than a callback per entry.
  const first = ids.size === 1 ? list.indexOf(only) : 0;

  if (first === -1) {
    return [];
  }
  if (ids.size === 1 && list.indexOf(only, first + 1) === -1) {
    return [{ start: first, length: 1 }];
  }

  return list.reduceRight<Array<{ start: number; length: number }>>((runs, id, index) => {
    const current = runs.at(-1);

    if (!ids.has(id)) {
      return runs;
    }
    if (current?.start === index + 1) {
      current.start = index;
      current.length += 1;
    } else {
      runs.push({ start: index, length: 1 });
    }

    return runs;
  }, []);
};
