import type { ToolActionContext } from '../../../types/tools/tool-description';

interface Peeked {
  readonly id: string;
  readonly type: string;
  readonly data: unknown;
  readonly parentId: string | null;
  readonly children: readonly string[];
}

type Peek = (id: string) => Peeked | null;

const peeks = new WeakMap<ToolActionContext, Peek>();

export const allowPeek = (ctx: ToolActionContext, read: Peek): ToolActionContext => {
  peeks.set(ctx, read);

  return ctx;
};

/** `ctx.read` without its deep copy, for walks over many blocks. The block is the document's own: never write to it. */
export const peek = (ctx: ToolActionContext, id: string): Peeked | null => {
  const read = peeks.get(ctx);

  return read === undefined ? ctx.read(id) : read(id);
};
