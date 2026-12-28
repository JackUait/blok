import { PLACE } from '../../shared/neighbor-marks';
import { DATA_ATTR } from '../constants/data-attributes';
import { PLATE, PLATE_LEAVING } from './block-neighbors';
import { closestOnce } from './closest-once';
import { LATE_PICTURE } from './picture-when-shown';

/**
 * UI attributes the open toolbox writes on the block's editable text (see
 * Toolbox.applyComboboxRoles). They never reach saved data, so they are not a
 * block change. Keep in sync with what the toolbox writes.
 */
const TOOLBOX_COMBOBOX_ATTRIBUTES = new Set([
  DATA_ATTR.slashSearch,
  'role',
  'aria-expanded',
  'aria-autocomplete',
  'aria-haspopup',
  'aria-label',
  'aria-controls',
  'aria-activedescendant',
]);

const isToolboxComboboxWrite = ({ type, attributeName, target }: MutationRecord, isInText: InPart): boolean => {
  return type === 'attributes'
    && attributeName !== null
    && TOOLBOX_COMBOBOX_ATTRIBUTES.has(attributeName)
    && isInText(target);
};

/**
 * What Blok draws inside a block, never saved: the toolbar, which moves into the
 * hovered block, also one inside a column or a tab, what a table paints over a
 * cell selection (keep in sync with TableCellSelection), and the pictures of hover controls.
 */
const CHROME = `[${DATA_ATTR.toolbar}], [data-blok-table-selection-overlay], [data-blok-table-selection-pill], [${LATE_PICTURE}]`;

/** What a tool writes on its own elements while cells are selected. */
const TOOL_SELECTION_ATTRIBUTES = new Set<string>([
  'data-blok-table-cell-selected',
  DATA_ATTR.gestureOwner,
  DATA_ATTR.toolSelection,
]);

/** What core writes while blocks are selected: on a block's holder and on its content element (SelectionManager). */
const SELECTION_MARKS = new Set<string>([DATA_ATTR.selected, PLATE, PLATE_LEAVING]);

/** A mark of core's own block selection. A tool or a host may use the same names on other elements. */
export const isSelectionMark = ({ type, attributeName, target }: MutationRecord): boolean =>
  type === 'attributes'
  && attributeName !== null
  && SELECTION_MARKS.has(attributeName)
  && target instanceof Element
  && (target.hasAttribute(DATA_ATTR.element) || target.hasAttribute(DATA_ATTR.elementContent));

type InPart = (node: Node) => boolean;

const partCheck = (selector: string): InPart => {
  const partAbove = closestOnce(selector);

  return (node) => partAbove(node instanceof Element ? node : node.parentElement) !== null;
};

/** What the records of one batch share: make it once per batch. */
interface BatchChecks {
  isInChrome: InPart;
  isInText: InPart;
}

const batchChecks = (): BatchChecks => ({
  isInChrome: partCheck(CHROME),
  isInText: partCheck('[contenteditable="true"]'),
});

/** Hovering a block or selecting cells is not an edit. */
const isChromeWrite = ({ type, attributeName, target, addedNodes, removedNodes }: MutationRecord, isInChrome: InPart): boolean => {
  if (isInChrome(target) || (type === 'attributes' && attributeName !== null && TOOL_SELECTION_ATTRIBUTES.has(attributeName))) {
    return true;
  }
  const moved = type === 'childList' ? [...addedNodes, ...removedNodes] : [];

  return moved.length > 0 && moved.every(isInChrome);
};

/**
 * Own technical mutations: data-blok-empty, data-blok-toggle-open, the Show
 * spotlight (utils/reveal-block.ts), the placeholder attributes
 * (utils/placeholder.ts; set on the editable host, which tools save by its
 * innerHTML), the joined-fill sides of a mark (utils/mark-joins.ts; the mark
 * sanitizer drops them on save), the focus mark (utils/input-modality.ts;
 * follows focus into every block), the wait for a stylesheet
 * (utils/lazy-styles.ts), a block's place in its container
 * (utils/block-neighbors.ts), the toolbox's combobox attributes, the toolbar
 * and the selection of table cells.
 */
const isTechnicalMutation = (mutationRecord: MutationRecord, { isInChrome, isInText }: BatchChecks): boolean => {
  if (mutationRecord.type === 'attributes' && (
    mutationRecord.attributeName === 'data-blok-empty'
    || mutationRecord.attributeName === 'data-blok-toggle-open'
    || mutationRecord.attributeName === DATA_ATTR.spotlight
    || mutationRecord.attributeName === DATA_ATTR.placeholderActive
    || mutationRecord.attributeName === DATA_ATTR.markJoined
    || mutationRecord.attributeName === DATA_ATTR.focusMark
    || mutationRecord.attributeName === DATA_ATTR.awaitsStyles
    || mutationRecord.attributeName === PLACE
    || mutationRecord.attributeName === 'data-blok-placeholder-visible'
  )) {
    return true;
  }

  return isToolboxComboboxWrite(mutationRecord, isInText) || isChromeWrite(mutationRecord, isInChrome);
};

/**
 * Check if passed mutation belongs to a passed element
 * @param mutationRecord - mutation to check
 * @param element - element that is expected to contain mutation
 */
export const isMutationBelongsToElement = (mutationRecord: MutationRecord, element: Element): boolean => {
  const { type, target, addedNodes, removedNodes } = mutationRecord;

  if (isTechnicalMutation(mutationRecord, batchChecks())) {
    return false;
  }

  /**
   * Covers all types of mutations happened to the element or it's descendants with the only one exception - removing/adding the element itself;
   */
  if (element.contains(target)) {
    return true;
  }

  /**
   * In case of removing/adding the element itself, mutation type will be 'childList' and 'removedNodes'/'addedNodes' will contain the element.
   */
  if (type !== 'childList') {
    return false;
  }

  const elementAddedItself = Array.from(addedNodes).some(node => node === element);

  if (elementAddedItself) {
    return true;
  }

  const elementRemovedItself = Array.from(removedNodes).some(node => node === element);

  return elementRemovedItself;
};

/**
 * The records of one batch for each watched element they belong to, by the
 * same rule as {@link isMutationBelongsToElement}: the target and all its
 * ancestors, plus a node a childList record added or removed.
 *
 * Each node's watched ancestors are found once per batch and reused, so a
 * batch costs one step per record plus one per distinct node.
 * @param mutations - one MutationObserver batch
 * @param watched - the elements anyone will look up; others are skipped
 */
export const groupMutationsByElement = (mutations: MutationRecord[], watched: ReadonlySet<Node>): Map<Node, MutationRecord[]> => {
  const byElement = new Map<Node, MutationRecord[]>();
  const none: Node[] = [];
  const checks = batchChecks();
  const watchedAbove = new Map<Node, Node[]>();
  const add = (node: Node, mutationRecord: MutationRecord): void => {
    const list = byElement.get(node);

    if (list === undefined) {
      byElement.set(node, [mutationRecord]);
    } else if (list[list.length - 1] !== mutationRecord) {
      list.push(mutationRecord);
    }
  };
  const watchedAtOrAbove = (node: Node | null): Node[] => {
    if (node === null) {
      return none;
    }

    const cached = watchedAbove.get(node);

    if (cached !== undefined) {
      return cached;
    }

    const above = watchedAtOrAbove(node.parentNode);
    const found = watched.has(node) ? [node, ...above] : above;

    watchedAbove.set(node, found);

    return found;
  };
  const addIfWatched = (nodes: NodeList, mutationRecord: MutationRecord): void => {
    for (const node of nodes) {
      if (watched.has(node)) {
        add(node, mutationRecord);
      }
    }
  };

  for (const mutationRecord of mutations) {
    if (isTechnicalMutation(mutationRecord, checks)) {
      continue;
    }

    for (const element of watchedAtOrAbove(mutationRecord.target)) {
      add(element, mutationRecord);
    }

    if (mutationRecord.type === 'childList') {
      addIfWatched(mutationRecord.addedNodes, mutationRecord);
      addIfWatched(mutationRecord.removedNodes, mutationRecord);
    }
  }

  return byElement;
};
