/** The keyframes every drop mark fades in with (main.css, breadcrumb.css). */
const FADE_IN = 'blok-drop-fade-in';

/**
 * The fade-ins of the drop marks at `root`, to start them over later. Read them
 * right after the marks are drawn: a fade that ended is no longer listed.
 * @param root - the element that got the mark
 */
export const dropFades = (root: HTMLElement): Animation[] => {
  // jsdom has no animations.
  if (typeof root.getAnimations !== 'function') {
    return [];
  }

  return root.getAnimations({ subtree: true })
    .filter(animation => animation instanceof CSSAnimation && animation.animationName === FADE_IN);
};
