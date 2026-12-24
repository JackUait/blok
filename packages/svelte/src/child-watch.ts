import type { API } from '@/types';

const BLOCK_CHANGED_EVENT = 'block changed';

/** A block whose component shows its child blocks. */
export interface ContainerWatcher {
  readonly id: string;
  /** Ids of the blocks in its slot after the last pass. */
  hosted: ReadonlySet<string>;
  /** The blocks in the slot may have changed. */
  onChange(): void;
}

export interface ChildWatch {
  watch(api: API, watcher: ContainerWatcher): () => void;
  /** Ask one container to look at its children again. */
  refresh(id: string): void;
}

interface BlockChange {
  event?: {
    type?: string;
    detail?: { target?: { id?: string }; replaySource?: string };
  };
}

/** The block and everything above it, as the tree is now. */
const withAncestors = (api: API, id: string): ReadonlySet<string> => {
  const seen = new Set<string>();
  const climb = (current: string | null | undefined): void => {
    if (current === null || current === undefined || seen.has(current)) {
      return;
    }
    seen.add(current);
    climb(api.blocks.getById(current)?.parentId);
  };

  climb(id);

  return seen;
};

/**
 * Tells containers when their child list changes. One listener per editor: a
 * page may hold thousands of containers, and each keystroke is an event.
 */
export const createChildWatch = (): ChildWatch => {
  const watchers = new Set<ContainerWatcher>();
  const state: { stop: (() => void) | null } = { stop: null };

  const listen = (api: API): (() => void) => {
    // A unit test of a block may pass an `api` without events.
    const events = api.events as API['events'] | undefined;

    const onChanged = (payload?: unknown): void => {
      const { type, detail } = (payload as BlockChange | undefined)?.event ?? {};

      // An edit of a block's own data moves nothing. A replayed one may.
      if (type === 'block-changed' && detail?.replaySource === undefined) {
        return;
      }
      const id = detail?.target?.id;
      const path = id === undefined ? null : withAncestors(api, id);

      watchers.forEach((watcher) => {
        // `hosted` finds the container a block was removed from or moved out of.
        if (id === undefined || path?.has(watcher.id) === true || watcher.hosted.has(id)) {
          watcher.onChange();
        }
      });
    };

    events?.on(BLOCK_CHANGED_EVENT, onChanged);

    return () => events?.off(BLOCK_CHANGED_EVENT, onChanged);
  };

  return {
    watch(api, watcher): () => void {
      watchers.add(watcher);
      state.stop ??= listen(api);

      return (): void => {
        watchers.delete(watcher);
        if (watchers.size === 0) {
          state.stop?.();
          state.stop = null;
        }
      };
    },
    refresh(id): void {
      watchers.forEach((watcher) => {
        if (watcher.id === id) {
          watcher.onChange();
        }
      });
    },
  };
};
