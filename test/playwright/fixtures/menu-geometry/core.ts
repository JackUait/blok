/**
 * Core editor menus.
 */
import type { MenuSurface } from './helpers';
import { POPOVER, PAGE_PICKER, blockMenu, blockSubmenu, colorPicker, editable, mountBlocks, openedPopover, para, selectWord, TABLE, tableCell, tableGrip } from './helpers';

export const CORE: MenuSurface[] = [
  {
    id: 'block-menu',
    source: ['src/components/modules/toolbar/blockSettings.ts'],
    open: blockMenu,
    parts: POPOVER,
  },
  {
    id: 'block-menu-turn-into',
    source: ['src/components/utils/convert-menu.ts'],
    open: (page) => blockSubmenu(page, 'Turn into'),
    parts: POPOVER,
  },
  {
    id: 'toolbox',
    source: ['src/components/ui/toolbox.ts'],
    open: async (page) => {
      await mountBlocks(page, para(''));
      await editable(page).click();
      await page.keyboard.type('/');

      return page.getByTestId('toolbox-popover').getByTestId('popover-container').first();
    },
    parts: POPOVER,
  },
  {
    id: 'table-column-menu',
    source: ['src/tools/table/table-row-col-popover.ts'],
    open: (page) => tableGrip(page, 'col'),
    parts: POPOVER,
  },
  {
    id: 'table-row-menu',
    source: ['src/tools/table/table-row-col-popover.ts'],
    open: (page) => tableGrip(page, 'row'),
    parts: POPOVER,
  },
  {
    id: 'block-menu-color',
    source: ['src/components/shared/color-picker.ts'],
    open: (page) => blockSubmenu(page, 'Color'),
    parts: colorPicker('block-color'),
  },
  {
    id: 'block-menu-color-recents',
    source: ['src/components/shared/color-picker.ts'],
    open: async (page) => {
      await page.evaluate(() => localStorage.setItem('blok-recent-colors', JSON.stringify([{ name: 'orange', field: 'text' }, { name: 'blue', field: 'bg' }])));

      return blockSubmenu(page, 'Color');
    },
    parts: {
      ...colorPicker('block-color'),
      // The recent swatches are tiles, not rows.
      rows: '[data-blok-testid="block-color-section-textColor"] > div > button, [data-blok-testid="block-color-section-backgroundColor"] > div > button',
    },
  },
  {
    id: 'inline-color',
    source: ['src/components/shared/color-picker.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Color this word'));
      await selectWord(page, 'Color this word', 6, 10);
      await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="marker"]').click();

      return openedPopover(page);
    },
    parts: colorPicker('marker'),
  },
  {
    id: 'inline-turn-into',
    source: ['src/components/utils/convert-menu.ts'],
    open: async (page) => {
      await mountBlocks(page, para('Turn this into a heading'));
      await selectWord(page, 'Turn this into a heading', 0, 4);
      await page.getByTestId('inline-toolbar').getByRole('menuitem', { name: 'Text', exact: true }).click();

      return page.getByTestId('popover-container').filter({ has: page.locator('[data-blok-convert-item]') }).last();
    },
    parts: POPOVER,
  },
  {
    id: 'at-menu',
    source: ['src/tools/page/page-picker.ts'],
    open: async (page) => {
      await mountBlocks(page, para(''), 'pages');
      await editable(page).click();
      await page.keyboard.type('@');
      await page.getByTestId('page-picker-new-sub-page').waitFor();

      return openedPopover(page);
    },
    parts: PAGE_PICKER,
  },
  {
    id: 'table-cell-menu',
    source: ['src/tools/table/table-cell-selection.ts'],
    open: async (page) => {
      await mountBlocks(page, TABLE);
      const box = await tableCell(page, 1, 1).boundingBox();

      if (box === null) throw new Error('no cell');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const pill = page.locator('[data-blok-table-selection-pill]');
      const pillBox = await pill.boundingBox();

      if (pillBox === null) throw new Error('no pill');
      await page.mouse.move(pillBox.x + pillBox.width / 2, pillBox.y + pillBox.height / 2);
      await pill.click();

      return openedPopover(page);
    },
    parts: POPOVER,
  },
  {
    id: 'table-cell-alignment-menu',
    source: ['src/tools/table/table-cell-selection.ts', 'src/tools/table/table-cell-placement-pad.ts'],
    open: async (page) => {
      await mountBlocks(page, TABLE);
      const box = await tableCell(page, 1, 1).boundingBox();

      if (box === null) throw new Error('no cell');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const pill = page.locator('[data-blok-table-selection-pill]');
      const pillBox = await pill.boundingBox();

      if (pillBox === null) throw new Error('no pill');
      await page.mouse.move(pillBox.x + pillBox.width / 2, pillBox.y + pillBox.height / 2);
      await pill.click();
      await page.locator('[data-blok-item-name="cellPlacement"]').hover();
      await page.locator('[data-blok-table-placement-pad]').waitFor();

      return page.locator('[data-blok-popover-container]:has([data-blok-table-placement-pad])').last();
    },
    // The pad's name line is the card's one row; it has no icon.
    parts: { rows: '[data-blok-table-placement-name]', label: ':scope > span' },
  },
];
