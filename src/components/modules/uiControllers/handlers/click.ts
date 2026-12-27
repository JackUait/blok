import type { BlokModules } from '../../../../types-internal/blok-modules';
import { DATA_ATTR } from '../../../constants/data-attributes';
import { Dom as $ } from '../../../dom';
import { SelectionUtils as Selection } from '../../../selection/index';
import { editorClickLayer, isPlainPress } from '../../../utils/click-layer';

/**
 * Dependencies for the click handler
 */
export interface ClickHandlerDependencies {
  Blok: BlokModules;
  nodes: {
    holder: HTMLElement;
    redactor: HTMLElement;
  };
}

/**
 * Analyzes the click context to determine what was clicked and where
 *
 * @param deps - Dependencies including Blok modules and DOM nodes
 * @param event - The click event
 * @returns Object containing analysis of the click context
 */
export const analyzeClickContext = (
  deps: ClickHandlerDependencies,
  event: MouseEvent
): {
  target: HTMLElement;
  clickedInsideOfBlok: boolean;
  clickedInsideRedactor: boolean;
  clickedInsideToolbar: boolean;
  clickedInsideInlineToolbar: boolean;
  clickedInsideBlokSurface: boolean;
  doNotProcess: boolean;
  shouldClearCurrentBlock: boolean;
} => {
  const { Blok, nodes } = deps;
  const target = event.target as HTMLElement;
  const clickedInsideOfBlok = nodes.holder.contains(target) || Selection.isAtBlok;
  const clickedInsideRedactor = nodes.redactor.contains(target);
  const clickedInsideToolbar = Blok.Toolbar.contains(target);
  const clickedInsideInlineToolbar = Blok.InlineToolbar.containsNode(target);
  const clickedInsideBlokSurface = clickedInsideOfBlok || clickedInsideToolbar;

  /**
   * Check if click is on Block Settings, Settings Toggler, or Plus Button
   * These elements have their own click handlers and should not trigger default behavior
   */
  const isClickedInsideBlockSettings = Blok.BlockSettings.contains(target);
  const isClickedInsideBlockSettingsToggler = Blok.Toolbar.nodes.settingsToggler?.contains(target) ?? false;
  const isClickedInsidePlusButton = Blok.Toolbar.nodes.plusButton?.contains(target) ?? false;
  const isClickedInsidePhoneTools = target instanceof Element && target.closest(`[${DATA_ATTR.mobileBar}], [${DATA_ATTR.phoneBlockMenu}]`) !== null;
  const doNotProcess = isClickedInsideBlockSettings || isClickedInsideBlockSettingsToggler || isClickedInsidePlusButton || isClickedInsidePhoneTools;

  const shouldClearCurrentBlock = !clickedInsideBlokSurface || (!clickedInsideRedactor && !clickedInsideToolbar);

  return {
    target,
    clickedInsideOfBlok,
    clickedInsideRedactor,
    clickedInsideToolbar,
    clickedInsideInlineToolbar,
    clickedInsideBlokSurface,
    doNotProcess,
    shouldClearCurrentBlock,
  };
}

/**
 * RULES E20: a plain press on the box of a block that is already selected
 * keeps the whole selection, so the set can be dragged.
 * @param deps - Blok modules and DOM nodes
 * @param event - the press
 */
const pressKeepsSelection = (deps: ClickHandlerDependencies, event: MouseEvent): boolean => {
  if (!isPlainPress(event)) {
    return false;
  }
  const layer = editorClickLayer(deps.nodes.redactor, (node) => deps.Blok.BlockManager.getBlockByChildNode(node), event);

  return layer.kind === 'box' && layer.selects && layer.block.selected;
};

/**
 * Creates a document click handler
 *
 * Responsibilities:
 * - Clear current block when clicking outside editor
 * - Clear block selection
 * - Close inline toolbar
 *
 * @param deps - Dependencies including Blok modules and DOM nodes
 * @returns Event handler function for document click events
 */
export const createDocumentClickedHandler = (
  deps: ClickHandlerDependencies
): ((event: MouseEvent) => void) => {
  return (event: MouseEvent): void => {
    /**
     * Sometimes we emulate click on some UI elements, for example by Enter on Block Settings button
     * We don't need to handle such events, because they handled in other place.
     */
    if (!event.isTrusted) {
      return;
    }

    const { Blok } = deps;
    const context = analyzeClickContext(deps, event);

    /**
     * A click places a new caret, so any sticky vertical-navigation goal column
     * from prior ArrowUp/Down must be discarded.
     */
    if (context.clickedInsideRedactor) {
      Blok.Caret.resetGoalColumn();
    }

    /**
     * Don't clear current block when clicking on settings toggler, plus button, or inside block settings
     * These elements need the current block to function properly
     */
    if (context.shouldClearCurrentBlock && !context.doNotProcess) {
      /**
       * Clear pointer on BlockManager
       *
       * Current page might contain several instances
       * Click between instances MUST clear focus, pointers
       *
       * Note: We do NOT close the toolbar here - it should remain visible
       * so users can continue interacting with the editor even after clicking outside
       */
      Blok.BlockManager.unsetCurrentBlock();
    }

    /**
     * Clear Selection if user clicked somewhere
     * But preserve selection when clicking on block settings toggler or inside block settings
     * to allow multi-block operations like conversion.
     * Also preserve selection when Shift is held (additive Shift+drag rubber band selection).
     */
    if (!context.doNotProcess && !event.shiftKey && !pressKeepsSelection(deps, event)) {
      Blok.BlockSelection.clearSelection(event);
    }

    const editable = context.target instanceof Element
      ? context.target.closest('[contenteditable]')
      : null;
    const selectsEditorText = context.clickedInsideRedactor &&
      editable instanceof HTMLElement && $.isContentEditable(editable) &&
      !Blok.InlineToolbar.hasNestedPopoverOpen && !Blok.InlineToolbar.hasDirectMenuOpen;

    // Text presses may retain the range; SelectionController reconciles it after the gesture.
    if (Blok.InlineToolbar.opened && !context.clickedInsideInlineToolbar && !selectsEditorText) {
      Blok.InlineToolbar.close();
    }
  };
}
