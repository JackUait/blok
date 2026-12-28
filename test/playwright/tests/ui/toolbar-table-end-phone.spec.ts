import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { openBlok } from '../helpers/touch';

test.use({ viewport: { width: 390, height: 844 } });

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

/** Whether a press on the middle of a control lands on it. */
const isOnTop = (control: Locator): Promise<boolean> => control.evaluate((node) => {
  const box = node.getBoundingClientRect();

  return node.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
});

const openTable = async (page: Page, last: string): Promise<Locator> => {
  await openBlok(page, [
    { id: 'above', type: 'paragraph', data: { text: 'Bread' } },
    { id: 'table', type: 'table', data: { withHeadings: false, content: [['Rye', last]] } },
  ]);
  const table = page.locator('[data-blok-tool="table"]');
  const cell = table.locator('[data-blok-table-cell]').last();

  await cell.click();
  const box = await cell.boundingBox();

  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) - 4, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  await expect(table.locator('[data-blok-table-add-col]')).toHaveCSS('opacity', '1');

  return table;
};

for (const [name, last] of [['a short', 'Oat'], ['a full', 'Oat and spelt with a spoon of honey']] as const) {
  test(`beside ${name} last cell every button of the table and of the block is free to press`, async ({ page }) => {
    const table = await openTable(page, last);
    const plus = page.getByTestId('plus-button');
    const handle = page.getByTestId('settings-toggler');
    const fullScreen = table.locator('[data-blok-table-fullscreen-toggle]');

    await expect(handle).toBeVisible();
    await expect(fullScreen).toHaveCSS('opacity', '1');
    for (const control of [plus, handle, fullScreen, table.locator('[data-blok-table-add-col]')]) {
      expect(await isOnTop(control), await control.evaluate((node) => node.outerHTML.slice(0, 90))).toBe(true);
    }
    const cell = await table.locator('[data-blok-table-cell]').last().boundingBox();
    const buttons = await handle.boundingBox();

    expect((buttons?.y ?? Infinity) + (buttons?.height ?? 0)).toBeLessThanOrEqual(cell?.y ?? 0);
    await table.locator('[data-blok-table-add-col]').click();
    await expect(table.locator('[data-blok-table-cell]')).toHaveCount(3);
  });
}

test('the block handle above a table opens the menu of the table', async ({ page }) => {
  await openTable(page, 'Oat');
  await page.getByTestId('settings-toggler').click();
  await expect(page.getByTestId('block-tunes-popover')).toHaveAttribute('data-blok-popover-opened', 'true');
  await expect(page.locator('[data-blok-testid="block-wrapper"][data-blok-selected="true"]')).toHaveAttribute('data-blok-id', 'table');
});

// A phone held by a finger shows no + and ⋮⋮; a narrow window with a mouse still docks them in the text.
test.describe('narrow, with a mouse', () => {

  /**
   * Which line of a paragraph holds its own buttons depends on where its last line ends, and that on the font.
   * So the text is made to measure: three lines, the last one full or nearly empty.
   */
  const openAboveTable = async (page: Page, lastLine: 'full' | 'short'): Promise<void> => {
    await openBlok(page, [
      { id: 'above', type: 'paragraph', data: { text: 'Bread' } },
      { id: 'table', type: 'table', data: { withHeadings: false, content: [['Rye', 'Oat']] } },
    ]);
    await page.evaluate(async (end) => {
      const line = document.querySelector('[data-blok-id="above"] [contenteditable="true"]');

      if (!(line instanceof HTMLElement)) {
        throw new Error('no line above the table');
      }
      const probe = line.cloneNode() as HTMLElement;

      line.after(probe);
      const lineHeight = parseFloat(getComputedStyle(line).lineHeight);
      const heightOf = (text: string): number => {
        probe.textContent = text;

        return probe.getBoundingClientRect().height;
      };
      const oneLine = heightOf('go');
      // As many words as fit in so many lines, with room for the letter typed later.
      const fill = (lines: number): string => {
        const words = ['A line'];

        while (heightOf(`${words.join(' ')} gox`) < oneLine + (lines - 0.5) * lineHeight) {
          words.push('go');
        }

        return words.join(' ');
      };
      const text = end === 'full' ? fill(3) : `${fill(2)} go go go`;

      probe.remove();
      await window.blokInstance?.blocks.update('above', { text });
    }, lastLine);
  };
  const buttonsShown = (page: Page): Promise<boolean> => page.getByTestId('settings-toggler').evaluate((node) => node.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
  const caretBlock = (page: Page): Promise<string | null | undefined> => page.evaluate(() => {
    const node = document.getSelection()?.anchorNode;

    return (node instanceof Element ? node : node?.parentElement)?.closest('[data-blok-id]')?.getAttribute('data-blok-id');
  });

  /** Taps the table, then the line above it. Answers where the table's buttons stood. */
  const fromTableToLine = async (page: Page): Promise<{ x: number; y: number }> => {
    await page.locator('[data-blok-table-cell]').last().click();
    await expect.poll(() => buttonsShown(page)).toBe(true);
    const stood = await page.getByTestId('settings-toggler').boundingBox();
    const line = await page.locator('[data-blok-id="above"] [contenteditable="true"]').boundingBox();
    const y = (line?.y ?? 0) + (line?.height ?? 0) - 14;

    await page.mouse.click((line?.x ?? 0) + 30, y);
    await expect.poll(() => caretBlock(page)).toBe('above');
    await expect.poll(async () => (await page.getByTestId('settings-toggler').boundingBox())?.y).not.toBe(stood?.y);

    return { x: (stood?.x ?? 0) + 6, y };
  };

  test('a click on the line above a table sets the caret there, also where the buttons stood', async ({ page }) => {
    await openAboveTable(page, 'full');
    const stood = await fromTableToLine(page);

    await page.keyboard.type('x');
    await page.mouse.click(stood.x, stood.y);
    await expect.poll(() => caretBlock(page)).toBe('above');
    await expect(page.getByTestId('block-tunes-popover')).toHaveCount(0);
  });

  test('after a short last line the buttons of that line stand there, and a click on them opens its menu', async ({ page }) => {
    await openAboveTable(page, 'short');
    const stood = await fromTableToLine(page);

    await page.mouse.click(stood.x, stood.y);
    await expect(page.getByTestId('block-tunes-popover')).toHaveAttribute('data-blok-popover-opened', 'true');
    await expect(page.locator('[data-blok-testid="block-wrapper"][data-blok-selected="true"]')).toHaveAttribute('data-blok-id', 'above');
  });
});
