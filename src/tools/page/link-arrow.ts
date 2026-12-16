import { IconArrowDiagonalSmall16 } from '../../components/icons';
import { DATA_ATTR } from '../../components/constants/data-attributes';

/**
 * Notion's link arrow (module 321825): a 16px small diagonal arrow in icon ink, laid on a page's
 * icon, with its own shape cut out of the icon under it. The cut is the arrow's drawing with a
 * wider line, so 1.25px of clear room shows the background around the arrow on any surface.
 */
const ARROW_CUT = `url("data:image/svg+xml,${encodeURIComponent(IconArrowDiagonalSmall16.replace('stroke-width="1.25"', 'stroke-width="3.75"').replace(/currentColor/g, '#000'))}")`;

/**
 * A mask that cuts the arrow out of an icon box. `right` and `bottom` are how far the arrow's
 * 16px box reaches past the icon box: they must match where the arrow's classes put it.
 */
export const linkArrowCut = (right: number, bottom: number): string =>
  `linear-gradient(#000 0 0) exclude, ${ARROW_CUT} right ${-right}px bottom ${-bottom}px / 16px 16px no-repeat`;

export const buildLinkArrow = (className: string, testid: string): HTMLElement => {
  const arrow = document.createElement('span');

  arrow.className = className;
  arrow.setAttribute(DATA_ATTR.testid, testid);
  arrow.setAttribute('aria-hidden', 'true');
  // A trusted constant from the icon module, not user input.
  arrow.innerHTML = IconArrowDiagonalSmall16;

  return arrow;
};
