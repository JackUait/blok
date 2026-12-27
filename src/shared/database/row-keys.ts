import { comparePositions } from './positions';

/** A row or template of a database with its order key. */
export interface RowKey {
  readonly id: string;
  readonly position: string;
}

interface StoredRow {
  readonly type: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly parent: string | null;
}

interface Kept {
  position: string;
  template: boolean;
}

/** Past this share of changed rows, reading all of them again is cheaper. */
const REBUILD_SHARE = 8;

/** Where a key goes in a sorted list: before the first key that is not lower. */
const placeOf = (list: readonly RowKey[], position: string): number => {
  const range = { low: 0, high: list.length };

  while (range.low < range.high) {
    const middle = (range.low + range.high) >> 1;

    if (comparePositions(list[middle].position, position) < 0) {
      range.low = middle + 1;
    } else {
      range.high = middle;
    }
  }

  return range.low;
};

/** The rows of one database in key order, kept while blocks change: only a touched block is read again. */
export class RowKeys {
  private touched = new Set<string>();
  private kept: Map<string, Kept> | null = null;
  /** Another copy has the same map and lists: they are copied before a write. */
  private shared = false;
  private lists: { rows: RowKey[]; templates: RowKey[] } = { rows: [], templates: [] };

  constructor(
    private readonly databaseId: string,
    private readonly read: (id: string) => StoredRow | undefined,
    private readonly children: () => readonly string[]
  ) {}

  /** The same rows, for a copy of the document. Neither sees what the other is told later. */
  public copy(read: (id: string) => StoredRow | undefined, children: () => readonly string[]): RowKeys {
    const copy = new RowKeys(this.databaseId, read, children);

    copy.touched = new Set(this.touched);
    copy.kept = this.kept;
    copy.lists = this.lists;
    copy.shared = true;
    this.shared = true;

    return copy;
  }

  public touch(id: string): void {
    this.touched.add(id);
  }

  /** Sorted by key; rows with the same key are in the order of the database's children. */
  public sorted(templates: boolean): readonly RowKey[] {
    if (this.shared && this.touched.size > 0) {
      this.kept = this.kept && new Map(this.kept);
      this.lists = { rows: [...this.lists.rows], templates: [...this.lists.templates] };
      this.shared = false;
    }
    const kept = this.kept;

    if (kept === null || this.touched.size * REBUILD_SHARE > kept.size || ![...this.touched].every(id => this.refresh(kept, id))) {
      this.rebuild();
    }
    this.touched.clear();

    return templates ? this.lists.templates : this.lists.rows;
  }

  private entryOf(id: string): Kept | undefined {
    const block = this.read(id);

    return block?.type === 'database-row' && block.parent === this.databaseId
      ? { position: typeof block.data.position === 'string' ? block.data.position : '', template: block.data.template === true }
      : undefined;
  }

  private rebuild(): void {
    const kept = new Map<string, Kept>();
    const lists: { rows: RowKey[]; templates: RowKey[] } = { rows: [], templates: [] };

    for (const id of this.children()) {
      const entry = kept.has(id) ? undefined : this.entryOf(id);

      if (entry !== undefined) {
        kept.set(id, entry);
        (entry.template ? lists.templates : lists.rows).push({ id, position: entry.position });
      }
    }
    lists.rows.sort((a, b) => comparePositions(a.position, b.position));
    lists.templates.sort((a, b) => comparePositions(a.position, b.position));
    this.shared = false;
    this.kept = kept;
    this.lists = lists;
  }

  /** False when the row shares its key with another: then only the children tell their order. */
  private refresh(kept: Map<string, Kept>, id: string): boolean {
    const before = kept.get(id);
    const now = this.entryOf(id);

    if (before !== undefined) {
      const list = this.listOf(before);
      const from = placeOf(list, before.position);
      const at = list.findIndex((row, index) => index >= from && row.id === id);

      list.splice(at, 1);
      kept.delete(id);
    }
    if (now === undefined) {
      return true;
    }
    const list = this.listOf(now);
    const at = placeOf(list, now.position);

    if (list[at]?.position === now.position) {
      return false;
    }
    list.splice(at, 0, { id, position: now.position });
    kept.set(id, now);

    return true;
  }

  private listOf(entry: Kept): RowKey[] {
    return entry.template ? this.lists.templates : this.lists.rows;
  }
}
