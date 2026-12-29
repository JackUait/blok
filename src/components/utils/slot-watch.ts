/**
 * Tells whether an element's children changed since {@link start}. Counting
 * them would walk them all.
 */
export class SlotWatch {
  private slot: Element | null = null;
  private readonly moved = new Set<Node>();
  private readonly observer = new MutationObserver((records) => this.note(records));

  /** Forgets the changes so far, and looks at `slot` from now on. */
  public start(slot: Element): void {
    if (slot !== this.slot) {
      this.observer.disconnect();
      this.observer.observe(slot, { childList: true });
      this.slot = slot;
    }
    this.observer.takeRecords();
    this.moved.clear();
  }

  /** Whether no child but `holder` came or left. */
  public changedOnlyBy(holder: Element): boolean {
    this.note(this.observer.takeRecords());

    return [...this.moved].every((node) => node === holder);
  }

  private note(records: readonly MutationRecord[]): void {
    for (const { addedNodes, removedNodes } of records) {
      // Two nodes already give the answer: no more are kept alive.
      [...addedNodes, ...removedNodes].slice(0, 2).forEach((node) => this.moved.size < 2 && this.moved.add(node));
    }
  }
}
