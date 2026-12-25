import type { API } from '@/types';

const BLOCK_CHANGED_EVENT = 'block changed';

/** A block whose component shows its child blocks. */
export interface ContainerWatcher {
  readonly id: string;
  /** The blocks in the slot may have changed. */
  onChange(): void;
}

export interface ChildWatch {
  watch(api: API, watcher: ContainerWatcher): () => void;
  /** The blocks that are in the container's slot now. */
  setHosted(watcher: ContainerWatcher, ids: readonly string[]): void;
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
 * Tells containers when their child list changes. One listener per editor, and
 * lookups by id: a page may hold thousands of containers.
 */
export const createChildWatch = (): ChildWatch => {
  // A set: a container drawn again starts before the old one stops.
  const byId = new Map<string, Set<ContainerWatcher>>();
  const hosts = new Map<string, ContainerWatcher>();
  const hosted = new Map<ContainerWatcher, readonly string[]>();
  const state: { stop: (() => void) | null } = { stop: null };

  const letGo = (watcher: ContainerWatcher): void => {
    hosted.get(watcher)?.forEach((id) => {
      if (hosts.get(id) === watcher) {
        hosts.delete(id);
      }
    });
    hosted.delete(watcher);
  };

  const listen = (api: API): (() => void) => {
    // A unit test of a block may pass an `api` without events.
    const events = api.events as API['events'] | undefined;

    const onChanged = (payload?: unknown): void => {
      const { type, detail } = (payload as BlockChange | undefined)?.event ?? {};
      const id = detail?.target?.id;

      // An edit of a block's own data moves nothing. A replayed one may.
      if (id === undefined || (type === 'block-changed' && detail?.replaySource === undefined)) {
        return;
      }
      const touched = new Set([...withAncestors(api, id)].flatMap((above) => [...(byId.get(above) ?? [])]));
      // The container the block was removed from or moved out of.
      const host = hosts.get(id);

      if (host !== undefined) {
        touched.add(host);
      }
      touched.forEach((watcher) => watcher.onChange());
    };

    events?.on(BLOCK_CHANGED_EVENT, onChanged);

    return () => events?.off(BLOCK_CHANGED_EVENT, onChanged);
  };

  return {
    watch(api, watcher): () => void {
      const { id } = watcher;
      const watchers = byId.get(id) ?? new Set();

      byId.set(id, watchers.add(watcher));
      state.stop ??= listen(api);

      return (): void => {
        letGo(watcher);
        watchers.delete(watcher);
        if (watchers.size === 0 && byId.get(id) === watchers) {
          byId.delete(id);
        }
        if (byId.size === 0) {
          state.stop?.();
          state.stop = null;
        }
      };
    },
    setHosted(watcher, ids): void {
      letGo(watcher);
      hosted.set(watcher, ids);
      ids.forEach((id) => hosts.set(id, watcher));
    },
    refresh(id): void {
      byId.get(id)?.forEach((watcher) => watcher.onChange());
    },
  };
};
