import { Array as YArray } from 'yjs';

interface Known {
  ranks: ReadonlyMap<unknown, number>;
  stop: () => void;
}

/**
 * The document's child orders while a replay puts many blocks back. A parent's
 * list is read once, so each child that comes back is only compared with the
 * two beside it. Call {@link forget} at the end.
 */
export class RestoredOrders {
  private readonly known = new Map<string, Known>();

  /**
   * @param parentId - a parent whose children in memory follow the document now
   * @param order - its child list in the document
   */
  public remember(parentId: string, order: unknown): void {
    this.drop(parentId);

    if (!(order instanceof YArray)) {
      return;
    }
    // A listener of a restored block can change the document in the middle.
    const drop = (): void => this.drop(parentId);

    order.observe(drop);
    this.known.set(parentId, {
      ranks: new Map(order.toArray().map((id: unknown, rank) => [id, rank])),
      stop: () => order.unobserve(drop),
    });
  }

  /**
   * Whether a child that just joined sits between the right neighbors. The
   * others were in order before it came, so then all of them are. A child the
   * document does not list (the empty paragraph of an emptied parent, until its
   * own removal runs) stands after all listed ones, as the full sort puts it.
   * @param parent - the parent, in memory
   * @param childId - the child
   */
  public isInPlace(parent: { id: string; contentIds: string[] } | undefined, childId: string): boolean {
    const ranks = parent === undefined ? undefined : this.known.get(parent.id)?.ranks;
    const at = parent?.contentIds.lastIndexOf(childId) ?? -1;
    const rank = ranks?.get(childId);

    if (parent === undefined || ranks === undefined || rank === undefined || at === -1) {
      return false;
    }
    const before = at === 0 ? -1 : ranks.get(parent.contentIds[at - 1]);
    const after = ranks.get(parent.contentIds[at + 1]) ?? Infinity;

    return before !== undefined && before < rank && rank < after;
  }

  /** Stops listening to the document. */
  public forget(): void {
    [...this.known.keys()].forEach((parentId) => this.drop(parentId));
  }

  private drop(parentId: string): void {
    this.known.get(parentId)?.stop();
    this.known.delete(parentId);
  }
}
