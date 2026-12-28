import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { DatabaseConfig, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, barTool, garden, openBlok } from '../helpers/touch';

interface Told { id: string; kind: string; coversWindow: boolean; open: boolean }

declare global {
  interface Window {
    toldLayers: Told[];
  }
}

test.beforeAll(() => ensureBlokBundleBuilt());

const PICTURE = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22600%22 height=%22400%22%3E%3Crect width=%22600%22 height=%22400%22 fill=%22%23789%22/%3E%3C/svg%3E';
const line = (id: string, text: string): OutputData['blocks'][number] => ({ id, type: 'paragraph', data: { text } });
const textOf = (page: Page, id: string): Locator => page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`);
const sheet = (page: Page): Locator => page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]').last().getByTestId('popover-container').first();
const told = (page: Page): Promise<Told[]> => page.evaluate(() => window.toldLayers);

/** Opens a page with something before it, and a host that keeps one step in the history for each open layer. */
const openWithHost = async (page: Page, blocks: OutputData['blocks'], database: DatabaseConfig = {}): Promise<void> => {
  await page.goto('about:blank');
  await openBlok(page, blocks, 16, database);
  await page.evaluate(() => {
    const layers: Array<{ id: string; close: () => boolean }> = [];
    const own = { steps: 0 };

    window.toldLayers = [];
    window.blokInstance?.events.on('layer:changed', ({ id, kind, coversWindow, open, close }) => {
      window.toldLayers.push({ id, kind, coversWindow, open });
      if (open) {
        layers.push({ id, close });
        own.steps += 1;
        history.pushState({ layer: own.steps }, '');
      } else {
        layers.splice(layers.findIndex((layer) => layer.id === id), 1);
      }
    });
    window.addEventListener('popstate', () => {
      own.steps -= 1;
      if (layers.length > own.steps && layers.at(-1)?.close() === false) {
        own.steps += 1;
        history.pushState({ layer: own.steps }, '');
      }
    });
  });
};
const back = async (page: Page): Promise<void> => {
  await page.goBack({ waitUntil: 'commit' });
  // Back that leaves the page says so here, not in a wait for something on it.
  expect(page.url()).toContain('test.html');
};

test.describe('Back on a phone', () => {
  test.use(PHONE);

  test('goes from a page of the menu to the menu, then closes it, and the words stay', async ({ page }) => {
    await openWithHost(page, [line('one', 'Plant the beans')]);
    await textOf(page, 'one').tap();
    await page.keyboard.press('End');
    await page.keyboard.type(' now');
    await barTool(page, 'More options').tap();
    await sheet(page).getByRole('menuitem', { name: 'Turn into' }).tap();
    await expect(sheet(page).getByRole('button', { name: 'Back' })).toBeVisible();

    await back(page);
    await expect(sheet(page).getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    await back(page);
    await expect(sheet(page)).toBeHidden();
    await expect(textOf(page, 'one')).toHaveText('Plant the beans now');

    const all = await told(page);

    expect(all.map(({ kind, open }) => [kind, open])).toEqual([['sheet', true], ['sheet', true], ['sheet', false], ['sheet', false]]);
    expect(all.map(({ id }) => id)).toEqual([all[0].id, all[1].id, all[1].id, all[0].id]);
  });

  test('goes from a page of the view settings to their first page, then closes them', async ({ page }) => {
    await openWithHost(page, garden('table'));
    await page.getByTestId('database-toolbar-settings').tap();
    await sheet(page).getByText('Layout', { exact: true }).tap();
    await expect(sheet(page).getByTestId('popover-header-text')).toHaveText('Layout');

    await back(page);
    await expect(sheet(page).getByRole('button', { name: 'Back' })).toHaveCount(0);
    await back(page);
    await expect(sheet(page)).toBeHidden();
  });

  test('says no to a question, and the database stays', async ({ page }) => {
    await openWithHost(page, garden('table'));
    await page.locator('[data-blok-database-title][contenteditable]').first().tap();
    await page.locator('[data-blok-mobile-bar]').getByRole('button', { name: 'Delete', exact: true }).tap();
    await expect(page.getByRole('alertdialog')).toBeVisible();

    await back(page);
    await expect(page.getByRole('alertdialog')).toBeHidden();
    await expect(page.locator('[data-blok-component="database"]')).toHaveCount(1);
  });

  test('closes a picture that is shown large', async ({ page }) => {
    await openWithHost(page, [{ id: 'pic', type: 'image', data: { url: PICTURE, alt: 'Harbour' } }]);
    await page.locator('[data-blok-id="pic"] img').first().tap();
    const large = page.getByRole('dialog');

    await expect(large).toBeVisible();
    expect(await told(page)).toMatchObject([{ kind: 'preview', coversWindow: true, open: true }]);
    await back(page);
    await expect(large).toBeHidden();
  });

  test('closes a table that fills the window', async ({ page }) => {
    await openWithHost(page, [{ id: 'grid', type: 'table', data: { withHeadings: false, content: [['Rye', 'Oat'], ['Two', 'One']] } }]);
    await page.locator('[data-blok-table-cell]').first().tap();
    await page.getByRole('button', { name: /full screen/i }).tap();
    const large = page.getByRole('dialog');

    await expect(large).toBeVisible();
    expect(await told(page)).toMatchObject([{ kind: 'dialog', coversWindow: true, open: true }]);
    await back(page);
    await expect(large).toBeHidden();
    await expect(page.locator('[data-blok-table-cell]').first()).toHaveText('Rye');
  });

  test('closes a video that is shown large', async ({ page }) => {
    await openWithHost(page, [{ id: 'film', type: 'video', data: { url: '/test/playwright/fixtures/video/clip.webm' } }]);
    await page.locator('[data-blok-id="film"] [data-action="theater"]').evaluate((button: HTMLElement) => button.click());
    const figure = page.locator('[data-blok-id="film"] [data-theater]');

    await expect(figure).toHaveAttribute('data-theater', 'true');
    expect(await told(page)).toMatchObject([{ kind: 'preview', open: true }]);
    await back(page);
    await expect(figure).toHaveAttribute('data-theater', 'false');
  });

  test('closes a row that opens over the whole window', async ({ page }) => {
    await openWithHost(page, garden('list'));
    await page.locator('[data-blok-database-list-row]').first().tap({ position: { x: 40, y: 12 } });
    const row = page.locator('[data-blok-database-drawer]');

    await expect(row).toBeVisible();
    expect(await told(page)).toMatchObject([{ kind: 'dialog', coversWindow: true, open: true }]);
    await back(page);
    await expect(row).toBeHidden();
  });

  test('a row that opens as a page has its own step, and sends nothing', async ({ page }) => {
    await openWithHost(page, garden('list'), { phoneRowPage: 'page' });
    await page.locator('[data-blok-database-list-row]').first().tap({ position: { x: 40, y: 12 } });
    const row = page.locator('[data-blok-database-drawer]');

    await expect(row).toHaveAttribute('data-peek-mode', 'full');
    expect(await told(page)).toEqual([]);
    await back(page);
    await expect(row).toBeHidden();
  });

  test('a menu that gives way to another tells both in one task', async ({ page }) => {
    await openWithHost(page, [
      { id: 'cols', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'cols', content: ['one'] }, { ...line('one', 'Left'), parent: 'c1' },
      { id: 'c2', type: 'column', data: {}, parent: 'cols', content: ['two'] }, { ...line('two', 'Right'), parent: 'c2' },
    ]);
    await page.evaluate(() => {
      const seen: boolean[][] = [];

      window.blokInstance?.events.on('layer:changed', ({ open }) => {
        if (seen.length === 0 || seen[seen.length - 1].length === 0) {
          seen.push([]);
        }
        seen[seen.length - 1].push(open);
        setTimeout(() => seen.push([]));
      });
      Object.assign(window, { seenTogether: seen });
    });
    await textOf(page, 'two').tap();
    await barTool(page, 'More options').tap();
    await expect(sheet(page)).toBeVisible();
    await sheet(page).getByRole('menuitem', { name: 'Columns', exact: true }).tap();
    await expect(sheet(page).getByText('Columns', { exact: true }).first()).toBeVisible();

    const together = await page.evaluate(() => (Reflect.get(window, 'seenTogether') as boolean[][]).filter((group) => group.length > 0));

    expect(together.map((group) => [...group].sort())).toEqual([[true], [false, true]]);
  });

  test('an editor that goes away with its menu open says that the menu is gone', async ({ page }) => {
    await openWithHost(page, [line('one', 'Plant the beans')]);
    await textOf(page, 'one').tap();
    await barTool(page, 'More options').tap();
    await expect(sheet(page)).toBeVisible();
    await page.evaluate(() => window.blokInstance?.destroy());

    expect((await told(page)).map(({ open }) => open)).toEqual([true, false]);
  });
});

test.describe('with a mouse in a wide window', () => {
  test('a menu beside a block is no layer', async ({ page }) => {
    await openWithHost(page, [line('one', 'Plant the beans'), ...garden('table')]);
    await textOf(page, 'one').hover();
    await page.getByTestId('settings-toggler').click();
    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    expect(await told(page)).toEqual([]);
  });
});
