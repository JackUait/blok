import type { API } from '../../types';
import { onEmptyChange } from '../components/utils/block-structure';

type Events = API['events'];

const BLOCK_CHANGED = 'block changed';

interface Feed {
  runs: Set<() => void>;
  listener: (data: unknown) => void;
}

/** Keyed by the editor's events object, which all its tools share. */
const feeds = new WeakMap<Events, Feed>();

const changesTheList = (data: unknown): boolean => {
  if (typeof data !== 'object' || data === null || !('event' in data)) {
    return false;
  }

  const { event } = data;

  return typeof event === 'object' && event !== null && 'type' in event
    && (event.type === 'block-added' || event.type === 'block-removed');
};

/** How to stop watching the children, by the function that runs. */
const watched = new WeakMap<() => void, () => void>();

/**
 * Runs `run` after a block is added or removed, and when `parentId` gets its
 * first child or loses its last one: a move adds and removes no block. One listener for the whole
 * editor: with one per tool, every key ran a listener for every toggle and
 * numbered item of the document.
 */
export const onBlockListChange = (events: Events, run: () => void, parentId?: string): void => {
  if (parentId !== undefined) {
    watched.get(run)?.();
    watched.set(run, onEmptyChange(parentId, run));
  }

  const known = feeds.get(events);

  if (known !== undefined) {
    known.runs.add(run);

    return;
  }

  const runs = new Set([ run ]);
  // Returns nothing: the bus passes a returned value on as the payload.
  const listener = (data: unknown): void => {
    if (!changesTheList(data)) {
      return;
    }
    // A copy: one added during the event waits for the next, one removed is skipped.
    for (const each of [ ...runs ]) {
      if (runs.has(each)) {
        each();
      }
    }
  };

  feeds.set(events, { runs, listener });
  events.on(BLOCK_CHANGED, listener);
};

export const offBlockListChange = (events: Events, run: () => void): void => {
  watched.get(run)?.();
  watched.delete(run);

  const feed = feeds.get(events);

  if (feed?.runs.delete(run) === true && feed.runs.size === 0) {
    feeds.delete(events);
    events.off(BLOCK_CHANGED, feed.listener);
  }
};
