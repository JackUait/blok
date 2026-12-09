import type { ArrowTarget } from '../../flipper';
import { getElementDirection } from '../direction';

/**
 * Arrow keys for rows laid out `columns` across. Edges stop the cursor, except
 * the arrow toward the inline start on the first column: it returns undefined,
 * so the menu's own move runs and a submenu hands focus back to its parent.
 */
export const gridArrows = (columns: number): ArrowTarget => (arrow, index, count, items) => {
  if (index < 0) {
    return undefined;
  }

  const column = index % columns;

  if (arrow === 'up') {
    return index >= columns ? index - columns : index;
  }

  if (arrow === 'down') {
    return index + columns < count ? index + columns : index;
  }

  const forward = (arrow === 'right') === (getElementDirection(items[index]) !== 'rtl');

  if (!forward) {
    return column > 0 ? index - 1 : undefined;
  }

  return column < columns - 1 && index + 1 < count ? index + 1 : index;
};
