import { Module } from '../__module';
import type { Block } from '../block';
import { Dom as $ } from '../dom';
import { SelectionUtils as Selection } from '../selection/index';
import { isHiddenInTree } from './blockManager/new-block-placement';
import { getCaretXPosition, isCaretAtEndOfInput, isCaretAtFirstLine, isCaretAtLastLine, isCaretAtStartOfInput, setCaretAtXPosition } from '../utils/caret/index';

const ASCII_MAX_CODE_POINT = 0x7f;

/**
 * Determines whether the provided text is comprised only of punctuation and whitespace characters.
 * @param text - text to check
 */
const isPunctuationOnly = (text: string): boolean => {
  for (const character of text) {
    if (character.trim().length === 0) {
      continue;
    }

    if (character >= '0' && character <= '9') {
      return false;
    }

    if (character.toLowerCase() !== character.toUpperCase()) {
      return false;
    }

    const codePoint = character.codePointAt(0);

    if (typeof codePoint === 'number' && codePoint > ASCII_MAX_CODE_POINT) {
      return false;
    }
  }

  return true;
};

const collectTextNodes = (node: Node): Text[] => {
  if (node.nodeType === Node.TEXT_NODE) {
    return [ node as Text ];
  }

  if (!node.hasChildNodes?.()) {
    return [];
  }

  return Array.from(node.childNodes).flatMap((child) => collectTextNodes(child));
};

/**
 * Finds last text node suitable for placing caret near the end of the element.
 *
 * Prefers nodes that contain more than just punctuation so caret remains inside formatting nodes
 * whenever possible.
 * @param root - element to search within
 */
const findLastMeaningfulTextNode = (root: HTMLElement): Text | null => {
  const textNodes = collectTextNodes(root);

  if (textNodes.length === 0) {
    return null;
  }

  const lastTextNode = textNodes[textNodes.length - 1];
  const lastMeaningfulNode = [ ...textNodes ]
    .reverse()
    .find((node) => !isPunctuationOnly(node.textContent ?? '')) ?? null;

  if (
    lastMeaningfulNode &&
    lastMeaningfulNode !== lastTextNode &&
    isPunctuationOnly(lastTextNode.textContent ?? '') &&
    lastMeaningfulNode.parentNode !== root
  ) {
    return lastMeaningfulNode;
  }

  return lastTextNode;
};

/**
 * Caret
 * Contains methods for working Caret
 * @todo get rid of this module and separate it for utility functions
 */
export class Caret extends Module {
  /**
   * Allowed caret positions in input
   * @static
   * @returns {{START: string, END: string, DEFAULT: string}}
   */
  public get positions(): { START: string; END: string; DEFAULT: string } {
    return {
      START: 'start',
      END: 'end',
      DEFAULT: 'default',
    };
  }

  /**
   * Data attributes used by Caret Module
   */
  private static get DATA_ATTR(): { shadowCaret: string } {
    return {
      shadowCaret: 'data-blok-shadow-caret',
    };
  }

  /**
   * Sticky "goal column" for Notion-style vertical navigation.
   *
   * The desired horizontal X is captured on the FIRST vertical move and reused on
   * every subsequent consecutive vertical move, so the caret keeps its intended
   * column while passing through shorter lines instead of drifting toward them.
   * Reset to null by any non-vertical caret action (horizontal navigation or a
   * caret placement triggered by an edit), so the next vertical move captures a
   * fresh column.
   */
  private goalColumnX: number | null = null;

  /**
   * Resolves the goal column X for a vertical move: captures the live caret X on
   * the first move of a streak, then reuses that cached value on every subsequent
   * consecutive vertical move so the column stays sticky across shorter lines.
   */
  private resolveGoalColumnX(): number | null {
    if (this.goalColumnX === null) {
      this.goalColumnX = getCaretXPosition();
    }

    return this.goalColumnX;
  }

  /**
   * Clears the sticky vertical-navigation goal column so the next vertical move
   * recomputes it. Called whenever the caret moves for a NON-vertical reason
   * (horizontal navigation, or a caret placement triggered by an edit). External
   * handlers (text input, pointer clicks) should also call this so typing or
   * clicking before a vertical move starts a fresh column.
   */
  public resetGoalColumn(): void {
    this.goalColumnX = null;
  }

  /**
   * Set by a plain arrow from a caret (KeyboardNavigation.passBlocksWithoutText,
   * RULES E30). While set, a move onto a block with no text makes it current
   * without selecting it and marks `stopped`.
   */
  public arrowPass: { stopped: boolean } | null = null;

  /**
   * While an arrow passes (arrowPass), a block with no text becomes current
   * without being selected, and the caret range stays put.
   * @param block - the block with no text the move reached
   * @returns true when the move is passing it
   */
  private passBlockWithoutText(block: Block): boolean {
    if (this.arrowPass === null) {
      return false;
    }
    this.arrowPass.stopped = true;
    this.Blok.BlockManager.currentBlock = block;

    return true;
  }

  /**
   * Method gets Block instance and puts caret to the text node with offset
   * There two ways that method applies caret position:
   * - first found text node: sets at the beginning, but you can pass an offset
   * - last found text node: sets at the end of the node. Also, you can customize the behaviour
   * @param {Block} block - Block class
   * @param {string} position - position where to set caret.
   *                            If default - leave default behaviour and apply offset if it's passed
   * @param {number} offset - caret offset regarding to the block content
   * @param options - `onlyCurrent` makes the block and its input current but leaves the page's
   *   caret alone. For the blocks a paste passes on its way to the last one: placing a real
   *   caret lays out the whole page.
   */
  public setToBlock(
    block: Block,
    position: string = this.positions.DEFAULT,
    offset = 0,
    { onlyCurrent = false }: { onlyCurrent?: boolean } = {}
  ): void {
    /**
     * A non-vertical caret placement (edit, click handler, programmatic move)
     * resets the sticky vertical goal column. Vertical navigation preserves the
     * column by routing through setToBlockAtXPosition instead of this method.
     */
    this.resetGoalColumn();

    const { BlockManager, BlockSelection } = this.Blok;

    if (onlyCurrent) {
      const input = block.focusable ? this.findEdgeInput(block, position === this.positions.START) : undefined;

      BlockManager.currentBlock = block;
      if (input !== undefined) {
        BlockManager.currentBlock.currentInput = input;
      }

      return;
    }

    /**
     * Clear previous selection since we possible will select the new Block
     */
    BlockSelection.clearSelection();

    /**
     * If Block is not focusable, just select (highlight) it
     */
    if (!block.focusable && this.passBlockWithoutText(block)) {
      return;
    }
    if (!block.focusable) {
      /**
       * Hide current cursor
       */
      window.getSelection()?.removeAllRanges();

      /**
       * Chromium may recreate a collapsed range in the previously focused input.
       * Blur it so SelectionController cannot restore currentBlock from that stale range.
       */
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      /**
       * Highlight Block
       */
      BlockSelection.selectBlock(block);
      BlockManager.currentBlock = block;

      return;
    }

    const getElement = (): HTMLElement | undefined => {
      if (position === this.positions.START) {
        return this.findEdgeInput(block, true);
      }

      if (position === this.positions.END) {
        return this.findEdgeInput(block, false);
      }

      return block.currentInput;
    };

    const element = getElement();

    if (!element) {
      return;
    }

    const getNodeAndOffset = (el: HTMLElement): { node: Node | null; offset: number } => {
      if (position === this.positions.START) {
        return {
          node: $.getDeepestNode(el, false),
          offset: 0,
        };
      }

      if (position === this.positions.END) {
        return this.resolveEndPositionNode(el);
      }

      const { node, offset: nodeOffset } = $.getNodeByOffset(el, offset);

      if (node) {
        return {
          node,
          offset: nodeOffset,
        };
      }

      // case for empty block's input
      return {
        node: $.getDeepestNode(el, false),
        offset: 0,
      };
    };

    const { node: nodeToSet, offset: offsetToSet } = getNodeAndOffset(element);

    if (!nodeToSet) {
      return;
    }

    this.set(nodeToSet as HTMLElement, offsetToSet);

    BlockManager.setCurrentBlockByChildNode(block.holder);

    const updatedBlock = BlockManager.currentBlock;
    if (updatedBlock) {
      updatedBlock.currentInput = element;
    }
  }

  /**
   * Calculates the node and offset when caret should be placed near element's end.
   * @param {HTMLElement} el - element to inspect
   */
  private resolveEndPositionNode(el: HTMLElement): { node: Node | null; offset: number } {
    const nodeToSet = $.getDeepestNode(el, true);

    if (nodeToSet instanceof HTMLElement && $.isNativeInput(nodeToSet)) {
      return {
        node: nodeToSet,
        offset: $.getContentLength(nodeToSet),
      };
    }

    const meaningfulTextNode = findLastMeaningfulTextNode(el);

    if (meaningfulTextNode) {
      return {
        node: meaningfulTextNode,
        offset: $.getContentLength(meaningfulTextNode),
      };
    }

    if (nodeToSet) {
      return {
        node: nodeToSet,
        offset: $.getContentLength(nodeToSet),
      };
    }

    return {
      node: null,
      offset: 0,
    };
  }

  /**
   * Set caret to the current input of current Block.
   * @param {HTMLElement} input - input where caret should be set
   * @param {string} position - position of the caret.
   *                            If default - leave default behaviour and apply offset if it's passed
   * @param {number} offset - caret offset regarding to the text node
   */
  public setToInput(input: HTMLElement, position: string = this.positions.DEFAULT, offset = 0): void {
    /**
     * A non-vertical caret placement resets the sticky vertical goal column.
     * Vertical navigation preserves the column via setToInputAtXPosition instead.
     */
    this.resetGoalColumn();

    const { currentBlock } = this.Blok.BlockManager;

    this.setCaretToInputPosition(input, position, offset);

    if (currentBlock) {
      currentBlock.currentInput = input;
    }
  }

  /**
   * Sets caret to a block at a specific X position (horizontal coordinate).
   * Used for Notion-style vertical navigation to preserve horizontal caret position.
   * @param block - Block to set caret in
   * @param targetX - Target X coordinate, or null to use start/end position
   * @param atFirstLine - If true, place caret on first line; if false, place on last line
   */
  public setToBlockAtXPosition(block: Block, targetX: number | null, atFirstLine: boolean): void {
    const { BlockManager, BlockSelection } = this.Blok;

    BlockSelection.clearSelection();

    if (!block.focusable && this.passBlockWithoutText(block)) {
      return;
    }
    if (!block.focusable) {
      window.getSelection()?.removeAllRanges();

      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      BlockSelection.selectBlock(block);
      BlockManager.currentBlock = block;

      return;
    }

    const element = this.findEdgeInput(block, atFirstLine);

    if (!element) {
      return;
    }

    if (targetX !== null) {
      setCaretAtXPosition(element, targetX, atFirstLine);
    } else {
      const position = atFirstLine ? this.positions.START : this.positions.END;

      this.setCaretToInputPosition(element, position, 0);
    }

    BlockManager.setCurrentBlockByChildNode(block.holder);
    const updatedBlock = BlockManager.currentBlock;
    if (updatedBlock) {
      updatedBlock.currentInput = element;
    }
  }

  /**
   * First or last input of the block that is not hidden inside it. A block's
   * inputs include its descendants', and an inactive tab or a collapsed toggle
   * hides some of them with the `hidden` class.
   * @param block - the block to search
   * @param first - true for the first input, false for the last
   */
  private findEdgeInput(block: Block, first: boolean): HTMLElement | undefined {
    const isVisible = (input: HTMLElement): boolean => this.isInputVisibleIn(block, input);
    const edge = first ? block.firstInput : block.lastInput;

    if (edge === undefined || isVisible(edge)) {
      return edge;
    }

    const visible = block.inputs.filter(isVisible);

    return first ? visible[0] : visible[visible.length - 1];
  }

  /**
   * Whether no `hidden` element inside the block hides the input.
   * @param block - the block that holds the input
   * @param input - one of the block's inputs
   */
  private isInputVisibleIn(block: Block, input: HTMLElement): boolean {
    const hiddenAncestor = input.closest('.hidden');

    return hiddenAncestor === null || hiddenAncestor === block.holder || !block.holder.contains(hiddenAncestor);
  }

  /**
   * The next or previous visible input of the block, from its current input.
   * A block's inputs include its children's, and a collapsed toggle hides those.
   * @param block - the block the caret is in
   * @param direction - 'next' or 'previous'
   */
  private visibleNeighbourInput(block: Block, direction: 'next' | 'previous'): HTMLElement | undefined {
    const neighbour = direction === 'next' ? block.nextInput : block.previousInput;

    if (neighbour === undefined || this.isInputVisibleIn(block, neighbour)) {
      return neighbour;
    }

    const { inputs, currentInputIndex } = block;
    const rest = direction === 'next'
      ? inputs.slice(currentInputIndex + 1)
      : inputs.slice(0, Math.max(currentInputIndex, 0)).reverse();

    return rest.find(input => this.isInputVisibleIn(block, input));
  }

  /**
   * The last input that belongs to the block itself, not to a child block.
   * @param block - the block to search
   */
  private ownLastInput(block: Block): HTMLElement | undefined {
    const own = block.inputs.filter(input =>
      input.closest('[data-blok-id]') === block.holder && this.isInputVisibleIn(block, input)
    );

    return own[own.length - 1];
  }

  /**
   * The parent of the current block when it is the line right above it: the
   * block is its parent's first child and the parent has text of its own (an
   * open toggle's title). Layout pieces (column, tab) never count.
   * @param currentBlock - the block the caret is leaving
   * @param previousBlock - the visible block above it in the flat order
   */
  private parentLineAbove(currentBlock: Block, previousBlock: Block | null): { block: Block; input: HTMLElement } | null {
    if (previousBlock === null || previousBlock.id !== currentBlock.parentId || previousBlock.tool.isLayout) {
      return null;
    }

    const input = this.ownLastInput(previousBlock);

    return input === undefined ? null : { block: previousBlock, input };
  }

  /**
   * Puts the caret in a given input of a block and makes the block current.
   * @param block - the block that holds the input
   * @param input - the input to land in
   * @param targetX - caret column to keep, or null for the input's end
   */
  private landInBlockInput(block: Block, input: HTMLElement, targetX: number | null): void {
    this.Blok.BlockSelection.clearSelection();

    if (targetX !== null) {
      setCaretAtXPosition(input, targetX, false);
    } else {
      this.setCaretToInputPosition(input, this.positions.END, 0);
    }

    this.Blok.BlockManager.setCurrentBlockByChildNode(block.holder);
    const updatedBlock = this.Blok.BlockManager.currentBlock;

    if (updatedBlock) {
      updatedBlock.currentInput = input;
    }
  }

  /**
   * Sets caret to an input at a specific X position (horizontal coordinate).
   * Used for Notion-style vertical navigation to preserve horizontal caret position.
   * @param input - Input element to set caret in
   * @param targetX - Target X coordinate, or null to use start/end position
   * @param atFirstLine - If true, place caret on first line; if false, place on last line
   */
  public setToInputAtXPosition(input: HTMLElement, targetX: number | null, atFirstLine: boolean): void {
    const { currentBlock } = this.Blok.BlockManager;

    if (targetX !== null) {
      setCaretAtXPosition(input, targetX, atFirstLine);
    } else {
      const position = atFirstLine ? this.positions.START : this.positions.END;

      this.setCaretToInputPosition(input, position, 0);
    }

    if (currentBlock) {
      currentBlock.currentInput = input;
    }
  }

  /**
   * Internal method to handle caret positioning within an input
   * @param input - the input element
   * @param position - position type (START, END, DEFAULT)
   * @param offset - character offset for DEFAULT position
   */
  private setCaretToInputPosition(input: HTMLElement, position: string, offset: number): void {
    if (position === this.positions.START) {
      this.setCaretToStart(input);

      return;
    }

    if (position === this.positions.END) {
      this.setCaretToEnd(input);

      return;
    }

    // DEFAULT position: use getNodeByOffset to find the correct node for the given offset
    // This properly handles multi-node content and clamps out-of-bounds offsets
    this.setCaretToOffset(input, offset);
  }

  /**
   * Sets caret to the start of an input
   * @param input - the input element
   */
  private setCaretToStart(input: HTMLElement): void {
    const nodeToSet = $.getDeepestNode(input, false);

    if (!nodeToSet) {
      return;
    }

    this.set(nodeToSet as HTMLElement, 0);
  }

  /**
   * Sets caret to the end of an input
   * @param input - the input element
   */
  private setCaretToEnd(input: HTMLElement): void {
    const nodeToSet = $.getDeepestNode(input, true);

    if (!nodeToSet) {
      return;
    }

    this.set(nodeToSet as HTMLElement, $.getContentLength(nodeToSet));
  }

  /**
   * Sets caret at a specific offset within an input
   * Falls back to end position if offset resolution fails
   * @param input - the input element
   * @param offset - the character offset
   */
  private setCaretToOffset(input: HTMLElement, offset: number): void {
    const { node, offset: nodeOffset } = $.getNodeByOffset(input, offset);

    if (node) {
      this.set(node as HTMLElement, nodeOffset);

      return;
    }

    // Fallback to end of input for empty inputs or when offset resolution fails
    this.setCaretToEnd(input);
  }

  /**
   * Creates Document Range and sets caret to the element with offset
   * @param {HTMLElement} element - target node.
   * @param {number} offset - offset
   */
  public set(element: HTMLElement, offset = 0): void {
    const scrollOffset = 30;
    const { top, bottom } = Selection.setCursor(element, offset);
    const { innerHeight } = window;

    /**
     * If new cursor position is not visible, scroll to it
     */
    if (top < 0) {
      window.scrollBy(0, top - scrollOffset);

      return;
    }

    if (bottom > innerHeight) {
      window.scrollBy(0, bottom - innerHeight + scrollOffset);
    }
  }

  /**
   * Set Caret to the last Block
   * If last block is not empty, append another empty block
   */
  public setToTheLastBlock(): void {
    const lastBlock = this.Blok.BlockManager.lastBlock;

    if (!lastBlock) {
      return;
    }

    /**
     * If last block is empty and it is an defaultBlock, set to that.
     * Otherwise, append new empty block and set to that
     */
    if (lastBlock.tool.isDefault && lastBlock.isEmpty) {
      this.setToBlock(lastBlock);
    } else {
      const newBlock = this.Blok.BlockManager.insertAtEnd();

      this.setToBlock(newBlock);
    }
  }

  /**
   * Extract content fragment of current Block from Caret position to the end of the Block
   */
  public extractFragmentFromCaretPosition(): void | DocumentFragment {
    const selection = Selection.get();

    if (!selection || !selection.rangeCount) {
      return;
    }

    const selectRange = selection.getRangeAt(0);
    const currentBlock = this.Blok.BlockManager.currentBlock;

    if (!currentBlock) {
      return;
    }

    const currentBlockInput = currentBlock.currentInput;

    selectRange.deleteContents();

    if (!currentBlockInput) {
      return;
    }

    if ($.isNativeInput(currentBlockInput)) {
      /**
       * If input is native text input we need to use it's value
       * Text before the caret stays in the input,
       * while text after the caret is returned as a fragment to be inserted after the block.
       */
      const input = currentBlockInput;
      const newFragment = document.createDocumentFragment();
      const selectionStart = input.selectionStart ?? 0;

      const inputRemainingText = input.value.substring(0, selectionStart);
      const fragmentText = input.value.substring(selectionStart);

      newFragment.textContent = fragmentText;
      input.value = inputRemainingText;

      return newFragment;
    }

    const range = selectRange.cloneRange();

    range.selectNodeContents(currentBlockInput);
    range.setStart(selectRange.endContainer, selectRange.endOffset);

    return range.extractContents();
  }

  /**
   * Set's caret to the next Block or Tool`s input
   * Before moving caret, we should check if caret position is at the end of Plugins node
   * Using {@link Dom#getDeepestNode} to get a last node and match with current selection
   * @param {boolean} force - pass true to skip check for caret position
   * @param {boolean} allowBlockCreation - when false, do NOT insert a trailing
   *   default block to exit the last non-default block. Arrow keys pass false so
   *   navigation never creates blocks (only Enter does), matching Notion; Tab and
   *   other callers keep the create-to-exit affordance.
   */
  public navigateNext(force = false, allowBlockCreation = true): boolean {
    /**
     * Horizontal navigation (ArrowRight / Tab) resets the sticky vertical goal
     * column so a subsequent vertical move starts from the caret's new position.
     */
    this.resetGoalColumn();

    const { BlockManager } = this.Blok;
    const { currentBlock, nextVisibleBlock: nextBlock } = BlockManager;

    if (currentBlock === undefined) {
      return false;
    }

    const { currentInput } = currentBlock;
    const nextInput = this.visibleNeighbourInput(currentBlock, 'next');
    const isAtEnd = currentInput !== undefined ? isCaretAtEndOfInput(currentInput) : undefined;

    /**
     * We should jump to the next block if:
     * - 'force' is true (Tab-navigation)
     * - caret is at the end of the current block
     * - block does not contain any inputs (e.g. to allow go next when Delimiter is focused)
     */
    const navigationAllowed = force || isAtEnd || !currentBlock.focusable;

    /** If next Tool`s input exists, focus on it. Otherwise set caret to the next Block */
    if (nextInput && navigationAllowed) {
      this.setToInput(nextInput, this.positions.START);

      return true;
    }

    /**
     * Horizontal navigation across a container boundary must NOT slide into a
     * sibling cell/column. When the next flat-array block belongs to the same
     * outermost container (e.g. a sibling column of the same column_list) but a
     * DIFFERENT DOM container than the current block, resolve to the block after
     * the whole container instead. Sibling blocks stacked in the SAME column
     * (same DOM container) keep their normal in-place move.
     */
    const resolveNextAcrossContainer = (): Block | null => {
      if (nextBlock === null || currentBlock.parentId === null) {
        return nextBlock;
      }

      const sameDomContainer = currentBlock.holder.parentElement !== null &&
        currentBlock.holder.parentElement === nextBlock.holder.parentElement;

      if (sameDomContainer) {
        return nextBlock;
      }

      const containerId = this.resolveContainerToExit(currentBlock.parentId);

      if (!this.shouldExitContainer(currentBlock, nextBlock, containerId)) {
        return nextBlock;
      }

      /**
       * Horizontal exit at a column boundary slides into the adjacent sibling
       * column's edge block (Notion parity) when one exists. Only at the OUTER
       * edge (no sibling column in the travel direction) does the caret escape
       * the whole column_list to the block after it.
       */
      const adjacentColumnBlock = this.findAdjacentColumnEdgeBlock(currentBlock, containerId, 'next');

      if (adjacentColumnBlock !== null) {
        return adjacentColumnBlock;
      }

      return this.findFirstBlockAfterParent(containerId);
    };

    const getBlockToNavigate = (): Block | null => {
      const resolvedNextBlock = resolveNextAcrossContainer();

      if (resolvedNextBlock !== null) {
        return resolvedNextBlock;
      }

      /**
       * This code allows to exit from the last non-initial tool:
       * https://github.com/codex-team/editor.js/issues/1103
       */

      /**
       * 1. If there is a last block and it is default, do nothing
       * 2. If there is a last block and it is non-default --> and caret not at the end <--, do nothing
       *    (https://github.com/codex-team/editor.js/issues/1414)
       */
      if (currentBlock.tool.isDefault || !navigationAllowed) {
        return null;
      }

      // The new block goes at the root, behind a modal that holds this one.
      const rootHolder = currentBlock.parentId === null
        ? undefined
        : BlockManager.getBlockById?.(this.resolveContainerToExit(currentBlock.parentId))?.holder;

      if (rootHolder !== undefined && this.leavesModal(currentBlock, rootHolder)) {
        return null;
      }

      /**
       * If there is no nextBlock, but currentBlock is not default,
       * insert new default block at the end and navigate to it — unless block
       * creation is disallowed (arrow keys), in which case navigation simply stops.
       */
      return allowBlockCreation ? BlockManager.insertAtEnd() : null;
    };

    const blockToNavigate = getBlockToNavigate();

    if (blockToNavigate !== null && navigationAllowed && !this.leavesModal(currentBlock, blockToNavigate.holder)) {
      this.setToBlock(blockToNavigate, this.positions.START);

      return true;
    }

    return false;
  }

  /**
   * Set's caret to the previous Tool`s input or Block
   * Before moving caret, we should check if caret position is start of the Plugins node
   * Using {@link Dom#getDeepestNode} to get a last node and match with current selection
   * @param {boolean} force - pass true to skip check for caret position
   */
  public navigatePrevious(force = false): boolean {
    /**
     * Horizontal navigation (ArrowLeft / Shift+Tab) resets the sticky vertical
     * goal column so a subsequent vertical move starts from the new position.
     */
    this.resetGoalColumn();

    const { currentBlock, previousVisibleBlock: previousBlock } = this.Blok.BlockManager;

    if (!currentBlock) {
      return false;
    }

    const { currentInput } = currentBlock;
    const previousInput = this.visibleNeighbourInput(currentBlock, 'previous');

    /**
     * We should jump to the previous block if:
     * - 'force' is true (Tab-navigation)
     * - caret is at the start of the current block
     * - block does not contain any inputs (e.g. to allow go back when Delimiter is focused)
     */
    const caretAtStart = currentInput !== undefined ? isCaretAtStartOfInput(currentInput) : undefined;
    const navigationAllowed = force || caretAtStart || !currentBlock.focusable;

    /** If previous Tool`s input exists, focus on it. Otherwise set caret to the previous Block */
    if (previousInput && navigationAllowed) {
      this.setToInput(previousInput, this.positions.END);

      return true;
    }

    /**
     * Horizontal navigation across a container boundary must NOT slide into a
     * sibling cell/column. When the previous flat-array block belongs to the
     * same outermost container (e.g. a sibling column of the same column_list)
     * but a DIFFERENT DOM container, resolve to the block before the whole
     * container instead. Sibling blocks stacked in the SAME column keep their
     * normal in-place move.
     */
    const parentLine = this.parentLineAbove(currentBlock, previousBlock);

    if (parentLine !== null && navigationAllowed) {
      this.resetGoalColumn();
      this.landInBlockInput(parentLine.block, parentLine.input, null);

      return true;
    }

    const resolvePreviousAcrossContainer = (): Block | null => {
      if (previousBlock === null || currentBlock.parentId === null) {
        return previousBlock;
      }

      const sameDomContainer = currentBlock.holder.parentElement !== null &&
        currentBlock.holder.parentElement === previousBlock.holder.parentElement;

      if (sameDomContainer) {
        return previousBlock;
      }

      const containerId = this.resolveContainerToExit(currentBlock.parentId);

      if (!this.shouldExitContainer(currentBlock, previousBlock, containerId)) {
        return previousBlock;
      }

      /**
       * Horizontal exit at a column boundary slides into the adjacent sibling
       * column's edge block (Notion parity) when one exists. Only at the OUTER
       * edge (no sibling column in the travel direction) does the caret escape
       * the whole column_list to the block before it.
       */
      const adjacentColumnBlock = this.findAdjacentColumnEdgeBlock(currentBlock, containerId, 'previous');

      if (adjacentColumnBlock !== null) {
        return adjacentColumnBlock;
      }

      return this.findFirstBlockBeforeParent(containerId);
    };

    const blockToNavigate = resolvePreviousAcrossContainer();

    if (blockToNavigate !== null && navigationAllowed) {
      this.setToBlock(blockToNavigate, this.positions.END);

      return true;
    }

    return false;
  }

  /**
   * Helper method to navigate to a target block.
   * If target is focusable, sets caret to it; otherwise selects it.
   * @param targetBlock - Block to navigate to (or null)
   * @param atFirstLine - If true, place caret at first line; if false, at last line
   * @returns {boolean} - true if navigation occurred
   */
  private navigateToBlock(targetBlock: Block | null, atFirstLine: boolean): boolean {
    if (targetBlock === null) {
      return false;
    }

    const { BlockManager, BlockSelection } = this.Blok;
    const from = BlockManager.currentBlock;

    if (from !== undefined && this.leavesModal(from, targetBlock.holder)) {
      return false;
    }

    BlockSelection.clearSelection();

    if (targetBlock.focusable) {
      this.setToBlockAtXPosition(targetBlock, null, atFirstLine);
    } else if (!this.passBlockWithoutText(targetBlock)) {
      BlockSelection.selectBlock(targetBlock);
      BlockManager.currentBlock = targetBlock;
    }

    return true;
  }

  /**
   * Navigates to the next block using vertical (Arrow Down) navigation.
   * Implements Notion-style behavior: line-by-line within block, then jump to next block.
   * Preserves horizontal caret position when moving between blocks.
   * @param allowBlockCreation - whether the last block may append a new one
   * @param appendAfterContainer - whether leaving a container that ends the document appends a block
   * @returns {boolean} - true if navigation to next block occurred
   */
  public navigateVerticalNext(allowBlockCreation = true, appendAfterContainer = true): boolean {
    const { BlockManager } = this.Blok;
    const { currentBlock, nextVisibleBlock: nextBlock } = BlockManager;

    if (currentBlock === undefined) {
      return false;
    }

    /**
     * For non-focusable blocks (images, embeds, contentless), navigate to next block
     */
    if (!currentBlock.focusable) {
      return this.navigateToBlock(this.neighbourInLayout(currentBlock, nextBlock, 'next'), true);
    }

    /**
     * For empty blocks, jump immediately to the next block
     */
    if (currentBlock.isEmpty) {
      return this.navigateToBlock(nextBlock, true);
    }

    const { currentInput } = currentBlock;

    /**
     * Check if caret is at the last line - if not, let browser handle line navigation
     */
    const isAtLastLine = currentInput !== undefined ? isCaretAtLastLine(currentInput) : true;

    if (!isAtLastLine) {
      return false;
    }

    /**
     * Use the sticky goal column: capture the X on the first vertical move of a
     * streak, then reuse it for every subsequent consecutive vertical move so the
     * caret keeps its intended column instead of drifting toward shorter lines.
     */
    const caretX = this.resolveGoalColumnX();

    /**
     * Navigate to next input within the block first
     */
    const nextInput = this.visibleNeighbourInput(currentBlock, 'next');

    if (nextInput) {
      this.setToInputAtXPosition(nextInput, caretX, true);

      return true;
    }

    /**
     * If both blocks share the same DOM container (e.g., same table cell),
     * navigate directly to the next block instead of exiting the table.
     */
    if (nextBlock !== null && currentBlock.parentId !== null &&
        currentBlock.holder.parentElement !== null &&
        currentBlock.holder.parentElement === nextBlock.holder.parentElement) {
      this.setToBlockAtXPosition(nextBlock, caretX, true);

      return true;
    }

    /**
     * If current block is inside a container (has parentId), check if we should
     * exit the whole container. This handles:
     * 1. nextBlock is in a different cell/column of the same container → skip to
     *    the block after the container (never slide into a sibling column)
     * 2. nextBlock is null (last block in flat list) → container is at the end
     */
    const containerToExit = currentBlock.parentId !== null
      ? this.resolveContainerToExit(currentBlock.parentId)
      : null;

    if (containerToExit !== null && this.shouldExitContainer(currentBlock, nextBlock, containerToExit)) {
      const blockAfterContainer = this.findFirstBlockAfterParent(containerToExit);
      const landing = blockAfterContainer?.holder ?? BlockManager.getBlockById?.(containerToExit)?.holder;

      if (landing !== undefined && this.leavesModal(currentBlock, landing)) {
        return false;
      }

      if (blockAfterContainer !== null) {
        this.setToBlockAtXPosition(blockAfterContainer, caretX, true);

        return true;
      }

      if (!appendAfterContainer) {
        return false;
      }

      // No block after the container — create one
      const newBlock = BlockManager.insertAtEnd();

      this.setToBlock(newBlock, this.positions.START);

      return true;
    }

    /**
     * Navigate to next block, preserving horizontal position
     */
    if (nextBlock !== null) {
      if (this.leavesModal(currentBlock, nextBlock.holder)) {
        return false;
      }
      this.setToBlockAtXPosition(nextBlock, caretX, true);

      return true;
    }

    /**
     * At the last block - check if we should create a new block
     */
    const isAtEnd = currentInput !== undefined ? isCaretAtEndOfInput(currentInput) : true;

    if (allowBlockCreation && !currentBlock.tool.isDefault && isAtEnd) {
      const newBlock = BlockManager.insertAtEnd();

      this.setToBlock(newBlock, this.positions.START);

      return true;
    }

    return false;
  }

  /**
   * Navigates to the previous block using vertical (Arrow Up) navigation.
   * Implements Notion-style behavior: line-by-line within block, then jump to previous block.
   * Preserves horizontal caret position when moving between blocks.
   * @returns {boolean} - true if navigation to previous block occurred
   */
  public navigateVerticalPrevious(): boolean {
    const { BlockManager } = this.Blok;
    const { currentBlock, previousVisibleBlock: previousBlock } = BlockManager;

    if (currentBlock === undefined) {
      return false;
    }

    const parentLine = this.parentLineAbove(currentBlock, previousBlock);

    /**
     * An empty or non-focusable block too: the parent's title is its line above.
     */
    if (parentLine !== null && (!currentBlock.focusable || currentBlock.isEmpty)) {
      this.landInBlockInput(parentLine.block, parentLine.input, null);

      return true;
    }

    /**
     * For non-focusable blocks (images, embeds, contentless), navigate to previous block
     */
    if (!currentBlock.focusable) {
      // No caret column in a selected non-focusable block: land at the title end.
      const target = this.neighbourInLayout(currentBlock, previousBlock, 'previous');

      return target === null ? this.toPageTitle(null) : this.navigateToBlock(target, false);
    }

    /**
     * For empty blocks, jump immediately to the previous block
     */
    if (currentBlock.isEmpty) {
      return previousBlock === null ? this.toPageTitle(this.resolveGoalColumnX()) : this.navigateToBlock(previousBlock, false);
    }

    const { currentInput } = currentBlock;

    /**
     * Check if caret is at the first line - if not, let browser handle line navigation
     */
    const isAtFirstLine = currentInput !== undefined ? isCaretAtFirstLine(currentInput) : true;

    if (!isAtFirstLine) {
      return false;
    }

    /**
     * Use the sticky goal column (see navigateVerticalNext): the X is captured
     * once on the first vertical move and reused on consecutive moves, so the
     * caret keeps its column when passing UP through shorter lines.
     */
    const caretX = this.resolveGoalColumnX();

    /**
     * Navigate to previous input within the block first
     */
    const previousInput = this.visibleNeighbourInput(currentBlock, 'previous');

    if (previousInput) {
      this.setToInputAtXPosition(previousInput, caretX, false);

      return true;
    }

    if (parentLine !== null) {
      this.landInBlockInput(parentLine.block, parentLine.input, caretX);

      return true;
    }

    /**
     * If both blocks share the same DOM container (e.g., same table cell),
     * navigate directly to the previous block instead of exiting the container.
     * Symmetric to navigateVerticalNext — without this guard, ArrowUp from the
     * first child of a callout/toggle/table cell would silently escape the
     * container even though a sibling block sits right above it in the same
     * DOM container.
     */
    if (previousBlock !== null && currentBlock.parentId !== null &&
        currentBlock.holder.parentElement !== null &&
        currentBlock.holder.parentElement === previousBlock.holder.parentElement) {
      this.setToBlockAtXPosition(previousBlock, caretX, false);

      return true;
    }

    /**
     * If current block is inside a container, the "previous block" in the flat
     * array may belong to a DIFFERENT cell/column of the SAME container (e.g., a
     * sibling column of the same column_list). Navigating to it would jump
     * across the layout, which Notion-style navigation should treat as exiting
     * the WHOLE container UP — past the column_list, not into a sibling column.
     */
    const containerToExit = currentBlock.parentId !== null
      ? this.resolveContainerToExit(currentBlock.parentId)
      : null;

    if (containerToExit !== null && this.shouldExitContainer(currentBlock, previousBlock, containerToExit)) {
      const blockBeforeContainer = this.findFirstBlockBeforeParent(containerToExit);

      if (blockBeforeContainer !== null) {
        this.setToBlockAtXPosition(blockBeforeContainer, caretX, false);

        return true;
      }

      // No block before container — we're at the top of the document.
      return this.toPageTitle(caretX);
    }

    /**
     * Navigate to previous block, preserving horizontal position
     */
    if (previousBlock !== null) {
      this.setToBlockAtXPosition(previousBlock, caretX, false);

      return true;
    }

    return this.toPageTitle(caretX);
  }

  /**
   * The block a vertical move from a block with no text goes to. Like a move
   * from text, it never slides into a sibling column or table cell: it leaves
   * the whole layout. A plain arrow passes such blocks, so without this one
   * press from text could end in the next column (RULES E30).
   * @param block - the block with no text
   * @param neighbour - its flat-order neighbour in the move direction
   * @param direction - the move direction
   */
  private neighbourInLayout(block: Block, neighbour: Block | null, direction: 'next' | 'previous'): Block | null {
    if (block.parentId === null || neighbour === null) {
      return neighbour;
    }
    if (block.holder.parentElement !== null && block.holder.parentElement === neighbour.holder.parentElement) {
      return neighbour;
    }
    const containerId = this.resolveContainerToExit(block.parentId);

    if (!this.shouldExitContainer(block, neighbour, containerId)) {
      return neighbour;
    }

    return direction === 'next'
      ? this.findFirstBlockAfterParent(containerId)
      : this.findFirstBlockBeforeParent(containerId);
  }

  /** ArrowUp past the first block lands in the page title, when there is one. */
  private toPageTitle(caretX: number | null): boolean {
    if (!this.Blok.PageTitle?.isEnabled || this.Blok.ReadOnly.isEnabled) {
      return false;
    }
    this.Blok.BlockSelection.clearSelection();
    this.Blok.PageTitle.focusAtX(caretX);

    return true;
  }

  /**
   * Find the first block before a parent block (e.g., a table) — the block
   * sitting immediately above the parent in the flat block array.
   */
  private findFirstBlockBeforeParent(parentBlockId: string): Block | null {
    const { BlockManager } = this.Blok;
    const blocks = BlockManager.blocks;
    const parentIndex = blocks.findIndex(b => b.id === parentBlockId);

    if (parentIndex <= 0) {
      return null;
    }

    const getBlock = (id: string): Block | undefined => BlockManager.getBlockById?.(id);

    return blocks
      .slice(0, parentIndex)
      .reverse()
      .find(block => !isHiddenInTree(block, getBlock)) ?? null;
  }

  /**
   * Whether `target` is out of reach from `block`: outside a modal dialog that
   * holds `block` (a center peek, a full-screen table) or outside the row page
   * panel that holds it (a side peek is not modal, but the caret stays in it),
   * or not drawn at all (a full row page hides the rest of the document with CSS).
   * @param block - the block the caret is in
   * @param target - where the caret would go
   */
  private leavesModal(block: Block, target: HTMLElement): boolean {
    const modal = block.holder.closest('[aria-modal="true"], [data-blok-database-drawer]');

    if (modal !== null && !modal.contains(target)) {
      return true;
    }

    // jsdom has no checkVisibility; there the target counts as drawn.
    return typeof target.checkVisibility === 'function' && !target.checkVisibility();
  }

  /**
   * Find the first block after a parent container by scanning the flat block
   * array and skipping every block that belongs to the container's subtree.
   *
   * The container may be a single-level nest (table cell) or a multi-level nest
   * (column_list > column > block). A block belongs to the container when the
   * container's id appears anywhere on its ancestor chain, so blocks nested two
   * levels deep (a paragraph inside a column inside the column_list) are skipped
   * too — without that, ArrowDown/ArrowRight would land back inside the layout.
   */
  private findFirstBlockAfterParent(parentBlockId: string): Block | null {
    const { BlockManager } = this.Blok;
    const blocks = BlockManager.blocks;
    const parentIndex = blocks.findIndex(b => b.id === parentBlockId);

    if (parentIndex === -1) {
      return null;
    }

    return blocks
      .slice(parentIndex + 1)
      .find(b => !this.isWithinContainer(b, parentBlockId)) ?? null;
  }

  /**
   * On HORIZONTAL navigation that would exit a column, return the edge block of
   * the adjacent sibling column instead of leaving the whole column_list. Climbs
   * to the column wrapper (the ancestor whose own parent IS the container), finds
   * the sibling column in the travel direction, and returns that sibling's first
   * (next) or last (previous) child block.
   *
   * Returns null when there is no adjacent sibling column, or when the nest is a
   * single-level container (e.g. a table cell, whose block.parentId already
   * equals the container) — those keep exiting via findFirstBlock(After|Before)Parent.
   * @param currentBlock - the block the caret is leaving
   * @param containerId - outermost container resolved for currentBlock
   * @param direction - 'next' for ArrowRight, 'previous' for ArrowLeft
   */
  private findAdjacentColumnEdgeBlock(
    currentBlock: Block,
    containerId: string,
    direction: 'next' | 'previous'
  ): Block | null {
    const getBlockById = this.Blok.BlockManager.getBlockById?.bind(this.Blok.BlockManager);

    if (getBlockById === undefined || currentBlock.parentId === null) {
      return null;
    }

    // Climb to the column wrapper: the ancestor whose parent IS the container.
    const climbToColumn = (blockId: string): Block | undefined => {
      const candidate = getBlockById(blockId);

      if (candidate === undefined || candidate.parentId === null || candidate.parentId === containerId) {
        return candidate;
      }

      return climbToColumn(candidate.parentId);
    };

    const column = climbToColumn(currentBlock.parentId);

    // Genuine two-level nest only. A single-level nest (table cell) has
    // column.parentId !== containerId here, so it is rejected and keeps exiting.
    if (column === undefined || column.parentId !== containerId) {
      return null;
    }

    const columns = this.Blok.BlockManager.blocks.filter(block => block.parentId === containerId);
    const ownIndex = columns.findIndex(candidate => candidate.id === column.id);
    const sibling = columns[direction === 'next' ? ownIndex + 1 : ownIndex - 1];

    if (sibling === undefined) {
      return null;
    }

    const siblingChildren = this.Blok.BlockManager.blocks.filter(block => block.parentId === sibling.id);

    return direction === 'next'
      ? (siblingChildren[0] ?? null)
      : (siblingChildren[siblingChildren.length - 1] ?? null);
  }

  /**
   * Resolves the outermost container block that a nested block should exit when
   * vertical/horizontal navigation crosses out of it.
   *
   * For a single-level nest (table cell) this is just `parentId`. For a
   * multi-level nest (a block inside a `column`, the column inside a
   * `column_list`) we must climb to the `column_list` so navigation exits the
   * WHOLE layout instead of sliding into the sibling column. We climb the
   * parentId chain to the topmost ancestor block that is still resolvable;
   * when the immediate parent block is not registered (as in the table case),
   * the parentId itself is the container to exit.
   * @param parentId - immediate parentId of the navigating block
   */
  private resolveContainerToExit(parentId: string): string {
    const getBlockById = this.Blok.BlockManager.getBlockById?.bind(this.Blok.BlockManager);

    if (getBlockById === undefined) {
      return parentId;
    }

    const parent = getBlockById(parentId);

    if (parent === undefined || parent.parentId === null) {
      return parentId;
    }

    return this.resolveContainerToExit(parent.parentId);
  }

  /**
   * Whether `block` lives inside the container identified by `containerId`,
   * i.e. the container appears anywhere on the block's parentId chain. Used to
   * decide when a flat-array neighbour belongs to the same layout we are
   * exiting (e.g. a sibling column of the same column_list).
   * @param block - candidate block to test
   * @param containerId - id of the container to test against
   */
  private isWithinContainer(block: Block, containerId: string): boolean {
    const ancestorId = block.parentId;

    if (ancestorId === null) {
      return false;
    }

    if (ancestorId === containerId) {
      return true;
    }

    const getBlockById = this.Blok.BlockManager.getBlockById?.bind(this.Blok.BlockManager);

    if (getBlockById === undefined) {
      return false;
    }

    const ancestor = getBlockById(ancestorId);

    if (ancestor === undefined) {
      return false;
    }

    return this.isWithinContainer(ancestor, containerId);
  }

  /**
   * Decides whether navigating from a nested `currentBlock` to its flat-array
   * neighbour `candidate` should be treated as exiting the whole container
   * rather than an in-place caret move. True when:
   * - there is no neighbour (the layout is at the document edge), or
   * - the neighbour belongs to the SAME outermost container subtree (e.g. a
   *   sibling column of the same column_list), or
   * - the neighbour IS the container itself (an ancestor of the current block).
   *
   * Same-DOM-container sibling moves are handled earlier by the fast path and
   * never reach this check.
   * @param currentBlock - the block the caret is leaving
   * @param candidate - the flat-array neighbour caret would move to
   * @param containerId - outermost container resolved for currentBlock
   */
  private shouldExitContainer(currentBlock: Block, candidate: Block | null, containerId: string): boolean {
    if (currentBlock.parentId === null) {
      return false;
    }

    if (candidate === null) {
      return true;
    }

    if (candidate.id === containerId) {
      return true;
    }

    /**
     * Both blocks sit in the same layout piece (one column, one tab): the move
     * stays in that piece even when their DOM containers differ, as when one of
     * them is inside a toggle.
     */
    const ownLayout = this.findLayoutAncestorId(currentBlock);

    if (ownLayout !== null && ownLayout === this.findLayoutAncestorId(candidate)) {
      return false;
    }

    return this.isWithinContainer(candidate, containerId);
  }

  /**
   * Id of the nearest ancestor whose tool is a layout piece (`isLayout`:
   * column, tab), or null when there is none. Cycle-safe.
   * @param block - the block to start from (not itself checked)
   */
  private findLayoutAncestorId(block: Block): string | null {
    const { BlockManager } = this.Blok;
    const seen = new Set<string>([block.id]);
    const walk = (parentId: string | null): string | null => {
      if (parentId === null || seen.has(parentId)) {
        return null;
      }
      seen.add(parentId);

      const parent = BlockManager.getBlockById?.(parentId);

      if (parent === undefined) {
        return null;
      }

      return parent.tool.isLayout ? parent.id : walk(parent.parentId);
    };

    return walk(block.parentId);
  }

  /**
   * Inserts shadow element after passed element where caret can be placed
   * @param {Element} element - element after which shadow caret should be inserted
   */
  public createShadow(element: Element): void {
    const shadowCaret = document.createElement('span');

    shadowCaret.setAttribute(Caret.DATA_ATTR.shadowCaret, '');
    shadowCaret.setAttribute('data-blok-testid', 'shadow-caret');
    element.insertAdjacentElement('beforeend', shadowCaret);
  }

  /**
   * Restores caret position
   * @param {HTMLElement} element - element where caret should be restored
   */
  public restoreCaret(element: HTMLElement): void {
    const shadowCaret = element.querySelector('[data-blok-testid="shadow-caret"]');

    if (!shadowCaret) {
      return;
    }

    /**
     * After we set the caret to the required place
     * we need to clear shadow caret
     *
     * - make new range
     * - select shadowed span
     * - use extractContent to remove it from DOM
     */
    const sel = new Selection();

    sel.expandToTag(shadowCaret as HTMLElement);

    const newRange = document.createRange();

    newRange.selectNode(shadowCaret);
    newRange.extractContents();
  }

  /**
   * Inserts passed content at caret position
   * @param {string} content - content to insert
   */
  public insertContentAtCaretPosition(content: string): void {
    const fragment = document.createDocumentFragment();
    const wrapper = document.createElement('div');
    const selection = Selection.get();
    const range = Selection.range;

    if (!selection || !range) {
      return;
    }

    wrapper.innerHTML = content;

    Array.from(wrapper.childNodes).forEach((child: Node) => fragment.appendChild(child));

    /**
     * If there is no child node, append empty one
     */
    if (fragment.childNodes.length === 0) {
      fragment.appendChild(new Text());
    }

    const lastChild = fragment.lastChild as ChildNode;

    range.deleteContents();
    range.insertNode(fragment);

    /**
     * An emptied editable keeps the browser's placeholder <br>. Native typing
     * replaces it; insertNode does not, and a kept <br> is a forced line break
     * (the slash-search placeholder dropped onto a second line).
     * A trailing <br> right after text never draws its own line, so only that one goes.
     */
    const trailingBreak = lastChild.nextSibling;

    if (
      trailingBreak instanceof HTMLBRElement &&
      trailingBreak.nextSibling === null &&
      lastChild.nodeName !== 'BR' &&
      (lastChild.textContent ?? '').length > 0
    ) {
      trailingBreak.remove();
    }

    /** Cross-browser caret insertion */
    const newRange = document.createRange();

    /**
     * The caret offset is a character count, so it must sit in a text node.
     * On an element it counts children: nested marks like <s><u>x</u></s> throw IndexSizeError.
     */
    const deepest = $.getDeepestNode(lastChild, true);
    const nodeToSetCaret = deepest?.nodeType === Node.TEXT_NODE ? deepest : null;

    if (nodeToSetCaret !== null && nodeToSetCaret.textContent !== null) {
      newRange.setStart(nodeToSetCaret, nodeToSetCaret.textContent.length);
    }

    selection.removeAllRanges();
    selection.addRange(newRange);
  }
}
