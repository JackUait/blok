import { prefersReducedMotion } from '../utils/reduced-motion';

const scrollsItself = (element: Element): boolean => {
  const { overflowY } = getComputedStyle(element);

  return (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') && element.scrollHeight > element.clientHeight;
};

/** The nearest ancestor that scrolls, short of the document itself. */
const scroller = (node: Element | null): Element | null => {
  if (node === null || node === document.body || node === document.documentElement) {
    return null;
  }

  return scrollsItself(node) ? node : scroller(node.parentElement);
};

/**
 * Takes the page `from` sits on back to its top: the nearest scrolling ancestor,
 * or the window when nothing around it scrolls. A click on the current page's crumb does this.
 */
export const scrollPageToTop = (from: Element): void => {
  const options: ScrollToOptions = { top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' };

  (scroller(from.parentElement) ?? window).scrollTo(options);
};
