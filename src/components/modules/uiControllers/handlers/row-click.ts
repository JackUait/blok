import type { BlokModules } from '../../../../types-internal/blok-modules';
import { DATA_ATTR } from '../../../constants/data-attributes';
import { getCaretPositionFromPoint } from '../../../utils/caret/navigation';
import { editorClickLayer } from '../../../utils/click-layer';

/**
 * The shown input on the clicked row: the one whose box spans `y`, else the
 * last one above it, else the first.
 * @param allInputs - the block's inputs
 * @param y - the click's client y
 */
const inputOnRow = (allInputs: HTMLElement[], y: number): HTMLElement | undefined => {
  // A hidden input (a closed tab's) has an empty box at 0,0, so it would always
  // be "above" the click. Engines without checkVisibility() count it as shown.
  const inputs = allInputs.filter((input) => typeof input.checkVisibility !== 'function' || input.checkVisibility());
  const spanning = inputs.find((input) => {
    const rect = input.getBoundingClientRect();

    return y >= rect.top && y <= rect.bottom;
  });

  return spanning ?? inputs.filter((input) => input.getBoundingClientRect().top <= y).at(-1) ?? inputs[0];
};

/**
 * A click in the editor's empty area beside a block's row puts the caret at
 * the end of that row's line, as in Notion (U179). The browser would drop the
 * caret there, since the point is in no input. A click outside the editor is
 * the host page's, so it is left alone.
 * @param blok - Blok modules
 * @param redactor - the editor surface
 * @param event - the click
 * @returns true when the caret was placed
 */
export const placeCaretBesideRow = (blok: BlokModules, redactor: HTMLElement, event: MouseEvent): boolean => {
  const target = event.target;

  if (
    !(target instanceof Element)
    || event.button !== 0
    || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey
    || blok.ReadOnly.isEnabled
    || blok.BlockSelection.anyBlockSelected
    || !redactor.contains(target)
    || target.closest(`[${DATA_ATTR.elementContent}]`) !== null
    // The toolbar is mounted inside the hovered block's holder. A caret moved
    // on a + click would leave the block + just made, and close a menu that
    // closes on focus moving away (the mobile toolbox).
    || target.closest(`[${DATA_ATTR.toolbar}]`) !== null
  ) {
    return false;
  }

  const selection = window.getSelection();

  // A drag over the empty area may have selected text.
  if (selection !== null && selection.rangeCount > 0 && !selection.isCollapsed) {
    return false;
  }

  // A click on a block's box is the block's (RULES E2, E11, E12), never a caret beside it.
  if (editorClickLayer(redactor, (node) => blok.BlockManager.getBlockByChildNode(node), event).kind === 'box') {
    return false;
  }

  const holder = target.closest(`[${DATA_ATTR.id}]`);
  const block = holder === null ? undefined : blok.BlockManager.getBlockByChildNode(holder);

  if (block === undefined || block.holder !== holder) {
    return false;
  }

  const input = inputOnRow(block.inputs, event.clientY);

  if (input === undefined || !input.isConnected) {
    return false;
  }

  const rect = input.getBoundingClientRect();
  const style = window.getComputedStyle(input);
  // The text lines sit inside the padding. A point in the padding hit-tests to
  // offset 0 in Chrome, so the clamp keeps y on the first or last line.
  const top = rect.top + (parseFloat(style.paddingTop) || 0) + 1;
  const bottom = rect.bottom - (parseFloat(style.paddingBottom) || 0) - 1;
  // Just inside the input's right edge, on the clicked line: the nearest caret there is that line's end.
  const point = getCaretPositionFromPoint(rect.right - 1, Math.min(Math.max(event.clientY, top), Math.max(top, bottom)));

  if (point === null || !input.contains(point.node) || selection === null) {
    blok.Caret.setToInput(input, blok.Caret.positions.END);

    return true;
  }

  input.focus({ preventScroll: true });
  selection.collapse(point.node, point.offset);
  blok.BlockManager.setCurrentBlockByChildNode(input);

  return true;
};
