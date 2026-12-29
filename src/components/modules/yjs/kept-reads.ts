import type * as Y from 'yjs';

/**
 * What was read from a shared type, kept until something in that type changes.
 * Every reader gets the same objects: never write to them, nor give them to a
 * tool or a host.
 */
export class KeptReads {
  private readonly values = new WeakMap<object, unknown>();

  /** Call for each new document. */
  public watch(doc: Y.Doc): void {
    // Before the observers: one of them may read. 'afterTransaction' comes after them.
    doc.on('beforeObserverCalls', (transaction: Y.Transaction) => {
      for (const changed of transaction.changed.keys()) {
        this.forget(changed);
      }
    });
  }

  public read<T>(type: Y.AbstractType<unknown>, make: () => T): T {
    // What an open transaction already changed is forgotten only when it ends.
    if ((type.doc?._transaction?.changed.size ?? 0) > 0) {
      return make();
    }
    if (this.values.has(type)) {
      return this.values.get(type) as T;
    }
    const value = make();

    this.values.set(type, value);

    return value;
  }

  /** The type and all that contain it. */
  private forget(type: Y.AbstractType<unknown>): void {
    const next: { type: unknown } = { type };

    while (typeof next.type === 'object' && next.type !== null) {
      this.values.delete(next.type);
      next.type = '_item' in next.type ? (next.type as Y.AbstractType<unknown>)._item?.parent : undefined;
    }
  }
}
