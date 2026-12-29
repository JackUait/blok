import { hiddenBlockCheck } from '../blockManager/new-block-placement';
import { Module } from '../../__module';
import { BlockToolAPI } from '../../block';
import type { Block } from '../../block';
import { DATA_ATTR } from '../../constants';
import { announce } from '../../utils/announcer';
import { blockAtHolder, childrenIn, nearestChildBefore, structureStamp } from '../../utils/block-structure';
import { getElementDirection } from '../../utils/direction';
import { flashBlock } from '../../utils/flash-block';
import { followsSibling } from '../../utils/follows-sibling';
import { hide as hideTooltip } from '../../utils/tooltip';
import { isPhoneTouch, TouchHold } from '../../utils/touch-hold';
import { resolveHoveredBlockWrapper } from '../uiControllers/hovered-block-resolution';

import { addColumnToList, wrapInNewColumnList } from '../../../tools/column-drop';
import { SELF_PLACING_PARENTS } from '../../../tools/nested-blocks';
import { INDENT_PER_LEVEL } from '../../../tools/list/constants';
import { LIST_TEST_IDS } from '../../../tools/list/dom-builder';
import { DragA11y } from './a11y/DragA11y';
import { DragOperations } from './operations/DragOperations';
import { DragPreview } from './preview/DragPreview';
import { DragStateMachine, isActuallyDragging, isDragActive } from './state/DragStateMachine';
import { DropTargetDetector, type DragSource, type DropTarget } from './target/DropTargetDetector';
import { AutoScroll, notionEdgeScrollSpeed, visibleBand } from './utils/AutoScroll';
import { DragCursor } from './utils/dragCursor';
import { dropFades } from './utils/dropFades';
import { DropParentTint, HALO_INSET, nestedToggleHalo } from './utils/DropParentTint';
import { fadeFrozen, freezePaint } from './utils/frozenPaint';
import { ancestorLevel, boxLevel, containerLevel, NEST_END_STEP } from './utils/nestLevel';
import { tableGridRect } from './utils/tableGrid';
import { finishColumnDropAnimations } from './utils/ColumnDropAnimation';
import { DRAG_CONFIG, hasPassedThreshold } from './utils/drag.constants';
import { raisesChildSlot } from './utils/raisedChildSlot';
import { eventHit } from './utils/eventHit';
import { findScrollableAncestor } from './utils/findScrollableAncestor';
import { ListItemDescendants } from './utils/ListItemDescendants';
import { DEFAULT_BLOCK_INDENT_STEP, getBlockNestingDepth, getListItemDepth, readBlockIndentStep } from './utils/depthUtils';
import { resolveStructuralParent } from './utils/structuralParent';
import { isChildToolAllowed } from '../../utils/child-tools';
import { findOwn } from '../../utils/own-element';
import { linkToBlock } from '../../utils/copy-as-link';
import { isPagePointer } from '../../../shared/page-pointer';
import { carriesReadOnly, isBlockReadOnly } from '../../utils/read-only-blocks';
import { overlayMountFor } from '../../utils/top-layer';
import {
  hasOwnDropIntoZone,
  isCollapsedToggleBlock,
  isOpenToggleBlock,
  takesDropAsFirstChild,
} from './utils/toggleState';
import { closesUpOnLastRow, toggleChain } from './utils/toggleChain';
import {
  hasLogicalSourceAncestor,
  isMoveTargetValid,
  outermostBlocks,
  resolveMoveDestination,
  sourcesAreLive,
} from './utils/moveDestination';
import { dropCaretOnBodyPress, surfaceOwnsPress } from './utils/dragSurface';
import { blocksForPage, pageDropHost, pageMoveEffects, pageVerdict, type PageDropHost } from './utils/pageDrop';
import type { OutputBlockData, OutputData } from '../../../../types';
import { movedDatabases } from '../../../tools/page/database-page-move';
import { logLabeled } from '../../utils/logger';
import { largest, smallest } from '../../../shared/large-arrays';
import type { TreePlacement } from '../../utils/tree-order';

interface BoundHandlers {
  onMouseMove: (e: MouseEvent) => void;
  onMouseUp: (e: MouseEvent) => void;
  onKeyDown: (e: KeyboardEvent) => void;
  onKeyUp: (e: KeyboardEvent) => void;
  onRightPress: (e: MouseEvent) => void;
}

/** `node` and its ancestors, up to but not including `stop`. */
const TOUCH_GHOST_OPACITY = 0.25;


/** Notion's side bar beside a table: its outer edge this far out of the grid. */
const TABLE_BAR_GAP = 8;
/** Notion's line under a table: its top 4px under the grid (`bottom: -8px`, 4 tall). */
const TABLE_LINE_GAP = 4;
/** How many times a drop into a page writes the page while edits race its save. */
const PAGE_SAVE_TRIES = 3;

const ancestorsBelow = (node: HTMLElement | null, stop: HTMLElement): HTMLElement[] =>
  node === null || node === stop ? [] : [node, ...ancestorsBelow(node.parentElement, stop)];

/**
 * No caret on a block selection. A Shift+Arrow selection keeps focus in an
 * editable, and Chrome drops a caret there on the next key press.
 * @param container - the editor wrapper; focus outside it is the host's
 */
const dropCaret = (container: HTMLElement): void => {
  window.getSelection()?.removeAllRanges();
  if (document.activeElement instanceof HTMLElement && container.contains(document.activeElement)) {
    document.activeElement.blur();
  }
};

/** Whether a block sits in a table cell. */
const inTableCell = (block: Block): boolean =>
  (block.holder.parentElement?.closest('[data-blok-table-cell-blocks]') ?? null) !== null;

/**
 * The dragged blocks whose parent is not dragged too.
 * @param sourceBlocks - the dragged blocks, descendants included
 */
const dragRoots = (sourceBlocks: Block[]): Block[] => {
  const ids = new Set(sourceBlocks.map(block => block.id));

  return sourceBlocks.filter(block => block.parentId === null || !ids.has(block.parentId));
};

/** The fields that decide what a drop shows. A page drop is always drawn again. */
const DROP_FIELDS = ['block', 'edge', 'depth', 'parentId', 'zone', 'into', 'onto', 'after'] as const;

/** The drop the page shows, and what its marks were worked out from. */
interface ShownDrop {
  target: DropTarget;
  isDuplicate: boolean;
  /** Null when the blocks do not report their changes: the drop is then drawn on every move. */
  stamp: number | null;
  measured: readonly number[];
  fades: Animation[];
}

export class DragController extends Module {
  private stateMachine: DragStateMachine = new DragStateMachine();
  private preview: DragPreview = new DragPreview();
  private targetDetector: DropTargetDetector | null = null;
  private operations: DragOperations | null = null;
  private a11y: DragA11y | null = null;
  private autoScroll: AutoScroll | null = null;
  private dragCursor: DragCursor | null = null;
  /** The named drop zone (a tab pill) that is the current drop target. */
  private dropZone: HTMLElement | null = null;
  /** Whether the current target takes the drop into itself (an empty toggle). */
  private dropsIntoTarget = false;
  /** The current target is Notion's onto drop (a closed toggle): append to its children. */
  private dropOnto = false;
  /** The page a drop moves the dragged blocks into, and the crumb that shows it. */
  private dropPage: { pageId: string; part: HTMLElement | null } | null = null;
  /** The current target drops after its container, not into its first-child slot. Kept past mouseup for the async duplicate. */
  private dropAfter = false;
  /** Where the last pointer move found its target, for retarget. */
  private lastPointer: { x: number; y: number; alt: boolean } | null = null;
  private shownDrop: ShownDrop | null = null;
  private readonly parentTint = new DropParentTint();
  /** Px per nesting level of a non-list block, read once per drag. */
  private blockIndentStep = DEFAULT_BLOCK_INDENT_STEP;
  /** Px per nesting level of the dragged block: a list item's own, else the block step. */
  private sourceIndentStep = INDENT_PER_LEVEL;
  private listItemDescendants: ListItemDescendants | null = null;
  private boundHandlers: BoundHandlers | null = null;
  /**
   * Tracks the active mousedown cleanup per drag-handle element.
   *
   * The toolbar reuses a single settings-toggler element across blocks, so
   * `setupDragHandle` gets called repeatedly for the same element with
   * different `Block` references. Any stale listener from a previous block
   * must be removed before attaching a new one — otherwise multiple
   * listeners fire on the same mousedown and the oldest (wrong, unrelated)
   * block wins the race inside the state machine.
   */
  private dragHandleCleanups: WeakMap<HTMLElement, () => void> = new WeakMap();

  /**
   * Unsubscribers returned by `Block.addDestroyCallback` for every block
   * participating in the current drag. If any source block is destroyed
   * mid-drag (Yjs remote update, block conversion, blockManager.update)
   * the associated callback cancels the drag before the state machine's
   * stale reference can reach the drop handler.
   */
  private sourceBlockDestroyUnsubs: Array<() => void> = [];

  /**
   * Blocks shown beside a hidden sibling (an open tab) when the drag began.
   * Read at pickup: a dwell on a tab pill opens another tab before the drop.
   */
  private shownAtPickup: string[] = [];

  public get isDragging(): boolean {
    return isActuallyDragging(this.stateMachine.getState());
  }

  /**
   * Finds the drop target again at the last pointer, as a move there would.
   * Undo and redo run under a held drag (Notion), and their step may move or
   * remove the block the target names.
   */
  public retarget(): void {
    const pointer = this.lastPointer;

    if (pointer === null || !this.isDragging) {
      return;
    }

    this.updateDropTarget(pointer.x, pointer.y, pointer.alt);
  }

  public async prepare(): Promise<void> {
    // Initialization happens lazily; only the touch long-press needs a listener up front.
    document.addEventListener('touchstart', this.onTouchStart, { passive: true });
  }

  /** The slot shown for a file from outside, and the pointer it was found at. */
  private outsideDrop: { target: Element | null; clientX: number; clientY: number; block: Block; placement: TreePlacement } | null = null;

  /** A scroll moves the rows under a still pointer: the next dragover finds the slot again. */
  private readonly onOutsideScroll = (): void => {
    if (this.outsideDrop !== null) {
      this.outsideDrop.target = null;
    }
  };

  /** The running drag came from a long press. */
  private touchDrag = false;

  private readonly touchHold = new TouchHold();

  private readonly onTouchStart = (e: TouchEvent): void => {
    const target = e.target;
    const wrapper = this.Blok.UI?.nodes.wrapper;

    if (!(target instanceof Element) || wrapper === undefined || !wrapper.contains(target) || this.Blok.ReadOnly?.isEnabled) {
      return;
    }

    const holder = target.closest(`[${DATA_ATTR.element}]`);
    const block = blockAtHolder(this.Blok.BlockManager.blocks, holder);

    if (block === undefined) {
      return;
    }

    this.touchHold.begin(e, {
      onHold: (point) => {
        this.startDragTracking(new MouseEvent('mousedown', { clientX: point.clientX, clientY: point.clientY }), block);
        this.touchDrag = true;
        this.targetDetector?.setTouchDrag(true);
        // Notion's ghost is fainter on a phone.
        this.preview.getElement()?.style.setProperty('opacity', String(TOUCH_GHOST_OPACITY));
      },
      onMove: (point) => {
        // A held touch that does not move keeps the platform's text selection.
        window.getSelection()?.removeAllRanges();
        this.boundHandlers?.onMouseMove(new MouseEvent('mousemove', { clientX: point.clientX, clientY: point.clientY }));
      },
      onRelease: (point, event) => {
        const still = !isActuallyDragging(this.stateMachine.getState());

        this.boundHandlers?.onMouseUp(new MouseEvent('mouseup', { clientX: point.clientX, clientY: point.clientY }));

        // A phone hides the ⋮⋮, so a still long press is its way into the block menu.
        if (still && isPhoneTouch()) {
          event.preventDefault();
          const owner = this.menuOwner(target, { x: point.clientX, y: point.clientY }) ?? block;

          // The menu's actions (Delete, Duplicate) act on the current block, as from the ⋮⋮.
          this.Blok.BlockManager.currentBlock = owner;
          this.Blok.Toolbar.moveAndOpen(owner);
          void this.Blok.BlockSettings.open(owner, owner.holder.getBoundingClientRect());

          return;
        }
        // Notion's phone drop leaves nothing selected.
        this.Blok.BlockSelection.clearSelection();
      },
      onCancel: () => this.cleanup(),
    });
  };

  /**
   * The block whose menu a still hold opens, by the tap and hover rules: a
   * cell block opens its table, a callout's text line opens the callout.
   * @param target - the element the finger pressed
   * @param point - the finger's client point
   */
  private menuOwner(target: Element, point: { x: number; y: number }): Block | undefined {
    const resolution = resolveHoveredBlockWrapper(target, point);

    if (resolution.kind !== 'block') {
      return undefined;
    }

    return blockAtHolder(this.Blok.BlockManager.blocks, resolution.wrapper);
  }

  private lazyInit(): void {
    if (this.targetDetector && this.operations && this.a11y && this.listItemDescendants) {
      return; // Already initialized
    }

    const { UI } = this.Blok;

    this.targetDetector = new DropTargetDetector(
      // A getter: the rect changes on resize and direction flips after init.
      { get contentRect() { return UI.contentRect; } },
      this.Blok.BlockManager,
      {
        isColumnsEnabled: () => {
          const { blockTools } = this.Blok.Tools;

          return blockTools.has('column_list') && blockTools.has('column');
        },
      }
    );
    // A page or crumb takes a drop only when its tool's host can write that page.
    this.targetDetector.setPageDropCheck((owner) => pageDropHost(owner.tool?.settings) !== null);

    this.operations = new DragOperations(
      this.Blok.BlockManager,
      this.Blok.YjsManager,
      this.Blok.BlockSelection,
      (toolName, data) => {
        // The copy lands in this document: another entry point to the same page.
        if (isPagePointer(toolName, data)) {
          return null;
        }

        const tool = this.Blok.Tools.blockTools.get(toolName);
        const copy = tool?.duplicateData?.(data);

        if (copy !== undefined) {
          return { tool: toolName, data: copy };
        }

        const link = tool?.copyAsLink(data);

        if (link === undefined) {
          return null;
        }

        if (link === null) {
          return false;
        }

        return linkToBlock(link, this.Blok.Tools.defaultTool);
      }
    );

    this.a11y = new DragA11y(
      this.Blok.BlockManager,
      this.Blok.I18n,
      { announce }
    );

    this.listItemDescendants = new ListItemDescendants(this.Blok.BlockManager);
  }

  public cancelTracking(): void {
    if (isDragActive(this.stateMachine.getState()) && !isActuallyDragging(this.stateMachine.getState())) {
      // Skip reopening toolbar when cancelling drag tracking
      // This prevents unwanted toolbar movement when called from settings toggler click
      this.cleanup(false, true);
    }
  }

  /**
   * Invoked when any participating source block is destroyed mid-drag.
   * Cancels the drag cleanly so the state machine never reaches mouseup
   * with a stale Block reference.
   */
  private onSourceBlockDestroyed(): void {
    if (!isDragActive(this.stateMachine.getState())) {
      return;
    }

    this.cleanup(true, true);
  }

  public setupDragHandle(dragHandle: HTMLElement, block: Block): () => void {
    // Remove any previously-registered listener on this element so we never
    // end up with two handlers racing on the same mousedown. See the comment
    // on `dragHandleCleanups` for the failure mode this guards against.
    this.dragHandleCleanups.get(dragHandle)?.();

    const onMouseDown = (e: MouseEvent): void => {
      // Only handle left mouse button
      if (e.button !== 0) {
        return;
      }

      // Don't start drag when any popover is open
      if (document.querySelector(`[${DATA_ATTR.popoverOpened}]`) !== null) {
        return;
      }

      // A drag surface (a page title link, a picture, a card) must not start a text selection.
      if (dragHandle.hasAttribute(DATA_ATTR.dragSurface)) {
        if (!surfaceOwnsPress(dragHandle, e.target)) {
          return;
        }

        e.preventDefault();

        dropCaretOnBodyPress(dragHandle);
      }

      /**
       * Resolve the source block FRESH at mousedown time by reading the
       * `data-blok-id` off the drag handle's nearest block-holder ancestor.
       * The closure-captured `block` parameter is only a hint — the Toolbar
       * shares ONE settings-toggler across every block and re-parents it on
       * hover, so by the time the user presses down the handle can live in
       * a different block than the one passed at bind time. Trusting the
       * closure alone is the last theoretical path to "wrong block dropped";
       * this lookup kills it. If the handle has no id ancestor (orphaned
       * fixture in tests, or a pre-attachment race) fall back to the closure
       * block — it's the best available reference.
       *
       * Zombie-id guard (Layer 8): if the handle DOES sit inside a holder
       * with a `data-blok-id` but that id resolves to no Block (the block
       * was destroyed and its DOM not yet reaped, or yjs deleted it
       * mid-hover), the closure hint is almost certainly ALSO stale. Abort
       * the drag — a known-dead id is a stronger signal than silence.
       */
      const holderAncestor = dragHandle.closest(`[${DATA_ATTR.id}]`);
      const liveId = holderAncestor?.getAttribute(DATA_ATTR.id) ?? null;

      if (liveId !== null) {
        const liveBlock = this.Blok.BlockManager.getBlockById(liveId);

        if (liveBlock === undefined) {
          return;
        }

        this.startDragTracking(e, liveBlock);

        return;
      }

      this.startDragTracking(e, block);
    };

    dragHandle.addEventListener('mousedown', onMouseDown);

    const cleanup = (): void => {
      dragHandle.removeEventListener('mousedown', onMouseDown);
      if (this.dragHandleCleanups.get(dragHandle) === cleanup) {
        this.dragHandleCleanups.delete(dragHandle);
      }
    };

    this.dragHandleCleanups.set(dragHandle, cleanup);

    return cleanup;
  }

  /**
   * Track a press on a selected block as a drag of the whole selection, as
   * Notion does for a Shift+press. It becomes a drag only past the threshold;
   * a release before that is the click it was.
   * @param e - the mousedown that pressed the block
   * @param block - the pressed block; does nothing unless it is selected
   */
  public trackSelectionDrag(e: MouseEvent, block: Block): void {
    if (!block.selected || this.Blok.ReadOnly.isEnabled || isDragActive(this.stateMachine.getState())) {
      return;
    }

    // Nothing is built until the press moves: a Shift+click stays a click.
    const onMove = (move: MouseEvent): void => {
      if (!hasPassedThreshold(e.clientX, e.clientY, move.clientX, move.clientY)) {
        return;
      }

      stop();

      if (!block.selected || this.Blok.ReadOnly.isEnabled || isDragActive(this.stateMachine.getState())) {
        return;
      }

      this.startDragTracking(e, block);
      this.boundHandlers?.onMouseMove(move);
    };
    const stop = (): void => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', stop);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', stop);
  }

  /** Ids of shown blocks that have a hidden sibling, as an open tab does. */
  private shownBesideHidden(): string[] {
    const { BlockManager } = this.Blok;
    const isHidden = (block: Block): boolean => block.holder.classList.contains('hidden');
    const parentIds = new Set(BlockManager.blocks.filter(isHidden).map(block => block.parentId));

    if (parentIds.size === 0) {
      return [];
    }

    return BlockManager.blocks
      .filter(block => block.parentId !== null && parentIds.has(block.parentId) && !isHidden(block))
      .map(block => block.id);
  }

  private startDragTracking(e: MouseEvent, block: Block): void {
    // Initialize dependencies lazily on first drag
    this.lazyInit();

    const contentElement = block.holder.querySelector('[data-blok-element-content]');

    if (!contentElement || !(contentElement instanceof HTMLElement)) {
      return;
    }

    // Determine if this is a multi-block drag
    const isBlockSelected = block.selected;
    const initialBlocks = isBlockSelected
      ? this.Blok.BlockSelection.selectedBlocks
      : [block];

    // Nothing moves where editing is off, whichever press started the drag.
    if (this.Blok.ReadOnly.isEnabled || this.anyReadOnly(initialBlocks)) {
      return;
    }

    // For single-block drags, include all descendants (list items via depth, toggles via contentIds)
    const listDescendants = !isBlockSelected && this.listItemDescendants
      ? this.listItemDescendants.getDescendants(block)
      : [];

    // If no list descendants found, check for hierarchy children (toggle blocks)
    const hasHierarchyChildren = !isBlockSelected && block.contentIds?.length > 0;
    const hierarchyDescendants = listDescendants.length === 0 && hasHierarchyChildren
      ? this.getHierarchyDescendants(block)
      : [];
    const descendants = listDescendants.length > 0 ? listDescendants : hierarchyDescendants;

    const blocksToMove = descendants.length > 0
      ? [block, ...descendants]
      : initialBlocks;

    // Notion's ghost: one clone per dragged block at its own spot. A block whose
    // holder sits inside another dragged block's holder (a toggle's or callout's
    // child, a table cell block) is already in that clone, so it is left out.
    // Flat children (list items, by depth) have holders of their own and show.
    const previewBlocks = outermostBlocks(blocksToMove);

    const isStacked = previewBlocks.length > 1 && hierarchyDescendants.length === 0;

    if (isStacked) {
      this.preview.createMulti(previewBlocks);
    } else {
      this.preview.createSingle(contentElement, block.stretched, block);
    }

    // A stacked ghost starts at the first block, so measure the grab from it.
    const ghostTop = isStacked ? previewBlocks[0].holder.querySelector('[data-blok-element-content]') : null;
    const grabbed = (ghostTop ?? contentElement).getBoundingClientRect();

    this.preview.setGrabOffset(e.clientX - grabbed.left, e.clientY - grabbed.top);

    // Initially hide preview
    this.preview.hide();

    // Add preview to DOM. Inside a top-layer panel (a database peek) it goes into the panel, or the panel would cover it.
    const previewElement = this.preview.getElement();
    if (previewElement) {
      overlayMountFor(block.holder).appendChild(previewElement);
    }

    this.shownAtPickup = this.shownBesideHidden();
    this.dropAfter = false;

    // Start tracking in state machine
    this.stateMachine.startTracking(
      block,
      blocksToMove,
      e.clientX,
      e.clientY
    );

    // Subscribe to destruction of every participating block. If any source
    // is replaced/destroyed mid-drag, cancel the drag immediately so the
    // state machine never holds a stale Block reference at drop time.
    this.sourceBlockDestroyUnsubs = blocksToMove
      .filter((b): b is Block & { addDestroyCallback: (cb: () => void) => () => void } =>
        typeof (b as { addDestroyCallback?: unknown }).addDestroyCallback === 'function'
      )
      .map((b) => b.addDestroyCallback(() => this.onSourceBlockDestroyed()));

    // Initialize auto-scroll with scrollable container
    const scrollContainer = findScrollableAncestor(this.Blok.UI.nodes.wrapper);
    this.autoScroll = new AutoScroll(scrollContainer, {
      bounds: () => visibleBand(scrollContainer),
      speed: (distance) => {
        const { start, end } = visibleBand(scrollContainer);

        return notionEdgeScrollSpeed(end - start)(distance);
      },
      armOnSecondMove: true,
    });

    this.blockIndentStep = readBlockIndentStep(this.Blok.UI.nodes.wrapper);
    this.sourceIndentStep = getListItemDepth(block) !== null ? INDENT_PER_LEVEL : this.blockIndentStep;

    // Update target detector with source blocks
    if (this.targetDetector) {
      this.targetDetector.setSourceBlocks(blocksToMove);
      this.targetDetector.setDragOriginX(e.clientX);
      this.targetDetector.setBlockIndentStep(this.blockIndentStep);
    }

    // Bind handlers
    this.boundHandlers = {
      onMouseMove: this.onMouseMove.bind(this),
      onMouseUp: this.onMouseUp.bind(this),
      onKeyDown: this.onKeyDown.bind(this),
      onKeyUp: this.onKeyUp.bind(this),
      onRightPress: this.onRightPress.bind(this),
    };

    document.addEventListener('mousemove', this.boundHandlers.onMouseMove);
    document.addEventListener('mouseup', this.boundHandlers.onMouseUp);
    document.addEventListener('keydown', this.boundHandlers.onKeyDown);
    document.addEventListener('keyup', this.boundHandlers.onKeyUp);
    document.addEventListener('mousedown', this.boundHandlers.onRightPress, true);
  }

  private onMouseMove(e: MouseEvent): void {
    const state = this.stateMachine.getState();
    const sourceBlock = this.stateMachine.getSourceBlock();
    const sourceBlocks = this.stateMachine.getSourceBlocks();

    if (!sourceBlock || !sourceBlocks) {
      return;
    }

    // Check if we've passed the drag threshold and start actual drag
    const { startX, startY } = state as { startX: number; startY: number };
    const shouldStartDrag = !isActuallyDragging(state) && hasPassedThreshold(startX, startY, e.clientX, e.clientY);

    if (shouldStartDrag) {
      this.startActualDrag(sourceBlocks.length);
    }

    // Starting the drag drew the preview and the cursor, so that move asks again.
    const hit = shouldStartDrag || this.touchDrag ? null : eventHit(e, this.Blok.UI.nodes.wrapper);

    // Reads the scroller's box, so it goes before anything is written.
    if (this.autoScroll && isActuallyDragging(state)) {
      this.autoScroll.start(e.clientY);
    }

    this.updateDropTarget(e.clientX, e.clientY, e.altKey, hit);

    // Last, so nothing is measured after the first move has placed the ghost.
    this.preview.updatePosition(e.clientX, e.clientY);
  }

  private startActualDrag(blockCount: number): void {
    this.stopDropFocusWatch();
    // A previous drop's motion may still be in flight; finish it instantly so
    // this drag measures settled rects, not mid-animation ones.
    finishColumnDropAnimations();

    this.stateMachine.startDrag();

    // Prevent settings menu from opening after drag completes
    // Must be called when drag actually starts (after threshold) so that
    // simple clicks don't get affected, but before mouseup so the flag
    // is set when ClickDragHandler's beforeCallback checks it
    this.Blok.Toolbar.skipNextSettingsToggle();

    // Show preview
    this.preview.show();

    // Set global dragging state
    const wrapper = this.Blok.UI.nodes.wrapper;
    wrapper.setAttribute(DATA_ATTR.dragging, 'true');
    this.dragCursor = new DragCursor(wrapper, this.Blok.UI.nodes.redactor);
    this.dragCursor.moveTo(this.stateMachine.getSourceBlock()?.holder ?? null);

    // Notion keeps `grabbing` over the whole page, outside the editor too. An
    // inline value on the root, not a mark: no stylesheet rule hangs off it.
    this.pageCursorBefore = document.documentElement.style.cursor;
    document.documentElement.style.cursor = 'grabbing';

    // Add multi-block dragging attribute if applicable
    if (blockCount > 1) {
      wrapper.setAttribute(DATA_ATTR.draggingMulti, 'true');
    }

    this.stateMachine.getSourceBlocks()?.forEach(block => block.holder.setAttribute(DATA_ATTR.dragSource, ''));

    // Clear selection for single-block drags only
    if (blockCount === 1) {
      this.Blok.BlockSelection.clearSelection();
    }

    hideTooltip();
    // Close toolbar without setting explicitlyClosed flag, so it can reopen after drag is cancelled
    this.Blok.Toolbar.close({ setExplicitlyClosed: false });

    // Announce drag started to screen readers
    const announcementKey = blockCount > 1
      ? 'a11y.dragStartedMultiple'
      : 'a11y.dragStarted';
    const announcementParams = blockCount > 1
      ? { count: blockCount }
      : undefined;

    announce(
      this.Blok.I18n.t(announcementKey, announcementParams),
      { politeness: 'assertive' }
    );
  }

  /**
   * What is under the pointer, past the drag preview. The preview takes no
   * pointer events; it hides only for content that turns them back on, since
   * hiding it lays out the page twice per move.
   * @param hit - what the mouse event already found there, if it did
   */
  private elementUnderPointer(clientX: number, clientY: number, hit: Element | null): Element | null {
    const element = hit ?? document.elementFromPoint(clientX, clientY);

    if (element === null || this.preview.getElement()?.contains(element) !== true) {
      return element;
    }

    this.preview.hide();
    const behind = document.elementFromPoint(clientX, clientY);

    this.preview.show();

    return behind;
  }

  private updateDropTarget(pointerX: number, clientY: number, isDuplicate = false, hit: Element | null = null): void {
    this.lastPointer = { x: pointerX, y: clientY, alt: isDuplicate };
    // Notion's phone picks the drop by y alone: the finger's x never reaches the detector.
    const clientX = this.touchDrag ? (this.Blok.UI.contentRect.left + this.Blok.UI.contentRect.right) / 2 : pointerX;
    const state = this.stateMachine.getState();
    const sourceBlock = this.stateMachine.getSourceBlock();
    const sourceBlocks = this.stateMachine.getSourceBlocks();

    if (!isActuallyDragging(state) || !sourceBlock || !sourceBlocks || !this.targetDetector) {
      return;
    }

    const marked = state.type === 'dragging' ? state.targetBlock : null;
    const elementUnderCursor = this.elementUnderPointer(clientX, clientY, hit);

    this.dragCursor?.moveTo(elementUnderCursor, { x: clientX, y: clientY });
    if (!elementUnderCursor) {
      this.dropNowhere(marked);

      return;
    }

    // Determine drop target
    const dropTarget = (isDuplicate ? this.targetDetector.ownSlotTarget(clientX, clientY) : null)
      ?? this.targetDetector.determineDropTarget(
        elementUnderCursor,
        clientX,
        clientY,
        sourceBlock
      );

    this.dropAfter = dropTarget?.after === true;

    if (dropTarget?.page !== undefined) {
      this.clearMarks(marked);
      this.showPageDrop(dropTarget.block, dropTarget.page, sourceBlocks, isDuplicate);

      return;
    }

    if (!dropTarget) {
      this.dropNowhere(marked);

      return;
    }

    const blocks = this.Blok.BlockManager.blocks;
    const hasLiveParticipants =
      blocks.includes(dropTarget.block)
      && this.Blok.BlockManager.getBlockIndex(dropTarget.block) !== -1
      && sourcesAreLive(blocks, sourceBlocks);
    const verticalEdge =
      dropTarget.edge === 'top' || dropTarget.edge === 'bottom'
        ? dropTarget.edge
        : null;
    const appendInto = dropTarget.zone !== undefined || dropTarget.into === true || dropTarget.onto === true;
    const isShown = this.isDropShown(dropTarget, isDuplicate);
    // The shown drop was checked, and no block changed its place since.
    const hasValidMoveDestination = isShown || hasLiveParticipants && (
      verticalEdge !== null
        ? isDuplicate
          || resolveMoveDestination(
            blocks,
            sourceBlocks,
            appendInto ? this.lastStayingDescendant(dropTarget.block, sourceBlocks) : dropTarget.block,
            verticalEdge
          ) !== null
        : isMoveTargetValid(blocks, sourceBlocks, dropTarget.block)
    );

    if (!hasValidMoveDestination || this.dropTouchesReadOnly(dropTarget, verticalEdge, sourceBlocks, appendInto)) {
      this.dropNowhere(marked);

      return;
    }

    if (isShown) {
      this.restartFades();

      return;
    }

    const staysMarked = marked === dropTarget.block;

    // Clearing a line lays out the page again at the next measurement, so another
    // block's line goes only after this one is measured.
    if (staysMarked || dropTarget.zone !== undefined) {
      this.clearMarks(marked);
    } else {
      this.clearDropZone();
    }

    // Update state with new target
    this.stateMachine.updateTarget(dropTarget.block, dropTarget.edge, dropTarget.parentId);
    this.dropOnto = dropTarget.onto === true;

    // A named zone shows the indicator itself: the block it names may be hidden.
    if (dropTarget.zone !== undefined) {
      this.parentTint.show(null);
      this.dropZone = dropTarget.zone;
      dropTarget.zone.setAttribute(DATA_ATTR.dropIntoActive, '');
      this.announceDropPosition(dropTarget.block, 'bottom', sourceBlocks, isDuplicate, true);
      this.rememberDrop(dropTarget, isDuplicate, dropTarget.zone);

      return;
    }

    // Show drop indicator. A drop into an empty container fills it, as Notion's drop onto a block does.
    const dropsInto = dropTarget.into === true
      || dropTarget.onto === true
      || (dropTarget.edge === 'bottom' && dropTarget.parentId === dropTarget.block.id && hasOwnDropIntoZone(dropTarget.block));

    this.dropsIntoTarget = dropTarget.into === true;
    this.paintSlot(dropTarget, dropsInto, sourceBlock, sourceBlocks);
    this.announceDropPosition(dropTarget.block, dropTarget.edge, sourceBlocks, isDuplicate, appendInto);

    const measured = this.measureDrop(dropTarget.block);

    // Last: the line is a new box, so any measurement after it lays out the page again.
    if (!staysMarked && marked !== null) {
      this.clearLine(marked);
    }
    this.showLine(dropTarget, dropsInto);
    this.rememberDrop(dropTarget, isDuplicate, dropTarget.block.holder, measured);
  }

  /**
   * Draws what goes with a drop slot: the place of its line or bar, the hint
   * lines, and the halo of the container the drop lands in. {@link showLine}
   * comes after the last measurement.
   */
  private paintSlot(dropTarget: DropTarget, dropsInto: boolean, sourceBlock: DragSource, sourceBlocks: Block[]): void {
    const verticalEdge = dropTarget.edge === 'top' || dropTarget.edge === 'bottom' ? dropTarget.edge : null;

    dropTarget.block.holder.style.setProperty('--drop-indicator-depth', String(dropTarget.depth));

    // Confine the indicator to the visible content box. The holder spans the
    // full editor width (gutters included), so without these offsets the
    // top/bottom reorder line stretches across the whole screen and the side
    // bars land out in the margins. Applies to every edge.
    //
    // The indicator is tucked to the predicted nesting depth for ANY dragged
    // block — a header/paragraph/etc. nests into a list just like a list item,
    // so the preview must show the same indented slot the block will land at.
    this.applyContentIndicatorOffsets(dropTarget.block, dropTarget.edge, dropTarget.depth);
    this.applyLineShift(dropTarget.block, dropTarget.edge, dropTarget.parentId === dropTarget.block.id, dropTarget.depth);

    const slotLevel = this.slotLevel(dropTarget.block, dropTarget.depth, dropTarget.parentId, dropsInto);

    if (verticalEdge !== null) {
      if (dropTarget.parentId === dropTarget.block.id && !dropsInto) {
        this.applyChildSlotLine(dropTarget.block);
      }
      this.applyNestedLineEnd(dropTarget.block, slotLevel);
    } else {
      this.applyColumnGapBar(dropTarget.block, dropTarget.edge);
    }

    // In a column_list the side bar spans the whole row (USER 2026-12-15).
    this.applySideIndicatorHeight(dropTarget.block, dropTarget.edge);

    // Keep a side bar clear of the container's border and icon.
    this.fitSideBarToRoom(dropTarget.block, dropTarget.edge);

    // Notion stacks only lines within 2px of the drop line; a raised child slot has none.
    const slotRise = this.childSlotRise(dropTarget.block, dropTarget.edge, dropTarget.depth);

    if (verticalEdge !== null && !dropsInto && slotRise === 0) {
      this.applyHintLines(dropTarget.block, verticalEdge, dropTarget.depth, sourceBlock, slotLevel);
    }

    // A drop into a block (an empty toggle, Notion's onto) shows its fill alone.
    if (dropsInto) {
      this.parentTint.show(null);
    } else {
      const listParent = verticalEdge === null ? null : this.flatListParent(dropTarget.block, verticalEdge, dropTarget.depth, sourceBlocks);
      const tinted = verticalEdge === null
        ? this.sideDropParent(dropTarget.block)
        : listParent ?? this.tintedParent(dropTarget.block, verticalEdge);
      // A list item's row starts at its own indent, not at its full-width holder's.
      const rowIndent = listParent === null ? 0 : (getListItemDepth(listParent) ?? 0) * INDENT_PER_LEVEL;
      const subtree = listParent === null ? null : this.flatSubtree(listParent);

      this.parentTint.show(
        tinted?.holder ?? null,
        tinted === null ? 0 : this.levelOf(tinted),
        rowIndent,
        subtree === null ? 0 : subtree.extent,
        tinted === null ? undefined : nestedToggleHalo(tinted, id => this.Blok.BlockManager.getBlockById(id)) ?? this.liftNestedHalo(tinted, subtree?.halo ?? this.listRowHalo(tinted), subtree?.last ?? tinted)
      );

      if (tinted !== null && tinted.holder === dropTarget.block.holder) {
        this.moveHintLinesToContent(dropTarget.block, dropTarget.edge);
      }
    }
  }

  private showLine(slot: DropTarget, dropsInto: boolean): void {
    slot.block.holder.setAttribute('data-drop-indicator', dropsInto ? 'into' : slot.edge);
  }

  private dropNowhere(marked: Block | null): void {
    this.clearMarks(marked);
    this.stateMachine.updateTarget(null, null);
    this.parentTint.show(null);
  }

  /** Takes every mark of the last drop target off the page. */
  private clearMarks(marked: Block | null): void {
    if (marked !== null) {
      this.clearLine(marked);
    }
    this.clearDropZone();
  }

  private clearLine(block: Block): void {
    block.holder.removeAttribute('data-drop-indicator');
    block.holder.style.removeProperty('--drop-indicator-depth');
    this.clearContentIndicatorOffsets(block);
  }

  /** The sizes the line's place was worked out from. A scroll moves the line with its block, so places do not count. */
  private measureDrop(block: Block): readonly number[] {
    const page = this.Blok.UI.nodes.redactor.getBoundingClientRect();
    const holder = block.holder.getBoundingClientRect();

    return [page.width, page.height, holder.width, holder.height, holder.left - page.left];
  }

  private rememberDrop(target: DropTarget, isDuplicate: boolean, root: HTMLElement, measured = this.measureDrop(target.block)): void {
    this.shownDrop = {
      target,
      isDuplicate,
      stamp: structureStamp(this.Blok.BlockManager.blocks),
      measured,
      fades: dropFades(root),
    };
  }

  /** Whether the page already shows this drop, worked out from the same blocks and sizes. */
  private isDropShown(target: DropTarget, isDuplicate: boolean): boolean {
    const shown = this.shownDrop;

    if (shown === null || shown.stamp === null || shown.isDuplicate !== isDuplicate || shown.stamp !== structureStamp(this.Blok.BlockManager.blocks)) {
      return false;
    }

    const isSame = DROP_FIELDS.every(field => shown.target[field] === target[field]);

    return isSame && this.measureDrop(target.block).every((size, index) => size === shown.measured[index]);
  }

  /** The line fades in again on every move, also where it stays. */
  private restartFades(): void {
    this.shownDrop?.fades.forEach((fade) => {
      fade.cancel();
      fade.play();
    });
  }

  /**
   * A file (or a link) from outside over a list row, or over a row nested in
   * one: Notion gives it the slot a dragged block takes there. Draws the slot
   * and says where a drop lands, or null where the caller's own line applies.
   * @param target - the element under the pointer
   * @param clientX - pointer X
   * @param clientY - pointer Y
   * @param toolName - the tool the file becomes, for the parents' child rules
   * @param clearOwn - takes the caller's line and halo off. Runs before this one
   *   paints: both may tint the same container.
   */
  public outsideDropSlot(target: Element, clientX: number, clientY: number, toolName: string, clearOwn: () => void): TreePlacement | null {
    const shown = this.outsideDrop;

    // A held file fires dragover over and over: a still pointer reads no layout.
    if (shown?.target === target && shown.clientX === clientX && shown.clientY === clientY) {
      return shown.placement;
    }

    const holder = target.closest(`[${DATA_ATTR.element}]`);
    const row = this.isDragging || holder === null ? undefined : blockAtHolder(this.Blok.BlockManager.blocks, holder);
    const isListRow = row !== undefined
      && (row.name === 'list' || (row.parentId !== null && this.Blok.BlockManager.getBlockById(row.parentId)?.name === 'list'))
      && !inTableCell(row);

    if (!isListRow) {
      this.clearOutsideDrop();

      return null;
    }

    this.lazyInit();
    if (shown === null) {
      this.blockIndentStep = readBlockIndentStep(this.Blok.UI.nodes.wrapper);
      this.sourceIndentStep = this.blockIndentStep;
      this.targetDetector?.setSourceBlocks([]);
      this.targetDetector?.setBlockIndentStep(this.blockIndentStep);
    }

    const source: DragSource = { id: '', name: toolName, parentId: null, holder: document.createElement('div') };
    const slot = this.targetDetector?.determineDropTarget(target, clientX, clientY, source) ?? null;
    const isLine = slot !== null && (slot.edge === 'top' || slot.edge === 'bottom')
      && slot.into !== true && slot.onto !== true && slot.page === undefined && slot.zone === undefined;

    if (!isLine) {
      this.clearOutsideDrop();

      return null;
    }
    if (shown === null) {
      clearOwn();
      document.addEventListener('scroll', this.onOutsideScroll, { capture: true, passive: true });
    }
    if (shown?.block === slot.block) {
      this.clearLine(slot.block);
    }

    this.dropAfter = slot.after === true;
    this.paintSlot(slot, false, source, []);

    const placement = this.outsideDropPlacement(slot, toolName);

    // As in a block drag: another block's line goes only after the last measurement.
    if (shown !== null && shown.block !== slot.block) {
      this.clearLine(shown.block);
    }
    this.showLine(slot, false);

    this.outsideDrop = { target, clientX, clientY, block: slot.block, placement };

    return placement;
  }

  /** Ends the line Paste draws at a block where a block drag's line there ends. */
  public fitOutsideLineEnds(block: Block): void {
    this.applyNestedLineEnd(block, this.slotLevel(block, 0, block.parentId, false));
  }

  /** Takes the outside drop's line and halo off. */
  public clearOutsideDrop(): void {
    const shown = this.outsideDrop;

    if (shown === null) {
      return;
    }

    document.removeEventListener('scroll', this.onOutsideScroll, { capture: true });
    this.clearLine(shown.block);
    this.parentTint.clear();
    this.dropAfter = false;
    this.outsideDrop = null;
  }

  /** Where a file dropped at the drawn line goes: the place handleDropImpl gives a block dropped there. */
  private outsideDropPlacement(slot: DropTarget, toolName: string): TreePlacement {
    const { BlockManager } = this.Blok;
    const { block, depth } = slot;
    const edge = slot.edge === 'top' ? 'top' : 'bottom';
    const slotParentId = this.resolveParentForDrop(block, edge);
    const anchor = this.resolveMoveAnchor(block, edge, slotParentId, []);
    const index = BlockManager.getBlockIndex(anchor) + (edge === 'bottom' ? 1 : 0);
    const parentId = slotParentId === null
      ? this.structuralParentAt(index, toolName, depth)
      : this.deeperListParentAt(index, toolName, slotParentId, depth) ?? slotParentId;
    const sibling = nearestChildBefore(BlockManager.blocks, parentId, index);

    return { parentId, afterId: sibling?.id ?? null };
  }

  /**
   * The holder of the container a vertical drop lands in, for the drop-parent
   * tint. Null at root and for layout pieces (columns, tabs), which Notion
   * never tints.
   */
  private tintedParent(targetBlock: Block, edge: 'top' | 'bottom'): Block | null {
    const parentId = this.resolveParentForDrop(targetBlock, edge);
    const parent = parentId === null ? undefined : this.Blok.BlockManager.getBlockById(parentId);

    return parent === undefined || parent.tool.isLayout ? null : parent;
  }

  /**
   * The list item a flat drop at `depth` nests under: the nearest block above
   * the slot that is no deeper than depth - 1, when it sits at exactly that
   * depth and is a list item. Columns keep their own count, so not inside them.
   */
  private flatListParent(block: Block, edge: 'top' | 'bottom', depth: number, sourceBlocks: Block[]): Block | null {
    const lookup = (id: string): Block | undefined => this.Blok.BlockManager.getBlockById(id);
    // Inside a toggle, callout or quote the levels count from its children.
    const base = containerLevel(block, lookup);

    if (depth <= 0 || (base > 0 && block.holder.closest('[data-blok-columns]') !== null)) {
      return null;
    }

    const blocks = this.Blok.BlockManager.blocks;
    const slot = this.Blok.BlockManager.getBlockIndex(block) + (edge === 'bottom' ? 1 : 0);
    const level = (candidate: Block): number => this.levelOf(candidate) - base;
    const dragged = new Set(sourceBlocks);
    const cursor = { index: slot - 1 };

    while (cursor.index >= 0 && (dragged.has(blocks[cursor.index]) || level(blocks[cursor.index]) > depth - 1)) {
      cursor.index--;
    }

    const above = cursor.index < 0 ? undefined : blocks[cursor.index];

    return above !== undefined && level(above) === depth - 1 && above.name === 'list' ? above : null;
  }

  /**
   * How far below a list item's holder its flat children reach: Notion's halo
   * on a parent row covers its whole subtree. The halo is the rows' box 2px in,
   * as Notion's; null when the row has no flat children.
   */
  private flatSubtree(parent: Block): { extent: number; last: Block; halo: { top: number; bottom: number } } | null {
    const { BlockManager } = this.Blok;
    const isUnder = (block: Block, seen: Set<string> = new Set()): boolean => {
      const up = block.parentId === null || seen.has(block.id) ? undefined : BlockManager.getBlockById(block.parentId);

      return up !== undefined && (up === parent || isUnder(up, seen.add(block.id)));
    };
    const { blocks } = BlockManager;
    const start = BlockManager.getBlockIndex(parent) + 1;
    const cursor = { index: start };

    while (cursor.index < blocks.length && isUnder(blocks[cursor.index])) {
      cursor.index++;
    }

    const subtree = blocks.slice(start, cursor.index).filter(block => !parent.holder.contains(block.holder));
    const last = subtree[subtree.length - 1];
    const extent = last === undefined ? 0 : last.holder.getBoundingClientRect().bottom - parent.holder.getBoundingClientRect().bottom;

    if (last === undefined || extent <= 0) {
      return null;
    }

    const pull = (block: Block, name: string): number => parseFloat(getComputedStyle(block.holder).getPropertyValue(name)) || 0;

    return {
      extent,
      last,
      halo: {
        top: pull(parent, '--_blok-plate-pull-top') + HALO_INSET,
        bottom: pull(last, '--_blok-plate-pull-bottom') + HALO_INSET - extent,
      },
    };
  }

  /**
   * Notion's halo on a list row is its row box 2px in, whatever is around it.
   * The plate's own inset is 1px by a list sibling and 0 under a list item.
   * Over a raised child slot the line then sits in the halo's last 4px.
   */
  private listRowHalo(block: Block): { top: number; bottom: number } | undefined {
    if (block.name !== 'list') {
      return undefined;
    }

    const style = getComputedStyle(block.holder);
    const pull = (name: string): number => parseFloat(style.getPropertyValue(name)) || 0;

    return { top: pull('--_blok-plate-pull-top') + HALO_INSET, bottom: pull('--_blok-plate-pull-bottom') + HALO_INSET };
  }

  /**
   * Notion's nested rows end DRAG_CONFIG.topLevelTail over the seam at the end
   * of a top-level block, so a halo on a nested row moves up with its lines and
   * keeps its 2px gap to them. `last` is the halo's last row.
   */
  private liftNestedHalo(
    tinted: Block,
    halo: { top: number; bottom: number } | undefined,
    last: Block
  ): { top: number; bottom: number } | undefined {
    const tail = DRAG_CONFIG.topLevelTail;
    const nested = (getListItemDepth(tinted) ?? 0) > 0;
    const next = last.holder.nextElementSibling;
    const endsTopLevel = !(next instanceof HTMLElement && next.hasAttribute(DATA_ATTR.element))
      || Number(next.getAttribute('data-blok-depth') ?? 0) === 0;

    if (halo === undefined || !nested || !endsTopLevel || !this.inTopLevelFlow(tinted)) {
      return halo;
    }

    return { top: halo.top - tail, bottom: halo.bottom + tail };
  }

  /** Non-layout ancestors of a block: how many steps its box is nested in. */
  private levelOf(block: Block): number {
    return ancestorLevel(block, id => this.Blok.BlockManager.getBlockById(id));
  }

  /**
   * How deep a vertical drop slot is nested: the target's box level,
   * its flat depth, and one more for a first-child slot drawn on the container itself.
   */
  private slotLevel(block: Block, depth: number, parentId: string | null, dropsInto: boolean): number {
    // A fill into a block (a closed toggle, an empty tab) covers the block's own box.
    if (dropsInto) {
      return 0;
    }

    const intoItself = parentId === block.id ? 1 : 0;

    return boxLevel(block, id => this.Blok.BlockManager.getBlockById(id)) + depth + intoItself;
  }

  /**
   * Notion's nested block box ends 6px further in per level, and a column's box
   * stops at the column's content on a side that faces another column.
   */
  private applyNestedLineEnd(block: Block, level: number): void {
    // A list item runs in its own text's direction, which may oppose the editor's.
    const item = findOwn(block.holder, '[role="listitem"]');
    const isRtl = getElementDirection(item instanceof HTMLElement ? item : block.holder) === 'rtl';
    const endName = isRtl ? '--drop-indicator-side-left' : '--drop-indicator-side-right';
    const startName = isRtl ? '--drop-indicator-side-right' : '--drop-indicator-side-left';
    const read = (name: string): number => parseFloat(block.holder.style.getPropertyValue(name)) || 0;
    const inner = this.innerColumnSides(block);
    const overhang = inner.start || inner.end
      ? parseFloat(getComputedStyle(block.holder).getPropertyValue('--blok-dnd-drop-indicator-overhang')) || 0
      : 0;
    const end = read(endName) + level * NEST_END_STEP + (inner.end ? overhang : 0);

    block.holder.style.setProperty(endName, `${end}px`);

    if (inner.start) {
      block.holder.style.setProperty(startName, `${read(startName) + overhang}px`);
    }
  }

  /**
   * A bar in the gap between two columns sits 8px out of the column's box, as
   * Notion's does, and on that side the box is the column's content, not 6px past it.
   */
  private applyColumnGapBar(block: Block, edge: 'top' | 'bottom' | 'left' | 'right'): void {
    const isRtl = getElementDirection(block.holder) === 'rtl';
    const inner = this.innerColumnSides(block);
    const facesColumn = (edge === 'left') !== isRtl ? inner.start : inner.end;

    if (!facesColumn) {
      return;
    }

    const name = edge === 'left' ? '--drop-indicator-side-left' : '--drop-indicator-side-right';
    const current = parseFloat(block.holder.style.getPropertyValue(name)) || 0;
    const overhang = parseFloat(getComputedStyle(block.holder).getPropertyValue('--blok-dnd-drop-indicator-overhang')) || 0;

    block.holder.style.setProperty(name, `${current + overhang}px`);
  }

  /**
   * A first-child slot drawn on a container with no child to draw it on (an
   * empty quote): Notion's line is the child's, so it spans the children slot.
   */
  private applyChildSlotLine(block: Block): void {
    const slot = findOwn(block.holder, `[${DATA_ATTR.nestedBlocks}]`);
    const slotRect = slot instanceof HTMLElement ? slot.getBoundingClientRect() : null;

    if (slotRect === null || slotRect.width === 0) {
      return;
    }

    const holderRect = block.holder.getBoundingClientRect();

    // The CSS adds the block box's overhang; the child's box starts that far out of the slot too.
    block.holder.style.setProperty('--drop-indicator-side-left', `${slotRect.left - holderRect.left}px`);
    block.holder.style.setProperty('--drop-indicator-side-right', `${holderRect.right - slotRect.right}px`);
    block.holder.style.setProperty('--drop-indicator-depth', '0');
  }

  /** Which inline sides of a block in a column face another column. */
  private innerColumnSides(block: Block): { start: boolean; end: boolean } {
    const column = block.holder.closest('[data-blok-column]')?.closest(`[${DATA_ATTR.element}]`);

    if (!(column instanceof HTMLElement)) {
      return { start: false, end: false };
    }

    const isColumn = (element: Element | null): boolean => element !== null && element.matches(`[${DATA_ATTR.element}]`) && element.querySelector('[data-blok-column]') !== null;
    const siblingColumn = (element: Element, next: boolean): boolean => {
      const sibling = next ? element.nextElementSibling : element.previousElementSibling;

      return sibling !== null && (isColumn(sibling) || siblingColumn(sibling, next));
    };

    return { start: siblingColumn(column, false), end: siblingColumn(column, true) };
  }

  /**
   * The container a side drop's new columns land in: the target's parent.
   * Null at root and for layout pieces.
   */
  private sideDropParent(targetBlock: Block): Block | null {
    const parent = targetBlock.parentId === null ? undefined : this.Blok.BlockManager.getBlockById(targetBlock.parentId);

    return parent === undefined || parent.tool.isLayout ? null : parent;
  }

  /**
   * Inside a container, a side bar pulled out by the full side offset lands on
   * the container's icon or border. Center it in the free room instead: from
   * the block's edge to the nearest thing beside it (an icon next to the
   * children slot, or the container's border). Root blocks and column edges
   * keep their placement.
   */
  private fitSideBarToRoom(block: Block, edge: 'top' | 'bottom' | 'left' | 'right'): void {
    if (edge !== 'left' && edge !== 'right') {
      return;
    }

    const parent = block.parentId === null ? undefined : this.Blok.BlockManager.getBlockById(block.parentId);

    if (parent === undefined || parent.tool.isLayout) {
      return;
    }

    const content = block.holder.querySelector('[data-blok-element-content]');
    const frame = parent.holder.querySelector('[data-blok-element-content]');

    if (!(content instanceof HTMLElement) || !(frame instanceof HTMLElement)) {
      return;
    }

    // A toggle has no border or icon on that side: as Notion's, the bar sits 8px
    // out of the child's block box, which ends 6px further in per level.
    if (isOpenToggleBlock(parent) && findOwn(parent.holder, `[${DATA_ATTR.frameSpans}]`) === null) {
      const isStart = (edge === 'left') !== (getElementDirection(block.holder) === 'rtl');

      if (!isStart) {
        const name = edge === 'left' ? '--drop-indicator-side-left' : '--drop-indicator-side-right';
        const current = parseFloat(block.holder.style.getPropertyValue(name)) || 0;

        block.holder.style.setProperty(name, `${current + this.levelOf(block) * NEST_END_STEP}px`);
      }

      return;
    }

    const contentRect = content.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const isLeft = edge === 'left';
    const blockEdge = isLeft ? contentRect.left : contentRect.right;

    // Siblings of the slot chain (an icon beside the children) that share rows with the block.
    const siblingEdges = ancestorsBelow(block.holder, frame)
      .flatMap(node => Array.from(node.parentElement?.children ?? []).filter(sibling => sibling !== node && !sibling.hasAttribute(DATA_ATTR.element)))
      .map(sibling => sibling.getBoundingClientRect())
      .filter(rect => rect.width > 0 && rect.bottom > contentRect.top && rect.top < contentRect.bottom)
      .filter(rect => (isLeft ? rect.right <= blockEdge : rect.left >= blockEdge))
      .map(rect => (isLeft ? rect.right : rect.left));
    const obstacleEdges = [isLeft ? frameRect.left : frameRect.right, ...siblingEdges];

    const obstacle = isLeft ? Math.max(...obstacleEdges) : Math.min(...obstacleEdges);
    const room = Math.abs(blockEdge - obstacle);
    const sideOffset = parseFloat(getComputedStyle(block.holder).getPropertyValue('--blok-dnd-drop-indicator-side-offset')) || 0;

    // The CSS pulls the bar out by the side offset; shift it so it lands at room / 2.
    const pushBack = sideOffset - room / 2;

    if (isLeft) {
      const current = parseFloat(block.holder.style.getPropertyValue('--drop-indicator-side-left')) || 0;

      block.holder.style.setProperty('--drop-indicator-side-left', `${current + pushBack}px`);
    } else {
      const current = parseFloat(block.holder.style.getPropertyValue('--drop-indicator-side-right')) || 0;

      block.holder.style.setProperty('--drop-indicator-side-right', `${current + pushBack}px`);
    }
  }

  /**
   * Announces the drop position to screen readers. A bottom drop beside a
   * toggle lands after its last descendant, so announce against that block.
   */
  private announceDropPosition(
    targetBlock: Block,
    edge: 'top' | 'bottom' | 'left' | 'right',
    sourceBlocks: Block[],
    isDuplicate: boolean,
    appendInto: boolean
  ): void {
    if (!this.a11y) {
      return;
    }

    const announceTarget = edge === 'left' || edge === 'right'
      ? targetBlock
      : this.resolveMoveAnchor(
        targetBlock,
        edge,
        this.resolveParentForDrop(targetBlock, edge, appendInto),
        sourceBlocks,
        appendInto
      );

    this.a11y.announceDropPosition(announceTarget, edge, sourceBlocks, isDuplicate);
  }

  /**
   * Removes the drop-target mark from the named drop zone, if one is marked.
   */
  private clearDropZone(): void {
    this.shownDrop = null;
    this.dropZone?.removeAttribute(DATA_ATTR.dropIntoActive);
    this.dropZone = null;
    this.dropsIntoTarget = false;
    this.dropPage?.part?.removeAttribute(DATA_ATTR.dropIntoActive);
    this.dropPage = null;
  }

  /**
   * A drop into another page (r9-notion item 8): the plate on the crumb, or the
   * page block's fill, and nothing else.
   * @param owner - the page block or the breadcrumb
   * @param page - the page and the crumb that shows it
   * @param sourceBlocks - the dragged blocks
   * @param isDuplicate - Alt is held: no page is offered
   */
  private showPageDrop(owner: Block, page: { pageId: string; part: HTMLElement | null }, sourceBlocks: Block[], isDuplicate: boolean): void {
    this.parentTint.show(null);
    // A copy into another page is not measured in Notion: Alt offers no page.
    if (isDuplicate) {
      this.stateMachine.updateTarget(null, null);

      return;
    }
    this.stateMachine.updateTarget(owner, 'bottom', owner.parentId);
    this.dropPage = page;
    if (page.part !== null) {
      page.part.setAttribute(DATA_ATTR.dropIntoActive, '');
    } else {
      owner.holder.setAttribute('data-drop-indicator', 'into');
      owner.holder.style.setProperty('--drop-indicator-depth', '0');
      this.applyContentIndicatorOffsets(owner, 'bottom', 0);
    }
    this.announceDropPosition(owner, 'bottom', sourceBlocks, isDuplicate, true);
  }

  /**
   * Writes the dragged blocks into the page. Null when nothing was written.
   * @param host - the page tool's hooks
   * @param pageId - the page
   * @param ids - the dragged blocks
   * @returns the page as it was, and the blocks it now holds
   */
  private async copyIntoPage(host: PageDropHost, pageId: string, ids: ReadonlySet<string>): Promise<{ original: OutputData; moved: OutputBlockData[] } | null> {
    const original = await host.loadDocument(pageId);

    if (original === null || original === undefined) {
      return null;
    }
    const moved = await this.savePageCopy(host, pageId, original, ids, [], PAGE_SAVE_TRIES);

    return moved.length === 0 ? null : { original, moved };
  }

  /**
   * Saves the page with the dragged blocks as they are now. Read after the
   * host's awaits, so text typed meanwhile goes with them; a save that raced
   * an edit is written again, a few times at most.
   * @param host - the page tool's hooks
   * @param pageId - the page
   * @param original - the page as loaded
   * @param ids - the dragged blocks
   * @param last - the blocks the last save wrote
   * @param triesLeft - saves still allowed
   * @returns the blocks the page holds
   */
  private async savePageCopy(
    host: PageDropHost,
    pageId: string,
    original: OutputData,
    ids: ReadonlySet<string>,
    last: OutputBlockData[],
    triesLeft: number
  ): Promise<OutputBlockData[]> {
    const snapshot = blocksForPage(await this.Blok.Saver.savePart(ids) ?? [], ids);
    const there = new Set(original.blocks.map(block => block.id));

    if (snapshot.length === 0 || JSON.stringify(snapshot) === JSON.stringify(last)) {
      return last;
    }
    // Same ids as here, as Turn into inline database keeps them. A clash (a
    // drop again after undo) would merge two blocks into one.
    if (snapshot.some(block => there.has(block.id))) {
      logLabeled('Drop into a page: the page already holds a dragged block; nothing moved.', 'warn');

      return last;
    }
    await host.saveDocument(pageId, { ...original, blocks: [...original.blocks, ...snapshot] });

    // A later save that fails leaves this one in place: these blocks still leave this page.
    return triesLeft > 1
      ? this.savePageCopy(host, pageId, original, ids, snapshot, triesLeft - 1).catch(() => snapshot)
      : snapshot;
  }

  /**
   * Moves the dragged blocks to the end of this page, after its last top-level
   * block, as one undo step, and selects them.
   * @param sourceBlocks - the dragged blocks, descendants included
   */
  private moveToPageEnd(sourceBlocks: Block[]): void {
    const { BlockManager, YjsManager } = this.Blok;
    const ids = new Set(sourceBlocks.map(block => block.id));
    const roots = dragRoots(sourceBlocks);
    const last = [...BlockManager.blocks].reverse().find(block => block.parentId === null && !ids.has(block.id));
    const rootIds = roots.map(block => block.id);
    const tail = BlockManager.blocks.filter(block => block.parentId === null).map(block => block.id).slice(-rootIds.length);
    const alreadyLast = tail.length === rootIds.length && tail.every((id, index) => id === rootIds[index]);

    if (last !== undefined && !alreadyLast) {
      const oldParentIds = new Set(roots.flatMap(root => (root.parentId === null ? [] : [root.parentId])));
      const run = (): void => YjsManager.transactMoves(() => {
        BlockManager.moveAllTo(roots, { parentId: null, afterId: last.id });
        // A column left empty deletes itself on rendered(), as after any drop.
        oldParentIds.forEach(id => BlockManager.getBlockById(id)?.call('rendered'));
      }, true);

      YjsManager.markBlocksBefore?.(rootIds, this.shownAtPickup);
      if (this.cleansUpLater(sourceBlocks, roots.some(inTableCell))) {
        // The cleanup lands a few microtasks later; it must join this step.
        YjsManager.beginApiCall();
        YjsManager.joinMovesToStep(() => BlockManager.transactForTool(run));
      } else {
        run();
      }
    }
    this.selectDropped(rootIds);
  }

  /**
   * Whether a move of these blocks leaves work that lands a few microtasks
   * later and must join the move's undo step: a table cell's data write, an
   * emptied column deleting itself (and maybe unwrapping its list), or a list
   * item's depth write.
   * @param sourceBlocks - the dragged blocks, descendants included
   * @param touchesCell - whether the move leaves or enters a table cell
   */
  private cleansUpLater(sourceBlocks: Block[], touchesCell: boolean): boolean {
    const sourceIds = new Set(sourceBlocks.map(block => block.id));
    const roots = dragRoots(sourceBlocks);
    const emptiesColumn = roots.some(block => {
      const parent = block.parentId === null ? undefined : this.Blok.BlockManager.getBlockById(block.parentId);

      return parent?.name === 'column' && parent.contentIds.every(id => sourceIds.has(id));
    });

    return touchesCell || emptiesColumn || roots.some(block => block.name === 'list');
  }

  /**
   * Moves the dragged blocks to the end of another page's document, through
   * the host's loadDocument and saveDocument, then removes them here as one
   * undo step. Nothing leaves this page unless the page's save resolved.
   * The step's undo takes them out of the page first, and its redo puts them
   * back (pageMoveEffects).
   * @param owner - the page block or breadcrumb whose tool holds the hooks
   * @param pageId - the page the blocks move into
   * @param sourceBlocks - the dragged blocks, descendants included
   */
  private async moveIntoPage(owner: Block, pageId: string, sourceBlocks: Block[]): Promise<void> {
    const host = pageDropHost(owner.tool?.settings);

    if (host === null) {
      return;
    }
    const verdict = await pageVerdict(host, pageId).catch((error: unknown) => {
      logLabeled(`Drop into a page failed; nothing moved. ${String(error)}`, 'warn');

      return 'refused' as const;
    });

    if (verdict === 'refused') {
      return;
    }
    // Notion moves the block to the end of the page it is on. This editor holds
    // that page, so its stored document is never written: the next save would lose the block.
    if (verdict === 'shown') {
      this.moveToPageEnd(sourceBlocks);

      return;
    }
    const written = await this.copyIntoPage(host, pageId, new Set(sourceBlocks.map(block => block.id))).catch((error: unknown) => {
      logLabeled(`Drop into a page failed; nothing moved. ${String(error)}`, 'warn');

      return null;
    });

    if (written === null) {
      return;
    }
    const { original, moved } = written;

    // Read-only turned on during the save: this page cannot change, so the page goes back.
    if (this.Blok.ReadOnly.isEnabled) {
      await Promise.resolve(host.saveDocument(pageId, original)).catch((error: unknown) => {
        logLabeled(`Drop into a page: could not put the page back. ${String(error)}`, 'warn');
      });

      return;
    }
    // The page holds them now: removing this copy must not delete a database's rows.
    moved.forEach(block => { if (block.id !== undefined) movedDatabases.add(block.id); });

    const { BlockManager, YjsManager } = this.Blok;
    // Every block the page took, descendants included. Last first: a child goes
    // before its parent, so no child is promoted to stay here.
    const live = moved
      .map(block => (block.id === undefined ? undefined : BlockManager.getBlockById(block.id)))
      .filter((block): block is Block => block !== undefined)
      .sort((left, right) => BlockManager.getBlockIndex(right) - BlockManager.getBlockIndex(left));
    const before = YjsManager.topUndoToken();

    YjsManager.beginApiCall();
    YjsManager.joinMovesToStep(() => BlockManager.transactForTool(() => {
      live.forEach(block => void BlockManager.removeBlock(block, true));
    }));

    const token = YjsManager.topUndoToken();

    // Notion's undo restores both pages: the step takes the blocks back out of the page first.
    // Only a step the removal made: an older one would carry the page effect too.
    if (token !== undefined && token !== before) {
      YjsManager.bindOutsideStep(token, pageMoveEffects(host, pageId, moved));
    }
  }

  /**
   * Sets the `--drop-indicator-side-left/right` custom properties on a block's
   * holder so the drop indicator (top/bottom line and left/right side bars) is
   * confined to the visible content box instead of the full-width holder. Falls
   * back to no offset when the standard content wrapper is absent.
   *
   * @param block - The drop target block
   */
  private applyContentIndicatorOffsets(
    block: Block,
    edge: 'top' | 'bottom' | 'left' | 'right',
    depth: number
  ): void {
    const content = block.holder.querySelector('[data-blok-element-content]');

    if (!(content instanceof HTMLElement)) {
      return;
    }

    const holderRect = block.holder.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const grid = block.name === 'table' ? tableGridRect(block.holder) : null;
    const isSide = edge === 'left' || edge === 'right';

    if (grid !== null && isSide) {
      this.applyTableSideBar(block, holderRect, grid);

      return;
    }

    block.holder.style.setProperty('--drop-indicator-side-left', `${contentRect.left - holderRect.left}px`);
    block.holder.style.setProperty('--drop-indicator-side-right', `${holderRect.right - contentRect.right}px`);

    // For a list item reorder (top/bottom line), tuck the indicator under the
    // text: start it where the text begins (past the bullet/number marker) and
    // cut it where the text ends, rather than running across the full content
    // width. Side drops (columns) keep the content-box offsets above. Applies to
    // any dragged block — a non-list block nests into a list too, so its preview
    // must sit at the same indented slot it will land at.
    if (edge === 'top' || edge === 'bottom') {
      this.applyBlockDepthStep(block, holderRect, contentRect);
      this.applyListItemTextOffsets(block, holderRect, depth);
    }

    // Notion's line under a table spans the grid, not the block.
    if (grid !== null && edge === 'bottom') {
      const overhang = parseFloat(getComputedStyle(block.holder).getPropertyValue('--blok-dnd-drop-indicator-overhang')) || 0;

      block.holder.style.setProperty('--drop-indicator-side-left', `${grid.left - holderRect.left + overhang}px`);
      block.holder.style.setProperty('--drop-indicator-side-right', `${holderRect.right - grid.right + overhang}px`);
    }
  }

  /**
   * Notion's side bar beside a table hugs the grid: as tall as the grid, 8px
   * out of it. The CSS centres the bar the side offset out, so the offsets are
   * pulled back to land it there.
   */
  private applyTableSideBar(block: Block, holderRect: DOMRect, grid: DOMRect): void {
    const style = getComputedStyle(block.holder);
    const sideOffset = parseFloat(style.getPropertyValue('--blok-dnd-drop-indicator-side-offset')) || 0;
    const barWidth = parseFloat(style.getPropertyValue('--blok-dnd-drop-indicator-thickness-vertical')) || 0;
    // Bar centre 8px minus half its width out of the grid edge.
    const pullBack = sideOffset - (TABLE_BAR_GAP - barWidth / 2);

    block.holder.style.setProperty('--drop-indicator-side-left', `${grid.left - holderRect.left + pullBack}px`);
    block.holder.style.setProperty('--drop-indicator-side-right', `${holderRect.right - grid.right + pullBack}px`);
    block.holder.style.setProperty('--drop-indicator-side-top', `${grid.top - holderRect.top}px`);
    block.holder.style.setProperty('--drop-indicator-side-bottom', `${holderRect.bottom - grid.bottom}px`);
  }

  /**
   * Indents a non-list target's line by the dragged block's step per level. The
   * CSS indent counts from depth 0, but the holder already sits at its own
   * depth (on block steps), so that much is taken back on the inline-start
   * side. A list target overrides all of this in applyListItemTextOffsets.
   */
  private applyBlockDepthStep(block: Block, holderRect: DOMRect, contentRect: DOMRect): void {
    // A child shown inside its container's holder (toggle, callout, quote) is
    // not indented by a margin, so its own box is where its line starts.
    const parent = block.parentId === null ? undefined : this.Blok.BlockManager.getBlockById(block.parentId);
    const insideContainer = parent !== undefined && parent.holder !== block.holder && parent.holder.contains(block.holder);
    const base = insideContainer ? 0 : (getBlockNestingDepth(block) ?? 0) * this.blockIndentStep;

    if (getElementDirection(block.holder) === 'rtl') {
      block.holder.style.setProperty('--drop-indicator-side-right', `${holderRect.right - contentRect.right - base}px`);
    } else {
      block.holder.style.setProperty('--drop-indicator-side-left', `${contentRect.left - holderRect.left - base}px`);
    }

    block.holder.style.setProperty('--drop-indicator-step', `${this.sourceIndentStep}px`);
  }

  /**
   * Aligns the horizontal drop indicator with a list item: one side offset to
   * the item's start (the marker, at the predicted nesting depth) and the other
   * to the text end — `--drop-indicator-side-left` is the start in LTR and the
   * text end in RTL. The full indent is baked into the start offset, so
   * `--drop-indicator-depth` is zeroed to cancel the CSS depth multiplier.
   * No-op for non-list blocks.
   *
   * @param block - The drop target block
   * @param holderRect - The block holder's bounding rect (already measured)
   * @param predictedDepth - The depth the dropped item will land at
   */
  private applyListItemTextOffsets(block: Block, holderRect: DOMRect, predictedDepth: number): void {
    // Own markers only: a toggle or callout holding a list item is not a list item.
    const container = findOwn(
      block.holder,
      `[data-blok-testid="${LIST_TEST_IDS.contentContainer}"], [data-blok-testid="${LIST_TEST_IDS.checklistContent}"]`
    );

    if (!(container instanceof HTMLElement)) {
      return;
    }

    // The blue line starts at the very beginning of the list item — the marker
    // (bullet/number/checkbox) — which is the inline-start edge of the listitem
    // element. It falls back to the text container if the listitem wrapper is missing.
    const item = findOwn(block.holder, '[role="listitem"]');
    const startElement = item instanceof HTMLElement ? item : container;
    const startRect = startElement.getBoundingClientRect();
    const isRtl = getElementDirection(startElement) === 'rtl';

    // Shift the line to the PREDICTED depth relative to the target item's own
    // depth. The shift is signed: a deeper predicted depth pushes the line toward
    // the inline end (nest), a shallower one (e.g. a block landing at root next to
    // a nested item) pulls it back toward the editor edge — without this, the
    // indicator would tuck under the nested item yet the block would land at root,
    // the exact indicator-vs-drop mismatch this whole path exists to prevent.
    // The target's marker sits on 32px list steps; the dropped block lands on
    // its own steps, so a paragraph under a nested item starts on 30 x depth.
    const targetDepth = getListItemDepth(block) ?? 0;
    const depthShift = predictedDepth * this.sourceIndentStep - targetDepth * INDENT_PER_LEVEL;

    // Distances from the holder edges: `start` to where the line begins (the
    // marker side), `end` to where the text ends.
    const start = Math.max(0, isRtl
      ? holderRect.right - startRect.right + depthShift
      : startRect.left - holderRect.left + depthShift);
    // Notion runs every line to the block's inline-end edge, not the text end.
    const contentElement = block.holder.querySelector(`[${DATA_ATTR.elementContent}]`);
    const contentRect = contentElement instanceof HTMLElement ? contentElement.getBoundingClientRect() : holderRect;
    const end = Math.max(0, isRtl
      ? contentRect.left - holderRect.left
      : holderRect.right - contentRect.right);

    block.holder.style.setProperty('--drop-indicator-side-left', `${isRtl ? end : start}px`);
    block.holder.style.setProperty('--drop-indicator-side-right', `${isRtl ? start : end}px`);
    block.holder.style.setProperty('--drop-indicator-depth', '0');
  }

  /**
   * Notion's hint lines: one more line for every shallower slot the drop could
   * also take from this spot — each shallower depth and, under a container's
   * last child, the container's own level — each running to the same inline
   * end. They are background layers on the holder's ::after, which reaches
   * `--drop-hint-reach` px past the holder's inline start for the container line.
   */
  private applyHintLines(block: Block, edge: 'top' | 'bottom', depth: number, sourceBlock: DragSource, level: number): void {
    if (this.targetDetector === null) {
      return;
    }

    const isRtl = getElementDirection(block.holder) === 'rtl';
    const farX = isRtl ? Number.MAX_SAFE_INTEGER : -Number.MAX_SAFE_INTEGER;
    const minDepth = depth > 0 ? this.targetDetector.calculateTargetDepth(block, edge, sourceBlock, farX) : depth;
    const read = (name: string): number => parseFloat(block.holder.style.getPropertyValue(name)) || 0;
    const step = read('--drop-indicator-step') || this.sourceIndentStep;
    // The lines span the block box, `overhang` past the content box (main.css).
    const overhang = parseFloat(getComputedStyle(block.holder).getPropertyValue('--blok-dnd-drop-indicator-overhang')) || 0;
    const start = read(isRtl ? '--drop-indicator-side-right' : '--drop-indicator-side-left') + read('--drop-indicator-depth') * step - overhang;
    const end = read(isRtl ? '--drop-indicator-side-left' : '--drop-indicator-side-right') - overhang;
    const holderRect = block.holder.getBoundingClientRect();
    // Each line: where it starts, in px from the holder's inline start (negative:
    // before it), and how many levels shallower than the drop line it is. A
    // shallower line ends further out, 6px per level (Notion's nested block box).
    const lines = Array.from({ length: Math.max(0, depth - minDepth) }, (_, i) => ({
      start: start - (depth - minDepth - i) * step,
      up: depth - minDepth - i,
    }));
    const containers = edge === 'bottom' ? this.closedToggleLines(block, holderRect, isRtl) : [];

    containers.forEach((container) => {
      lines.unshift({ start: container.start - overhang, up: Math.max(0, level - this.levelOf(container.block)) });
    });

    if (lines.length === 0) {
      return;
    }

    const reach = Math.max(0, -smallest(lines.map(line => line.start)));
    // A shallower line can end past the holder's inline end (a toggle child's
    // holder stops where the child's box does).
    const endReach = Math.max(0, largest(lines.map(({ up }) => up * NEST_END_STEP - end)));
    const width = holderRect.width + reach;
    // The ::after is `tail` px taller: the nested lines on its top, the root line under them.
    const tail = this.topLevelTail(block, edge, depth);
    const thickness = parseFloat(getComputedStyle(block.holder).getPropertyValue('--blok-dnd-drop-indicator-thickness')) || 0;
    const layers = lines.map(({ start: lineStart, up }) => {
      const from = lineStart + reach;
      const lineEnd = end - up * NEST_END_STEP;
      const span = Math.max(0, width - lineEnd - from);
      const left = isRtl ? lineEnd + endReach : from;
      const top = depth - up === 0 ? tail : 0;

      return `linear-gradient(var(--blok-blue-line-drop) 0 0) ${left}px ${top}px / ${span}px ${thickness}px no-repeat`;
    });

    if (tail > 0) {
      block.holder.style.setProperty('--drop-hint-tail', `${tail}px`);
    }
    block.holder.style.setProperty('--drop-hint-reach', `${reach}px`);
    block.holder.style.setProperty('--drop-hint-end-reach', `${endReach}px`);
    block.holder.style.setProperty('--drop-hint-layers', layers.join(', '));
    block.holder.setAttribute('data-drop-indicator-lead', isRtl ? 'right' : '');
    // Stays on the holder when the lines move to the content (main.css drops the notch).
    block.holder.setAttribute('data-drop-line-stacked', '');
  }

  /**
   * The halo of a row the drop nests under takes the holder's ::after, which
   * also draws the hint lines. Those move to the row's content element, at the
   * same place on the page, so the halo keeps the whole row.
   */
  private moveHintLinesToContent(block: Block, edge: 'top' | 'bottom' | 'left' | 'right'): void {
    const holder = block.holder;
    const content = holder.querySelector(`:scope > [${DATA_ATTR.elementContent}]`);

    if (!holder.hasAttribute('data-drop-indicator-lead') || !(content instanceof HTMLElement)) {
      return;
    }

    const read = (name: string): number => parseFloat(holder.style.getPropertyValue(name)) || 0;
    const isRtl = holder.getAttribute('data-drop-indicator-lead') === 'right';
    const holderRect = holder.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const startReach = read('--drop-hint-reach');
    const endReach = read('--drop-hint-end-reach');
    // The same box the holder's ::after had, in px from the content's edges.
    const left = holderRect.left - (isRtl ? endReach : startReach) - contentRect.left;
    const right = contentRect.right - holderRect.right - (isRtl ? startReach : endReach);
    const lineHeight = parseFloat(getComputedStyle(holder).getPropertyValue('--blok-dnd-drop-indicator-thickness')) || 0;
    const shift = parseFloat(holder.style.getPropertyValue('--drop-line-shift')) || 0;
    const top = (edge === 'top'
      ? holderRect.top - lineHeight - contentRect.top
      : holderRect.bottom - contentRect.top) + shift;

    content.style.setProperty('--drop-hint-layers', holder.style.getPropertyValue('--drop-hint-layers'));
    content.style.setProperty('--drop-hint-tail', holder.style.getPropertyValue('--drop-hint-tail') || '0px');
    content.style.setProperty('--drop-hint-left', `${left}px`);
    content.style.setProperty('--drop-hint-right', `${right}px`);
    content.style.setProperty('--drop-hint-top', `${top}px`);
    content.setAttribute('data-drop-indicator-lead', 'content');
    holder.removeAttribute('data-drop-indicator-lead');
  }

  /**
   * The lines drawn with a drop under the last child of open toggles (Notion
   * r6 items 11, 12): one line after each toggle the slot closes, from the
   * innermost out, but never after the outermost one. Each starts at its
   * toggle's box, in px from the block holder's inline start.
   */
  private closedToggleLines(block: Block, holderRect: DOMRect, isRtl: boolean): { block: Block; start: number }[] {
    const chain = this.toggleChainOf(block);
    const outermost = chain[chain.length - 1];
    const lastRow = outermost === undefined ? undefined : this.deepestLastRow(outermost);
    // Notion r7: a toggle whose box closes up on its last row (a toggle follows) stacks its own line too.
    const stacked = lastRow !== undefined && outermost !== undefined && closesUpOnLastRow(outermost, lastRow) ? chain : chain.slice(0, -1);

    return stacked.map((toggle) => {
      const content = toggle.holder.querySelector(`[${DATA_ATTR.elementContent}]`);
      const box = (content instanceof HTMLElement ? content : toggle.holder).getBoundingClientRect();

      return { block: toggle, start: isRtl ? holderRect.right - box.right : box.left - holderRect.left };
    });
  }

  /** A toggle's deepest last shown row, through open toggles. */
  private deepestLastRow(block: Block): Block {
    const holders = Array.from(block.holder.querySelectorAll<HTMLElement>(`[${DATA_ATTR.element}]`))
      .filter(holder => holder.getBoundingClientRect().height > 0);
    const last = holders[holders.length - 1];

    return blockAtHolder(this.Blok.BlockManager.blocks, last) ?? block;
  }

  private toggleChainOf(block: Block): Block[] {
    const { BlockManager } = this.Blok;
    const lastShown = (container: Block): Block | undefined => childrenIn(BlockManager.blocks, container.id)
      .filter(candidate => container.holder.contains(candidate.holder) && candidate.holder.getBoundingClientRect().height > 0)
      .pop();

    return toggleChain(block, id => BlockManager.getBlockById(id), lastShown);
  }

  /**
   * How far a line after a toggle inside a toggle moves up to the last row's
   * bottom: Notion's nested toggles end with their last row, and only the
   * outermost one holds the space that closes the levels.
   */
  private closedToggleRise(block: Block, edge: 'top' | 'bottom' | 'left' | 'right'): number {
    if (edge !== 'bottom' || this.toggleChainOf(block).length === 0 || !isOpenToggleBlock(block)) {
      return 0;
    }

    const lastRow = Array.from(block.holder.querySelectorAll<HTMLElement>(`[${DATA_ATTR.element}]`))
      .filter(holder => holder.getBoundingClientRect().height > 0)
      .pop();

    return lastRow === undefined ? 0 : Math.max(0, block.holder.getBoundingClientRect().bottom - lastRow.getBoundingClientRect().bottom);
  }

  /**
   * For a left/right (column) drop whose target sits inside a column_list,
   * stretch the vertical indicator bar to the full height of the column row by
   * setting `--drop-indicator-side-top/bottom` to the row container's top/bottom
   * offset relative to the block holder. No-op for top/bottom edges or targets
   * outside a column.
   *
   * @param block - The drop target block
   * @param edge - The resolved drop edge
   */
  private applySideIndicatorHeight(block: Block, edge: 'top' | 'bottom' | 'left' | 'right'): void {
    if (edge !== 'left' && edge !== 'right') {
      return;
    }

    const columns = block.holder.closest('[data-blok-columns]');

    if (!(columns instanceof HTMLElement)) {
      // Notion's bar beside a block with flat children spans its whole subtree.
      const subtree = this.flatSubtree(block);

      if (subtree !== null) {
        block.holder.style.setProperty('--drop-indicator-side-bottom', `${-subtree.extent}px`);
      }

      return;
    }

    const holderRect = block.holder.getBoundingClientRect();
    const columnsRect = columns.getBoundingClientRect();

    block.holder.style.setProperty('--drop-indicator-side-top', `${columnsRect.top - holderRect.top}px`);
    block.holder.style.setProperty('--drop-indicator-side-bottom', `${holderRect.bottom - columnsRect.bottom}px`);
  }

  /**
   * Removes the side-drop offset custom properties set by
   * {@link applyContentIndicatorOffsets}.
   *
   * @param block - The block to clear
   */
  /**
   * Takes the drop paint off `block` and returns a frozen copy of it, measured
   * where it is now (drag/utils/frozenPaint.ts), or null when it shows none.
   */
  private freezeLine(block: Block): HTMLElement | null {
    const holder = block.holder;

    if (!holder.hasAttribute('data-drop-indicator')) {
      return null;
    }

    const content = holder.querySelector(`:scope > [${DATA_ATTR.elementContent}]`);
    const parts: Array<[HTMLElement, '::before' | '::after']> = [[holder, '::before']];

    if (holder.hasAttribute('data-drop-indicator-lead')) {
      parts.push([holder, '::after']);
    }
    if (content instanceof HTMLElement && content.hasAttribute('data-drop-indicator-lead')) {
      parts.push([content, '::after']);
    }

    const frozen = freezePaint(parts);

    this.shownDrop = null;
    this.clearLine(block);

    return frozen;
  }

  /** The drag ended with no move: the paint fades where it is. */
  private fadeOutLine(block: Block): void {
    const frozen = this.freezeLine(block);

    if (frozen !== null) {
      fadeFrozen(overlayMountFor(block.holder), frozen);
    }
  }

  /**
   * Notion draws a line on its block's edge. Blok's line sits on the holder's,
   * so it moves to the block box: list rows overlap their holders by the plate
   * pulls (main.css "Block selection"). A childless quote's own slot is under
   * its text, inside the padding.
   */
  private applyLineShift(block: Block, edge: 'top' | 'bottom' | 'left' | 'right', intoSelf: boolean, depth: number): void {
    if (edge !== 'top' && edge !== 'bottom') {
      return;
    }
    const style = getComputedStyle(block.holder);
    const pull = (name: string): number => parseFloat(style.getPropertyValue(name)) || 0;
    const content = block.holder.querySelector(`:scope > [${DATA_ATTR.elementContent}]`);
    const underText = edge === 'bottom' && intoSelf && block.name === 'quote' && content instanceof HTMLElement;
    const grid = edge === 'bottom' && block.name === 'table' ? tableGridRect(block.holder) : null;

    if (grid !== null) {
      block.holder.style.setProperty('--drop-line-shift', `${grid.bottom + TABLE_LINE_GAP - block.holder.getBoundingClientRect().bottom}px`);

      return;
    }
    // Notion has a line above a block only for a container's first item. Any
    // other top slot is the line under the block above: on the seam, not over it.
    const underSeam = edge === 'top' && followsSibling(this.Blok.BlockManager.blocks, block) ? pull('--blok-dnd-drop-indicator-thickness') : 0;
    const boxShift = edge === 'bottom' ? -pull('--_blok-plate-pull-bottom') : pull('--_blok-plate-pull-top') + underSeam;
    const shift = underText
      ? content.getBoundingClientRect().bottom - block.holder.getBoundingClientRect().bottom
      : boxShift - this.childSlotRise(block, edge, depth) - this.topLevelTail(block, edge, depth) - this.closedToggleRise(block, edge);

    if (shift === 0) {
      block.holder.style.removeProperty('--drop-line-shift');

      return;
    }
    block.holder.style.setProperty('--drop-line-shift', `${shift}px`);
  }

  /** How far a list row's child slot line sits above its root line (raisedChildSlot.ts). */
  private childSlotRise(block: Block, edge: 'top' | 'bottom' | 'left' | 'right', depth: number): number {
    if (edge !== 'bottom' || block.name !== 'list' || depth <= (getListItemDepth(block) ?? 0)) {
      return 0;
    }

    return raisesChildSlot(block.holder) ? DRAG_CONFIG.childSlotRise : 0;
  }

  /**
   * How far a nested line sits over the root line (DRAG_CONFIG.topLevelTail): at
   * the end of a top-level block's flat subtree, for a drop deeper than the top
   * level. That is the bottom of the subtree's last row, or the top of the next
   * top-level row, whose line is the one under the row above. A raised child
   * slot is already apart from the root line.
   */
  private topLevelTail(block: Block, edge: 'top' | 'bottom' | 'left' | 'right', depth: number): number {
    if (depth <= 0 || !this.inTopLevelFlow(block)) {
      return 0;
    }
    const depthOf = (holder: Element | null): number | null => holder instanceof HTMLElement && holder.hasAttribute(DATA_ATTR.element)
      ? Number(holder.getAttribute('data-blok-depth') ?? 0)
      : null;
    // A container's children live in its own holder; its lines are not stacked with the root line.
    const flatRow = (holder: Element | null): boolean => holder instanceof HTMLElement && depthOf(holder) !== null
      && findOwn(holder, `[${DATA_ATTR.nestedBlocks}]`) === null;

    if (edge === 'bottom') {
      return flatRow(block.holder) && this.childSlotRise(block, edge, depth) === 0 && (depthOf(block.holder.nextElementSibling) ?? 0) === 0
        ? DRAG_CONFIG.topLevelTail
        : 0;
    }

    return edge === 'top' && depthOf(block.holder) === 0 && flatRow(block.holder.previousElementSibling)
      ? DRAG_CONFIG.topLevelTail
      : 0;
  }

  /** Whether a block and all its parents sit flat on the page, not inside a container's DOM. */
  private inTopLevelFlow(block: Block): boolean {
    const flow = block.holder.parentElement;

    if (flow !== this.Blok.UI.nodes.redactor) {
      return false;
    }

    const flat = (current: Block): boolean => {
      const parent = current.parentId === null ? undefined : this.Blok.BlockManager.getBlockById(current.parentId);

      return parent === undefined || (parent.holder.parentElement === flow && flat(parent));
    };

    return flat(block);
  }

  private clearContentIndicatorOffsets(block: Block): void {
    block.holder.style.removeProperty('--drop-line-shift');
    block.holder.style.removeProperty('--drop-indicator-side-left');
    block.holder.style.removeProperty('--drop-indicator-side-right');
    block.holder.style.removeProperty('--drop-indicator-side-top');
    block.holder.style.removeProperty('--drop-indicator-side-bottom');
    block.holder.style.removeProperty('--drop-hint-layers');
    block.holder.style.removeProperty('--drop-hint-reach');
    block.holder.style.removeProperty('--drop-hint-end-reach');
    block.holder.style.removeProperty('--drop-hint-tail');
    block.holder.style.removeProperty('--drop-indicator-step');
    block.holder.removeAttribute('data-drop-indicator-lead');
    block.holder.removeAttribute('data-drop-line-stacked');

    const content = block.holder.querySelector(`:scope > [${DATA_ATTR.elementContent}]`);

    if (content instanceof HTMLElement && content.hasAttribute('data-drop-indicator-lead')) {
      content.removeAttribute('data-drop-indicator-lead');
      ['--drop-hint-layers', '--drop-hint-left', '--drop-hint-right', '--drop-hint-top', '--drop-hint-tail'].forEach(name => content.style.removeProperty(name));
    }
  }

  private onMouseUp(e: MouseEvent): void {
    this.dropPoint = { x: e.clientX, y: e.clientY };
    const state = this.stateMachine.getState();
    const sourceBlock = this.stateMachine.getSourceBlock();
    const sourceBlocks = this.stateMachine.getSourceBlocks();

    if (!sourceBlock || !sourceBlocks || !isActuallyDragging(state)) {
      this.cleanup();
      return;
    }

    this.swallowNextClick();

    // Read-only turned on mid-drag: the drop moves nothing.
    if (this.Blok.ReadOnly.isEnabled) {
      this.cleanup();

      return;
    }

    const { targetBlock, targetEdge, targetParentId } = state as {
      targetBlock: Block | null;
      targetEdge: 'top' | 'bottom' | 'left' | 'right' | null;
      targetParentId: string | null;
    };

    if (!targetBlock || !targetEdge) {
      this.cleanup();
      // A drop that moves nothing still leaves the dragged blocks selected, as in Notion,
      // a parent with the children its plate covers (USER). A single drag cleared the
      // selection at its start; a multi drag kept it.
      sourceBlocks
        .filter(block => !block.selected)
        .forEach(block => this.Blok.BlockSelection.selectBlock(block));
      this.dropCaret();

      return;
    }

    // Read before cleanup clears it; the duplicate path resolves after an await.
    const appendInto = this.dropZone !== null || this.dropsIntoTarget || this.dropOnto;
    const pageDrop = this.dropPage;

    if (pageDrop !== null) {
      this.stateMachine.drop();
      this.settleGutterAfter(this.moveIntoPage(targetBlock, pageDrop.pageId, sourceBlocks));
      this.cleanup();

      return;
    }

    this.stateMachine.drop();
    // Measured before the drop moves anything.
    const mount = overlayMountFor(targetBlock.holder);
    const before = targetBlock.holder.getBoundingClientRect();
    const frozen = this.freezeLine(targetBlock);

    if (!this.operations) {
      this.cleanup();
      return;
    }

    // Horizontal drops route to the column-drop helper (wired by integration),
    // never to moveBlocks — its signature stays 'top' | 'bottom'.
    if (targetEdge === 'left' || targetEdge === 'right') {
      this.handleColumnDrop(sourceBlock, sourceBlocks, targetBlock, targetEdge, targetParentId);
      // The target is wrapped into a new column list: Notion's bar fades where it was.
      if (frozen !== null) {
        fadeFrozen(mount, frozen);
      }
      this.cleanup();
      return;
    }

    if (e.altKey) {
      this.settleGutterAfter(this.handleDuplicate(sourceBlocks, targetBlock, targetEdge, appendInto));
    } else {
      this.handleDrop(sourceBlock, sourceBlocks, targetBlock, targetEdge, e.clientX, appendInto);
    }

    // Notion's line lives in its target's box: a target the move shifted carries it along.
    if (frozen !== null) {
      const after = targetBlock.holder.isConnected ? targetBlock.holder.getBoundingClientRect() : before;

      fadeFrozen(mount, frozen, { x: after.left - before.left, y: after.top - before.top });
    }
    this.cleanup(false, e.altKey);
  }

  /**
   * After a real drag the browser may still fire a click (dropping back on a
   * page title would open the page). Swallow that one click, and only it.
   */
  private swallowNextClick(): void {
    const swallow = (event: Event): void => {
      event.preventDefault();
      event.stopPropagation();
    };

    document.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 0);
  }

  /**
   * Handles a horizontal (side) drop near a block's left/right edge.
   *
   * @param sourceBlock - The primary block being dragged
   * @param sourceBlocks - All blocks being dragged
   * @param targetBlock - The block whose side was targeted
   * @param edge - Which side of the target the drop occurred on
   * @param targetParentId - The enclosing column id, or null if the target is at root
   */
  private handleColumnDrop(
    sourceBlock: Block,
    sourceBlocks: Block[],
    targetBlock: Block,
    edge: 'left' | 'right',
    targetParentId: string | null
  ): void {
    const api = this.Blok.API.methods;

    // Sources are the dragged blocks in document order; never the target.
    const dragged = (sourceBlocks.length > 0 ? sourceBlocks : [sourceBlock])
      .filter(block => block.id !== targetBlock.id);

    // Drop only the TOP-LEVEL dragged blocks into the new/added column. A
    // container's descendants are included in sourceBlocks (e.g. a callout
    // carries its child paragraph), but they must ride along with their parent —
    // reparenting them directly into the column would steal them out of their
    // container, stranding the grandchild under the column instead of the
    // callout. Mirrors the previewBlocks filter and handleDropImpl's
    // parentIsBeingMoved skip.
    const sourceIds = dragged
      .filter(block => {
        const hasDraggedLogicalParent = hasLogicalSourceAncestor(
          this.Blok.BlockManager.blocks,
          dragged,
          block
        );
        const hasDraggedPhysicalParent = dragged.some(
          candidate =>
            candidate !== block && candidate.holder.contains(block.holder)
        );

        return !hasDraggedLogicalParent && !hasDraggedPhysicalParent;
      })
      .map(block => block.id);

    if (sourceIds.length === 0) {
      return;
    }

    // Snapshot the sources' current parent columns before the move. When a source
    // is the LAST block of its column, moving it into the new column empties that
    // source column — and unlike the vertical-drop path (handleDropImpl re-renders
    // affected parents), this side-drop reparents via raw setBlockParent and never
    // touches the emptied source. Re-seed those columns afterwards so they never
    // become dead, uninteractable empty boxes.
    const sourceParentIds = new Set(
      sourceIds
        .map(id => this.Blok.BlockManager.getBlockById(id)?.parentId)
        .filter((parentId): parentId is string => parentId !== null && parentId !== undefined)
    );

    // targetParentId is the enclosing column when the target already lives in a
    // column_list (→ add a sibling column), or null for a top-level target
    // (→ wrap target + sources into a brand new column_list).
    // Undo gives the dragged blocks back selected (Notion U117), as the vertical drop does.
    this.Blok.YjsManager?.markBlocksBefore?.(sourceIds, this.shownAtPickup);

    const createdId = targetParentId !== null
      ? addColumnToList(api, targetParentId, sourceIds, edge)
      : wrapInNewColumnList(api, targetBlock.id, sourceIds, edge);

    this.reseedEmptiedColumns(sourceParentIds);

    if (createdId !== null) {
      this.selectDropped(sourceIds);
    }
  }

  /**
   * A block dropped onto a closed toggle is out of sight, so it is not left
   * selected: Delete would remove what nobody sees, and undo/redo would open
   * the toggle to show the selection. Runs inside the move group, before its
   * caret snapshot is taken.
   * @param blocks - the dropped blocks
   */
  private unselectHidden(blocks: Block[]): void {
    const { BlockManager, BlockSelection } = this.Blok;

    const isHidden = hiddenBlockCheck(id => BlockManager.getBlockById(id));

    BlockSelection.unselectBlocks(blocks.filter(block => block.selected && isHidden(block)));
  }

  /**
   * Leave the dropped blocks block-selected with no caret, as Notion does
   * after a column drop (U117).
   * @param ids - the top-level dropped blocks
   */
  private selectDropped(ids: string[]): void {
    const { BlockManager, BlockSelection } = this.Blok;

    BlockSelection.clearSelection();
    ids.forEach((id) => {
      const block = BlockManager.getBlockById(id);

      if (block !== undefined) {
        BlockSelection.selectBlock(block);
      }
    });

    const active = document.activeElement;

    if (active instanceof HTMLElement && this.Blok.UI.nodes.wrapper.contains(active)) {
      active.blur();
    }

    // Focus landing anywhere means the user moved on. clearSelection, not
    // unselectBlock: selectBlock primed Cmd+A to select every block.
    this.stopDropFocusWatch();
    const letGo = (): void => {
      this.stopDropFocusWatch();
      if (ids.some((id) => BlockManager.getBlockById(id)?.selected === true)) {
        BlockSelection.clearSelection();
      }
    };

    document.addEventListener('focusin', letGo, true);
    this.stopDropFocusWatch = (): void => {
      document.removeEventListener('focusin', letGo, true);
      this.stopDropFocusWatch = (): void => undefined;
    };
  }

  /** Where the pointer was let go, for the toolbar after the drop. */
  private dropPoint: { x: number; y: number } | null = null;

  /** The page root's inline cursor before a drag set `grabbing`, or null when no drag set it. */
  private pageCursorBefore: string | null = null;

  /** Disarms the focus watch a column drop left; a new drag or destroy() ends it. */
  private stopDropFocusWatch: () => void = () => undefined;

  /**
   * Re-seed any column among `columnIds` that a move left childless. A column is
   * pure layout that always hosts at least one block; an empty one is a dead box
   * the user can't click into. Firing the column's rendered() hook re-runs its
   * empty-column seed, inserting a fresh empty paragraph — the same recovery the
   * vertical-drop path gets for free when it re-renders affected parents.
   */
  private reseedEmptiedColumns(columnIds: Set<string>): void {
    for (const columnId of columnIds) {
      const column = this.Blok.BlockManager.getBlockById(columnId);

      if (column !== undefined && column.name === 'column' && column.contentIds.length === 0) {
        column.call('rendered');
      }
    }
  }

  private handleDrop(
    sourceBlock: Block,
    sourceBlocks: Block[],
    targetBlock: Block,
    edge: 'top' | 'bottom',
    clientX?: number,
    appendInto = false
  ): void {
    // History integration: wrap the entire drop (array move + every
    // subsequent `setBlockParent`) in a single `YjsManager.transactMoves`
    // group so the user's drag lands as ONE atomic undo entry.
    //
    // Without this wrapper, a drag-reparent emits two independent entries
    // on two separate history stacks — `BlockManager.move` records to the
    // custom `moveUndoStack`, while `BlockManager.setBlockParent` writes
    // `parentId` / `contentIds` through `YjsManager.transact('local')` which
    // lands on the Y.UndoManager stack. `UndoHistory.undo()` pops the
    // custom stack first and returns, so the first Cmd+Z restores the
    // block's flat position but leaves `parentId` pointing at the new
    // parent. A second Cmd+Z is needed to finish reversing the drag.
    //
    // Wrapping in `transactMoves` opens a move group AND sets the
    // `isMoveGroupActive` flag on the YjsManager; `YjsSyncCoordinator`
    // routes setBlockParent's Yjs writes through `transactWithoutCapture`
    // while that flag is true, so the parent change attaches to the move
    // entry instead of landing on Y.UndoManager as a separate stack item.
    const yjsManager = this.Blok.YjsManager;

    // Undo gives the moved blocks back selected (Notion U111), not the caret from before the drag.
    yjsManager?.markBlocksBefore?.(sourceBlocks.map(block => block.id), this.shownAtPickup);

    const touchesCell = inTableCell(targetBlock) || dragRoots(sourceBlocks).some(inTableCell);

    if (this.cleansUpLater(sourceBlocks, touchesCell) && yjsManager !== undefined && typeof yjsManager.transactMoves === 'function') {
      // The table's deferred data write must share the drag's tracked placement step.
      yjsManager.beginApiCall();
      yjsManager.joinMovesToStep(() => this.Blok.BlockManager.transactForTool(() => {
        yjsManager.transactMoves(() => this.handleDropImpl(sourceBlock, sourceBlocks, targetBlock, edge, clientX, touchesCell ? undefined : appendInto), true);
      }));

      return;
    }

    if (yjsManager !== undefined && typeof yjsManager.transactMoves === 'function') {
      yjsManager.transactMoves(() => {
        this.handleDropImpl(sourceBlock, sourceBlocks, targetBlock, edge, clientX, appendInto);
      }, true);

      return;
    }

    this.handleDropImpl(sourceBlock, sourceBlocks, targetBlock, edge, clientX, appendInto);
  }

  private handleDropImpl(
    sourceBlock: Block,
    sourceBlocks: Block[],
    targetBlock: Block,
    edge: 'top' | 'bottom',
    clientX?: number,
    appendInto = false
  ): void {
    const isMultiBlockDrag = sourceBlocks.length > 1;

    // Execute move operation
    if (!this.operations) {
      return;
    }

    // Predict the flat list-nesting depth for the drop slot BEFORE the move (it
    // reads the target's current neighbors). This is the SAME value the drop
    // indicator showed, so the block lands exactly where the preview promised.
    // Applied below to non-list blocks; list items derive their own depth via
    // the list tool's moved() hook.
    // An append into a named zone showed depth 0; the target's flat neighbor
    // is its FIRST child, so measuring it would not match.
    const dropDepth = this.targetDetector && !appendInto
      ? this.targetDetector.calculateTargetDepth(targetBlock, edge, sourceBlock, clientX, this.dropPoint?.y)
      : 0;

    // Resolve the parent BEFORE the move: moveBlocks can mount a source holder
    // inside the target's DOM, and the target's toggle state is read from it.
    const newParentId = this.resolveParentForDrop(targetBlock, edge, appendInto);
    const moveAnchor = this.resolveMoveAnchor(targetBlock, edge, newParentId, sourceBlocks, appendInto);

    const result = this.operations.moveBlocks(sourceBlocks, moveAnchor, edge);

    // Layer 13: stale-drop abort guard.
    //
    // When moveBlocks aborts because the target or a source went stale mid-drag
    // (Layer 9), it returns `{ movedBlocks: [], targetIndex: -1 }`. Everything
    // downstream in handleDrop assumes the move succeeded:
    //   - resolveParentForDrop reads `targetBlock.parentId` (may be stale)
    //   - getBlockByIndex(-1) returns undefined → a11y guard catches it
    //   - Toolbar.moveAndOpen fires on a possibly-dead source holder
    //
    // None of those cause wrong-block-dropped, but they leak stale state into
    // the toolbar and a11y layers. Abort cleanly so "moveBlocks aborted" has a
    // single, observable contract: nothing happens downstream.
    if (result.movedBlocks.length === 0) {
      return;
    }

    const movedBlockIds = new Set(result.movedBlocks.map(b => b.id));
    // A table or database orders its children by its own model, not the flat
    // array, so re-placing a holder that rode along in its grid would reorder it.
    const movedSelfPlacing = result.movedBlocks.filter(b => SELF_PLACING_PARENTS.has(b.name));
    const reparentedBlocks: Block[] = [];
    const affectedParentIds = new Set<string>();
    // List blocks whose structural parent this drop actually CHANGED. Only these
    // need their moved() hook re-fired below — a flat-depth list dragged without a
    // structural reparent must keep the depth its in-move moved() already computed
    // (re-firing would re-run the flat maxAllowedDepth cap and collapse a subtree).
    const reparentedListIds = new Set<string>();

    for (const movedBlock of result.movedBlocks) {
      // Skip blocks whose parent is also being moved — their internal hierarchy is preserved
      const parentIsBeingMoved = movedBlock.parentId !== null && movedBlockIds.has(movedBlock.parentId);

      if (parentIsBeingMoved && movedSelfPlacing.some(owner => owner.holder.contains(movedBlock.holder))) {
        continue;
      }
      if (parentIsBeingMoved) {
        // The physical move() displaced this block's DOM holder from its parent's
        // [data-blok-toggle-children] container. Re-establish DOM placement without
        // changing the logical parent relationship.
        this.Blok.BlockManager.setBlockParent(movedBlock, movedBlock.parentId);
        continue;
      }
      if (movedBlock.parentId === newParentId && newParentId !== null) {
        // The block is being reordered within its current toggle parent.
        // moveBlocks() updated the flat array but not the DOM order inside
        // [data-blok-toggle-children]. Call setBlockParent to sync the DOM.
        this.Blok.BlockManager.setBlockParent(movedBlock, newParentId);
        continue;
      }
      const oldParentId = movedBlock.parentId;

      if (oldParentId !== null) {
        affectedParentIds.add(oldParentId);
      }
      if (newParentId !== null) {
        affectedParentIds.add(newParentId);
      }
      this.Blok.BlockManager.setBlockParent(movedBlock, newParentId);
      reparentedBlocks.push(movedBlock);
      if (newParentId !== null && movedBlock.name === 'list') {
        reparentedListIds.add(movedBlock.id);
      }
    }

    // Apply STRUCTURAL nesting so a block dropped at a visual depth becomes a
    // real child in the block tree. List items derive their depth from their own
    // moved() hook (skip them). Blocks dropped INTO an explicit container
    // (toggle/column) already got their parent above. Blocks dropped at "root"
    // with dropDepth > 0 are re-homed under the preceding block at dropDepth-1.
    if (newParentId === null) {
      this.applyStructuralDropDepth(reparentedBlocks, dropDepth, movedBlockIds, affectedParentIds, reparentedListIds);
    } else if (!isMultiBlockDrag) {
      this.nestDeeperInListParent(sourceBlock, newParentId, dropDepth, movedBlockIds, affectedParentIds, reparentedListIds);
    }

    // A list item derives its nesting depth from its position in the block tree.
    // The moved() hook fired during the flat-array move ran BEFORE the reparenting
    // above set each item's FINAL structural parent, so it read a stale parent.
    // Re-fire moved() now that parentId is final, so the list tool recomputes its
    // depth/indent/marker/numbering from the actual tree — keeping data.depth
    // consistent with the structural parent (no stale flat depth leaking into save()).
    //
    // For a SINGLE-block list drag (no descendants), the primary item also honors
    // the pointer-resolved dropDepth: the flat-array move auto-resolved its depth
    // from neighbors (ignoring the cursor), so it could land deeper than the
    // indicator previewed (e.g. auto "nests from the bottom" while the cursor
    // pointed at root). Passing targetDepth makes the applied depth equal the
    // indicator's — the "indicator == drop" invariant. Subtree/group drags keep
    // their preserved relative structure (no targetDepth), so descendants are not
    // pulled off their base depth. The override only fires when the auto-resolved
    // flat depth actually DIVERGED from the pointer, so a plain reorder that lands
    // at the same depth stays a silent no-op (no spurious moved() re-fire).
    const applyPointerDepth = !isMultiBlockDrag;

    for (const movedBlock of result.movedBlocks) {
      if (movedBlock.name !== 'list') {
        continue;
      }

      const isPrimary = movedBlock.id === sourceBlock.id;
      const flatDepth = getListItemDepth(movedBlock) ?? 0;
      const honorsPointer = applyPointerDepth && isPrimary && flatDepth !== dropDepth;

      if (!reparentedListIds.has(movedBlock.id) && !honorsPointer) {
        continue;
      }

      const listIndex = this.Blok.BlockManager.getBlockIndex(movedBlock);

      movedBlock.call(BlockToolAPI.MOVED, {
        fromIndex: listIndex,
        toIndex: listIndex,
        targetDepth: honorsPointer ? dropDepth : undefined,
      });
    }

    // Notify affected parent blocks so toggle tools update their visual state
    // (e.g. hide/show body placeholder when children are added/removed)
    for (const parentId of affectedParentIds) {
      const parentBlock = this.Blok.BlockManager.getBlockById(parentId);

      if (parentBlock !== undefined) {
        parentBlock.call('rendered');
      }
    }

    // If dropped into a collapsed toggle, hide newly reparented blocks
    if (newParentId !== null && reparentedBlocks.length > 0) {
      this.hideBlocksIfParentCollapsed(newParentId, reparentedBlocks);
    }
    this.unselectHidden(result.movedBlocks);

    // Announce successful drop to screen readers
    const movedBlock = result.movedBlocks[0];
    if (this.a11y && movedBlock) {
      this.a11y.announceDropComplete(movedBlock, sourceBlocks, isMultiBlockDrag);
    }

    this.dropCaret();
  }

  /**
   * A drop whose blocks land or leave later: the + and ⋮⋮ are placed again once they did.
   * @param landing - settles when the page has changed
   */
  private settleGutterAfter(landing: Promise<void>): void {
    const released = this.dropPoint;
    const byTouch = this.touchDrag;

    void landing.then(() => {
      // The pointer may have moved on since; a finger leaves no pointer behind.
      const point = byTouch ? released : this.Blok.UI.lastPointer ?? released;

      if (point !== null) {
        this.Blok.Toolbar.settleAt(point);
      }
    });
  }

  /** The block under the pointer where the press ended. */
  private blockUnderDropPoint(): Block | undefined {
    const point = this.dropPoint;

    if (point === null) {
      return undefined;
    }

    const holder = document.elementFromPoint(point.x, point.y)?.closest(`[${DATA_ATTR.element}]`);

    return blockAtHolder(this.Blok.BlockManager.blocks, holder);
  }

  /**
   * A drop leaves the moved blocks selected with no caret and focus out of the editor, as in Notion (U112).
   */
  private dropCaret(): void {
    const active = document.activeElement;

    window.getSelection()?.removeAllRanges();

    if (active instanceof HTMLElement && this.Blok.UI.nodes.wrapper.contains(active)) {
      active.blur();
    }
  }

  /**
   * Maps a drop-slot depth (what the indicator showed) to a STRUCTURAL parent:
   * the nearest preceding block (not part of the moving group) that is a LEGAL
   * nesting parent for the moved block. Returns null for a root-level drop
   * (depth 0) or when there is no suitable ancestor at this position.
   *
   * The rule itself lives in {@link resolveStructuralParent} so the drop
   * indicator clamps to the SAME rule and can never preview an indent this
   * refuses (see DropTargetDetector.calculateTargetDepth). Open containers are
   * re-homed earlier by resolveParentForDrop, so they never reach here.
   * @param movedBlock - the block that was dropped
   * @param dropDepth - the visual depth the drop indicator showed
   * @param movingIds - ids of every block in the moving group (skipped as anchors)
   */
  private resolveStructuralParentForDepth(
    movedBlock: Block,
    dropDepth: number,
    movingIds: Set<string>
  ): string | null {
    return this.structuralParentAt(this.Blok.BlockManager.getBlockIndex(movedBlock), movedBlock.name, dropDepth, movingIds);
  }

  /** {@link resolveStructuralParentForDepth} for a `toolName` block at a flat index, in the tree or not yet. */
  private structuralParentAt(index: number, toolName: string, dropDepth: number, movingIds: Set<string> = new Set()): string | null {
    // A root drop needs no anchor — skip walking (and measuring) every predecessor.
    if (dropDepth <= 0) {
      return null;
    }

    const { blocks } = this.Blok.BlockManager;
    const depthOf = (candidate: Block): number => this.Blok.BlockManager.getBlockDepth(candidate);
    const cursor = { index: index - 1 };

    // The nesting rule never looks past the first block above the wanted depth.
    while (cursor.index >= 0 && (movingIds.has(blocks[cursor.index].id) || depthOf(blocks[cursor.index]) >= dropDepth)) {
      cursor.index--;
    }

    if (cursor.index < 0) {
      return null;
    }

    const candidate = blocks[cursor.index];

    return resolveStructuralParent(toolName === 'list', dropDepth, [{
      id: candidate.id,
      isList: candidate.name === 'list',
      acceptsChildren: isChildToolAllowed(candidate, toolName) && !isBlockReadOnly(candidate, (id) => this.Blok.BlockManager.getBlockById(id)),
      depth: depthOf(candidate),
    }]);
  }

  /**
   * The list item above that a drop inside `parentId` nests under, or null when
   * it stays in `parentId`: the drop is no deeper than its list levels there.
   */
  private deeperListParentAt(index: number, toolName: string, parentId: string, dropDepth: number, movingIds: Set<string> = new Set()): string | null {
    const { BlockManager } = this.Blok;
    const parent = BlockManager.getBlockById(parentId);
    // dropDepth counts list levels only. The block tree also counts the
    // containers above the list (a toggle), so add those back.
    const listDepth = this.listLevelsFrom(parentId);

    if (parent === undefined || dropDepth <= listDepth) {
      return null;
    }

    const containerDepth = BlockManager.getBlockDepth(parent) + 1 - listDepth;

    return this.structuralParentAt(index, toolName, dropDepth + containerDepth, movingIds);
  }

  /**
   * A list item dropped inside its parent (a list, or a container such as a
   * toggle), or any block dropped inside a list item, deeper than its own list
   * depth, nests under the item above, as the same drop at the root does.
   * Without this only the item's indent moves: the tree, and so the saved depth
   * and undo, never see the change.
   * @param block - the dragged block
   * @param parentId - the parent the drop resolved to
   * @param dropDepth - the visual depth the drop indicator showed
   * @param movingIds - ids of the moving group (skipped as anchors)
   * @param affectedParentIds - accumulator of parents to notify afterwards
   * @param reparentedListIds - accumulator of list items whose parent changed
   */
  private nestDeeperInListParent(
    block: Block,
    parentId: string,
    dropDepth: number,
    movingIds: Set<string>,
    affectedParentIds: Set<string>,
    reparentedListIds: Set<string>
  ): void {
    const { BlockManager } = this.Blok;

    // Any block nests under a list item: a paragraph beside a nested item, or
    // one dropped under a list item in a toggle or callout.
    if (block.parentId !== parentId) {
      return;
    }

    const nestedParentId = this.deeperListParentAt(BlockManager.getBlockIndex(block), block.name, parentId, dropDepth, movingIds);

    if (nestedParentId === null || nestedParentId === parentId) {
      return;
    }

    BlockManager.setBlockParent(block, nestedParentId);
    affectedParentIds.add(parentId);
    affectedParentIds.add(nestedParentId);
    if (block.name === 'list') {
      reparentedListIds.add(block.id);
    }
  }

  /** How many list items sit in a row from `parentId` up, to the first ancestor that is not a list. */
  private listLevelsFrom(parentId: string | null, seen: Set<string> = new Set()): number {
    const parent = parentId === null ? undefined : this.Blok.BlockManager.getBlockById(parentId);

    if (parent?.name !== 'list' || seen.has(parent.id)) {
      return 0;
    }

    return 1 + this.listLevelsFrom(parent.parentId, seen.add(parent.id));
  }

  /**
   * Re-homes dropped root blocks so a block dropped at a visual depth becomes a
   * real structural child. A single block (or a group's SHALLOWEST member — the
   * dragged primary) nests under the external anchor at dropDepth-1 via
   * {@link resolveStructuralParentForDepth}. Deeper members of a moved subtree nest
   * under their WITHIN-GROUP parent instead, so the subtree keeps its relative
   * structure and shifts by the same depth delta as its root — rather than every
   * member flattening onto the anchor at the same depth. No-ops when the parent is
   * already correct.
   * @param reparentedBlocks - the dropped blocks that landed at root level
   * @param dropDepth - the visual depth the drop indicator showed
   * @param movingIds - ids of the moving group (skipped as anchors)
   * @param affectedParentIds - accumulator of parents to notify afterwards
   */
  private applyStructuralDropDepth(
    reparentedBlocks: Block[],
    dropDepth: number,
    movingIds: Set<string>,
    affectedParentIds: Set<string>,
    reparentedListIds: Set<string>
  ): void {
    // Process in document order so a subtree's shallower members are seen before
    // their descendants (needed to link each descendant to its within-group parent).
    const ordered = [...reparentedBlocks].sort(
      (a, b) => this.Blok.BlockManager.getBlockIndex(a) - this.Blok.BlockManager.getBlockIndex(b)
    );

    // Snapshot each block's flat (pre-reparent) list depth up front, before any
    // setBlockParent mutates the tree, so the relative structure can be preserved.
    const flatDepthOf = new Map<string, number>();

    for (const block of ordered) {
      flatDepthOf.set(block.id, getListItemDepth(block) ?? 0);
    }

    // parentByFlatDepth[d] = id of the most recent processed group member at flat
    // depth d — the structural parent for the next member at flat depth d + 1.
    const parentByFlatDepth = new Map<number, string>();

    for (const movedBlock of ordered) {
      const flatDepth = flatDepthOf.get(movedBlock.id) ?? 0;
      const inGroupParentId = flatDepth > 0 ? parentByFlatDepth.get(flatDepth - 1) : undefined;

      // A within-group ancestor exists → this is a deeper member of the moved
      // subtree; nest under it to preserve relative depth. Otherwise this is the
      // group's root (or a single block) → re-home under the external anchor at
      // the pointer-resolved drop depth.
      const structuralParentId = inGroupParentId !== undefined
        ? inGroupParentId
        : this.resolveStructuralParentForDepth(movedBlock, dropDepth, movingIds);

      // Record this member as a candidate parent for deeper members, and drop any
      // stale deeper entries (a shallower member closes deeper sub-lists).
      parentByFlatDepth.set(flatDepth, movedBlock.id);

      [...parentByFlatDepth.keys()]
        .filter(depth => depth > flatDepth)
        .forEach(depth => parentByFlatDepth.delete(depth));

      if (structuralParentId === movedBlock.parentId) {
        continue;
      }

      this.Blok.BlockManager.setBlockParent(movedBlock, structuralParentId);

      // This list item's structural parent genuinely changed — its moved() hook
      // must re-derive depth from the final tree (see the re-fire loop in onDrop).
      if (movedBlock.name === 'list') {
        reparentedListIds.add(movedBlock.id);
      }

      if (structuralParentId !== null) {
        affectedParentIds.add(structuralParentId);
      }
    }
  }

  /**
   * Determines the correct parentId for blocks dropped at a given target position.
   *
   * @param targetBlock - The block that was the drop target
   * @param edge - Which edge of the target the drop occurred on
   * @param appendInto - The drop goes to the end of the target's children
   * @returns The parentId for the dropped blocks, or null for root level
   */
  private resolveParentForDrop(
    targetBlock: Block,
    edge: 'top' | 'bottom',
    appendInto = false
  ): string | null {
    if (appendInto) {
      return targetBlock.id;
    }

    if (this.dropAfter && edge === 'bottom') {
      return targetBlock.parentId;
    }

    // A bottom-edge drop on an open container (toggle, callout, quote, read
    // from the DOM) or an empty container's drop-into zone makes the block its
    // first child. Notion keeps even the container's own child inside.
    if (edge === 'bottom' && takesDropAsFirstChild(targetBlock)) {
      return targetBlock.id;
    }

    // If the target block is itself a child, the dropped block becomes a sibling
    // (child of the same parent)
    if (targetBlock.parentId !== null) {
      return targetBlock.parentId;
    }

    // Otherwise, the block goes to root level
    return null;
  }

  /**
   * The block a vertical drop is inserted next to. A bottom-edge drop that does
   * not enter the target goes after the last descendant of the target's ancestor
   * it becomes a sibling of: the slot right after a block with children is its
   * first-child slot, so a block placed there would split that subtree in the
   * flat order (toggles, callouts, column layouts, nested lines alike).
   *
   * @param targetBlock - the block the indicator was shown on
   * @param edge - the drop edge
   * @param newParentId - the parent the dropped blocks will get
   * @param sourceBlocks - every dragged block
   */
  private resolveMoveAnchor(
    targetBlock: Block,
    edge: 'top' | 'bottom',
    newParentId: string | null,
    sourceBlocks: Block[],
    appendInto = false
  ): Block {
    if (appendInto) {
      return this.lastStayingDescendant(targetBlock, sourceBlocks);
    }

    if (edge !== 'bottom' || newParentId === targetBlock.id) {
      return targetBlock;
    }

    const blockManager = this.Blok.BlockManager;
    // The dropped block becomes a sibling of the target's ancestor that shares
    // its new parent, so it must follow that ancestor's whole subtree.
    const climb = (block: Block, visited: Set<string>): Block | undefined => {
      if (block.parentId === newParentId) {
        return block;
      }
      if (block.parentId === null || visited.has(block.id)) {
        return undefined;
      }
      visited.add(block.id);

      const parent = blockManager.getBlockById(block.parentId);

      return parent === undefined ? undefined : climb(parent, visited);
    };
    const sibling = climb(targetBlock, new Set<string>());

    if (sibling === undefined || !(sibling.contentIds?.length > 0)) {
      return targetBlock;
    }

    return this.lastStayingDescendant(sibling, sourceBlocks, targetBlock);
  }

  /**
   * The last block in flat order among `container`'s descendants that are not
   * being dragged, or `fallback` when none comes after it.
   *
   * @param container - the block whose subtree is searched
   * @param sourceBlocks - every dragged block
   * @param fallback - returned when no staying descendant follows it
   */
  private lastStayingDescendant(container: Block, sourceBlocks: Block[], fallback: Block = container): Block {
    const blockManager = this.Blok.BlockManager;
    const sourceIds = new Set(sourceBlocks.map(block => block.id));
    const staying = this.getHierarchyDescendants(container).filter(
      block => !sourceIds.has(block.id)
        && !hasLogicalSourceAncestor(blockManager.blocks, sourceBlocks, block)
    );

    return staying.reduce(
      (last, block) => blockManager.getBlockIndex(block) > blockManager.getBlockIndex(last) ? block : last,
      fallback
    );
  }

  /**
   * Hides blocks if their parent toggle is currently collapsed.
   * This prevents newly reparented or duplicated blocks from appearing
   * visually when their parent is in a collapsed state.
   */
  private hideBlocksIfParentCollapsed(parentId: string, blocks: Block[]): void {
    if (blocks.length === 0) {
      return;
    }
    const parentBlock = this.Blok.BlockManager.getBlockById(parentId);

    if (parentBlock === undefined) {
      return;
    }
    if (isCollapsedToggleBlock(parentBlock)) {
      for (const block of blocks) {
        block.holder.classList.add('hidden');
      }
    }
  }

  private async handleDuplicate(
    sourceBlocks: Block[],
    targetBlock: Block,
    edge: 'top' | 'bottom',
    appendInto = false
  ): Promise<void> {
    if (!this.operations) {
      return;
    }

    // Read now: a new drag can reset them before the await below resolves.
    const shownAtPickup = this.shownAtPickup;

    // Run the async prep (block.save() awaits + stale guards) OUTSIDE the
    // undo group — transactForTool is a synchronous bracket and awaiting
    // inside it would leak writes out of the group. The returned plan holds
    // everything `applyDuplicates` needs to run its inserts + reparents
    // synchronously inside the bracket below.
    const moveAnchor = this.resolveMoveAnchor(
      targetBlock,
      edge,
      this.resolveParentForDrop(targetBlock, edge, appendInto),
      sourceBlocks,
      appendInto
    );
    const prep = await this.operations.prepareDuplicates(sourceBlocks, moveAnchor, edge);

    if (prep.aborted) {
      return;
    }
    // notion-motion.md Round 68 §5: an Alt-drag copy of a database is numbered like a ⌘D copy.
    prep.numberCopies = true;

    // History integration: wrap the sync tail of the alt-drag — every insert
    // from `applyDuplicates` AND the follow-up `setBlockParent` loop that
    // reparents duplicates to the drop target — in a single
    // `BlockManager.transactForTool` group.
    //
    // Without this wrapper, an alt-drag fragments into N+M independent Y.UndoManager
    // entries (one per insert inside `applyDuplicates`, one per setBlockParent in
    // the reparent loop), so undoing the operation requires N+M Cmd+Z presses.
    //
    // `transactForTool` suppresses per-insert `stopCapturing` and brackets the
    // group with `stopCapturing` boundaries before/after — exactly the right
    // primitive for pure-creation bursts like duplicate (whereas `transactMoves`
    // is move-specific and not applicable here).
    const resultRef: { current: { duplicatedBlocks: Block[]; targetIndex: number } } = {
      current: {
        duplicatedBlocks: [],
        targetIndex: prep.baseInsertIndex,
      },
    };

    const applyAndReparent = (): void => {
      if (!this.operations) {
        return;
      }
      const dropParentId = this.resolveParentForDrop(targetBlock, edge, appendInto);

      resultRef.current = this.operations.applyDuplicates(prep, () => dropParentId);

      if (resultRef.current.duplicatedBlocks.length === 0) {
        return;
      }

      // Only the copied ROOTS take the drop parent. applyDuplicates already
      // put each copied descendant under its copied parent.
      const copyIds = new Set(resultRef.current.duplicatedBlocks.map(dupBlock => dupBlock.id));

      for (const dupBlock of resultRef.current.duplicatedBlocks) {
        if (dupBlock.parentId === dropParentId || (dupBlock.parentId !== null && copyIds.has(dupBlock.parentId))) {
          continue;
        }
        this.Blok.BlockManager.setBlockParent(dupBlock, dropParentId);
      }
      this.unselectHidden(resultRef.current.duplicatedBlocks);
    };

    // Undo shows the tab shown at pickup, as a move does.
    this.Blok.YjsManager?.markBlocksBefore?.(sourceBlocks.map(block => block.id), shownAtPickup);

    if (typeof this.Blok.BlockManager.transactForTool === 'function') {
      this.Blok.BlockManager.transactForTool(applyAndReparent);
    } else {
      applyAndReparent();
    }

    const result = resultRef.current;

    if (result.duplicatedBlocks.length === 0) {
      return;
    }

    this.closeCopiesOfClosed(prep.sortedBlocks, result.duplicatedBlocks);

    // Recompute the affected-parent set from the final duplicate state so
    // toggle tools still receive their `rendered` nudge after the group
    // closes. Only parents that actually received a duplicate need notifying.
    const newParentId = this.resolveParentForDrop(targetBlock, edge, appendInto);
    const affectedParentIds = new Set<string>();

    for (const dupBlock of result.duplicatedBlocks) {
      if (dupBlock.parentId === newParentId && newParentId !== null) {
        affectedParentIds.add(newParentId);
      }
    }

    // Notify affected parent blocks so toggle tools update their visual state
    for (const parentId of affectedParentIds) {
      const parentBlock = this.Blok.BlockManager.getBlockById(parentId);

      if (parentBlock !== undefined) {
        parentBlock.call('rendered');
      }
    }

    // If duplicated into a collapsed toggle, hide the new blocks
    if (newParentId !== null) {
      const blocksToHide = result.duplicatedBlocks.filter(b => b.parentId === newParentId);

      this.hideBlocksIfParentCollapsed(newParentId, blocksToHide);
    }

    if (this.a11y) {
      this.a11y.announceDuplicateComplete(result.duplicatedBlocks);
    }
  }

  /**
   * Duplicate a block (or the active block selection) in place — directly below
   * the source group and in the same parent — for the Cmd/Ctrl+D shortcut. A
   * single block is expanded to its full subtree (list/flat-indent followers via
   * depth, toggle/callout children via contentIds) so the copy carries its
   * children, mirroring alt-drag duplication.
   * @param block - the block the shortcut fired on (or a selected block)
   * @returns the duplicated blocks (empty when nothing was duplicated)
   */
  /**
   * Whether a drop would land under a read-only block (BlockTool.isReadOnly).
   * A side drop wraps its target in a column, so the target must not carry one either.
   */
  private dropTouchesReadOnly(
    dropTarget: { block: Block },
    verticalEdge: 'top' | 'bottom' | null,
    sourceBlocks: Block[],
    appendInto: boolean
  ): boolean {
    const getById = (id: string): Block | undefined => this.Blok.BlockManager.getBlockById(id);

    if (verticalEdge === null) {
      return carriesReadOnly(dropTarget.block, getById);
    }

    const parentId = this.resolveParentForDrop(dropTarget.block, verticalEdge, appendInto);

    return parentId !== null && isBlockReadOnly(getById(parentId), getById);
  }

  /** A block that acts read-only (BlockTool.isReadOnly), or holds one, is never dragged or duplicated, like in a read-only editor. */
  private anyReadOnly(blocks: Block[]): boolean {
    return blocks.some((member) => carriesReadOnly(member, (id) => this.Blok.BlockManager.getBlockById(id)));
  }

  /**
   * A copy is a new block, so a toggle opens itself on insert. The copy of a
   * collapsed toggle closes again, like the original (user decision).
   * @param originals - the copied blocks, in the order of `copies`
   * @param copies - their copies
   */
  private closeCopiesOfClosed(originals: Block[], copies: Block[]): void {
    copies.forEach((copy, index) => {
      const original = originals[index];

      if (original === undefined || !isCollapsedToggleBlock(original)) {
        return;
      }

      const viewState = this.Blok.ViewStateAPI.methods;

      if (viewState.get(copy.id, 'open') === true) {
        viewState.set(copy.id, 'open', false);
      }
    });
  }

  public async duplicateBlocksInPlace(block: Block, options: { leaveOut?: readonly string[]; numberCopies?: boolean } = {}): Promise<Block[]> {
    // Drag internals initialize lazily on the first drag; Cmd+D can fire before
    // any drag has happened, so ensure operations/descendant helpers exist.
    this.lazyInit();

    if (!this.operations) {
      return [];
    }

    const isBlockSelected = block.selected;
    const baseBlocks = isBlockSelected
      ? this.Blok.BlockSelection.selectedBlocks
      : [block];

    // Expand EVERY base block to its full subtree (list/flat-indent followers
    // via depth, toggle/callout children via contentIds), de-duplicating across
    // the set. The expansion must run for multi-block selections too: a selected
    // block's nested descendants are usually not themselves selected, yet they
    // must travel with their parent into the copy (Notion's Cmd+D parity).
    const seen = new Set<string>();
    // "Duplicate without content": these blocks and everything under them stay behind.
    const leftOut = new Set((options.leaveOut ?? []).flatMap((id) => {
      const member = this.Blok.BlockManager.getBlockById(id);

      return member === undefined ? [] : [id, ...this.getHierarchyDescendants(member).map((descendant) => descendant.id)];
    }));
    const sourceBlocks = baseBlocks
      .flatMap((baseBlock) => [baseBlock, ...this.collectDuplicateDescendants(baseBlock)])
      .filter((member) => {
        if (seen.has(member.id) || leftOut.has(member.id)) {
          return false;
        }

        seen.add(member.id);

        return true;
      });

    // A locked block (BlockTool.isLocked) is not copied (notion-motion.md Round 68 §1).
    if (sourceBlocks.length === 0 || this.anyReadOnly(sourceBlocks) || baseBlocks.some((member) => member.toolLocked)) {
      return [];
    }

    /**
     * Anchor the copies after the LAST block of the source group (in document
     * order), so the whole group is duplicated below itself in the same parent.
     */
    const anchor = sourceBlocks.reduce((latest, candidate) =>
      this.Blok.BlockManager.getBlockIndex(candidate) > this.Blok.BlockManager.getBlockIndex(latest)
        ? candidate
        : latest
    );

    const prep = await this.operations.prepareDuplicates(sourceBlocks, anchor, 'bottom');

    if (prep.aborted) {
      return [];
    }
    prep.leftOut = leftOut;
    prep.numberCopies = options.numberCopies;

    const resultRef: { current: { duplicatedBlocks: Block[]; targetIndex: number } } = {
      current: { duplicatedBlocks: [], targetIndex: prep.baseInsertIndex },
    };

    const applyAndReparent = (): void => {
      if (!this.operations) {
        return;
      }

      resultRef.current = this.operations.applyDuplicates(prep);

      /**
       * applyDuplicates wires up internal child→parent links among the
       * duplicated set. The remaining job is to keep each ROOT of the set (a
       * block whose original parent is NOT itself being duplicated) in the same
       * parent as its source — insert() only auto-inherits a column parent, so
       * a root copied from inside a toggle/callout would otherwise escape it.
       */
      resultRef.current.duplicatedBlocks.forEach((dup, index) => {
        const original = prep.sortedBlocks[index];

        if (original === undefined) {
          return;
        }

        const originalParentId = original.parentId;
        const isRootOfSet = originalParentId === null || !prep.sourceIds.has(originalParentId);

        if (isRootOfSet && dup.parentId !== originalParentId) {
          this.Blok.BlockManager.setBlockParent(dup, originalParentId);
        }
      });
    };

    if (typeof this.Blok.BlockManager.transactForTool === 'function') {
      this.Blok.BlockManager.transactForTool(applyAndReparent);
    } else {
      applyAndReparent();
    }

    const duplicated = resultRef.current.duplicatedBlocks;

    this.closeCopiesOfClosed(prep.sortedBlocks, duplicated);

    if (duplicated.length > 0) {
      const [firstCopy] = duplicated;

      if (isBlockSelected) {
        /**
         * The source was a BLOCK selection (Cmd/Ctrl+D on selected blocks), so
         * mirror Notion by keeping the NEW copies block-selected — the duplicate
         * move can then be repeated. Clear the originals' selection first (and the
         * copies that applyDuplicates already selected), then select only the
         * copies so a follow-up Cmd+D acts on them, not the originals too.
         */
        this.Blok.BlockSelection.clearSelection();
        // A copied column is a layout piece and is never selected (RULES C5); its list is.
        duplicated
          .filter((dup) => !dup.tool.isLayout || this.Blok.BlockManager.isSelectionUnit(dup))
          .forEach((dup) => this.Blok.BlockSelection.selectBlock(dup));
        dropCaret(this.Blok.UI.nodes.wrapper);
      } else if (this.Blok.Caret !== undefined) {
        /**
         * applyDuplicates block-selects the copies — correct for alt-drag, but the
         * single text-caret Cmd/Ctrl+D path mirrors Notion by landing a text caret
         * in the new copy ready to edit. Clear that lingering block selection and
         * focus the first copy instead. Guarded because narrow drag test harnesses
         * omit Caret.
         */
        this.Blok.BlockSelection.clearSelection();
        this.Blok.Caret.setToBlock(firstCopy, this.Blok.Caret.positions.END);
        // The copy is not selected, so the plate shows for a moment to mark what appeared.
        flashBlock(firstCopy.holder);
      }

      this.Blok.Toolbar.moveAndOpen(firstCopy, undefined, { place: 'before-paint' });
    }

    return duplicated;
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      this.cleanup(true);
      return;
    }

    // Toggle duplication mode on Alt/Option key press
    if (e.key === 'Alt' && isActuallyDragging(this.stateMachine.getState())) {
      this.setDuplicationMode(true);
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    if (e.key === 'Alt' && isActuallyDragging(this.stateMachine.getState())) {
      this.setDuplicationMode(false);
    }
  }

  /**
   * A right press during a drag changes nothing, as in Notion: without this it
   * selects the word under the pointer and opens the + and ⋮⋮ beside its block.
   * @param e - any press while a drag is tracked
   */
  private onRightPress(e: MouseEvent): void {
    if (e.button !== 2 || !isActuallyDragging(this.stateMachine.getState())) {
      return;
    }

    const swallow = (event: Event): void => {
      event.preventDefault();
      event.stopPropagation();
    };

    swallow(e);
    // macOS sends it with the press, Windows after the release that ends the drag.
    document.addEventListener('contextmenu', swallow, { capture: true, once: true });
  }

  private setDuplicationMode(isDuplicating: boolean): void {
    const wrapper = this.Blok.UI.nodes.wrapper;

    if (isDuplicating) {
      wrapper.setAttribute(DATA_ATTR.duplicating, 'true');
    } else {
      wrapper.removeAttribute(DATA_ATTR.duplicating);
    }
  }

  private cleanup(wasCancelled = false, skipToolbarReopen = false): void {
    if (wasCancelled && isActuallyDragging(this.stateMachine.getState())) {
      // Announce ASSERTIVELY, consistent with the drag-start and drop-complete
      // announcements. Cancellation is an important, time-sensitive state change
      // the user must hear immediately. A polite announcement lands in the shared
      // polite region and is clobbered ~150ms later by the post-cancel navigation
      // announcement ("<block>, N of M") that fires as focus returns to the block
      // — so a screen-reader user (and any listener) can miss the cancellation
      // entirely. The assertive region is dedicated to these interrupts and is not
      // overwritten by that follow-up, so the message survives its full lifetime.
      announce(
        this.Blok.I18n.t('a11y.dropCancelled'),
        { politeness: 'assertive' }
      );
    }

    // Reset block hover state after drag cancellation to allow toolbar to show on next hover
    if (wasCancelled) {
      // Check if method exists (may not in test environment)
      this.Blok.UI.resetBlockHoverState?.();
      this.Blok.Toolbar.resetExplicitlyClosed?.();
    }

    if (this.autoScroll) {
      this.autoScroll.destroy();
      this.autoScroll = null;
    }

    if (this.a11y) {
      this.a11y.reset();
    }

    const state = this.stateMachine.getState();
    if ((state.type === 'dragging' || state.type === 'dropped') && state.targetBlock) {
      this.fadeOutLine(state.targetBlock);
    }

    this.clearDropZone();
    this.parentTint.clear();
    this.dropOnto = false;
    this.preview.destroy();

    // Undefined when the editor's start failed before the UI was made.
    const wrapper: HTMLElement | undefined = this.Blok.UI?.nodes.wrapper;

    if (this.pageCursorBefore !== null) {
      document.documentElement.style.cursor = this.pageCursorBefore;
      this.pageCursorBefore = null;
    }
    wrapper?.removeAttribute(DATA_ATTR.dragging);
    this.dragCursor?.clear();
    this.dragCursor = null;
    wrapper?.removeAttribute(DATA_ATTR.draggingMulti);
    wrapper?.removeAttribute(DATA_ATTR.duplicating);
    this.stateMachine.getSourceBlocks()?.forEach(block => block.holder.removeAttribute(DATA_ATTR.dragSource));

    if (this.boundHandlers) {
      document.removeEventListener('mousemove', this.boundHandlers.onMouseMove);
      document.removeEventListener('mouseup', this.boundHandlers.onMouseUp);
      document.removeEventListener('keydown', this.boundHandlers.onKeyDown);
      document.removeEventListener('keyup', this.boundHandlers.onKeyUp);
      document.removeEventListener('mousedown', this.boundHandlers.onRightPress, true);
      this.boundHandlers = null;
    }

    // Drop all destroy-callback subscriptions on participating blocks.
    this.sourceBlockDestroyUnsubs.forEach((unsub) => unsub());
    this.sourceBlockDestroyUnsubs = [];

    const sourceBlock = this.stateMachine.getSourceBlock();
    const dragged = isActuallyDragging(state);
    this.stateMachine.reset();
    this.lastPointer = null;

    this.touchDrag = false;

    if (this.targetDetector) {
      this.targetDetector.setSourceBlocks([]);
      this.targetDetector.setDragOriginX(null);
      this.targetDetector.setTouchDrag(false);
    }

    const point = this.dropPoint;
    const blockAtPointer = dragged ? undefined : this.blockUnderDropPoint();

    this.dropPoint = null;

    if (wasCancelled || skipToolbarReopen) {
      return;
    }

    if (dragged && point !== null) {
      this.Blok.Toolbar.settleAt(point);

      return;
    }

    const blockToShow = blockAtPointer ?? sourceBlock ?? this.Blok.BlockManager.currentBlock;

    if (!blockToShow) {
      return;
    }
    this.Blok.Toolbar.moveAndOpen(blockToShow, undefined, { place: 'before-paint' });
  }

  /**
   * Depth followers plus contentIds subtrees; table cells carry no depth marker.
   * @param block - block whose subtree should be collected
   * @returns descendant blocks (excluding the block itself)
   */
  private collectDuplicateDescendants(block: Block): Block[] {
    const depthFollowers = this.listItemDescendants?.getDescendants(block) ?? [];
    const found = new Map<string, Block>();

    for (const member of [block, ...depthFollowers]) {
      found.set(member.id, member);
      for (const descendant of this.getHierarchyDescendants(member)) {
        found.set(descendant.id, descendant);
      }
    }
    found.delete(block.id);

    const blockManager = this.Blok.BlockManager;

    return [...found.values()].sort((a, b) => blockManager.getBlockIndex(a) - blockManager.getBlockIndex(b));
  }

  /**
   * Recursively collects all descendants of a block via the parentId/contentIds hierarchy.
   * Used for toggle blocks and other parent-child structures that don't use data-list-depth.
   * @param block - Parent block to collect descendants for
   * @returns Array of descendant blocks
   */
  private getHierarchyDescendants(block: Block): Block[] {
    const descendants: Block[] = [];

    const collectChildren = (parentBlock: Block): void => {
      for (const childId of parentBlock.contentIds) {
        const child = this.Blok.BlockManager.getBlockById(childId);

        if (child !== undefined) {
          descendants.push(child);
          collectChildren(child);
        }
      }
    };

    collectChildren(block);

    return descendants;
  }

  public destroy(): void {
    // A settling ghost / row interpolation is detached from the preview's
    // lifecycle; finish it now so nothing outlives the editor instance.
    finishColumnDropAnimations();
    this.touchHold.cancel();
    document.removeEventListener('touchstart', this.onTouchStart);
    this.stopDropFocusWatch();
    this.clearOutsideDrop();
    this.cleanup();
  }
}
