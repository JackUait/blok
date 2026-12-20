import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/*
 * Drag highlights, as in Notion:
 * - the ghost is a clone of each dragged block at opacity 0.4, with no
 *   background and no shadow;
 * - the dragged blocks stay in place at full opacity, and no selection plate
 *   shows while dragging;
 * - after the drop the dropped blocks are selected, even when the drop moved nothing.
 */

const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
    BlokDatabase: unknown;
    BlokDatabaseRow: unknown;
  }
}

const FIXTURE: OutputData = {
  blocks: [
    { id: 'p1', type: 'paragraph', data: { text: 'First' } },
    { id: 'p2', type: 'paragraph', data: { text: 'Second' } },
    { id: 'p3', type: 'paragraph', data: { text: 'Third' } },
    { id: 'p4', type: 'paragraph', data: { text: 'Fourth' } },
  ],
};

const createBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async (initialData) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById('blok')?.remove();

    const container = document.createElement('div');

    container.id = 'blok';
    document.body.appendChild(container);

    const blok = new window.Blok({ holder: 'blok', data: initialData });

    window.blokInstance = blok;
    await blok.isReady;
  }, FIXTURE);
};

const contentBox = async (page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await page.locator(`[data-blok-id="${id}"] [data-blok-element-content]`).first().boundingBox();

  if (!box) {
    throw new Error(`missing content box for ${id}`);
  }

  return box;
};

/** Presses the ⋮⋮ handle of a block and moves past the drag threshold. */
const startDrag = async (page: Page, id: string): Promise<void> => {
  const box = await contentBox(page, id);

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const handle = page.locator(HANDLE);

  await expect(handle).toBeVisible();

  const handleBox = await handle.boundingBox();

  if (!handleBox) {
    throw new Error('missing handle box');
  }

  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 20, handleBox.y + handleBox.height / 2 + 20, { steps: 5 });
  await expect(page.getByTestId('drag-preview')).toHaveCount(1);
};

const selectedIds = async (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]'))
    .map(el => el.getAttribute('data-blok-id') ?? ''));

/** Whether a block shows its selection plate, and the holder's opacity. */
const plateOf = async (page: Page, id: string): Promise<{ plate: boolean; opacity: string }> => page.evaluate((blockId) => {
  const holder = document.querySelector(`[data-blok-id="${blockId}"]`);
  const content = holder?.querySelector(':scope > [data-blok-element-content]');

  if (!(holder instanceof HTMLElement) || !(content instanceof HTMLElement)) {
    throw new Error(`no block ${blockId}`);
  }

  const after = getComputedStyle(content, '::after');
  // An ::after with no content is not drawn at all.
  const plate = after.display !== 'none' && after.content !== 'none' && after.content !== 'normal';

  return { plate, opacity: getComputedStyle(holder).opacity };
}, id);

/** Selects p1 and p2 as blocks: Escape in p1, then Shift+ArrowDown. */
const selectFirstTwo = async (page: Page): Promise<void> => {
  await page.locator('[data-blok-id="p1"] [contenteditable="true"]').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => selectedIds(page)).toEqual(['p1', 'p2']);
};

test.describe('drag highlights', () => {
  test.beforeAll(async () => {
    await ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await gotoTestPage(page);
    await createBlok(page);
  });

  test('the ghost is the block at opacity 0.4, with no background or shadow', async ({ page }) => {
    await startDrag(page, 'p1');

    const ghost = await page.getByTestId('drag-preview').evaluate((el) => {
      const style = getComputedStyle(el);

      return { opacity: style.opacity, background: style.backgroundColor, shadow: style.boxShadow };
    });

    expect(ghost).toEqual({ opacity: '0.4', background: 'rgba(0, 0, 0, 0)', shadow: 'none' });

    await page.mouse.up();
  });

  // Notion moves the ghost by the pointer's travel (translate3d(x - grabX, y - grabY)),
  // so it starts on top of the block and keeps the spot it was grabbed at.
  test('the ghost keeps the spot it was grabbed at, with no offset', async ({ page }) => {
    const before = await contentBox(page, 'p2');

    await startDrag(page, 'p2');

    const ghost = await page.getByTestId('drag-preview').boundingBox();

    // The ghost is Notion's block box, 6px out of the content box.
    expect(ghost?.x).toBeCloseTo(before.x + 20 - 6, 0);
    expect(ghost?.y).toBeCloseTo(before.y + 20, 0);

    await page.mouse.up();
  });

  test('a ghost copied from selected blocks carries no plate', async ({ page }) => {
    await selectFirstTwo(page);
    await startDrag(page, 'p1');

    const plates = await page.getByTestId('drag-preview').locator('[data-blok-element-content]').evaluateAll((clones) => clones.map((clone) => {
      const after = getComputedStyle(clone, '::after');

      return after.display !== 'none' && after.content !== 'none' && after.content !== 'normal';
    }));

    expect(plates).toEqual([ false, false ]);

    await page.mouse.up();
  });

  test('several dragged blocks stay at full opacity and show no plate, one ghost each', async ({ page }) => {
    await selectFirstTwo(page);
    await startDrag(page, 'p1');

    expect(await plateOf(page, 'p1')).toEqual({ plate: false, opacity: '1' });
    expect(await plateOf(page, 'p2')).toEqual({ plate: false, opacity: '1' });
    await expect(page.getByTestId('drag-preview').locator('[data-blok-element-content]')).toHaveCount(2);

    const target = await contentBox(page, 'p4');

    await page.mouse.move(target.x + 40, target.y + target.height - 3, { steps: 10 });
    await expect(page.locator('[data-blok-id="p4"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    await page.mouse.up();

    await expect.poll(() => selectedIds(page)).toEqual(['p1', 'p2']);
    expect((await plateOf(page, 'p1')).plate).toBe(true);
  });

  test('a single dragged block shows no plate while dragging and is selected after the drop', async ({ page }) => {
    await page.locator('[data-blok-id="p1"] [contenteditable="true"]').click();
    await page.keyboard.press('Escape');
    await expect.poll(() => selectedIds(page)).toEqual(['p1']);

    await startDrag(page, 'p1');

    expect(await plateOf(page, 'p1')).toEqual({ plate: false, opacity: '1' });

    const target = await contentBox(page, 'p3');

    await page.mouse.move(target.x + 40, target.y + target.height - 3, { steps: 10 });
    await expect(page.locator('[data-blok-id="p3"]')).toHaveAttribute('data-drop-indicator', 'bottom');
    await page.mouse.up();

    await expect.poll(() => selectedIds(page)).toEqual(['p1']);
  });

  test('a drop that moves nothing leaves the dragged block selected', async ({ page }) => {
    await startDrag(page, 'p2');

    const own = await contentBox(page, 'p2');

    await page.mouse.move(own.x + own.width / 2, own.y + own.height / 2, { steps: 5 });
    await expect(page.locator('[data-drop-indicator]')).toHaveCount(0);
    await page.mouse.up();

    await expect.poll(() => selectedIds(page)).toEqual(['p2']);
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.isContentEditable ?? false)).toBe(false);
  });

  // Notion's ghost of an inline database is its table alone (708x184), not the title and toolbar.
  test('the ghost of an inline database is its view alone, with the +N badge', async ({ page }) => {
    await page.evaluate(async () => {
      await window.blokInstance?.destroy?.();
      document.getElementById('blok')?.remove();

      const container = document.createElement('div');

      container.id = 'blok';
      document.body.appendChild(container);

      const blok = new window.Blok({
        holder: 'blok',
        tools: { database: { class: window.BlokDatabase }, 'database-row': { class: window.BlokDatabaseRow } },
        data: { blocks: [
          { id: 'p1', type: 'paragraph', data: { text: 'Above' } },
          { id: 'db', type: 'database', data: {
            title: 'Tasks',
            schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
            views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['name'] }],
            activeViewId: 'v',
          }, content: ['r1', 'r2'] },
          { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { name: 'One' } } },
          { id: 'r2', type: 'database-row', parent: 'db', data: { position: 'a1', properties: { name: 'Two' } } },
          { id: 'p2', type: 'paragraph', data: { text: 'Below' } },
        ] },
      });

      window.blokInstance = blok;
      await blok.isReady;
    });

    const title = page.locator('[data-blok-id="db"] [data-blok-database-title-row]');

    await title.hover();

    const handle = page.locator(HANDLE);

    await expect(handle).toBeVisible();

    const handleBox = await handle.boundingBox();

    if (!handleBox) {
      throw new Error('missing handle box');
    }

    const view = await page.locator('[data-blok-id="db"] [data-blok-drag-ghost]').boundingBox();

    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(handleBox.x + handleBox.width / 2 + 20, handleBox.y + handleBox.height / 2 + 20, { steps: 5 });

    const ghost = page.getByTestId('drag-preview');

    await expect(ghost).toHaveCount(1);

    const box = await ghost.boundingBox();

    expect(view).not.toBeNull();
    expect(box?.width).toBeCloseTo(view?.width ?? 0, 0);
    expect(box?.height).toBeCloseTo(view?.height ?? 0, 0);
    // The grabbed spot stays: the ghost sits where the view was, moved by the pointer's travel.
    expect(box?.x).toBeCloseTo((view?.x ?? 0) + 20, 0);
    expect(box?.y).toBeCloseTo((view?.y ?? 0) + 20, 0);
    await expect(ghost.locator('[data-blok-children-badge]')).toHaveText('+2');

    await page.mouse.up();
  });
});
