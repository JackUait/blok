import { mayAddMatch } from './added-match';

/**
 * Answers "is there a match for `[attribute]` under this root" without a scan
 * per question. It scans again only after a change that can add or drop one.
 */
export class AttributeWatch {
  private readonly selector: string;
  private readonly observer: MutationObserver;
  private present: boolean;

  constructor(public readonly root: Element | Document, attribute: string) {
    this.selector = `[${attribute}]`;
    this.present = this.scan();
    this.observer = new MutationObserver((records) => this.note(records));
    this.observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: [ attribute ] });
  }

  /** Whether some element under the root carries the attribute right now. */
  public get hasMatch(): boolean {
    // Changes of the current task are not delivered to the observer yet.
    this.note(this.observer.takeRecords());

    return this.present;
  }

  public disconnect(): void {
    this.observer.disconnect();
  }

  private note(records: MutationRecord[]): void {
    if (this.present ? records.length > 0 : mayAddMatch(records, this.selector)) {
      this.present = this.scan();
    }
  }

  private scan(): boolean {
    return this.root.querySelector(this.selector) !== null;
  }
}
