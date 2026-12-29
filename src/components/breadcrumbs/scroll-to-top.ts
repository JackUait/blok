import { findScrollableAncestor } from '../modules/drag/utils/findScrollableAncestor';
import { prefersReducedMotion } from '../utils/reduced-motion';

/**
 * Takes the page `from` sits on back to its top: the nearest scrolling ancestor,
 * or the window when nothing around it scrolls. A click on the current page's crumb does this.
 */
export const scrollPageToTop = (from: Element): void => {
  const options: ScrollToOptions = { top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' };

  (findScrollableAncestor(from) ?? window).scrollTo(options);
};
