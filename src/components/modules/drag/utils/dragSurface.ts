import { DATA_ATTR } from '../../../constants';

/** What inside a drag surface keeps its own press: text, controls, and child blocks. */
const SURFACE_PRESS_OWNERS = `[contenteditable]:not([contenteditable="false"]), input, textarea, select, button, a, [role="button"], [${DATA_ATTR.element}]`;

/**
 * Whether a press on a drag surface drags its block. Text, a control or a child
 * block inside the surface keeps the press, as in Notion.
 * @param surface - the drag surface
 * @param target - the pressed node
 */
export const surfaceOwnsPress = (surface: Element, target: EventTarget | null): boolean => {
  const owner = target instanceof Element ? target.closest(SURFACE_PRESS_OWNERS) : null;

  return owner === null || !surface.contains(owner) || owner === surface;
};

/**
 * Whether a press lands on a drag surface that takes it (a picture, a divider
 * row, a callout's padding). Such a press is a block drag, never a selection.
 * @param target - the pressed node
 */
export const pressDragsSurface = (target: EventTarget | null): boolean => {
  const surface = target instanceof Element ? target.closest(`[${DATA_ATTR.dragSurface}]`) : null;

  return surface !== null && surfaceOwnsPress(surface, target);
};

/**
 * A press on a drag surface is prevented, so the browser leaves the caret in the
 * old text and the next key would edit that block. The range goes too: a
 * selection still in the old block makes it the current block again.
 * A title link keeps the caret: a dialog it opens gives the focus back to that text.
 * @param surface - the pressed drag surface
 */
export const dropCaretOnBodyPress = (surface: Element): void => {
  if (surface.matches('a, button, [role="button"]')) {
    return;
  }

  window.getSelection()?.removeAllRanges();

  const active = document.activeElement;

  if (active instanceof HTMLElement && active !== document.body) {
    active.blur();
  }
};
