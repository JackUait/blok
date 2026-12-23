import * as Y from 'yjs';

/** Keys of a block that decide where it sits, or whether it is read at all. */
const STRUCTURAL_KEYS = ['id', 'type', 'data', 'parentId', 'contentIds'];

type ChangedType = Y.Transaction['changed'] extends Map<infer T, unknown> ? T : never;

/**
 * Remembers answers about a document's block tree until the tree changes.
 *
 * Every remote update asks for the order of the whole document and checks it
 * for damage, and most remote updates are one typed letter.
 */
export class StructureWatch {
  /** Transactions whose changes are not counted yet: nothing is remembered. */
  private readonly open = new Set<Y.Transaction>();
  private readonly answers = new Map<string, unknown>();
  private checked = false;

  constructor(
    private readonly doc: Y.Doc,
    private readonly blocks: Y.Map<Y.Map<unknown>>
  ) {
    doc.on('beforeTransaction', (transaction) => {
      this.open.add(transaction);
    });
    // Before any observer runs, so an observer never reads an old answer.
    doc.on('beforeObserverCalls', (transaction) => {
      this.open.delete(transaction);
      if (Array.from(transaction.changed).some(([type, keys]) => this.isStructural(type, keys))) {
        this.answers.clear();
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
  public keep<T>(name: string, compute: () => T): T {
    if (this.open.size > 0) {
      return compute();
    }
    if (!this.answers.has(name)) {
      this.answers.set(name, compute());
    }

    return this.answers.get(name) as T;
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
}
