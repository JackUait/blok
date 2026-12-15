import { Dom } from '../../components/dom';
import { IconTableGripDots20 } from '../../components/icons';

/** Thickness of a hovered or open grip. */
export const GRIP_HOVER_SIZE = 15;
/** Length of a hovered or open grip. */
export const GRIP_HOVER_LENGTH = 24;
/** The idle grip is a thin pill. */
export const GRIP_PILL_THICKNESS = 2;
export const GRIP_PILL_LENGTH = 14;

/**
 * Size a grip as the thin idle pill or the open handle (column grips lie
 * along the top line, row grips along the start line). Only the pill wears
 * the page-colored ring.
 * Use this in full-state resets where the bg class is already handled by a className overwrite.
 */
export const sizeGrip = (grip: HTMLElement, type: 'col' | 'row', open: boolean): void => {
  const thickness = `${open ? GRIP_HOVER_SIZE : GRIP_PILL_THICKNESS}px`;
  const length = `${open ? GRIP_HOVER_LENGTH : GRIP_PILL_LENGTH}px`;

  Object.assign(grip.style, type === 'col'
    ? { width: length, height: thickness }
    : { width: thickness, height: length });

  if (open) {
    grip.style.setProperty('--_blok-table-grip-outline', 'transparent');
  } else {
    grip.style.removeProperty('--_blok-table-grip-outline');
  }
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
 * Expand a grip element to the hover state.
 * It grows from the thin pill to the 24 × 15 handle.
 */
export const expandGrip = (grip: HTMLElement, type: 'col' | 'row'): void => {
  sizeGrip(grip, type, true);

  grip.classList.add('bg-gray-200');
  grip.classList.remove('bg-gray-300');

  const svg = grip.querySelector('svg');

  if (svg) {
    svg.classList.remove('opacity-0');
    svg.classList.add('opacity-100');
  }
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
