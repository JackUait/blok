import type { History, HistoryValue } from '../../../types/api/history';
import type { DatabaseLinkedRows, DatabaseRow, PropertyValue } from './types';
import { nanoid } from 'nanoid';

interface SourceRef {
  documentId: string;
  databaseId: string;
}

export interface LinkedRowChange {
  id: string;
  properties: Record<string, PropertyValue>;
}

type Write =
  | { kind: 'create'; rows: DatabaseRow[]; copyOf?: string }
  | { kind: 'delete' | 'restore'; rows: DatabaseRow[] }
  | { kind: 'update'; rows: LinkedRowChange[] };

interface Step {
  ref: SourceRef;
  redo: Write;
  undo: Write;
}

export interface LinkedRowsHost {
  ref: () => SourceRef | undefined;
  lever: () => DatabaseLinkedRows | undefined;
  rows: () => DatabaseRow[];
  show: (rows: DatabaseRow[]) => void;
  failed: (error: unknown) => void;
  /** The last write under way has ended. `failed`: the rows on show may be wrong. */
  settled: (failed: boolean) => void;
  history: () => History | undefined;
  historyKey: () => string;
}

const applied = (rows: DatabaseRow[], write: Write): DatabaseRow[] => {
  if (write.kind === 'update') {
    const changes = new Map(write.rows.map((row) => [row.id, row.properties]));

    return rows.map((row) => (changes.has(row.id) ? { ...row, properties: { ...row.properties, ...changes.get(row.id) } } : row));
  }
  const ids = new Set(write.rows.map((row) => row.id));
  const others = rows.filter((row) => !ids.has(row.id));

  return write.kind === 'delete' ? others : [...others, ...write.rows];
};

/** Writes the rows of a source in another document through the host: shown at once, sent one after another. */
export class LinkedRows {
  private readonly host: LinkedRowsHost;
  /** Kept in memory: the tracked history value is shared with readers who may not see the source. */
  private readonly steps = new Map<string, Step>();
  private value: HistoryValue<string> | undefined;
  private current: string | undefined;
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private anyFailed = false;

  constructor(host: LinkedRowsHost) {
    this.host = host;
  }

  /** A write is under way: an answer of the source may be older than what shows. */
  get busy(): boolean {
    return this.pending > 0;
  }

  update(changes: LinkedRowChange[]): void {
    const rows = new Map(this.host.rows().map((row) => [row.id, row]));
    const known = changes.filter((change) => rows.has(change.id));

    if (known.length === 0) return;
    const before = known.map(({ id, properties }) => ({
      id,
      properties: Object.fromEntries(Object.keys(properties).map((key) => [key, rows.get(id)?.properties[key] ?? null])),
    }));

    this.write({ kind: 'update', rows: known }, { kind: 'update', rows: before });
  }

  /** @param copyOf - the row a single new one duplicates */
  create(rows: DatabaseRow[], copyOf?: string): void {
    this.write({ kind: 'create', rows, copyOf }, { kind: 'delete', rows });
  }

  delete(rowIds: string[]): void {
    const ids = new Set(rowIds);
    const rows = this.host.rows().filter((row) => ids.has(row.id));

    if (rows.length > 0) this.write({ kind: 'delete', rows }, { kind: 'restore', rows });
  }

  private write(redo: Write, undo: Write): void {
    const ref = this.host.ref();
    const lever = this.host.lever();

    if (ref === undefined || lever === undefined) return;
    const token = nanoid();

    // A new row comes back through `restore` too: its page may hold more than its values by then.
    if (lever.restore !== undefined || redo.kind === 'update') {
      this.steps.set(token, { ref, redo: redo.kind === 'create' ? { kind: 'restore', rows: redo.rows } : redo, undo });
      this.record(token);
    }
    this.run(redo, ref, lever, token);
  }

  private record(token: string): void {
    this.value ??= this.host.history()?.track<string>(this.host.historyKey(), (next, { source }) => {
      if (source !== 'remote') this.replay(next, source);
    });
    this.value?.set(token);
    this.current = token;
  }

  private replay(next: string | undefined, source: 'undo' | 'redo'): void {
    const token = source === 'undo' ? this.current : next;
    const step = token === undefined ? undefined : this.steps.get(token);
    const ref = this.host.ref();
    const lever = this.host.lever();

    this.current = next;
    if (token === undefined || step === undefined || lever === undefined || ref?.documentId !== step.ref.documentId || ref.databaseId !== step.ref.databaseId) return;
    this.run(source === 'undo' ? step.undo : step.redo, ref, lever, token);
  }

  private run(write: Write, ref: SourceRef, lever: DatabaseLinkedRows, token: string): void {
    this.host.show(applied(this.host.rows(), write));
    this.pending += 1;
    this.queue = this.queue.then(() => LinkedRows.send(write, ref, lever)).catch((error: unknown) => {
      this.anyFailed = true;
      this.steps.delete(token);
      this.host.failed(error);
    }).then(() => {
      this.pending -= 1;
      if (this.pending > 0) return;
      const failed = this.anyFailed;

      this.anyFailed = false;
      this.host.settled(failed);
    });
  }

  private static async send(write: Write, ref: SourceRef, lever: DatabaseLinkedRows): Promise<void> {
    if (write.kind === 'update') {
      await lever.update({ ...ref, rows: write.rows });
    } else if (write.kind === 'create') {
      await lever.create({ ...ref, rows: write.rows.map(({ id, position, properties }) => ({ id, position, properties, ...(write.copyOf === undefined ? {} : { copyOf: write.copyOf }) })) });
    } else {
      await lever[write.kind]?.({ ...ref, rowIds: write.rows.map((row) => row.id) });
    }
  }
}
