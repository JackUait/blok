/**
 * The elements under a root that match a selector, kept from the changes a
 * MutationObserver reports in place of a scan of the root after each change.
 * The observer must watch `childList` and `subtree`, and every attribute the
 * selector reads.
 */
export class MatchSet {
  private readonly found = new Set<Element>();

  constructor(private readonly root: Element, private readonly selector: string) {
    root.querySelectorAll(selector).forEach((element) => this.found.add(element));
  }

  public get size(): number {
    return this.found.size;
  }

  /** The matches, oldest first. Not the order of the page. */
  public get elements(): Element[] {
    return [...this.found];
  }

  /**
   * Takes in one batch of changes.
   * @param records - what the observer reported
   */
  public note(records: readonly MutationRecord[]): void {
    for (const record of records) {
      if (record.type === 'attributes') {
        this.check(record.target);
        continue;
      }
      record.addedNodes.forEach((node) => this.checkTree(node));
      if (this.found.size > 0) {
        record.removedNodes.forEach((node) => this.checkTree(node));
      }
    }
  }

  private checkTree(node: Node): void {
    if (!(node instanceof Element)) {
      return;
    }
    this.check(node);
    node.querySelectorAll(this.selector).forEach((element) => this.check(element));
  }

  /** A reported element may have moved on since, so its place now decides. */
  private check(node: Node): void {
    if (!(node instanceof Element)) {
      return;
    }
    if (node.matches(this.selector) && this.root.contains(node)) {
      this.found.add(node);
    } else {
      this.found.delete(node);
    }
  }
}
