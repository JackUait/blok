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

/** Solid 2 warns about a computation with 2,000 sources, and each block is a few. */
const GROUP = 50;

/**
 * Follow a store with one memo per group of blocks: an edit in place then walks
 * one group, not the whole document.
 */
const followStore = (store: Exclude<Document, null>): Accessor<Document> => {
  // A document from a server may have no list yet.
  const list = (): readonly unknown[] => (Array.isArray(store.blocks) ? (store.blocks as readonly unknown[]) : []);
  const count = solid.memo(() => Math.ceil(list().length / GROUP));
  const groups = solid.mapList(
    () => Array.from({ length: count() }, (_, group) => group),
    (group) =>
      solid.memo(() => {
        const blocks = list();

        // Not up to `length`: each group would then run again for one block at the end.
        return Array.from({ length: GROUP }, (_, index) => blocks[group * GROUP + index])
          .filter((block) => block !== undefined)
          .map((block) => solid.deep(block));
      })
  );
  const page = solid.memo(() => {
    const { blocks: _blocks, ...rest } = store;

    return toPlain(rest);
  });

  return () => ({ ...page(), blocks: groups().flatMap((group) => group()) }) as Exclude<Document, null>;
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
  // Memos of their own: neither another config object nor an edit in place may
  // make the groups again.
  const given = solid.memo(read);
  const source = solid.memo((): { raw: Document | undefined; follow: Accessor<Document | undefined> } => {
    const raw = given();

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
