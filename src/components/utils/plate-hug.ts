import { DATA_ATTR } from '../constants/data-attributes';

/**
 * Makes a framed picture or player (with its caption) the block's one plate part,
 * so the selection plate hugs it rather than spanning the column (main.css).
 * Pass null when the tool shows no frame, to give the block its plain plate back.
 * @param root - the tool's root element
 * @param frame - the root's direct child that holds the frame and its caption
 */
export const hugPlate = (root: HTMLElement, frame: HTMLElement | null): void => {
  root.toggleAttribute(DATA_ATTR.plateParts, frame !== null);
  frame?.setAttribute(DATA_ATTR.platePart, '');
  frame?.setAttribute(DATA_ATTR.plateHug, '');
};
