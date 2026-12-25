import type { LooseOutputData, OutputData } from '@/types';
import { toPlain } from './plain';
import type { Accessor } from './runtime-contract';
import { solid } from './solid-runtime';

export type Document = OutputData | LooseOutputData | null;

/** `data` as the host gave it. A new object for each change, so compare it by reference. */
export interface DocumentRead {
  readonly raw: Document | undefined;
  /** The document without store proxies. Undefined when the host gave none, or gave a save of ours back. */
  readonly plain: Document | undefined;
}

/**
 * Follow a store with one memo per block: an edit in place then walks one block,
 * not the whole document.
 */
const followStore = (store: Exclude<Document, null>): Accessor<Document> => {
  const blocks = solid.mapList(
    // A document from a server may have no list yet.
    () => (Array.isArray(store.blocks) ? (store.blocks as readonly unknown[]) : []),
    (block) => solid.memo(() => toPlain(block))
  );
  const page = solid.memo(() => {
    const { blocks: _blocks, ...rest } = store;

    return toPlain(rest);
  });

  return () => ({ ...page(), blocks: blocks().map((block) => block()) }) as Exclude<Document, null>;
};

/**
 * Read `data` and follow it, also when a store is edited in place. Call it in a
 * component body.
 * @param read - reads `data`. Give undefined while no editor needs it: the first walk of a big store is slow.
 * @param isOwnSave - whether this very object is what the editor gave to `onSave` last
 */
export const createDocumentReader = (
  read: () => Document | undefined,
  isOwnSave: (raw: unknown) => boolean
): Accessor<DocumentRead> => {
  // In a memo of its own: an edit in place must not make the block memos again.
  const source = solid.memo((): { raw: Document | undefined; follow: Accessor<Document | undefined> } => {
    const raw = read();

    if (raw === undefined || raw === null) {
      return { raw, follow: () => raw };
    }
    if (isOwnSave(raw)) {
      return { raw, follow: () => undefined };
    }

    return { raw, follow: solid.isStore(raw) ? followStore(raw) : () => toPlain(raw) };
  });

  return solid.memo(() => {
    const { raw, follow } = source();

    return { raw, plain: follow() };
  });
};
