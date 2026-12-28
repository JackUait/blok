import { failure } from './errors';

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

  /** The blocks with these ids. */
  public many(ids: readonly string[]): SnapBlock[] {
    const blocks: SnapBlock[] = [];

    for (const id of ids) {
      const changed = this.changes.get(id);
      const block = changed === undefined ? this.base.get(id) : changed;

      if (block === undefined || block === null) {
        throw failure('INVALID_ARGS', `Block "${id}" disappeared from the snapshot.`, { path: '/blocks' });
      }
      blocks.push(block);
    }

    return blocks;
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

  /** The blocks here that are another object, or missing, in `other`. Null when only a walk of both can tell. */
  public unlike(other: BlockStore): SnapBlock[] | null {
    if (this.base !== other.base) {
      return null;
    }
    const found: SnapBlock[] = [];

    // A loop with no calls: a command on a database can write every row.
    for (const id of new Set([...this.changes.keys(), ...other.changes.keys()])) {
      const [here, there] = [this.changes.get(id), other.changes.get(id)];
      const block = here === undefined ? this.base.get(id) : here;

      if (block !== undefined && block !== null && block !== (there === undefined ? this.base.get(id) : there)) {
        found.push(block);
      }
    }

    return found;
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
