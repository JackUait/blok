import { Dom } from '../../components/dom';
import { IconTableGripDots20 } from '../../components/icons';

/** Thickness of a hovered or open grip (Notion: 14x22). */
export const GRIP_HOVER_SIZE = 14;
/** Length of a hovered or open grip. */
export const GRIP_HOVER_LENGTH = 22;
/** The idle grip is a thin pill: 6x18 with its 2px page-colored ring inside the box (Notion). */
export const GRIP_PILL_THICKNESS = 6;
export const GRIP_PILL_LENGTH = 18;
/** The idle ring and the open border. Their colors come from tables.css per state. */
const GRIP_PILL_RING = 2;
const GRIP_OPEN_BORDER = 1;

/**
 * Size a grip as the thin idle pill or the open handle (column grips lie
 * along the top line, row grips along the start line). The pill wears a 2px
 * page-colored ring, the open handle a 1px border.
 * Use this in full-state resets where the bg class is already handled by a className overwrite.
 */
export const sizeGrip = (grip: HTMLElement, type: 'col' | 'row', open: boolean): void => {
  const thickness = `${open ? GRIP_HOVER_SIZE : GRIP_PILL_THICKNESS}px`;
  const length = `${open ? GRIP_HOVER_LENGTH : GRIP_PILL_LENGTH}px`;

  Object.assign(grip.style, type === 'col'
    ? { width: length, height: thickness }
    : { width: thickness, height: length });
  Object.assign(grip.style, { borderWidth: `${open ? GRIP_OPEN_BORDER : GRIP_PILL_RING}px` });
};

/**
 * Creates an SVG element with a dot grid pattern for the drag handle affordance.
 * Column grips get a horizontal 3×2 layout; row grips get a vertical 2×3 layout.
 */
export const createGripDotsSvg = (orientation: 'horizontal' | 'vertical'): SVGElement => {
  const svg = Dom.make('div', null, { innerHTML: IconTableGripDots20 }).firstElementChild as SVGElement;
  const isHorizontal = orientation === 'horizontal';

  svg.setAttribute('width', isHorizontal ? '14' : '10');
  svg.setAttribute('height', isHorizontal ? '10' : '14');
  // Crop the 20-unit icon without scaling its dots or the compact pill.
  svg.setAttribute('viewBox', isHorizontal ? '3 5 14 10' : '5 3 10 14');
  svg.setAttribute('fill', 'currentColor');
  svg.classList.add(
    'opacity-0',
    'transition-opacity',
    'duration-150',
    'text-gray-400',
    'pointer-events-none'
  );

  if (isHorizontal) {
    for (const circle of svg.querySelectorAll('circle')) {
      circle.setAttribute('transform', 'rotate(90 10 10)');
    }
  }

  return svg;
};

/**
 * The dots of a grip, drawn when it first shows: a tall table has a grip per row,
 * and 14 shapes in each that nobody sees make every change of the table slower.
 * @param fades - the dots change right after: the browser must see them at rest first, or they skip their fade
 */
export const gripDots = (grip: HTMLElement, type: 'col' | 'row', { fades = false } = {}): SVGElement => {
  const drawn = grip.querySelector('svg');

  if (drawn !== null) {
    return drawn;
  }
  const dots = createGripDotsSvg(type === 'col' ? 'horizontal' : 'vertical');

  grip.appendChild(dots);
  if (fades) {
    getComputedStyle(dots).opacity;
  }

  return dots;
};

/**
 * Expand a grip element to the hover state.
 * It grows from the thin pill to the 22 × 14 handle.
 */
export const expandGrip = (grip: HTMLElement, type: 'col' | 'row'): void => {
  const svg = gripDots(grip, type, { fades: true });

  sizeGrip(grip, type, true);

  grip.classList.add('bg-gray-200');
  grip.classList.remove('bg-gray-300');

  svg.classList.remove('opacity-0');
  svg.classList.add('opacity-100');
};

/**
 * Collapse a grip element back to its idle pill size.
 */
export const collapseGrip = (grip: HTMLElement, type: 'col' | 'row'): void => {
  sizeGrip(grip, type, false);

  grip.classList.remove('bg-gray-200');
  grip.classList.add('bg-gray-300');

  const svg = grip.querySelector('svg');

  if (svg) {
    svg.classList.add('opacity-0');
    svg.classList.remove('opacity-100');
  }
};
