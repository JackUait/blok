import { Dom as dom$ } from '../../dom';
import { rangeAtTextOffsets, textOffsetOf } from '../../utils/caret/selection';

/** A block, from inside the editor or from the public API. */
interface PlacedBlock { id: string; holder: HTMLElement }

/**
 * Where a paste was made, read in its event. Kept as a block id and a text
 * offset, not as nodes: the block can be re-rendered while the pipeline loads.
 */
export interface PastePlace {
  blockId: string | undefined;
  /** Index of the input the caret was in, or null when it was in none. */
  inputIndex: number | null;
  /** Text offsets of the selection in that input; equal for a caret. */
  offset: number;
  endOffset: number;
  /**
   * The selection itself. It follows edits made during the load, so it is
   * used while its own nodes are still in that input.
   */
  range: Range | null;
  startNode: Node | null;
  endNode: Node | null;
}

/**
 * A block's inputs, read from its DOM: a block re-rendered during the load can
 * still list its old ones.
 * @param block - the block
 */
const inputsOf = (block: PlacedBlock | undefined): HTMLElement[] => (block?.holder instanceof HTMLElement ? dom$.findAllInputs(block.holder) : []);

/**
 * @param block - the block the paste is made in
 * @param range - the selection, or null when there is none
 */
export const placeIn = (block: PlacedBlock | undefined, range: Range | null): PastePlace => {
  const inputs = inputsOf(block);
  const inputIndex = range === null ? -1 : inputs.findIndex(input => input.contains(range.startContainer));
  const input = inputs[inputIndex];

  if (range === null || input === undefined) {
    return { blockId: block?.id, inputIndex: null, offset: 0, endOffset: 0, range: null, startNode: null, endNode: null };
  }

  const offset = textOffsetOf(input, range.startContainer, range.startOffset);
  // A selection that runs past this input is kept up to the input's end.
  const endOffset = input.contains(range.endContainer) ? textOffsetOf(input, range.endContainer, range.endOffset) : (input.textContent ?? '').length;

  return {
    blockId: block?.id,
    inputIndex,
    offset,
    endOffset: Math.max(offset, endOffset),
    range: range.cloneRange(),
    startNode: range.startContainer,
    endNode: range.endContainer,
  };
};

/**
 * The place as it is now, or undefined when it was in no input.
 * @param block - the block of the place
 * @param place - read in the paste event
 */
export const placeNow = (block: PlacedBlock, place: PastePlace): { input: HTMLElement; range: Range } | undefined => {
  const inputs = inputsOf(block);
  const input = place.inputIndex === null ? undefined : inputs[place.inputIndex] ?? inputs.at(-1);

  if (input === undefined) {
    return undefined;
  }
  const kept = place.range;
  // A removed node moves the Range to its parent, so it is trusted only while it still sits in its own nodes.
  const range = kept !== null && kept.startContainer === place.startNode && kept.endContainer === place.endNode &&
    input.contains(kept.startContainer) && input.contains(kept.endContainer)
    ? kept
    : rangeAtTextOffsets(input, place.offset, place.endOffset);

  return { input, range };
};

/**
 * Selects the place again.
 * @param block - the block of the place
 * @param place - read in the paste event
 * @returns the input it is in, or undefined when it was in no input
 */
export const selectPlace = (block: PlacedBlock, place: PastePlace): HTMLElement | undefined => {
  const now = placeNow(block, place);

  if (now === undefined) {
    return undefined;
  }
  // Focus first: moving focus between inputs can reset the selection.
  now.input.focus({ preventScroll: true });
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(now.range);

  return now.input;
};
