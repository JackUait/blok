import { Dom as $ } from '../dom';
import type { BlokEventMap } from '../events';
import { RedactorDomChanged } from '../events';
import type { RedactorDomChangedPayload } from '../events/RedactorDomChanged';
import type { EventsDispatcher } from '../utils/events';
import { isDrawnStyle } from '../utils/drawn-styles';
import { closestOnce } from '../utils/closest-once';
import { groupMutationsByElement, isMutationBelongsToElement, isSelectionMark } from '../utils/mutations';

interface Watcher {
  /** The block's holder. Its tool element is always inside. */
  holder: Element | null;
  getToolElement: () => HTMLElement | null;
  onMutation: (mutations: MutationRecord[]) => void;
}

/**
 * Routes each DOM batch of one bus to the blocks it touched. One bus
 * subscription for the whole editor: with one per block, every keystroke ran
 * a listener for every block of the document.
 */
class MutationRouter {
  /** Each watcher's place in line: they are called in the order they started watching. */
  private readonly watchers = new Map<Watcher, number>();
  private readonly byHolder = new Map<Element, Set<Watcher>>();
  /** Watchers that gave no holder. Asked about every batch. */
  private readonly unplaced = new Set<Watcher>();
  private added = 0;

  constructor(private readonly bus: EventsDispatcher<BlokEventMap>) {}

  public add(watcher: Watcher): void {
    if (this.watchers.size === 0) {
      this.bus.on(RedactorDomChanged, this.route);
    }
    this.watchers.set(watcher, this.added++);

    if (watcher.holder === null) {
      this.unplaced.add(watcher);

      return;
    }

    const known = this.byHolder.get(watcher.holder);

    if (known === undefined) {
      this.byHolder.set(watcher.holder, new Set([ watcher ]));
    } else {
      known.add(watcher);
    }
  }

  public remove(watcher: Watcher): void {
    const known = watcher.holder === null ? this.unplaced : this.byHolder.get(watcher.holder);

    known?.delete(watcher);
    if (watcher.holder !== null && known?.size === 0) {
      this.byHolder.delete(watcher.holder);
    }
    if (this.watchers.delete(watcher) && this.watchers.size === 0) {
      this.bus.off(RedactorDomChanged, this.route);
    }
  }

  /**
   * The watchers whose holder is at or above a changed node, in line order.
   * All of them when a changed node hangs in a removed piece with no holder at
   * its top: that piece may be some block's old tool element.
   */
  private watchersNear(mutations: MutationRecord[]): Watcher[] {
    if (this.byHolder.size === 0) {
      return [...this.watchers.keys()];
    }

    const near = new Set<Watcher>(this.unplaced);
    const seen = new Set<Node>();

    for (const { target } of mutations) {
      const step: { node: Node | null; top: Node } = { node: target, top: target };

      while (step.node !== null && !seen.has(step.node)) {
        seen.add(step.node);
        this.byHolder.get(step.node as Element)?.forEach((watcher) => near.add(watcher));
        step.top = step.node;
        step.node = step.node.parentNode;
      }

      const endsInRemovedPiece = step.node === null
        && step.top.nodeType !== Node.DOCUMENT_NODE
        && !this.byHolder.has(step.top as Element);

      if (endsInRemovedPiece) {
        return [...this.watchers.keys()];
      }
    }

    return [...near].sort((one, other) => (this.watchers.get(one) ?? 0) - (this.watchers.get(other) ?? 0));
  }

  private readonly route = (payload: RedactorDomChangedPayload): void => {
    // Selecting a big table writes several marks per cell.
    const mutations = payload.mutations.filter((mutation) => !isSelectionMark(mutation));

    if (mutations.length === 0) {
      return;
    }
    const watchers = this.watchersNear(mutations);
    const elements = watchers.map(watcher => watcher.getToolElement());
    const watched = new Set<Node>(elements.filter((element) => element !== null));
    const grouped = groupMutationsByElement(mutations, watched);

    watchers.forEach((watcher, index) => {
      const element = watcher.getToolElement();

      if (element === null) {
        return;
      }

      // Swapped in by an earlier block of this batch: the grouping never saw it.
      const records = element === elements[index]
        ? grouped.get(element)
        : mutations.filter(mutation => isMutationBelongsToElement(mutation, element));

      // An earlier block of this batch may have stopped this one from watching.
      if (records === undefined || records.length === 0 || !this.watchers.has(watcher)) {
        return;
      }

      // A copy: two blocks can share one element, and the receiver owns its array.
      watcher.onMutation([...records]);
    });
  };
}

/** Keyed by the bus so a dropped editor's blocks are not kept alive here. */
const routers = new WeakMap<EventsDispatcher<BlokEventMap>, MutationRouter>();

const routerOf = (bus: EventsDispatcher<BlokEventMap>): MutationRouter => {
  const existing = routers.get(bus);

  if (existing !== undefined) {
    return existing;
  }

  const router = new MutationRouter(bus);

  routers.set(bus, router);

  return router;
};

const includesNode = (list: NodeList, node: Node): boolean => {
  for (const item of list) {
    if (item === node) {
      return true;
    }
  }

  return false;
};

/**
 * Result of handling a mutation
 */
export interface MutationHandleResult {
  /**
   * Whether the mutation should trigger a block update event
   */
  shouldFireUpdate: boolean;

  /**
   * Whether the batch holds only what a gesture draws (see `drawStyles`): no
   * text and no saved data changed.
   */
  isDrawnOnly: boolean;

  /**
   * New tool root element if it was replaced, null otherwise
   */
  newToolRoot: HTMLElement | null;
}

/**
 * Handles mutation observation and filtering for a Block.
 * Watches for DOM changes via the blok event bus and detects tool root element changes.
 */
export class MutationHandler {
  /** Set while watching. */
  private watcher: Watcher | null = null;

  /**
   * @param getToolElement - Getter for the current tool element (may change over time)
   * @param blokEventBus - Event bus for subscribing to DOM changes
   * @param onMutation - Callback when a relevant mutation occurs
   * @param holder - the block's holder. With it, only batches inside the holder ask this block
   */
  constructor(
    private readonly getToolElement: () => HTMLElement | null,
    private readonly blokEventBus: EventsDispatcher<BlokEventMap> | null,
    private readonly onMutation: (mutations: MutationRecord[] | undefined) => void,
    private readonly holder: Element | null = null
  ) {}

  /**
   * Start watching for mutations via the blok event bus
   */
  public watch(): void {
    // A second watch() without an unwatch() would fire didMutated twice per mutation.
    if (this.watcher !== null) {
      return;
    }

    this.watcher = { holder: this.holder, getToolElement: this.getToolElement, onMutation: this.onMutation };

    if (this.blokEventBus !== null) {
      routerOf(this.blokEventBus).add(this.watcher);
    }
  }

  /**
   * Stop watching for mutations
   */
  public unwatch(): void {
    if (this.watcher === null) {
      return;
    }
    if (this.blokEventBus !== null) {
      routerOf(this.blokEventBus).remove(this.watcher);
    }
    this.watcher = null;
  }

  /**
   * Process a mutation event and determine if it should trigger an update.
   *
   * @param mutationsOrInputEvent - Mutation records, input event, or undefined for manual dispatch
   * @returns Result containing whether to fire update and any new tool root element
   */
  public handleMutation(mutationsOrInputEvent: MutationRecord[] | InputEvent | undefined): MutationHandleResult {
    const isManuallyDispatched = mutationsOrInputEvent === undefined;
    const isInputEventHandler = mutationsOrInputEvent instanceof InputEvent;
    const isMutationRecords = !isManuallyDispatched && !isInputEventHandler;

    const newToolRoot = isMutationRecords ? this.detectToolRootChange(mutationsOrInputEvent) : null;
    const shouldFireUpdate = !isMutationRecords || !this.isMutationFree(mutationsOrInputEvent);
    // Stops at the first record that is neither: a paste brings thousands.
    const isDrawnOnly = isMutationRecords
      && mutationsOrInputEvent.length > 0
      && shouldFireUpdate
      && mutationsOrInputEvent.every((record) => isDrawnStyle(record) || this.isMutationFree([ record ]));

    return { shouldFireUpdate, isDrawnOnly, newToolRoot };
  }

  /**
   * Detect if the tool's root element was replaced in the mutations.
   *
   * @param mutations - Mutation records to check
   * @returns New tool root element if replaced, null otherwise
   */
  public detectToolRootChange(mutations: MutationRecord[]): HTMLElement | null {
    const toolElement = this.getToolElement();

    if (toolElement === null) {
      return null;
    }

    for (const record of mutations) {
      if (record.type !== 'childList' || !includesNode(record.removedNodes, toolElement)) {
        continue;
      }

      const newToolElement = record.addedNodes[record.addedNodes.length - 1];

      if (newToolElement instanceof HTMLElement) {
        return newToolElement;
      }
    }

    return null;
  }

  /**
   * Cleanup resources
   */
  public destroy(): void {
    this.unwatch();
  }

  /**
   * Whether every record only affects mutation-free elements: no change of the
   * block. An empty batch does not.
   */
  private isMutationFree(records: MutationRecord[]): boolean {
    const toolElement = this.getToolElement();
    const mutationFreeAt = closestOnce('[data-blok-mutation-free="true"]');

    return records.length > 0 && records.every((record) => {
      const { addedNodes, removedNodes, target } = record;
      const changedNodes = [
        ...Array.from(addedNodes),
        ...Array.from(removedNodes),
        target,
      ];

      // Resolve the element to check for mutation-free ancestry.
      // Removed elements are detached from the DOM so their ancestor chain no longer
      // includes the container they came from. In that case we fall back to the
      // mutation record's `target` (the container from which the node was removed).
      const resolveElement = (node: Node): Element | null => {
        if (node.parentNode === target && $.isElement(target)) {
          // Inside the target, so in the same zone. Many blocks moved at once differ only here.
          return target;
        }
        if (!$.isElement(node)) {
          // Text/comment node: use parent, or fall back to the mutation target.
          return node.parentElement ?? ($.isElement(target) ? target : null);
        }

        if (!node.isConnected) {
          // Detached element: use the mutation target (its former container).
          return $.isElement(target) ? target : null;
        }

        return node;
      };

      return changedNodes.every((node) => {
        const elementToCheck = resolveElement(node);

        if (elementToCheck === null) {
          return false;
        }

        // Only consider mutation-free zones that are WITHIN this block's own tool
        // element. A mutation-free container in a parent block (e.g., toggle's
        // [data-blok-toggle-children]) must not suppress child block mutations.
        const mutationFreeAncestor = mutationFreeAt(elementToCheck);

        return mutationFreeAncestor !== null
          && toolElement !== null
          && toolElement.contains(mutationFreeAncestor);
      });
    });
  }
}
