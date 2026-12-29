import type { LayerChangedPayload } from '../../../types/events/editor-events';
import { DATA_ATTR } from '../constants/data-attributes';

/** What stands open over the page, for a host that closes it with Back. */
export interface OpenLayerOptions extends Pick<LayerChangedPayload, 'kind' | 'coversWindow'> {
  /** The root of the layer. What opens from inside it belongs to the same editor. */
  element: HTMLElement;
  /** Where it was opened from. The first one that leads to an editor counts. */
  from: Array<Element | null | undefined>;
  /** The sheet this page stands on. It cannot go without its page. */
  under?: OpenLayer;
  /** What the layer's own Close does. */
  close: () => void;
}

export interface OpenLayer {
  /** Call when the layer starts to close. Later calls do nothing. */
  end: () => void;
}

interface Watcher {
  root: () => HTMLElement | undefined;
  tell: (layer: LayerChangedPayload) => void;
}

interface Entry extends OpenLayer {
  watcher: Watcher | null;
  under?: OpenLayer;
}

const watchers = new Set<Watcher>();
/** Oldest first. */
const entries: Entry[] = [];
/** Kept after the layer is gone: a menu may open a question while it closes. */
const owners = new WeakMap<Element, Watcher>();
const counter = { last: 0 };

const watcherOf = (root: Element | null): Watcher | undefined => [...watchers].find((watcher) => root !== null && watcher.root() === root);

/** The page title may stand outside its editor; the instance pairs them. */
const editorOfTitle = (place: Element): Element | null => {
  const instance = place.closest(`[data-blok-page-header]`)?.getAttribute(DATA_ATTR.instance) ?? null;

  return instance === null ? null : document.querySelector(`[${DATA_ATTR.editor}][${DATA_ATTR.instance}="${CSS.escape(instance)}"]`);
};

/** The outermost editor counts: a host does not know the one inside a row page. */
const ownerOf = (place: Element | null, found?: Watcher): Watcher | undefined => {
  if (place === null) {
    return found;
  }

  return owners.get(place) ?? ownerOf(place.parentElement, watcherOf(place) ?? found);
};

const onlyWatcher = (): Watcher | undefined => {
  const outer = [...watchers].filter((watcher) => watcher.root()?.parentElement?.closest(`[${DATA_ATTR.editor}]`) == null);

  return outer.length === 1 ? outer[0] : undefined;
};

const findOwner = (from: OpenLayerOptions['from']): Watcher | undefined => {
  for (const place of from) {
    const owner = place == null ? undefined : ownerOf(place) ?? watcherOf(editorOfTitle(place));

    if (owner !== undefined) {
      return owner;
    }
  }

  return onlyWatcher();
};

/**
 * Tells the editor of a layer that it stands open.
 * @param options - the layer, as it is shown now
 * @returns its handle; call `end` when it starts to close
 */
export const openLayer = ({ kind, coversWindow, element, from, under, close }: OpenLayerOptions): OpenLayer => {
  const base = entries.find((entry) => entry === under);
  const watcher = base?.watcher ?? findOwner(from) ?? null;

  counter.last += 1;
  const id = `layer-${counter.last}`;
  const isOpen = (): boolean => entries.includes(entry);
  const tell = (open: boolean): void => watcher?.tell({
    id,
    kind,
    coversWindow,
    open,
    close: () => {
      if (isOpen()) {
        close();
      }

      return !isOpen();
    },
  });
  const entry: Entry = {
    watcher,
    under,
    end: () => {
      if (!isOpen()) {
        return;
      }
      entries.filter((other) => other.under === entry).reverse().forEach((page) => page.end());
      entries.splice(entries.indexOf(entry), 1);
      tell(false);
    },
  };

  if (watcher !== null) {
    owners.set(element, watcher);
  }
  entries.push(entry);
  tell(true);

  return entry;
};

/**
 * @param root - the wrapper of the editor, once it has one
 * @param tell - gets each of its layers when it opens and when it goes
 * @returns stops, and first tells that the layers still open are gone
 */
export const watchLayers = (root: Watcher['root'], tell: Watcher['tell']): (() => void) => {
  const watcher: Watcher = { root, tell };

  watchers.add(watcher);

  return () => {
    entries.filter((entry) => entry.watcher === watcher).reverse().forEach((entry) => entry.end());
    watchers.delete(watcher);
  };
};
