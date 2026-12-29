import { AbstractType } from 'yjs';

import type * as Y from 'yjs';

/** Any shared type: Yjs types them by their event, so two of them never fit one parameter. */
interface SharedType {
  doc: Y.Doc | null;
  _item: Y.Item | null;
}

/**
 * What was read from a shared type, kept until something in that type changes.
 * Every reader gets the same objects: never write to them, nor give them to a
 * tool or a host.
 */
export class KeptReads {
  private readonly values = new WeakMap<SharedType, unknown>();

  /** Call for each new document. */
  public watch(doc: Y.Doc): void {
    // Before the observers: one of them may read. 'afterTransaction' comes after them.
    doc.on('beforeObserverCalls', (transaction: Y.Transaction) => {
      for (const changed of transaction.changed.keys()) {
        this.forget(changed);
      }
    });
  }

  public read<T>(type: SharedType, make: () => T): T {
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
  private forget(type: SharedType): void {
    const next: { type: SharedType | null } = { type };

    while (next.type !== null) {
      this.values.delete(next.type);
      const parent: unknown = next.type._item?.parent;

      next.type = parent instanceof AbstractType ? parent : null;
    }
  }
}
