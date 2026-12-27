import type { RowKey } from '../database/row-keys';
import type { ToolActionContext } from '../../../types/tools/tool-description';

interface Peeked {
  readonly id: string;
  readonly type: string;
  readonly data: unknown;
  readonly parentId: string | null;
  readonly children: readonly string[];
}

type Peek = (id: string) => Peeked | null;

/** A database's rows, or its templates, sorted by key. */
type SortedRows = (databaseId: string, templates: boolean) => readonly RowKey[];

const peeks = new WeakMap<ToolActionContext, Peek>();
const sorted = new WeakMap<ToolActionContext, SortedRows>();
const writers = new WeakMap<ToolActionContext, (writes: readonly Write[]) => void>();

export const allowPeek = (ctx: ToolActionContext, read: Peek, rows: SortedRows, write: (writes: readonly Write[]) => void): ToolActionContext => {
  peeks.set(ctx, read);
  sorted.set(ctx, rows);
  writers.set(ctx, write);

  return ctx;
};

interface Write { readonly id: string; readonly patch: Record<string, unknown> }

/** `ctx.update` for many blocks, in order. The values are given away: do not write into them later. */
export const updateMany = (ctx: ToolActionContext, writes: readonly Write[]): void => {
  const write = writers.get(ctx);

  if (write === undefined) {
    writes.forEach(({ id, patch }) => ctx.update(id, patch));
  } else {
    write(writes);
  }
};

/** `ctx.read` without its deep copy, for walks over many blocks. The block is the document's own: never write to it. */
export const peek = (ctx: ToolActionContext, id: string): Peeked | null => {
  const read = peeks.get(ctx);

  return read === undefined ? ctx.read(id) : read(id);
};

/** The rows in key order without a look at each one, where the document keeps them so. */
export const keptRowKeys = (ctx: ToolActionContext, databaseId: string, templates: boolean): readonly RowKey[] | undefined =>
  sorted.get(ctx)?.(databaseId, templates);
