import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { selectAllInEditable } from '../helpers/selection';
import { gotoTestPage } from '../helpers/shared-page';
import { TABLE, tableCell } from '../../fixtures/menu-geometry/helpers';

const EIGHT_RECENTS = [
  { name: 'blue', field: 'text' },
  { name: 'yellow', field: 'text' },
  { name: 'orange', field: 'text' },
  { name: 'pink', field: 'bg' },
  { name: 'green', field: 'bg' },
  { name: 'red', field: 'text' },
  { name: 'purple', field: 'bg' },
  { name: 'yellow', field: 'bg' },
];

test.beforeAll(ensureBlokBundleBuilt);

const PARAGRAPH: OutputBlockData[] = [{ type: 'paragraph', data: { text: 'Syntax highlighting (auto-detected)' } }];

const boot = async (page: Page, recents: Array<{ name: string; field: string }>, locale = 'en', input = PARAGRAPH): Promise<void> => {
  await gotoTestPage(page);
  await page.evaluate(async ({ stored, locale: lang, blocks }) => {
    localStorage.setItem('blok-recent-colors', JSON.stringify(stored));
    const holder = document.createElement('div');

    holder.style.cssText = 'max-width:650px;margin:120px auto;padding:0 8px';
    document.body.append(holder);
    window.blokInstance = new window.Blok({
      holder,
      i18n: { locale: lang },
      data: { blocks },
    });
    await window.blokInstance.isReady;
  }, { stored: recents, locale, blocks: input });
};

/** The submenu scales in. Measure only once it has settled. */
const settled = async (picker: Locator): Promise<void> => card(picker).evaluate(async (el) => {
  await Promise.all(el.getAnimations().map((animation) => animation.finished));
});

const openBlockColors = async (page: Page): Promise<Locator> => {
  await page.getByTestId('block-wrapper').locator('[contenteditable="true"]').click();
  await page.getByTestId('settings-toggler').click();
  await page.getByRole('menuitem', { name: 'Color', exact: true }).click();
  const picker = page.getByTestId('block-color-picker');

  await expect(picker).toBeVisible();
  await settled(picker);

  return picker;
};

/** The table's cell color menu: the one that keeps the two columns. */
const openCellColors = async (page: Page): Promise<Locator> => {
  await boot(page, EIGHT_RECENTS, 'en', TABLE);
  await tableCell(page, 1, 1).click({ position: { x: 4, y: 4 } });
  const pill = page.locator('[data-blok-table-selection-pill]');

  await pill.hover();
  await pill.click();
  await page.getByRole('menuitem', { name: 'Color' }).hover();
  const picker = page.getByTestId('cell-color-picker');

  await expect(picker).toBeVisible();
  await settled(picker);

  return picker;
};

const openInlineColors = async (page: Page): Promise<Locator> => {
  await selectAllInEditable(page.getByTestId('block-wrapper').locator('[contenteditable="true"]'));
  await page.locator('[data-blok-interface="inline-toolbar"] [data-blok-item-name="marker"]').click();
  const picker = page.getByTestId('marker-picker');

  await expect(picker).toBeVisible();
  await settled(picker);

  return picker;
};

const card = (picker: Locator): Locator => picker.locator('xpath=ancestor::*[@data-blok-popover-container][1]');

const box = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await locator.boundingBox();

  if (found === null) {
    throw new Error('element has no box');
  }

  return found;
};

const recentIds = async (picker: Locator): Promise<Array<string | null>> => {
  return picker.getByTestId('block-color-section-recent').getByRole('button').evaluateAll(
    (buttons) => buttons.map((button) => button.getAttribute('data-blok-testid'))
  );
};

test.describe('color picker, named rows', () => {
  test('the submenu card is as wide as the picker plus its own side padding', async ({ page }) => {
    await boot(page, EIGHT_RECENTS);
    const picker = await openBlockColors(page);
    const padding = await card(picker).evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft) + parseFloat(getComputedStyle(el).paddingRight));

    expect((await box(card(picker))).width - (await box(picker)).width).toBeCloseTo(padding, 0);
    expect((await box(card(picker))).width).toBeCloseTo(220, 0);
  });

  test('the block menu lists the last used, the text colors, then the backgrounds, under each other', async ({ page }) => {
    await boot(page, EIGHT_RECENTS);
    const picker = await openBlockColors(page);

    expect(await recentIds(picker)).toHaveLength(1);
    const [recent, text, background] = await Promise.all(['recent', 'textColor', 'backgroundColor']
      .map((section) => box(picker.getByTestId(`block-color-section-${section}`))));

    expect(text.x).toBeCloseTo(recent.x, 1);
    expect(background.x).toBeCloseTo(recent.x, 1);
    expect(text.y).toBeGreaterThan(recent.y + recent.height);
    expect(background.y).toBeGreaterThan(text.y + text.height);
    const lines = await Promise.all(['recent', 'textColor', 'backgroundColor'].map((section) => picker.getByTestId(`block-color-section-${section}`)
      .evaluate((el) => {
        const host = el.parentElement?.hasAttribute('data-blok-color-picker') === true ? el : el.parentElement;

        return host === null ? '' : getComputedStyle(host, '::after').height;
      })));

    expect(lines).toEqual(['1px', '1px', 'auto']);
  });

  test('in a low window the list scrolls to the row the keyboard reaches', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 420 });
    await boot(page, []);
    const picker = await openBlockColors(page);
    const last = picker.getByTestId('block-color-swatch-backgroundColor-red');

    await expect(last).not.toBeInViewport();
    await picker.getByTestId('block-color-swatch-textColor-default').focus();
    for (let i = 0; i < 19; i++) {
      await page.keyboard.press('ArrowDown');
    }
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport();
  });

  test('the toolbar opens a small card of swatches, five in a row, 34 apart', async ({ page }) => {
    await boot(page, EIGHT_RECENTS);
    const picker = await openInlineColors(page);
    const cardBox = await box(card(picker));
    const sections = ['recent', 'color', 'background-color'];
    const rows = await Promise.all(sections.map(async (section) => {
      const buttons = picker.getByTestId(`marker-section-${section}`).getByRole('button');

      return Promise.all((await buttons.all()).map((button) => box(button.getByTestId('marker-tile'))));
    }));

    expect(rows.map((tiles) => tiles.length)).toEqual([5, 10, 10]);
    expect(cardBox.width).toBeCloseTo(186, 0);
    for (const tiles of rows) {
      expect(tiles[0].width).toBeCloseTo(26, 1);
      expect(tiles[1].x - tiles[0].x).toBeCloseTo(34, 1);
      expect(tiles[0].x - cardBox.x).toBeCloseTo(12, 0);
      expect(cardBox.x + cardBox.width - (tiles[4].x + tiles[4].width)).toBeCloseTo(12, 0);
    }
    expect(rows[1][5].x).toBeCloseTo(rows[1][0].x, 1);
    expect(rows[1][5].y - rows[1][0].y).toBeCloseTo(34, 1);
  });

  test('the picked swatch has a line around it, and every swatch a name', async ({ page }) => {
    await boot(page, []);
    const picker = await openInlineColors(page);
    const red = picker.getByRole('button', { name: 'Red text color', exact: true });

    await red.click();
    await expect(red).toHaveAttribute('aria-pressed', 'true');
    await expect(red.getByTestId('marker-tile')).toHaveCSS('outline-style', 'solid');
    await expect(picker.getByTestId('marker-swatch-color-default').getByTestId('marker-tile')).toHaveCSS('outline-style', 'none');

    const orange = picker.getByRole('button', { name: 'Orange background', exact: true });

    await orange.click();
    await expect(orange).toHaveAttribute('aria-pressed', 'true');
    await expect(orange.getByTestId('marker-tile')).toHaveCSS('outline-style', 'solid');
    await expect(picker.getByTestId('marker-swatch-background-color-default').getByTestId('marker-tile')).toHaveCSS('outline-style', 'none');
    await expect(red.getByTestId('marker-tile')).toHaveCSS('outline-style', 'solid');
  });

  test('every tile starts on its section title\'s left edge', async ({ page }) => {
    await boot(page, EIGHT_RECENTS);
    const picker = await openBlockColors(page);

    for (const section of ['recent', 'textColor', 'backgroundColor']) {
      const host = picker.getByTestId(`block-color-section-${section}`);
      const title = await host.getByTestId('block-color-title').evaluate((el) => {
        const range = document.createRange();

        range.selectNodeContents(el);

        return range.getBoundingClientRect().left;
      });
      const tile = await box(host.getByRole('button').first().getByTestId('block-color-tile'));

      expect(Math.abs(tile.x - title), section).toBeLessThan(0.6);
    }
  });

  test('eight recent tiles of 28px fill the row with even gaps', async ({ page }) => {
    const picker = await openCellColors(page);
    const pickerBox = await box(card(picker));
    const buttons = picker.getByTestId('cell-color-section-recent').getByRole('button');

    await expect(buttons).toHaveCount(8);
    const tiles = await Promise.all(Array.from({ length: 8 }, (_, i) => box(buttons.nth(i).getByTestId('cell-color-tile'))));
    const gaps = tiles.slice(1).map((tile, i) => tile.x - (tiles[i].x + tiles[i].width));

    for (const tile of tiles) {
      expect(tile.width).toBeCloseTo(28, 1);
      expect(tile.height).toBeCloseTo(28, 1);
    }
    for (const gap of gaps) {
      expect(gap).toBeCloseTo(gaps[0], 1);
    }
    expect(gaps[0]).toBeGreaterThan(9);
    expect(gaps[0]).toBeLessThan(9.5);
    // Both ends on the menu's 12px content edge.
    expect(tiles[0].x - pickerBox.x).toBeCloseTo(12, 0);
    expect(pickerBox.x + pickerBox.width - (tiles[7].x + tiles[7].width)).toBeCloseTo(12, 0);
  });

  test('a recent tile\'s hover fill shows evenly on all four sides', async ({ page }) => {
    const picker = await openCellColors(page);
    const button = picker.getByTestId('cell-color-swatch-recent-text-yellow');

    await button.hover();
    await expect.poll(() => button.evaluate((el) => getComputedStyle(el, '::before').backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
    const plate = await button.evaluate((el) => {
      const style = getComputedStyle(el, '::before');
      const host = el.getBoundingClientRect();
      const tile = el.firstElementChild?.getBoundingClientRect();

      if (tile === undefined) {
        throw new Error('tile missing');
      }
      const left = host.left + parseFloat(style.left);
      const right = host.right - parseFloat(style.right);
      const top = host.top + parseFloat(style.top);
      const bottom = host.bottom - parseFloat(style.bottom);

      return { left: tile.left - left, right: right - tile.right, top: tile.top - top, bottom: bottom - tile.bottom };
    });

    expect(plate.left).toBeCloseTo(3, 1);
    expect(plate.right).toBeCloseTo(3, 1);
    expect(plate.top).toBeCloseTo(3, 1);
    expect(plate.bottom).toBeCloseTo(3, 1);
  });

  test('the picked row has a checkmark, no fill, and the same ink as the others', async ({ page }) => {
    await boot(page, EIGHT_RECENTS);
    const picker = await openBlockColors(page);
    const picked = picker.getByTestId('block-color-swatch-textColor-default');
    const other = picker.getByTestId('block-color-swatch-textColor-gray');

    // Park the pointer on a title: a hovered row is filled, and off the menu the submenu closes.
    await picker.getByTestId('block-color-section-textColor').getByTestId('block-color-title').hover();
    await expect(picked).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const ink = await other.getByTestId('block-color-name').evaluate((el) => getComputedStyle(el).color);

    await expect(picked.getByTestId('block-color-name')).toHaveCSS('color', ink);
    await expect(picked.getByTestId('block-color-check')).toBeVisible();
    await expect(other.getByTestId('block-color-check')).toBeHidden();
    const check = await box(picked.getByTestId('block-color-check'));

    expect(check.width).toBeCloseTo(16, 1);
    expect(await picked.getByTestId('block-color-check').evaluate((el) => {
      const stroke = el.firstElementChild?.firstElementChild;

      return stroke ? getComputedStyle(stroke).strokeWidth : null;
    })).toBe('1.25px');
  });

  test('rows are 28px tall with a 20px tile and a 14px regular name', async ({ page }) => {
    await boot(page, []);
    const picker = await openBlockColors(page);
    const row = picker.getByTestId('block-color-swatch-backgroundColor-orange');
    const rowBox = await box(row);
    const tile = await box(row.getByTestId('block-color-tile'));
    const name = row.getByTestId('block-color-name');

    expect(rowBox.height).toBeCloseTo(28, 1);
    expect(tile.width).toBeCloseTo(20, 1);
    expect(tile.height).toBeCloseTo(20, 1);
    await expect(name).toHaveText('Orange');
    await expect(name).toHaveCSS('font-size', '14px');
    await expect(name).toHaveCSS('font-weight', '400');
    expect((await box(name)).x - (tile.x + tile.width)).toBeCloseTo(8, 1);
    await expect(picker.getByRole('group', { name: 'Background color' })).toBeVisible();
    await expect(picker.getByTestId('block-color-section-recent')).toHaveCount(0);
  });

  test('the two columns sit side by side under the recent row', async ({ page }) => {
    const picker = await openCellColors(page);
    const recent = await box(picker.getByTestId('cell-color-section-recent'));
    const text = await box(picker.getByTestId('cell-color-section-textColor'));
    const background = await box(picker.getByTestId('cell-color-section-backgroundColor'));

    expect(text.y).toBeCloseTo(background.y, 1);
    expect(text.y).toBeGreaterThan(recent.y + recent.height);
    expect(background.x).toBeGreaterThan(text.x + text.width);
    expect(text.width).toBeCloseTo(background.width, 1);
  });

  test('a hairline splits the columns and keeps a check on its own side', async ({ page }) => {
    const picker = await openCellColors(page);
    const textSection = picker.getByTestId('cell-color-section-textColor');
    const text = await box(textSection);
    const background = await box(picker.getByTestId('cell-color-section-backgroundColor'));
    const line = await textSection.evaluate((el) => {
      const style = getComputedStyle(el, '::after');
      const host = el.getBoundingClientRect();

      return {
        left: host.right - parseFloat(style.right) - parseFloat(style.width),
        width: parseFloat(style.width),
        top: parseFloat(style.top),
        bottom: parseFloat(style.bottom),
        color: style.backgroundColor,
      };
    });
    const check = await box(picker.getByTestId('cell-color-swatch-textColor-default').getByTestId('cell-color-check'));
    const tile = await box(picker.getByTestId('cell-color-swatch-backgroundColor-default').getByTestId('cell-color-tile'));

    // Each column's row ends its plate padding (8) at the 8px column gap: 24px from check to tile.
    expect(tile.x - (check.x + check.width)).toBeCloseTo(24, 0);
    expect(background.x - (text.x + text.width)).toBeCloseTo(8, 1);
    expect(line.width).toBeCloseTo(1, 1);
    // The line sits in the middle of the gap.
    expect(line.left - (text.x + text.width)).toBeCloseTo(3.5, 1);
    expect(line.top).toBeCloseTo(0, 1);
    expect(line.bottom).toBeCloseTo(0, 1);
    expect(line.color).not.toBe('rgba(0, 0, 0, 0)');
    expect(check.x + check.width).toBeLessThan(line.left);
    expect((await box(card(picker))).width).toBeCloseTo(312, 0);
  });

  test('recently used stays as it was until the block menu is opened again', async ({ page }) => {
    await boot(page, EIGHT_RECENTS);
    const picker = await openBlockColors(page);
    const before = await recentIds(picker);

    await picker.getByTestId('block-color-swatch-textColor-pink').click();
    await expect(picker.getByTestId('block-color-swatch-textColor-pink')).toHaveAttribute('aria-pressed', 'true');
    expect(await recentIds(picker)).toEqual(before);

    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    const reopened = await openBlockColors(page);

    expect(await recentIds(reopened)).toEqual(['block-color-swatch-recent-text-pink']);
  });

  test('the inline color panel also waits for its next open', async ({ page }) => {
    await boot(page, [{ name: 'blue', field: 'text' }]);
    const paragraph = page.getByTestId('block-wrapper').locator('[contenteditable="true"]');
    const marker = page.locator('[data-blok-interface="inline-toolbar"] [data-blok-item-name="marker"]');
    const picker = page.getByTestId('marker-picker');
    const ids = async (): Promise<Array<string | null>> => picker.getByTestId('marker-section-recent').getByRole('button').evaluateAll(
      (buttons) => buttons.map((button) => button.getAttribute('data-blok-testid'))
    );

    await selectAllInEditable(paragraph);
    await marker.click();
    await picker.getByTestId('marker-swatch-color-red').click();
    expect(await ids()).toEqual(['marker-swatch-recent-text-blue']);

    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await selectAllInEditable(paragraph);
    await marker.click();
    await expect(picker).toBeVisible();
    expect(await ids()).toEqual(['marker-swatch-recent-text-red', 'marker-swatch-recent-text-blue']);
  });

  test('arrow keys walk the rows without closing the menu', async ({ page }) => {
    const picker = await openCellColors(page);
    const focused = async (): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute('data-blok-testid') ?? null);

    await picker.getByTestId('cell-color-swatch-backgroundColor-default').focus();
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toBe('cell-color-swatch-backgroundColor-gray');
    await page.keyboard.press('ArrowLeft');
    expect(await focused()).toBe('cell-color-swatch-textColor-gray');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    expect(await focused()).toBe('cell-color-swatch-recent-text-blue');
    await page.keyboard.press('ArrowRight');
    expect(await focused()).toBe('cell-color-swatch-recent-text-yellow');
    await expect(picker).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(picker.getByTestId('cell-color-swatch-textColor-yellow')).toHaveAttribute('aria-pressed', 'true');
  });

  for (const locale of ['en', 'ru']) {
    test(`the ${locale} card grows to fit every row and never scrolls`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await boot(page, EIGHT_RECENTS, locale);
      await page.getByTestId('block-wrapper').locator('[contenteditable="true"]').click();
      await page.getByTestId('settings-toggler').click();
      await page.locator('[data-blok-item-name="block-color"]').click();
      const blockPicker = page.getByTestId('block-color-picker');

      await expect(blockPicker).toBeVisible();
      await expect.poll(() => overflowing(card(blockPicker))).toEqual([]);

      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const paragraph = page.getByTestId('block-wrapper').locator('[contenteditable="true"]');

      await selectAllInEditable(paragraph);
      await page.locator('[data-blok-interface="inline-toolbar"] [data-blok-item-name="marker"]').click();
      const markerPicker = page.getByTestId('marker-picker');

      await expect(markerPicker).toBeVisible();
      await expect.poll(() => overflowing(card(markerPicker))).toEqual([]);
    });
  }
});

/** Every element in the card, the card too, whose content is taller than its box. */
const overflowing = (cardLocator: Locator): Promise<string[]> => cardLocator.evaluate((root) => {
  return [root, ...Array.from(root.querySelectorAll('*'))]
    .filter((el) => el.scrollHeight > el.clientHeight + 1 && el.clientHeight > 0)
    .map((el) => `${el.tagName} ${el.getAttribute('data-blok-testid') ?? ''} ${el.scrollHeight}>${el.clientHeight}`);
});
