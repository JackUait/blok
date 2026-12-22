import { DATA_ATTR } from '../../../constants/data-attributes';
import { editorClickLayer, isPlainPress } from '../../../utils/click-layer';
import { PopoverRegistry } from '../../../utils/popover/popover-registry';
import { CHILD_STAND_IN_SELECTOR, getPointFromPointerEvent, resolveHoveredBlockWrapper } from '../hovered-block-resolution';

import type { BlokModules } from '../../../../types-internal/blok-modules';

/**
 * Dependencies for the redactor touch handler
 */
export interface RedactorTouchHandlerDependencies {
  Blok: BlokModules;
  redactorElement: HTMLElement;
}

/**
 * Creates a redactor touch handler (also handles mousedown as "touch")
 *
 * Event listener for 'mousedown' and 'touchstart' events
 *
 * Responsibilities:
 * - Change current block on touch
 * - Move and open toolbar
 * - Handle clicks on wrapper using elementFromPoint
 *
 * @param deps - Dependencies including Blok modules and DOM elements
 * @returns Event handler function for redactor touch events
 */
export const createRedactorTouchHandler = (
  deps: RedactorTouchHandlerDependencies
): ((event: Event) => void) => {
  return (event: Event): void => {
    /**
     * Same-trigger law: a press that started on the interactive trigger of an
     * already-open popover (e.g. the image toolbar's "..." button while its
     * settings menu is open) belongs to that popover. Switching the current
     * block or moving the toolbar here would close the menu mid-gesture, and
     * the ensuing click would re-open it with a visible flicker.
     */
    if (PopoverRegistry.instance.isSameTriggerPressActive()) {
      return;
    }

    const initialTarget = event.target as HTMLElement;

    /**
     * If click was fired on Blok`s wrapper, try to get clicked node by elementFromPoint method
     */
    const clickedNode = getClickedNode(initialTarget, event, deps.redactorElement);

    // A press inside a nested editor mounted in this redactor is that editor's.
    const editorSelector = '[data-blok-testid="blok-editor"]';

    if (clickedNode.closest(editorSelector) !== deps.redactorElement.closest(editorSelector)) {
      return;
    }

    /**
     * Select clicked Block as Current
     */
    const block = deps.Blok.BlockManager.setCurrentBlockByChildNode(clickedNode);
    // A press that selects a block's box (RULES E2) puts no caret anywhere.
    const selectsBox = (): boolean => {
      if (!(event instanceof MouseEvent) || !isPlainPress(event)) {
        return false;
      }
      const layer = editorClickLayer(deps.redactorElement, (node) => deps.Blok.BlockManager.getBlockByChildNode(node), event);

      return layer.kind === 'box' && layer.selects;
    };

    /**
     * If clicked outside first-level Blocks and it is not RectSelection, set Caret to the last empty Block
     */
    if (!block && !deps.Blok.RectangleSelection.isRectActivated() && !selectsBox()) {
      deps.Blok.Caret.setToTheLastBlock();
    }

    /**
     * If the click landed below the last block's content area (in the holder padding zone),
     * create/focus a new paragraph instead of keeping the block selected.
     */
    const isBelowLastBlock = block !== undefined
      && block === deps.Blok.BlockManager.lastBlock
      && isClickBelowLastBlockContent(block.holder, event)
      && !selectsBox();

    if (isBelowLastBlock && !deps.Blok.ReadOnly.isEnabled) {
      deps.Blok.Caret.setToTheLastBlock();
      deps.Blok.Toolbar.moveAndOpen(deps.Blok.BlockManager.lastBlock);

      return;
    }

    if (isBelowLastBlock) {
      deps.Blok.Caret.setToTheLastBlock();

      return;
    }

    /**
     * Move and open toolbar
     * (used for showing Block Settings toggler after opening and closing Inline Toolbar)
     */
    // A press on a part with its own + and ⋮⋮ (a database row) keeps the block toolbar hidden, like hovering it.
    if (clickedNode.closest(`[${DATA_ATTR.ownControls}]`) !== null) {
      return;
    }

    if (!deps.Blok.ReadOnly.isEnabled && !deps.Blok.Toolbar.contains(initialTarget)) {
      /**
       * Same pointer→block rules as the hover path (cell blocks anchor the
       * table, a callout's first child anchors the callout, toggle children
       * anchor themselves) so a click never anchors the toolbar differently
       * from the hover that preceded it.
       */
      const resolution = resolveHoveredBlockWrapper(clickedNode, getPointFromPointerEvent(event));

      // A container's empty hint is not a block; the block its click creates opens its own toolbar.
      if (resolution.kind === 'stand-in') {
        openToolbarOnCreatedChild(clickedNode, deps);

        return;
      }

      const resolvedBlock = resolution.kind === 'block'
        ? deps.Blok.BlockManager.getBlockByChildNode(resolution.wrapper) ?? undefined
        : undefined;

      deps.Blok.Toolbar.moveAndOpen(resolvedBlock, clickedNode);
    }
  };
}

/**
 * After a press on a container's empty hint, wait for the hint's click (it
 * inserts the first child synchronously, Tab/Toggle tools), then open the
 * toolbar on that child. Registered after the tool's own listener, so it runs
 * second. The child is read from the DOM: the current block may still lag.
 * @param pressed - the element the press landed on, inside the hint
 * @param deps - the handler's module access
 */
const openToolbarOnCreatedChild = (pressed: HTMLElement, deps: RedactorTouchHandlerDependencies): void => {
  const standIn = pressed.closest(CHILD_STAND_IN_SELECTOR);

  standIn?.addEventListener('click', () => {
    const child = standIn.parentElement?.querySelector(
      ':scope > [data-blok-nested-blocks] > [data-blok-testid="block-wrapper"]'
    );
    const block = child ? deps.Blok.BlockManager.getBlockByChildNode(child) : undefined;

    if (child && block) {
      deps.Blok.Toolbar.moveAndOpen(block, child);
    }
  }, { once: true });
};

/**
 * Gets the actual clicked node, handling the case where the target is the redactor itself
 *
 * If the click was fired on Blok's wrapper, we try to get the clicked node by elementFromPoint method
 *
 * @param initialTarget - The initial event target
 * @param event - The touch or mouse event
 * @param redactorElement - The redactor DOM element
 * @returns The actual clicked node
 */
export const getClickedNode = (
  initialTarget: HTMLElement,
  event: Event,
  redactorElement: HTMLElement
): HTMLElement => {
  /**
   * If click was fired on Blok`s wrapper, try to get clicked node by elementFromPoint method
   */
  if (initialTarget !== redactorElement) {
    return initialTarget;
  }

  if (event instanceof MouseEvent) {
    const nodeFromPoint = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;

    return resolveGutterHitToRow(nodeFromPoint ?? initialTarget, event.clientY, redactorElement);
  }

  if (event instanceof TouchEvent && event.touches.length > 0) {
    const { clientX, clientY } = event.touches[0];
    const nodeFromPoint = document.elementFromPoint(clientX, clientY) as HTMLElement | null;

    return resolveGutterHitToRow(nodeFromPoint ?? initialTarget, clientY, redactorElement);
  }

  return initialTarget;
}

/**
 * Resolves a hit on the redactor itself to the block row at that Y position.
 *
 * The redactor reserves an inline gutter (--blok-editor-gutter-start/-end
 * padding housing the floating +/⠿ controls), so a pointer-down in the gutter
 * lands on the redactor element even though it sits directly beside a block
 * row. That gutter belongs to the row: before the gutter moved into redactor
 * padding, block holders reached the editor edge and the same pointer-down hit
 * the block itself. Re-probe at the redactor's horizontal center at the same Y
 * (mirroring RectangleSelection.genInfoForMouseSelection) so gutter clicks
 * resolve to their row instead of being treated as "outside all blocks" (which
 * would move the caret to the last block and clear any block selection).
 *
 * @param node - the node the pointer probe resolved to
 * @param clientY - viewport Y coordinate of the pointer
 * @param redactorElement - the redactor DOM element
 * @returns the block-row element at the same Y, or the original node
 */
const resolveGutterHitToRow = (
  node: HTMLElement,
  clientY: number,
  redactorElement: HTMLElement
): HTMLElement => {
  if (node !== redactorElement) {
    return node;
  }

  const redactorRect = redactorElement.getBoundingClientRect();
  const centerProbe = document.elementFromPoint(
    redactorRect.left + redactorRect.width / 2,
    clientY
  ) as HTMLElement | null;

  if (centerProbe !== null && centerProbe !== redactorElement && redactorElement.contains(centerProbe)) {
    return centerProbe;
  }

  return node;
};

/**
 * Extracts the clientY coordinate from a mouse or touch event
 *
 * @param event - The event to extract clientY from
 * @returns The clientY value, or null if not available
 */
const getClientY = (event: Event): number | null => {
  if (event instanceof MouseEvent) {
    return event.clientY;
  }

  if (event instanceof TouchEvent && event.touches.length > 0) {
    return event.touches[0].clientY;
  }

  return null;
}

/**
 * Checks whether a click event landed below a block's content area.
 * Used to detect clicks in the holder padding zone below the last block.
 *
 * @param blockHolder - The block's holder element
 * @param event - The mouse or touch event
 * @returns True if the click was below the block content's bottom edge
 */
const isClickBelowLastBlockContent = (
  blockHolder: HTMLElement,
  event: Event
): boolean => {
  const clientY = getClientY(event);

  if (clientY === null) {
    return false;
  }

  const contentEl = blockHolder.querySelector('[data-blok-element-content]');

  /**
   * A press on something the block itself rendered is the block's own UI even
   * when it is drawn past the content box — the table's corner resize handle
   * hangs below the grid, and grabbing it appended an empty paragraph.
   */
  if (event.target instanceof Node && event.target !== contentEl && contentEl?.contains(event.target) === true) {
    return false;
  }

  const contentRect = contentEl?.getBoundingClientRect();

  return contentRect !== undefined && clientY > contentRect.bottom;
};
