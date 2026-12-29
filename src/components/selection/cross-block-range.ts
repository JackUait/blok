import { isCellWithBlocks, type TableData } from '../../shared/table/types';
import { isSlotless, SELF_PLACING_PARENTS } from '../../tools/nested-blocks';
import { CELL_ATTR } from '../../tools/table/table-core';
import type { Block } from '../block';
import { createSelector, DATA_ATTR } from '../constants';
import { isHiddenInTree, isInAnnotation } from '../modules/blockManager/new-block-placement';
import { blockOfHolder, byIdIn, childrenIn, indexIn, liveArrayOf } from '../utils/block-structure';

/**
 * One block's share of a cross-block text selection: the part of the selection
 * that falls inside a single editing host (a `contenteditable` element).
 */
export interface CrossBlockSubRange {
  /** The block owning the editing host. */
  block: Block;
  /** The editing host the sub-range is confined to. */
  input: HTMLElement;
  /** The selection clamped to that host. Made on first read, see {@link HostSubRange}. */
  readonly range: Range;
  /** Whether the sub-range covers the host's entire contents. */
  coversWholeInput: boolean;
}

/**
 * A character-level selection whose endpoints sit in the editing hosts of two
 * DIFFERENT blocks.
 */
export interface CrossBlockTextSelection {
  /** The live spanning range (the one stored in the document Selection). */
  range: Range;
  /**
   * The selection split into one entry per editing host, in DOM order. Made on
   * first read by going through every block, so read it before you change the
   * DOM under it, and not only to learn whether there is a selection.
   */
  readonly subRanges: CrossBlockSubRange[];
  /** Block holding the range's start. */
  startBlock: Block;
  /** Block holding the range's end. */
  endBlock: Block;
}

/**
 * A list item renders its bullet/number marker BEFORE the content cell, and any
 * code that toggles editability can flip that marker to `contenteditable="true"`.
 * Every such decoration is stamped `data-blok-mutation-free`, and excluding it
 * is the First-Editable Selector Law: without the guard the marker would be
 * discovered as an editing host and a selection would treat the bullet as a
 * block's text.
 */
const EDITING_HOST_SELECTOR = '[contenteditable="true"]:not([data-blok-mutation-free])';

const BLOCK_HOLDER_SELECTOR = createSelector(DATA_ATTR.element);

/**
 * The `contenteditable` element that owns a node, i.e. the node's editing host.
 *
 * Read from the DOM rather than from `block.inputs` on purpose: a block's input
 * list is cached and can include a container's child-block inputs, while the
 * editing host is exactly what the browser clamps a selection to.
 * @param node - node to resolve
 */
export const getEditingHost = (node: Node | null | undefined): HTMLElement | null => {
  if (node === null || node === undefined) {
    return null;
  }

  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  const host = element?.closest(EDITING_HOST_SELECTOR) ?? null;

  return host instanceof HTMLElement ? host : null;
};

/**
 * Whether a subtree holds any editable content — i.e. whether it can take a
 * share of a character range at all.
 * @param root - subtree to test
 */
export const hasEditableContent = (root: Element): boolean => {
  return root.querySelector(EDITING_HOST_SELECTOR) !== null;
};

/**
 * Whether a block shows editable text of its own or of a block in its child
 * slot, on the page or not. Children beside a slotless block do not count.
 * @param blocks - the editor's flat block list
 * @param block - the block to test
 */
export const holdsEditableText = (blocks: readonly Block[], block: Block): boolean =>
  hasEditableContent(block.holder)
    || (!isSlotless(block) && childrenIn(blocks, block.id).some((child) => holdsEditableText(blocks, child)));

/**
 * Split a range into one sub-range per editing host it covers, each clamped to
 * that host. Hosts the range only touches (producing an empty sub-range) are
 * dropped, so the result never contains a zero-length entry.
 * @param range - the spanning range
 * @param root - the editor's redactor element, searched for editing hosts
 * @param blockOf - resolves a node to the block owning it
 */
export const collectCrossBlockSubRanges = (
  range: Range,
  root: HTMLElement,
  blockOf: (node: Node) => Block | undefined
): CrossBlockSubRange[] => {
  return splitRangeByEditingHost(range, root).flatMap((entry) => {
    const block = blockOf(entry.input);

    // No spread: it would make the range of every block.
    return block === undefined ? [] : [{
      block,
      input: entry.input,
      coversWholeInput: entry.coversWholeInput,
      get range(): Range {
        return entry.range;
      },
    }];
  });
};

/** One editing host's share of a range. */
export interface HostSubRange {
  /** The editing host. */
  input: HTMLElement;
  /**
   * The range clamped to that host. A host with no end of the selection inside
   * gets it on first read: the browser updates every range on every DOM change,
   * so thousands of them slow each later edit. Prefer `input` and
   * {@link shareHasText}.
   */
  readonly range: Range;
  /** Whether the sub-range covers the host's entire contents. */
  coversWholeInput: boolean;
}

/** Whether a share holds any characters. */
export const shareHasText = (share: HostSubRange): boolean =>
  (share.coversWholeInput ? share.input.textContent : share.range.toString()) !== '';

/** A range over all of a host's content. */
export const rangeOfContents = (host: HTMLElement): Range => {
  const range = host.ownerDocument.createRange();

  range.selectNodeContents(host);

  return range;
};

/** The share of a host the range covers whole, with no end inside. */
const wholeShare = (input: HTMLElement): HostSubRange => {
  const made: { range?: Range } = {};

  return {
    input,
    coversWholeInput: true,
    get range(): Range {
      made.range ??= rangeOfContents(input);

      return made.range;
    },
  };
};

/**
 * One host's share of a range, or null when the range does not reach it.
 * @param range - the spanning range
 * @param input - the host
 */
export const shareOfHost = (range: Range, input: HTMLElement): HostSubRange | null => {
  if (!input.contains(range.startContainer) && !input.contains(range.endContainer)) {
    const offPage = range.startContainer.isConnected && !input.isConnected;

    return input.hasChildNodes() && (offPage || range.intersectsNode(input)) ? wholeShare(input) : null;
  }

  const whole = rangeOfContents(input);
  const sub = whole.cloneRange();

  if (range.compareBoundaryPoints(Range.START_TO_START, whole) > 0) {
    sub.setStart(range.startContainer, range.startOffset);
  }

  if (range.compareBoundaryPoints(Range.END_TO_END, whole) < 0) {
    sub.setEnd(range.endContainer, range.endOffset);
  }

  if (sub.collapsed) {
    return null;
  }

  /**
   * Whole means no text is left out, not that the ends sit on the host: a
   * mouse drag puts them inside the first and last text nodes.
   */
  const before = whole.cloneRange();
  const after = whole.cloneRange();

  before.setEnd(sub.startContainer, sub.startOffset);
  after.setStart(sub.endContainer, sub.endOffset);

  return {
    input,
    range: sub,
    coversWholeInput: before.toString() === '' && after.toString() === '',
  };
};

const isHost = (element: Element): element is HTMLElement => element instanceof HTMLElement && element.matches(EDITING_HOST_SELECTOR);

const hostsIn = (element: Element): HTMLElement[] => [
  ...(isHost(element) ? [element] : []),
  ...element.querySelectorAll<HTMLElement>(EDITING_HOST_SELECTOR),
];

/** `node` and its ancestors below `top`, outermost first. */
const chainBelow = (top: Element, node: Element): Element[] => {
  const chain: Element[] = [];
  const cursor: { element: Element | null } = { element: node };

  while (cursor.element !== null && cursor.element !== top) {
    chain.unshift(cursor.element);
    cursor.element = cursor.element.parentElement;
  }

  return chain;
};

/** The siblings after `from`, up to but without `to` (null = the last one). */
const siblingsBetween = (from: Element | null, to: Element | null): Element[] => {
  const between: Element[] = [];
  const cursor = { element: from };

  while (cursor.element !== null && cursor.element !== to) {
    between.push(cursor.element);
    cursor.element = cursor.element.nextElementSibling;
  }

  return between;
};

/**
 * The hosts from `first` to the end of `last`, in document order. Looks only
 * between the two: this runs on every selection change.
 * @param first - the host a range starts in
 * @param last - the host it ends in, not inside `first` or around it
 * @param common - an element around both
 */
const hostsBetween = (first: HTMLElement, last: HTMLElement, common: Element): HTMLElement[] => {
  const up = chainBelow(common, first);
  const down = chainBelow(common, last);

  return [
    ...hostsIn(first),
    ...up.slice(1).reverse().flatMap((element) => siblingsBetween(element.nextElementSibling, null).flatMap(hostsIn)),
    ...siblingsBetween(up[0].nextElementSibling, down[0]).flatMap(hostsIn),
    ...down.slice(0, -1).flatMap((element, level) => [
      ...(isHost(element) ? [element] : []),
      ...siblingsBetween(element.firstElementChild, down[level + 1]).flatMap(hostsIn),
    ]),
    ...hostsIn(last),
  ];
};

/**
 * The hosts on the page a range can reach, in document order: from the one it
 * starts in to the one it ends in, with any host around the first. Every host
 * of `scope` when an end is in no host.
 */
const hostsOnPage = (range: Range, scope: Element): HTMLElement[] => {
  const [first, last] = [getEditingHost(range.startContainer), getEditingHost(range.endContainer)];
  // A range inside one host: that host is around the scope, so no query of the scope finds it.
  const own = getEditingHost(range.commonAncestorContainer);
  const inScope = (host: HTMLElement): boolean => host === own || (host !== scope && scope.contains(host));

  if (first === null || last === null || !inScope(first) || !inScope(last) || first.contains(last) || last.contains(first)) {
    const hosts = Array.from(scope.querySelectorAll<HTMLElement>(EDITING_HOST_SELECTOR));

    return own === null || hosts.includes(own) ? hosts : [own, ...hosts];
  }

  const around: HTMLElement[] = [];
  const cursor = { host: getEditingHost(first.parentElement) };

  while (cursor.host !== null) {
    around.unshift(cursor.host);
    cursor.host = getEditingHost(cursor.host.parentElement);
  }

  // Two hosts side by side share an element, never a text node.
  return [...around.filter(inScope), ...hostsBetween(first, last, range.commonAncestorContainer as Element)];
};

const holderOf = (node: Node): Element | null =>
  (node instanceof Element ? node : node.parentElement)?.closest(BLOCK_HOLDER_SELECTOR) ?? null;

/** The block a node sits in, whichever editor holds it. */
const blockAround = (node: Node): Block | undefined => {
  const holder = holderOf(node);

  return holder === null ? undefined : blockOfHolder(holder);
};

/**
 * The editing hosts of a block's own content, without those of nested blocks.
 * Works for a block that is not on the page.
 * @param block - the block
 */
export const ownEditingHosts = (block: Block): HTMLElement[] =>
  hostsIn(block.holder).filter((host) => host.closest(BLOCK_HOLDER_SELECTOR) === block.holder);

/** The blocks between the two ends of a range, by the order of blocks. */
export interface BlocksOfRange {
  /** The blocks the range starts and ends in. */
  ends: [Block, Block];
  /** Every block strictly between them, on the page or not. */
  between: readonly Block[];
}

/**
 * The blocks a page range spans. A block between the ends counts by its place
 * in the document: its holder may be off the page, where no range reaches it.
 * Null when an end is in no block, or the ends are in two editors.
 * @param range - a range with both ends on the page
 */
export const blocksOfRange = (range: Range): BlocksOfRange | null => {
  const [start, end] = [blockAround(range.startContainer), blockAround(range.endContainer)];
  const blocks = start === undefined ? null : liveArrayOf(start);

  if (start === undefined || end === undefined || blocks === null) {
    return null;
  }

  const [from, to] = [indexIn(blocks, start), indexIn(blocks, end)];

  return to === -1 ? null : { ends: [start, end], between: blocks.slice(Math.min(from, to) + 1, Math.max(from, to)) };
};

/**
 * `hosts` with the hosts of every block the range spans that is off the page,
 * each at its block's place.
 */
const withOffPageHosts = (range: Range, hosts: HTMLElement[]): HTMLElement[] => {
  const spanned = range.startContainer.isConnected ? blocksOfRange(range) : null;
  const between = spanned?.between ?? [];

  if (spanned === null || between.every((block) => block.holder.isConnected)) {
    return hosts;
  }

  const place = new Map<Element, number>([...between, spanned.ends[1]].map((block, index) => [block.holder, index]));
  const missing = between.flatMap((block, index) => block.holder.isConnected ? [] : ownEditingHosts(block).map((host) => ({ host, index })));
  const merged: HTMLElement[] = [];
  const cursor = { next: 0 };

  for (const host of hosts) {
    const at = place.get(holderOf(host) ?? host) ?? -1;

    while (cursor.next < missing.length && missing[cursor.next].index < at) {
      merged.push(missing[cursor.next].host);
      cursor.next++;
    }
    merged.push(host);
  }

  return [...merged, ...missing.slice(cursor.next).map(({ host }) => host)];
};

/**
 * No DOM observer sees a change to a block that is off the page, so code that
 * edits a selection's hosts reports those blocks itself.
 * @param nodes - nodes whose content was changed
 * @param untouched - nodes the edit covered but had nothing to change in: hosts get a change event for them too
 */
export const reportOffPageEdits = (nodes: Node[], untouched: ReadonlySet<Node> = new Set()): void => {
  const unseen = new Set(nodes.filter((node) => !node.isConnected || untouched.has(node)).map(blockAround));

  unseen.forEach((block) => block?.dispatchChange());
};

/**
 * The editing hosts a range can reach, in document order, off-page ones too.
 * Some may have no share of it: ask {@link shareOfHost}.
 * @param range - the range
 * @param root - subtree to search; defaults to the range's own common ancestor
 */
export const hostsOfRange = (range: Range, root?: Element): HTMLElement[] => {
  const container = range.commonAncestorContainer;
  const scope = root ?? (container.nodeType === Node.ELEMENT_NODE ? container as Element : container.parentElement);

  return scope === null ? [] : withOffPageHosts(range, hostsOnPage(range, scope));
};

/**
 * Split a range into one sub-range per editing host it covers, each clamped to
 * that host.
 *
 * A host the range only TOUCHES — a drag that ends at offset 0 of the next
 * block — is kept, with a zero-length share. Dropping it would make a two-block
 * selection resolve as single-block (so nothing would paint) and would lose the
 * block break the user selected, which is what the delete has to consume.
 * Consumers that need actual characters (marks, the clipboard) filter the empty
 * shares out themselves.
 *
 * Anything that EDITS a range has to go through this: a range spanning two
 * contenteditable hosts is not something an engine will edit sanely (the mark
 * engine's own surround/extract on one deletes content outright), and no gesture
 * could produce such a range before cross-block text selection existed.
 * @param range - the range to split
 * @param root - subtree to search for hosts; defaults to the range's own
 *   common ancestor, which is the smallest subtree that can contain them all
 */
export const splitRangeByEditingHost = (range: Range, root?: Element): HostSubRange[] =>
  hostsOfRange(range, root).flatMap((input) => shareOfHost(range, input) ?? []);

/**
 * Read the document's current selection as a cross-block text selection, or
 * null when it is collapsed, empty, outside `root`, or confined to one block.
 *
 * The spanning Range — never `Selection.anchorNode`/`focusNode` — is the source
 * of truth: WebKit clamps those getters to the anchor's editing host while
 * still storing the full range, so reading them would make every cross-block
 * selection look single-block there.
 * @param root - the editor's redactor element
 * @param blockOf - resolves a node to the block owning it
 */
export const resolveCrossBlockTextSelection = (
  root: HTMLElement,
  blockOf: (node: Node) => Block | undefined
): CrossBlockTextSelection | null => {
  const selection = root.ownerDocument.defaultView?.getSelection() ?? null;

  if (selection === null || selection.rangeCount === 0) {
    return null;
  }

  const range = selection.getRangeAt(0);

  if (range.collapsed) {
    return null;
  }

  const startHost = getEditingHost(range.startContainer);
  const endHost = getEditingHost(range.endContainer);

  if (startHost === null || endHost === null || startHost === endHost) {
    return null;
  }

  if (!root.contains(startHost) || !root.contains(endHost)) {
    return null;
  }

  const startBlock = blockOf(startHost);
  const endBlock = blockOf(endHost);

  if (startBlock === undefined || endBlock === undefined || startBlock === endBlock) {
    return null;
  }

  const made: { subRanges?: CrossBlockSubRange[] } = {};
  const readSubRanges = (): CrossBlockSubRange[] => {
    made.subRanges ??= collectCrossBlockSubRanges(range, root, blockOf);

    return made.subRanges;
  };
  // Asked on every selection change: two ends with text are the answer, without the blocks between.
  const coversBothEnds = shareOfHost(range, startHost) !== null && shareOfHost(range, endHost) !== null;

  if (!coversBothEnds && readSubRanges().length < 2) {
    return null;
  }

  return {
    range,
    get subRanges(): CrossBlockSubRange[] {
      return readSubRanges();
    },
    startBlock,
    endBlock,
  };
};

/**
 * Cell lines all have the table as parent, so only the DOM knows their cell.
 * A line that is out of its cell is looked up in the table's saved cells.
 */
const sameCell = (block: Block, end: Block, table: Block | undefined): boolean => {
  const cell = end.holder.closest(`[${CELL_ATTR}]`);

  if (cell === null || block.parentId !== end.parentId) {
    return false;
  }

  const own = block.holder.closest(`[${CELL_ATTR}]`);
  const { content = [] }: Partial<TableData> = table?.preservedData ?? {};

  return own === null
    ? content.flat().some((saved) => isCellWithBlocks(saved) && saved.blocks.includes(block.id) && saved.blocks.includes(end.id))
    : own === cell;
};

/**
 * What deleting a text range from `from` to `to` does.
 * - `join`: the ends join into one line.
 * - `split`: the ends cannot join (two side-by-side columns, a tab line and a
 *   line outside the tabs); each end keeps what is left of it.
 * - `split` also when one end sits in a table cell and the other outside every
 *   table: the table and its other cells stay.
 * - `none`: an end sits under a database, or both ends sit under a table; the
 *   keys do nothing.
 *
 * `inside` lists the blocks the delete removes, in document order: every block
 * between the ends with what is inside it. Kept: the containers the ends sit
 * in, the start line's own children (the join keeps them) and hidden content
 * whose container stays (an inactive tab).
 * @param blocks - the editor's flat block list, in document order
 * @param from - one end
 * @param to - the other end
 */
export const textRangeDeletePlan = (
  blocks: Block[],
  from: Block,
  to: Block
): { mode: 'join' | 'split' | 'none'; inside: Block[] } | null => {
  const fromIndex = indexIn(blocks, from);
  const toIndex = indexIn(blocks, to);

  if (fromIndex === -1 || toIndex === -1 || from === to) {
    return null;
  }

  const [start, end] = fromIndex < toIndex ? [from, to] : [to, from];
  const byId = byIdIn(blocks);
  const ancestorsOf = (block: Block, chain: Block[] = []): Block[] => {
    const parent = block.parentId === null ? undefined : byId.get(block.parentId);

    return parent === undefined || chain.includes(parent) ? chain : ancestorsOf(parent, [...chain, parent]);
  };
  const startAncestors = ancestorsOf(start);
  const endAncestors = ancestorsOf(end);
  const modeOf = (): 'join' | 'split' | 'none' => {
    if (start.parentId === end.parentId) {
      return 'join';
    }

    const startPlaced = startAncestors.filter((block) => SELF_PLACING_PARENTS.has(block.name));
    const endPlaced = endAncestors.filter((block) => SELF_PLACING_PARENTS.has(block.name));

    if (startPlaced.length > 0 || endPlaced.length > 0) {
      // A line outside any table and a table cell: each end loses its text, the table stays.
      const placed = startPlaced.length === 0 ? endPlaced : startPlaced;
      const oneSideOnly = startPlaced.length === 0 || endPlaced.length === 0;

      return oneSideOnly && placed.every((block) => block.name === 'table') ? 'split' : 'none';
    }

    const nested = start.parentId === null || end.parentId === null
      || endAncestors.some((block) => block.id === start.parentId)
      || startAncestors.some((block) => block.id === end.parentId);
    // An owner holding both ends does not stand between them.
    const unshared = [...startAncestors, ...endAncestors]
      .filter((block) => !startAncestors.includes(block) || !endAncestors.includes(block));
    const ownsLines = unshared.some((block) => block.tool.ownsChildren && !block.tool.isLayout);

    return nested && !ownsLines ? 'join' : 'split';
  };
  const mode = modeOf();

  const kept = new Set([...startAncestors, ...endAncestors]);
  const getBlock = (id: string): Block | undefined => byId.get(id);
  // A comment thread is not a line: the delete keeps it.
  const between = blocks
    .slice(Math.min(fromIndex, toIndex) + 1, Math.max(fromIndex, toIndex))
    .filter((block) => !kept.has(block) && !ancestorsOf(block).includes(start) && !isInAnnotation(block, getBlock))
    // The other cells of a table an end sits in are not part of the range; the end's own cell is.
    .filter((block) => [start, end].some((side) => sameCell(block, side, side.parentId === null ? undefined : byId.get(side.parentId)))
      || !ancestorsOf(block).some((ancestor) => ancestor.name === 'table' && kept.has(ancestor)));
  const betweenIds = new Set(between.map((block) => block.id));
  const dropped = new Set<string>();
  // Hidden by a block that stays: never deleted. A hidden line under a removed block goes with it.
  const inside = between.filter((block) => {
    const top = block.parentId === null || !betweenIds.has(block.parentId);

    if ((block.parentId !== null && dropped.has(block.parentId)) || (top && isHiddenInTree(block, getBlock))) {
      dropped.add(block.id);

      return false;
    }

    return true;
  });

  return { mode: mode === 'join' && dropped.size > 0 ? 'split' : mode, inside };
};

/** What the keys, a cut and a copy do with a cross-block text selection. */
export interface TextSelectionPlan {
  first: CrossBlockSubRange;
  last: CrossBlockSubRange;
  mode: 'join' | 'split' | 'none';
  /** The blocks an edit removes, in document order. */
  removed: Block[];
}

/**
 * The one answer about a text selection. Copy, cut, delete and typing over
 * must all ask here: a block one of them misses is lost by a cut.
 * @param blocks - the editor's flat block list, in document order
 * @param selection - the text selection
 */
export const planTextSelection = (blocks: Block[], selection: CrossBlockTextSelection): TextSelectionPlan => {
  const first = selection.subRanges[0];
  const last = selection.subRanges[selection.subRanges.length - 1];
  // Two hosts of the SAME block (a multi-input tool) are that tool's business.
  const plan = textRangeDeletePlan(blocks, first.block, last.block);

  return plan === null || plan.mode === 'none'
    ? { first, last, mode: 'none', removed: [] }
    : { first, last, mode: plan.mode, removed: plan.inside };
};

/**
 * The blocks lying STRICTLY between two same-parent siblings, in document order.
 *
 * Deliberately not `BlockManager.getSelectionSiblingRange`: that lifts both
 * endpoints to siblings under their lowest common ancestor, so two lines of one
 * table cell come back as the TABLE block — and a caller deleting "everything
 * between the endpoints" would delete the table the lines live in.
 * @param blocks - the editor's flat block list, in document order
 * @param from - one endpoint
 * @param to - the other endpoint
 */
export const blocksBetween = (blocks: Block[], from: Block, to: Block): Block[] => {
  if (from.parentId !== to.parentId) {
    return [];
  }

  const siblings = blocks.filter((block) => block.parentId === from.parentId);
  const first = siblings.indexOf(from);
  const last = siblings.indexOf(to);

  if (first === -1 || last === -1) {
    return [];
  }

  return siblings.slice(Math.min(first, last) + 1, Math.max(first, last));
};

/**
 * Whether the document selection is a text range spanning two DIFFERENT editing
 * hosts inside `root`.
 *
 * A container tool needs this wherever it currently asks "is a block inside me
 * selected?" to decide whether the user has a selection of their own: a
 * cross-block text range carries no `data-blok-selected` marker, so a check for
 * that attribute alone reads as "nothing selected" and the tool helpfully steals
 * the caret — collapsing the range the user just made.
 * @param root - the subtree to test within
 */
export const hasCrossHostSelectionWithin = (root: Element): boolean => {
  const selection = root.ownerDocument.defaultView?.getSelection() ?? null;

  if (selection === null || selection.rangeCount === 0) {
    return false;
  }

  const range = selection.getRangeAt(0);

  if (range.collapsed) {
    return false;
  }

  const startHost = getEditingHost(range.startContainer);
  const endHost = getEditingHost(range.endContainer);

  return startHost !== null &&
    endHost !== null &&
    startHost !== endHost &&
    root.contains(startHost) &&
    root.contains(endHost);
};

/**
 * The range between two points in either order, or null when they cannot form one.
 * @param anchor - where the gesture started
 * @param focus - where the gesture points
 */
export const rangeBetween = (
  anchor: { node: Node; offset: number },
  focus: { node: Node; offset: number }
): Range | null => {
  const document = anchor.node.ownerDocument;

  if (document === null) {
    return null;
  }

  const probe = document.createRange();
  const range = document.createRange();

  try {
    probe.setStart(anchor.node, anchor.offset);
    probe.setEnd(anchor.node, anchor.offset);

    const backwards = probe.comparePoint(focus.node, focus.offset) < 0;
    const [start, end] = backwards ? [focus, anchor] : [anchor, focus];

    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
  } catch {
    return null;
  }

  return range;
};

/**
 * Replace the document selection with a range spanning two points in different
 * editing hosts.
 *
 * `removeAllRanges()` + `addRange()` is the ONLY form that crosses an editing
 * host in every engine: `Selection.extend()` throws in Firefox and silently
 * clamps in WebKit, and `setBaseAndExtent()` clamps in WebKit too.
 * @param anchor - where the gesture started
 * @param focus - where the gesture currently points
 * @returns the applied range, or null when the two points cannot form one
 */
export const applySpanningSelection = (
  anchor: { node: Node; offset: number },
  focus: { node: Node; offset: number }
): Range | null => {
  const selection = anchor.node.ownerDocument?.defaultView?.getSelection() ?? null;
  const range = selection === null ? null : rangeBetween(anchor, focus);

  if (selection === null || range === null) {
    return null;
  }

  selection.removeAllRanges();
  selection.addRange(range);

  return range;
};

/**
 * Same as {@link applySpanningSelection}, but a backward gesture keeps its
 * anchor at the end. Where the engine clamps that (WebKit), the forward range stays.
 * @param anchor - where the gesture started
 * @param focus - where the gesture currently points
 * @returns the applied range, or null when the two points cannot form one
 */
export const applyDirectedSpanningSelection = (
  anchor: { node: Node; offset: number },
  focus: { node: Node; offset: number }
): Range | null => {
  const range = applySpanningSelection(anchor, focus);
  const selection = anchor.node.ownerDocument?.defaultView?.getSelection() ?? null;
  const forward = range !== null && range.startContainer === anchor.node && range.startOffset === anchor.offset;

  if (range === null || selection === null || forward) {
    return range;
  }

  try {
    selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
  } catch {
    // The forward range is restored below.
  }

  const kept = selection.anchorNode === anchor.node && selection.anchorOffset === anchor.offset &&
    selection.focusNode === focus.node && selection.focusOffset === focus.offset;

  if (!kept) {
    selection.removeAllRanges();
    selection.addRange(range);
  }

  return range;
};

/**
 * The caret position under a viewport point, or null when there is none.
 *
 * `caretPositionFromPoint` is the standard; `caretRangeFromPoint` is the older
 * WebKit-originated form. Every engine ships at least one, and both are needed
 * because the drag focus has to follow the pointer CONTINUOUSLY — mouseover only
 * fires when the pointer crosses an element boundary, which would freeze the
 * focus at whatever character the block was entered on.
 * @param x - viewport x
 * @param y - viewport y
 * @param doc - document to hit-test in
 */
export const caretPointFromCoords = (
  x: number,
  y: number,
  doc: Document
): { node: Node; offset: number } | null => {
  if (typeof doc.caretPositionFromPoint === 'function') {
    const position = doc.caretPositionFromPoint(x, y);

    if (position !== null && position.offsetNode !== null) {
      return { node: position.offsetNode,
        offset: position.offset };
    }
  }

  /**
   * Deprecated in favour of caretPositionFromPoint, but it is the ONLY form
   * Safari shipped before 17 — dropping it would silently disable cross-block
   * drag selection there.
   */
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  if (typeof doc.caretRangeFromPoint === 'function') {
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    const range = doc.caretRangeFromPoint(x, y);

    if (range !== null) {
      return { node: range.startContainer,
        offset: range.startOffset };
    }
  }

  return null;
};

/**
 * The position at an editing host's very start or very end — where a drag focus
 * is clamped when the pointer is past the block's text (in its padding, or in
 * the gap between blocks) and the hit test has no character to offer.
 * @param input - the editing host
 * @param atEnd - true for the end of the host, false for its start
 */
export const pointAtInputBoundary = (
  input: HTMLElement,
  atEnd: boolean
): { node: Node; offset: number } => {
  const range = input.ownerDocument.createRange();

  range.selectNodeContents(input);
  range.collapse(!atEnd);

  return { node: range.startContainer,
    offset: range.startOffset };
};

/** What a held drag extends by: a plain press, a double press or a triple press. */
export type DragGranularity = 'character' | 'word' | 'block';

type DragPoint = { node: Node; offset: number };

/** Made on first use: an Intl object at module load slows every page that loads Blok. */
const wordSegmenter: { value: Intl.Segmenter | null } = { value: null };

/**
 * The start or end of the word at `point`, when the point is in a text node
 * inside or right after a word. Any other point is given back as is.
 */
const wordEdge = (point: DragPoint, toEnd: boolean): DragPoint => {
  if (!(point.node instanceof Text)) {
    return point;
  }

  wordSegmenter.value ??= new Intl.Segmenter(undefined, { granularity: 'word' });

  const segments = wordSegmenter.value.segment(point.node.data);
  const at = segments.containing(point.offset);
  const word = at?.isWordLike === true ? at : segments.containing(point.offset - 1);

  if (word?.isWordLike !== true) {
    return point;
  }

  return { node: point.node,
    offset: toEnd ? word.index + word.segment.length : word.index };
};

/**
 * A double-press drag extends by whole words and a triple-press drag by whole
 * blocks in every block it reaches, as Notion's (and the browser's own within
 * one block). The anchor keeps the whole word or block that was pressed.
 * @param anchor - where the drag started
 * @param focus - where the pointer is
 * @param granularity - what the press selects
 */
export const snapDragPoints = (
  anchor: DragPoint,
  focus: DragPoint,
  granularity: DragGranularity
): { anchor: DragPoint; focus: DragPoint } => {
  if (granularity === 'character') {
    return { anchor, focus };
  }

  const forward = anchor.node === focus.node
    ? focus.offset >= anchor.offset
    : (anchor.node.compareDocumentPosition(focus.node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  if (granularity === 'word') {
    return { anchor: wordEdge(anchor, !forward),
      focus: wordEdge(focus, forward) };
  }

  const anchorHost = getEditingHost(anchor.node);
  const focusHost = getEditingHost(focus.node);

  return {
    anchor: anchorHost === null ? anchor : pointAtInputBoundary(anchorHost, !forward),
    focus: focusHost === null ? focus : pointAtInputBoundary(focusHost, forward),
  };
};

/**
 * Which end of a block a drag focus should snap to when the caret hit test
 * found no character under the pointer.
 *
 * The choice has to come from GEOMETRY, not from the drag's direction. A
 * direction-derived edge is always the block's FAR one, and the pointer reaches
 * a block through its NEAR one: the sliver between two stacked hosts belongs to
 * neither, so a downward drag crossing it resolves to the block below and would
 * jump the focus to that block's end — the whole block flashes selected for the
 * one move that lands in the sliver, then snaps back. `MouseEvent.clientY` is an
 * integer while hit testing is not, so that sliver is exactly one pixel tall
 * wherever a block boundary falls on a whole pixel.
 *
 * Direction still decides when the pointer is BESIDE the block — level with its
 * text but off to one side — where neither edge is nearer.
 * @param first - the block's first editing host
 * @param last - the block's last editing host
 * @param pointerY - the pointer's viewport y
 * @param fallbackToEnd - the direction-derived edge, used only beside the block
 */
export const focusEdgeForPointer = (
  first: HTMLElement,
  last: HTMLElement,
  pointerY: number,
  fallbackToEnd: boolean
): { input: HTMLElement; atEnd: boolean } => {
  if (pointerY < first.getBoundingClientRect().top) {
    return { input: first,
      atEnd: false };
  }

  if (pointerY > last.getBoundingClientRect().bottom) {
    return { input: last,
      atEnd: true };
  }

  return fallbackToEnd
    ? { input: last,
      atEnd: true }
    : { input: first,
      atEnd: false };
};

/**
 * Index of the row a viewport `y` belongs to: the row holding it, else the
 * closest one (so above the first row is the first, below the last is the
 * last). Rows with no height are skipped: a collapsed toggle's children report
 * a zero box at the top of the page and would win every pointer up there.
 * @param rows - the rows' vertical extents, in document order
 * @param y - viewport y
 * @returns the row index, or -1 when no row has a height
 */
export const nearestRowIndex = (rows: Array<{ top: number; bottom: number }>, y: number): number => {
  return rows.reduce<{ index: number; distance: number }>((best, row, index) => {
    if (row.bottom <= row.top) {
      return best;
    }

    const distance = y < row.top ? row.top - y : Math.max(0, y - row.bottom + 1);

    return distance < best.distance ? { index, distance } : best;
  }, { index: -1, distance: Infinity }).index;
};

/**
 * The vertical band of the viewport where `element` can be seen: the viewport
 * cut down by every clipping ancestor (a scroll box). A pointer outside that
 * band is over content the user cannot see, so it is brought back to the edge.
 * @param element - element whose visible band to measure
 */
export const visibleVerticalBounds = (element: Element): { top: number; bottom: number } => {
  const view = element.ownerDocument.defaultView;
  const viewport = { top: 0, bottom: view?.innerHeight ?? Infinity };

  if (view === null) {
    return viewport;
  }

  const root = element.ownerDocument.documentElement;
  const body = element.ownerDocument.body;
  const rootClipsItself = view.getComputedStyle(root).overflowY !== 'visible';

  /**
   * The root's overflow, and body's while the root's is visible, belongs to the
   * viewport, not to their own box. Counting them broke `body { height: 100% }`
   * pages: the body box ends one screen down, so after a scroll the band was
   * empty and every pointer clamped to rows above the viewport.
   */
  const clipsOwnBox = (node: Element): boolean => node !== root && (node !== body || rootClipsItself);
  const ancestors = (node: Element | null): Element[] => node === null ? [] : [node, ...ancestors(node.parentElement)];

  return ancestors(element.parentElement)
    .filter((node) => clipsOwnBox(node) && view.getComputedStyle(node).overflowY !== 'visible')
    .reduce((bounds, node) => {
      const rect = node.getBoundingClientRect();

      return { top: Math.max(bounds.top, rect.top),
        bottom: Math.min(bounds.bottom, rect.bottom) };
    }, viewport);
};
