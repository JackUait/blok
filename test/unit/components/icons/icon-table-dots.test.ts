/**
 * The table's grip and cell-menu dots, measured from the reference: dots 4 apart across
 * the handle and 5 along it (the cell menu: 4). The cell menu's radius is 1.0625; the
 * grip's is 0.875, Notion's live grip (about 2.3 px² of ink per dot at 1x).
 */
import { describe, expect, it } from 'vitest';

import { IconTableCellMenuDots20, IconTableGripDots20 } from '../../../../src/components/icons';

const dots = (markup: string): number[][] => [...new DOMParser().parseFromString(markup, 'image/svg+xml').querySelectorAll('circle')]
  .map((c) => ['cx', 'cy', 'r'].map((a) => Number(c.getAttribute(a))));

describe('table dots', () => {
  it('draws the grip as two columns 4 apart and three rows 5 apart, centred', () => {
    expect(dots(IconTableGripDots20)).toEqual([
      [8, 5, 0.875], [12, 5, 0.875],
      [8, 10, 0.875], [12, 10, 0.875],
      [8, 15, 0.875], [12, 15, 0.875],
    ]);
  });

  it('draws the cell menu as three dots 4 apart, centred', () => {
    expect(dots(IconTableCellMenuDots20)).toEqual([[6, 10, 1.0625], [10, 10, 1.0625], [14, 10, 1.0625]]);
  });
});
