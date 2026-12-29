import type { Block } from '../../../block';
import { DATA_ATTR } from '../../../constants/data-attributes';
import { blocksBetween } from '../../../utils/blocks-between';
import { getElementDirection } from '../../../utils/direction';
import { BlockHovered } from '../../../events/BlockHovered';
import { throttle } from '../../../utils';
import { GUTTER_HOLD_EVENT, type GutterHoldDetail } from '../../../utils/gutter-hold';
import { resolveHoveredBlockWrapper } from '../hovered-block-resolution';

import { Controller } from './_base';

/**
 * Every Blok instance binds its own document-level mousemove listener, so on a
 * page hosting several editors each one would resolve hover independently and
 * leave its plus/drag controls behind while the pointer sits in another editor.
 * This page-level registry lets an instance recognise that the pointer belongs
 * to a sibling editor and stand down, so the page behaves as if it hosted a
 * single editor. With one entry, arbitration is a no-op.
 */
const enabledHoverControllers = new Set<BlockHoverController>();

/** Where the pointer is, and what it is over. */
interface HoverPoint {
  target: Element | null;
  clientX: number;
  clientY: number;
}

/** Which block owns the + and ⋮⋮ for a pointer: a block, none, or no change. */
type HoverOwner =
  | { kind: 'block'; block: Block; target: Element; displayOnly: boolean }
  | { kind: 'none' }
  | { kind: 'keep' };

/**
 * BlockHoverController detects when user hovers over blocks or finds nearest block.
 *
 * Responsibilities:
 * - Listen to mousemove events (throttled)
 * - Find block by element hit or nearest by Y distance
 * - Emit BlockHovered events
 * - Track last hovered block to avoid duplicate events
 * - Arbitrate hover ownership against other editors on the same page
 */
export class BlockHoverController extends Controller {
  /**
   * Used to not emit the same block multiple times to the 'block-hovered' event on every mousemove.
   * Stores block ID to ensure consistent comparison regardless of how the block was detected.
   */
  private blockHoveredState: { lastHoveredBlockId: string | null } = {
    lastHoveredBlockId: null,
  };

  /**
   * Timestamp when hover detection was temporarily disabled.
   * Used to prevent spurious hover events after operations like cross-block selection.
   */
  private hoverDisabledUntil: number = 0;

  /** A column resize drives the hover, until its release. */
  private hoverFromResize = false;

  /** A tool's drag hides the controls until it ends. */
  private heldByTool = false;

  /** Where the last pointer move was. */
  private pointer: { x: number; y: number } | null = null;

  /** The last hover came from a resting column resizer, so its controls must not take a press. */
  private lastHoverDisplayOnly = false;

  private throttledHandleBlockHovered: ReturnType<typeof throttle> | null = null;

  /**
   * Duration in milliseconds to suppress hover events after being disabled.
   * This accounts for throttled mousemove events that may still be in the queue.
   */
  private static readonly HOVER_COOLDOWN_MS = 50;

  /**
   * Maximum horizontal distance from content edges for extended hover zone.
   * When cursor is within this distance of the content area, nearest-block
   * detection activates. Beyond this distance, no hover event is emitted.
   */
  private static readonly HOVER_ZONE_SIZE = 100;

  constructor(options: {
    config: Controller['config'];
    eventsDispatcher: Controller['eventsDispatcher'];
  }) {
    super(options);
  }

  /**
   * Whether the controller's listeners are currently bound. Used to make
   * enable() idempotent so repeated calls (e.g. during read-only toggling)
   * do not register the mousemove handler multiple times.
   */
  private isEnabled: boolean = false;

  /**
   * This editor's wrapper element, used to tell this instance's blocks apart
   * from those of other editors sharing the page.
   */
  private wrapperElement: HTMLElement | null = null;

  /**
   * Store the editor wrapper so hover ownership can be arbitrated between
   * editors on the same page.
   * @param wrapper - the instance's `[data-blok-editor]` element
   */
  public setWrapperElement(wrapper: HTMLElement): void {
    this.wrapperElement = wrapper;
  }

  /**
   * Enable block hover detection
   */
  public override enable(): void {
    if (this.isEnabled) {
      return;
    }

    this.isEnabled = true;
    this.heldByTool = false;
    enabledHoverControllers.add(this);
    /**
     * Local function that handles block hover detection
     * Bound to 'this' to preserve context when passed to throttle
     */
    const handleBlockHovered = (event: Event): void => {
      if (typeof MouseEvent === 'undefined' || !(event instanceof MouseEvent)) {
        return;
      }

      /**
       * Skip hover detection during cooldown period.
       * This prevents spurious hover events from being emitted after operations
       * like cross-block selection, where throttled mousemove events may still
       * be in the event queue.
       */
      if (this.heldByTool || Date.now() < this.hoverDisabledUntil) {
        return;
      }

      this.applyHover(event);
    };

    this.throttledHandleBlockHovered = throttle(
      handleBlockHovered as (...args: unknown[]) => unknown,
      20
    );

    /**
     * Listen on document to detect hover anywhere on the page.
     * When cursor is not directly on a block, finds the nearest block by Y distance.
     */
    this.readOnlyMutableListeners.on(document, 'mousemove', (event: Event) => {
      const { clientX, clientY } = event as MouseEvent;

      this.pointer = { x: clientX, y: clientY };
      this.throttledHandleBlockHovered?.(event);
    }, {
      passive: true,
    });

    this.readOnlyMutableListeners.on(document, GUTTER_HOLD_EVENT, (event: Event) => {
      this.onGutterHold((event as CustomEvent<GutterHoldDetail>).detail);
    });

    // The controls a column resize drove go with its release, as on main.
    this.readOnlyMutableListeners.on(document, 'pointerup', () => {
      if (this.hoverFromResize) {
        this.hoverFromResize = false;
        // A move still waiting would run after the release and show the next column's controls.
        this.throttledHandleBlockHovered?.cancel();
        this.releaseHover();
      }
    }, {
      passive: true,
    });

    /**
     * A column resize cancels its pointerdown, so no mousemove comes until the
     * release. Its pointermoves drive the hover instead.
     */
    this.readOnlyMutableListeners.on(document, 'pointermove', (event: Event) => {
      if (event.target instanceof Element && event.target.closest(`[${DATA_ATTR.columnResizer}][data-dragging]`) !== null) {
        this.throttledHandleBlockHovered?.(event);
      }
    }, {
      passive: true,
    });
  }

  /**
   * Which block gets the + and ⋮⋮ once the page has settled under a pointer
   * that did not move: a drop shifted the blocks, and no mouse event follows.
   * The hover rules, except that past the text's far side no block gets them.
   * @param clientX - the resting pointer
   * @param clientY - the resting pointer
   */
  public ownerAtRest(clientX: number, clientY: number): { block: Block; target: Element } | null {
    const point = { target: document.elementFromPoint(clientX, clientY), clientX, clientY };
    const owner = this.resolveOwner(point);

    if (owner !== null) {
      return owner.kind === 'block' && !owner.displayOnly ? { block: owner.block, target: owner.target } : null;
    }

    const block = this.isNearestEditorToPointer(clientX, clientY) && this.isInGutter(clientX, clientY)
      ? this.findNearestBlock(clientX, clientY)
      : null;

    return block === null ? null : { block, target: block.holder };
  }

  /** Where the last pointer move was, or null before the first one. */
  public get lastPointer(): { x: number; y: number } | null {
    return this.pointer;
  }

  /**
   * A tool's drag started or ended.
   * @param detail - see {@link GutterHoldDetail}
   */
  private onGutterHold({ on, rest }: GutterHoldDetail): void {
    this.heldByTool = on;
    // A move still waiting would run after the switch.
    this.throttledHandleBlockHovered?.cancel();

    if (on) {
      this.releaseHover();
    } else if (rest !== undefined) {
      this.Blok.Toolbar.settleAt(rest);
    }
  }

  /**
   * Answers one pointer move.
   * @param event - the move
   */
  private applyHover(event: MouseEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    const resizerDragging = BlockHoverController.resizerDragging(event);

    if (resizerDragging) {
      this.hoverFromResize = true;
    }

    const owner = this.resolveOwner({ target, clientX: event.clientX, clientY: event.clientY });

    if (owner === null) {
      this.hoverOutsideBlocks(event);

      return;
    }

    if (owner.kind === 'keep') {
      return;
    }

    if (owner.kind === 'none') {
      this.releaseHover();

      return;
    }

    const { block, displayOnly } = owner;

    /**
     * For multi-block selection, still emit 'block-hovered' event so toolbar can follow the hovered block.
     * The toolbar module will handle the logic of whether to move or not.
     */
    // One way only: once a plain hover made the controls clickable, the resizer never takes that back.
    const becomesClickable = this.lastHoverDisplayOnly && !displayOnly;

    if (this.blockHoveredState.lastHoveredBlockId === block.id && !becomesClickable) {
      return;
    }

    this.blockHoveredState.lastHoveredBlockId = block.id;
    this.lastHoverDisplayOnly = displayOnly;

    this.eventsDispatcher.emit(BlockHovered, {
      block,
      target: owner.target,
      ...(displayOnly ? { displayOnly } : {}),
    });
  }

  /**
   * The pointer is over no block: the nearest one takes the controls while the
   * pointer is within 100px of the text.
   * @param event - the move
   */
  private hoverOutsideBlocks(event: MouseEvent): void {
    /**
     * Outside every block, the gutter/gap hover belongs to whichever editor
     * the pointer is closest to — only that one runs nearest-block detection.
     */
    if (!this.isNearestEditorToPointer(event.clientX, event.clientY)) {
      this.releaseHover();

      return;
    }

    /**
     * The pointer left the editor: drop the controls instead of parking
     * them on the nearest block. A held button means a drag gesture
     * crossed the edge — closing would cut it.
     */
    const isAway = !this.isWithinHoverZone(event.clientX, event.clientY);

    if (isAway && event.buttons === 0) {
      this.releaseHover();
    }

    if (isAway) {
      return;
    }

    this.emitNearestBlockHovered(event.clientX, event.clientY);
  }

  /**
   * Which block owns the controls for a pointer.
   * @param point - the pointer and the element under it
   * @returns null when the pointer is over no block of this page
   */
  private resolveOwner(point: HoverPoint): HoverOwner | null {
    const { target } = point;
    /**
     * Blok's promoted floating chrome (link hover card, popovers, tooltips)
     * lives in document.body, outside any block-wrapper. When the pointer
     * rests on it, the closest-block lookup below fails and nearest-block
     * detection would "leak through" the popup, moving the block toolbar onto
     * whatever block sits behind it. Bail out so hovering our own floating UI
     * never drives block hover. A top-layer panel that holds blocks (a
     * database peek) is not chrome: its blocks hover as usual.
     */
    const closestBlockWrapper = target?.closest('[data-blok-testid="block-wrapper"]') ?? null;
    const topLayer = target?.closest('[data-blok-top-layer]') ?? null;

    if (topLayer !== null && !(closestBlockWrapper !== null && topLayer.contains(closestBlockWrapper))) {
      return { kind: 'keep' };
    }

    /**
     * The pointer is over a block of a different editor on this page. That
     * editor answers the hover; this one stands down so the page never shows
     * two sets of block controls at once.
     */
    if (closestBlockWrapper !== null && this.belongsToAnotherEditor(closestBlockWrapper)) {
      return { kind: 'none' };
    }

    /**
     * The toolbar is what the pointer is traveling toward. Re-resolving from
     * under its icons is how the menu escapes the cursor, so hover detection
     * stands down entirely while the pointer is over it.
     */
    if (target?.closest('[data-blok-testid="toolbar"]')) {
      return { kind: 'keep' };
    }

    /**
     * A part that shows its own + and ⋮⋮ (a database row) owns the gutter while
     * the pointer is on it: the block's toolbar hides, so only one set shows.
     * So does its floating copy, which lies outside every block.
     */
    const ownControls = target?.closest(`[${DATA_ATTR.ownControls}]`) ?? null;

    if (ownControls !== null && (closestBlockWrapper === null || closestBlockWrapper.contains(ownControls))) {
      return { kind: 'none' };
    }

    const resizeTarget = BlockHoverController.resizeHoverTarget(point);

    // Off the column, mid-resize, nothing owns the controls (Notion).
    if (resizeTarget === null) {
      return { kind: 'none' };
    }

    const displayOnly = resizeTarget !== undefined && !BlockHoverController.resizerDragging(point);
    const resolution = resolveHoveredBlockWrapper(resizeTarget ?? target, { x: point.clientX, y: point.clientY });

    /**
     * Pointer is in a container's own chrome with no block on that line —
     * the toolbar stays where it is.
     */
    if (resolution.kind === 'keep') {
      return { kind: 'keep' };
    }

    /**
     * Over a container's empty hint no block owns the toolbar. Releasing also
     * clears the last hovered id, so leaving the hint for its own block's
     * line counts as a new hover.
     */
    if (resolution.kind === 'stand-in') {
      return { kind: 'none' };
    }

    if (resolution.kind === 'none') {
      return null;
    }

    const block = this.Blok.BlockManager.getBlockByChildNode(resolution.wrapper);

    if (!block) {
      return { kind: 'keep' };
    }

    /**
     * Layout pieces are not selectable blocks: none ever gets a toolbar, only
     * the blocks inside them. Over a column's empty area Notion shows no ⋮⋮
     * at all, so the last block's controls go too. The column list itself is
     * a block (RULES C5): its own padding shows its ⋮⋮.
     */
    return this.isLayoutPiece(block)
      ? { kind: 'none' }
      : { kind: 'block', block, target: target ?? block.holder, displayOnly };
  }

  /**
   * Whether the pointer is beside the text on the side of the + and ⋮⋮, level
   * with the blocks.
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   */
  private isInGutter(clientX: number, clientY: number): boolean {
    if (this.wrapperElement === null || !this.isWithinHoverZone(clientX, clientY)) {
      return false;
    }

    const { first, last } = this.topLevelEnds();

    if (first === undefined || last === undefined) {
      return false;
    }

    const top = first.holder.getBoundingClientRect();
    const isRight = this.Blok.Toolbar.isDockedPhysicallyRight;
    const beside = isRight ? clientX > top.right : clientX < top.left;

    return beside && clientY >= top.top && clientY <= last.holder.getBoundingClientRect().bottom;
  }

  /** The first and last block that sit on the page itself. */
  private topLevelEnds(): { first: Block | undefined; last: Block | undefined } {
    const roots = this.Blok.BlockManager.blocks.filter(block => block.parentId === null);

    return { first: roots[0], last: roots[roots.length - 1] };
  }

  /**
   * Finds and emits a BlockHovered event for the nearest block by Y distance.
   * Deduplicates by lastHoveredBlockId to avoid redundant events.
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   */
  private emitNearestBlockHovered(clientX: number, clientY: number): void {
    const nearestBlock = this.findNearestBlock(clientX, clientY);

    if (nearestBlock === null || this.blockHoveredState.lastHoveredBlockId === nearestBlock.id) {
      return;
    }

    this.blockHoveredState.lastHoveredBlockId = nearestBlock.id;
    this.lastHoverDisplayOnly = false;

    this.eventsDispatcher.emit(BlockHovered, {
      block: nearestBlock,
      target: nearestBlock.holder,
    });
  }

  /**
   * Which block gets the + and ⋮⋮ while the pointer is on a column resizer, as in Notion.
   *
   * At rest: the block on the pointer's line in the next column. Its controls sit
   * in the gutter, over the resizer, so that hover marks them display-only and
   * the resizer keeps its press and double-click.
   *
   * Dragged: the resizer holds the pointer, so every move names it, and its 46px
   * hit area moves along with the pointer. The block on the pointer's line in the
   * column before the resizer takes the controls, while the pointer is over that
   * column or the resizer.
   * @param event - the pointer
   * @returns undefined when the pointer is not on a resizer, or a resting one has no
   * block on the pointer's line; null when no block takes the controls
   */
  private static resizeHoverTarget(event: HoverPoint): Element | null | undefined {
    const resizer = event.target?.closest(`[${DATA_ATTR.columnResizer}]`) ?? null;

    if (resizer === null) {
      return undefined;
    }

    if (!resizer.hasAttribute('data-dragging')) {
      const next = resizer.nextElementSibling;
      const nextBox = next?.getBoundingClientRect();
      const under = nextBox === undefined ? null : document.elementFromPoint(nextBox.left + nextBox.width / 2, event.clientY);
      const onLine = under !== null && next?.contains(under) === true && under.closest('[data-blok-testid="block-wrapper"]') !== null;

      return onLine ? under : undefined;
    }

    const box = resizer.getBoundingClientRect();
    const towardStart = (event.clientX < box.left + box.width / 2) !== (getElementDirection(resizer) === 'rtl');
    const column = towardStart ? resizer.previousElementSibling : null;

    if (column === null) {
      return null;
    }

    const columnBox = column.getBoundingClientRect();
    const beside = event.clientX >= Math.min(columnBox.left, box.left) && event.clientX <= Math.max(columnBox.right, box.right);

    return beside ? document.elementFromPoint(columnBox.left + columnBox.width / 2, event.clientY) : null;
  }

  /**
   * Whether the pointer drags a column resizer.
   * @param event - the mouse event
   */
  private static resizerDragging(event: Pick<MouseEvent, 'target'> | HoverPoint): boolean {
    return event.target instanceof Element && event.target.closest(`[${DATA_ATTR.columnResizer}][data-dragging]`) !== null;
  }

  /**
   * Layout pieces (a column, its column_list, a tab) are not independent
   * blocks: none may own a drag handle, settings menu, or "convert to" option.
   * Only the blocks inside them are selectable.
   * @param block - a hovered or candidate block
   * @returns true when the block's Tool declares `isLayout`
   */
  private static isLayoutBlock(block: Block): boolean {
    return block.tool.isLayout;
  }

  /**
   * A layout block that owns no toolbar: a column or a tab, not the column list.
   * @param block - a hovered or candidate block
   */
  private isLayoutPiece(block: Block): boolean {
    return BlockHoverController.isLayoutBlock(block) && !this.Blok.BlockManager.isSelectionUnit(block);
  }

  /**
   * Whether the cursor is in the extended hover zone: within the editor's
   * height, and within HOVER_ZONE_SIZE px of the content column's sides.
   * The sides use the content column, not the wrapper, so a wrapper tight
   * around the content cannot hide the controls on the way to the plus button.
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   */
  private isWithinHoverZone(clientX: number, clientY: number): boolean {
    if (this.wrapperElement !== null) {
      const wrapperRect = this.wrapperElement.getBoundingClientRect();

      if (clientY < wrapperRect.top || clientY > wrapperRect.bottom) {
        return false;
      }
    }

    const blocks = this.Blok.BlockManager.blocks;
    /**
     * Only the ZONE ANCHOR must be a top-level block — its content element
     * spans the full editor column, while a nested child's is indented and
     * would shrink the zone. findNearestBlock itself considers nested blocks.
     */
    const anchor = blocks.find(block =>
      !BlockHoverController.isLayoutBlock(block)
      && block.holder.closest('[data-blok-table-cell-blocks], [data-blok-toggle-children]') === null
    );

    if (anchor === undefined) {
      return false;
    }

    const contentEl = anchor.holder.querySelector<HTMLElement>('[data-blok-element-content]');

    if (!contentEl) {
      return true;
    }

    const contentRect = contentEl.getBoundingClientRect();

    /**
     * The zone spans the whole content column plus HOVER_ZONE_SIZE on each
     * side. Comparing absolute distance to each edge instead would exclude
     * cursors inside a column wider than 2×HOVER_ZONE_SIZE (e.g. hovering
     * below all blocks at the column's horizontal center).
     */
    return clientX >= contentRect.left - BlockHoverController.HOVER_ZONE_SIZE
      && clientX <= contentRect.right + BlockHoverController.HOVER_ZONE_SIZE;
  }

  /**
   * Finds the block whose line the cursor is on, resolved to the deepest
   * candidate — a container's holder spans all of its children, so depth is
   * what tells the specific line apart from the whole section. When no block's
   * band contains the cursor, falls back to the vertically nearest edge.
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   * @returns Nearest block, or null if no blocks exist
   */
  private findNearestBlock(clientX: number, clientY: number): Block | null {
    const blocks = this.Blok.BlockManager.blocks;

    /**
     * Column wrappers are structural, cell blocks anchor their table (which is
     * itself a candidate), and hidden blocks (collapsed toggle children) have
     * zero-size rects that would otherwise win near the viewport origin.
     */
    const { from, to } = blocksBetween(blocks, clientY, clientY, block => !this.isLayoutPiece(block));
    const candidates = blocks.slice(from, to)
      .map(block => ({ block, rect: block.holder.getBoundingClientRect() }))
      .filter(({ block, rect }) =>
        !this.isLayoutPiece(block)
        && block.holder.closest('[data-blok-table-cell-blocks]') === null
        && rect.width > 0
        && rect.height > 0
      );

    if (candidates.length === 0) {
      return null;
    }

    const containing = candidates.filter(({ rect }) => rect.top <= clientY && clientY <= rect.bottom);

    if (containing.length > 0) {
      const best = containing.reduce((nearest, candidate) => {
        const depthDelta = BlockHoverController.wrapperDepth(candidate.block.holder)
          - BlockHoverController.wrapperDepth(nearest.block.holder);

        if (depthDelta !== 0) {
          return depthDelta > 0 ? candidate : nearest;
        }

        /**
         * Equally deep blocks on the same line sit in side-by-side columns —
         * the horizontally nearest one owns the margin hover.
         */
        const horizontalDistance = (rect: DOMRect): number =>
          Math.max(rect.left - clientX, 0, clientX - rect.right);

        return horizontalDistance(candidate.rect) < horizontalDistance(nearest.rect) ? candidate : nearest;
      });

      return best.block;
    }

    const result = candidates.reduce((nearest, candidate) => {
      const edgeDistance = (rect: DOMRect): number => Math.max(rect.top - clientY, 0, clientY - rect.bottom);

      return edgeDistance(candidate.rect) < edgeDistance(nearest.rect) ? candidate : nearest;
    });

    return result.block;
  }

  /**
   * How many block wrappers sit above this holder — 0 for a top-level block.
   * @param holder - the block's holder element
   */
  private static wrapperDepth(holder: Element): number {
    const ancestor = holder.parentElement?.closest('[data-blok-testid="block-wrapper"]') ?? null;

    return ancestor === null ? 0 : 1 + BlockHoverController.wrapperDepth(ancestor);
  }

  /**
   * Whether the given element lives inside a different editor that is also
   * listening for hover on this page.
   * @param element - element under the pointer
   */
  private belongsToAnotherEditor(element: Element): boolean {
    if (this.wrapperElement?.contains(element) === true) {
      return false;
    }

    for (const controller of enabledHoverControllers) {
      if (controller !== this && controller.wrapperElement?.contains(element) === true) {
        return true;
      }
    }

    return false;
  }

  /**
   * Whether this editor is the closest one to the pointer among the editors
   * listening on this page. A lone editor always wins, so single-editor pages
   * keep their existing nearest-block behaviour.
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   */
  private isNearestEditorToPointer(clientX: number, clientY: number): boolean {
    if (this.wrapperElement === null || enabledHoverControllers.size < 2) {
      return true;
    }

    const ownDistance = BlockHoverController.distanceToElement(this.wrapperElement, clientX, clientY);

    /**
     * Side-by-side editors can sit exactly the same distance from the pointer.
     * The registry preserves registration order, so ties go to the editor
     * registered first — otherwise both would claim the pointer and the page
     * would again show two sets of controls.
     */
    const controllers = [...enabledHoverControllers];
    const ownIndex = controllers.indexOf(this);

    return controllers.every((controller, index) => {
      if (index === ownIndex || controller.wrapperElement === null) {
        return true;
      }

      const distance = BlockHoverController.distanceToElement(controller.wrapperElement, clientX, clientY);

      return distance > ownDistance || (distance === ownDistance && index > ownIndex);
    });
  }

  /**
   * Distance from the pointer to an element's box, zero when the pointer is
   * inside it.
   * @param element - element to measure against
   * @param clientX - Cursor X position
   * @param clientY - Cursor Y position
   */
  private static distanceToElement(element: HTMLElement, clientX: number, clientY: number): number {
    const rect = element.getBoundingClientRect();
    const dx = Math.max(rect.left - clientX, 0, clientX - rect.right);
    const dy = Math.max(rect.top - clientY, 0, clientY - rect.bottom);

    return Math.hypot(dx, dy);
  }

  /**
   * The pointer no longer belongs to this editor (it left it, or another
   * editor owns it): drop the block controls. Menus the user opened here stay
   * put — moving the pointer away must not dismiss them.
   */
  private releaseHover(): void {
    this.blockHoveredState.lastHoveredBlockId = null;

    const { Toolbar, BlockSettings, InlineToolbar, DragManager } = this.Blok;

    if (!Toolbar.opened) {
      return;
    }

    /**
     * A menu the user opened here, or a drag in flight, outranks the pointer:
     * walking away must not dismiss them.
     */
    const isBusy = BlockSettings.opened
      || BlockSettings.isOpening
      || InlineToolbar.opened
      || Toolbar.toolbox.opened === true
      || DragManager.isDragging;

    if (isBusy) {
      return;
    }

    Toolbar.closeOnHoverLeave();
  }

  /**
   * Disable the controller and clear its listeners.
   */
  public override disable(): void {
    super.disable();
    this.throttledHandleBlockHovered?.cancel();
    this.throttledHandleBlockHovered = null;
    this.isEnabled = false;
    enabledHoverControllers.delete(this);
  }

  /** Forget the hover, and a move still waiting for its turn: only a new move shows the controls. */
  public forgetHover(): void {
    this.throttledHandleBlockHovered?.cancel();
    this.resetHoverState();
  }

  /**
   * Reset the last hovered block (useful for testing or state reset)
   */
  public resetHoverState(): void {
    this.blockHoveredState.lastHoveredBlockId = null;
  }

  /**
   * Temporarily disable hover detection for a short cooldown period.
   * This should be called after operations like cross-block selection to prevent
   * spurious hover events from throttled mousemove events that may still be in the queue.
   */
  public disableHoverForCooldown(): void {
    this.hoverDisabledUntil = Date.now() + BlockHoverController.HOVER_COOLDOWN_MS;
  }
}
