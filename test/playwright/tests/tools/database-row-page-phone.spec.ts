import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { PHONE, garden, openBlok } from '../helpers/touch';

test.use(PHONE);

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const openRow = async (page: Page): Promise<Locator> => {
  await openBlok(page, garden('list'), 0);
  await page.locator('[data-blok-database-list-row]').filter({ hasText: 'Runner bean' }).tap();
  const row = page.locator('[data-blok-database-drawer]');

  await expect(row).toBeVisible();

  return row;
};

test('a row opens as a page over the whole window', async ({ page }) => {
  const row = await openRow(page);

  await expect.poll(() => row.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  await expect(row.locator('[data-blok-database-drawer-title]')).toHaveCSS('font-size', '28px');
  await expect(row.locator('[data-blok-database-peek-resize]')).toBeHidden();
});

test('its title starts at 26, its values at 154 with over 200 of room', async ({ page }) => {
  const row = await openRow(page);

  await expect.poll(async () => (await row.boundingBox())?.x).toBe(0);
  const start = (node: Element): number => node.getBoundingClientRect().left + parseFloat(getComputedStyle(node).paddingLeft);
  const value = row.locator('[data-blok-database-drawer-prop-value]').first();

  expect(await row.locator('[data-blok-database-drawer-title]').evaluate(start)).toBeCloseTo(26, 0);
  expect(await value.evaluate(start)).toBeCloseTo(154, 0);
  expect((await value.boundingBox())?.width ?? 0).toBeGreaterThan(200);
});

test('it stays open when the phone turns, and Back closes it', async ({ page }) => {
  const row = await openRow(page);

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(row).toBeVisible();
  await expect.poll(async () => (await row.boundingBox())?.width).toBeCloseTo(563, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Back', exact: true }).tap();
  await expect(row).toHaveCount(0);
});

test.describe('in the place of the blocks', () => {
  const STAGE = { id: 'p-stage', name: 'Stage', type: 'select', position: 'a1', config: { options: [{ id: 'o-bed', label: 'In the bed', color: 'green', position: 'a0' }] } };

  /** The host's own bar at the foot of the window, and a row with a long page. */
  const openInPage = async (page: Page, mode: 'side' | 'center' | 'full', width = 390, title: Record<string, unknown> = {}): Promise<Locator> => {
    const lines = Array.from({ length: 40 }, (_, at) => ({ id: `body-${at}`, type: 'paragraph', parent: 'row-2', data: { text: `Body ${at}` } }));
    const blocks = garden('list').map((block) => {
      if (block.id === 'row-2') return { ...block, content: lines.map(({ id }) => id) };
      if (block.id !== 'garden') return block;

      return { ...block, data: { ...block.data, schema: [{ id: 'p-title', name: 'Plant', type: 'title', position: 'a0', ...title }, STAGE], views: [{ id: 'v1', name: 'View', type: 'list', position: 'a0', sorts: [], filters: [], visibleProperties: ['p-title', 'p-stage'], openPagesIn: mode }] } };
    });

    await page.setViewportSize({ width, height: 844 });
    await openBlok(page, [{ id: 'before', type: 'paragraph', data: { text: 'Before the garden' } }, ...blocks, ...lines], 0, { phoneRowPage: 'page' });
    await page.evaluate(() => {
      const bar = document.createElement('button');

      bar.textContent = 'Host bar';
      bar.style.cssText = 'position:fixed;inset:auto 0 0;z-index:1;height:56px';
      bar.addEventListener('click', () => bar.setAttribute('data-pressed', ''));
      document.body.append(bar);
    });
    // At the start of its name: a test that taps the middle of the page next would make it a double tap.
    await page.locator('[data-blok-database-list-row]').filter({ hasText: 'Runner bean' }).tap({ position: { x: 40, y: 12 } });
    const row = page.locator('[data-blok-database-drawer]');

    await expect(row).toHaveAttribute('data-peek-mode', width === 390 ? 'full' : mode);

    return row;
  };

  for (const mode of ['side', 'center', 'full'] as const) {
    test(`a row opened as ${mode} leaves the host's bar in use`, async ({ page }) => {
      const row = await openInPage(page, mode);
      const editor = page.locator('[data-blok-editor]').first();
      const outer = await editor.boundingBox();
      const inner = await row.boundingBox();

      expect(await row.evaluate((node) => node.matches(':popover-open'))).toBe(false);
      expect(inner?.x ?? 0).toBeGreaterThanOrEqual(outer?.x ?? Infinity);
      expect((inner?.x ?? 0) + (inner?.width ?? Infinity)).toBeLessThanOrEqual((outer?.x ?? 0) + (outer?.width ?? 0));
      await expect(page.getByText('Before the garden')).toBeHidden();
      await expect(row.locator('[data-blok-database-drawer-title]')).toHaveCSS('font-size', '28px');
      await expect(row.locator('[data-blok-database-peek-crumbs]')).toBeHidden();
      await page.getByRole('button', { name: 'Host bar' }).tap();
      await expect(page.getByRole('button', { name: 'Host bar' })).toHaveAttribute('data-pressed', '');
      await expect(row).toBeVisible();
    });

    test(`the browser's Back closes a row opened as ${mode}`, async ({ page }) => {
      const row = await openInPage(page, mode);

      await page.goBack();
      await expect(row).toHaveCount(0);
      await expect(page.getByText('Before the garden')).toBeVisible();
    });
  }

  test('its title stands as near the top as over the window', async ({ page }) => {
    const gap = (node: Element): number => (node.querySelector('[data-blok-database-drawer-title]')?.getBoundingClientRect().top ?? Infinity) - node.getBoundingClientRect().top;
    const overWindow = await (await openRow(page)).evaluate(gap);
    const inPage = await (await openInPage(page, 'side')).evaluate(gap);

    expect(inPage).toBeCloseTo(overWindow, 0);
  });

  test('its details open in the page, not over the window', async ({ page }) => {
    const row = await openInPage(page, 'side', 390, { pageLayoutPlacements: [{ id: 'p-stage', place: 'panel' }] });

    await row.locator('[data-blok-database-drawer-details-toggle]').tap();
    const details = row.locator('[data-blok-database-drawer-details]');

    await expect(details).toBeVisible();
    await expect(details).toHaveCSS('position', 'static');
    expect((await details.boundingBox())?.width ?? Infinity).toBeLessThanOrEqual((await row.boundingBox())?.width ?? 0);
  });

  for (const way of ['Escape', 'Back'] as const) {
    test(`${way} closes it, and the focus is on its row again`, async ({ page }) => {
      const row = await openInPage(page, 'side');

      await row.locator('[data-blok-database-drawer-title]').focus();
      if (way === 'Escape') {
        await page.keyboard.press('Escape');
      } else {
        await row.getByRole('button', { name: 'Back', exact: true }).tap();
      }
      await expect(row).toHaveCount(0);
      await expect(page.getByText('Before the garden')).toBeVisible();
      await expect(page.locator('[data-blok-database-list-row]').filter({ hasText: 'Runner bean' })).toBeFocused();
    });
  }

  test('a phone that unfolds and folds keeps the text, the caret and the place', async ({ page }) => {
    const row = await openInPage(page, 'side');
    const line = row.getByText('Body 25', { exact: true });

    await line.scrollIntoViewIfNeeded();
    await line.tap();
    await page.keyboard.press('End');
    await page.keyboard.type(' new');
    const typed = row.getByText(/^Body 25 new/);

    await expect(typed).toBeVisible();
    for (const [width, mode, word] of [[1024, 'side', ' words'], [390, 'full', ' again']] as const) {
      await page.setViewportSize({ width, height: 844 });
      await expect(row).toHaveAttribute('data-peek-mode', mode);
      await expect(typed).toBeInViewport();
      await page.keyboard.type(word);
    }
    await expect(row.getByText('Body 25 new words again', { exact: true })).toBeInViewport();
  });

  test('a window that only gets narrow adds no step to the history', async ({ page }) => {
    const row = await openInPage(page, 'side', 1024);
    const entries = (): Promise<number> => page.evaluate(() => history.length);
    const before = await entries();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(row).toHaveAttribute('data-peek-mode', 'full');
    await expect(page).toHaveURL(/#row-2\?full$/);
    await page.setViewportSize({ width: 1024, height: 844 });
    await expect(row).toHaveAttribute('data-peek-mode', 'side');
    await expect(page).not.toHaveURL(/#/);
    expect(await entries()).toBe(before);
    await expect(row).toBeVisible();
  });

  test('one Back closes a row that a phone opened and a wider window shows as a peek', async ({ page }) => {
    const row = await openInPage(page, 'side');

    await page.setViewportSize({ width: 1024, height: 844 });
    await expect(row).toHaveAttribute('data-peek-mode', 'side');
    await page.goBack();
    await expect(row).toHaveCount(0);
    await expect(page.getByText('Before the garden')).toBeVisible();
  });
});
