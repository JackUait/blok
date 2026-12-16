/**
 * Physical gaps between a media figure and its tool root, for the block toolbar
 * (`BlockTool.getContentOffset`). Undefined when the figure fills the root.
 * A frame sits `--blok-frame-inset` in from the content box, on the text edge;
 * Notion keeps the handle where it is for such a frame, so that gap is left out.
 */
export const figureInsets = (root: Element, figure: Element): { left: number; right: number } | undefined => {
  const rootRect = root.getBoundingClientRect();
  const figureRect = figure.getBoundingClientRect();
  const frameInset = parseFloat(getComputedStyle(root).getPropertyValue('--blok-frame-inset')) || 0;
  const left = Math.max(0, figureRect.left - rootRect.left - frameInset);
  const right = Math.max(0, rootRect.right - figureRect.right - frameInset);

  return left > 0 || right > 0 ? { left, right } : undefined;
};
