import type { SnapBlock } from './snapshot';

// A store this far from its base makes a new one, so a fork copies few entries.
const MAX_CHANGES = 256;

/** A `Map` of blocks, in the same order, whose copies share all that neither changed. */
export class BlockStore {
  /** A block, or null for one dropped from the base. */
  private changes = new Map<string, SnapBlock | null>();

  constructor(private base: ReadonlyMap<string, SnapBlock>) {}

  public get(id: string): SnapBlock | undefined {
    const changed = this.changes.get(id);

    return changed === undefined ? this.base.get(id) : changed ?? undefined;
  }

  public has(id: string): boolean {
    return this.get(id) !== undefined;
  }

  public set(id: string, block: SnapBlock): void {
    // A Map puts a dropped key last when it comes back.
    if (this.changes.get(id) === null) {
      this.settle();
    }
    this.changes.set(id, block);
  }

  public delete(id: string): void {
    if (this.base.has(id)) {
      this.changes.set(id, null);
    } else {
      this.changes.delete(id);
    }
  }

  public ids(): string[] {
    if (this.changes.size === 0) {
      return [...this.base.keys()];
    }

    return [...this.merged().keys()];
  }

  public fork(): BlockStore {
    if (this.changes.size > MAX_CHANGES) {
      this.settle();
    }
    const copy = new BlockStore(this.base);

    copy.changes = new Map(this.changes);

    return copy;
  }

  /** The ids whose block may differ between the two, or null when only a walk of both can tell. */
  public unlike(other: BlockStore): ReadonlySet<string> | null {
    return this.base === other.base ? new Set([...this.changes.keys(), ...other.changes.keys()]) : null;
  }

  private merged(): Map<string, SnapBlock> {
    const merged = new Map(this.base);

    this.changes.forEach((block, id) => {
      if (block === null) {
        merged.delete(id);
      } else {
        merged.set(id, block);
      }
    });

    return merged;
  }

  private settle(): void {
    this.base = this.merged();
    this.changes = new Map();
  }
}
