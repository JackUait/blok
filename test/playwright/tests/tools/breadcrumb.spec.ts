import type { Locator, Page } from '@playwright/test';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt } from './columns-blocks/_helpers';

/*
 * Notion's breadcrumb, measured 2026-12-14 (~/Packages/.blok-undo/breadcrumb/spec.md).
 */

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

interface Crumb { pageId: string; title?: string; icon?: { type: 'emoji'; value: string } }

const trailOf = (count: number): Crumb[] =>
  Array.from({ length: count }, (_, index) => ({ pageId: `p${index + 1}`, title: `Page ${index + 1}` }));

/** An editor whose page sits under `trail`; `opened` collects the pages the block opens. */
const mount = async (page: Page, trail: Crumb[], blocks: unknown[]): Promise<void> => {
  await page.evaluate(async ({ pages, input }) => {
    const win = window as unknown as {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => void };
      BlokBreadcrumb: unknown;
      blokInstance?: { destroy?: () => void };
      opened: string[];
    };

    win.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:720px;margin:120px auto 0';
    document.body.append(holder);
    win.opened = [];
    const blok = new win.Blok({
      holder,
      tools: {
        breadcrumb: {
          class: win.BlokBreadcrumb,
          config: {
            trail: () => pages,
            href: (id: string) => `#${id}`,
            open: (id: string) => win.opened.push(id),
          },
        },
      },
      data: { blocks: input },
    });

    win.blokInstance = blok;
    await blok.isReady;
  }, { pages: trail, input: blocks });
};

const box = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await locator.boundingBox();

  if (found === null) {
    throw new Error('not rendered');
  }

  return found;
};

const crumbs = (page: Page): Locator => page.locator('[data-blok-breadcrumb-block] [data-blok-crumb]');

test.describe('Breadcrumb block', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('is in the "/" menu under Advanced blocks and draws the page trail', async ({ page }) => {
    await mount(page, trailOf(3), [{ type: 'paragraph', data: { text: '' } }]);
    await page.locator('[contenteditable="true"]').first().click();
    await page.keyboard.type('/breadcrumb');
    await expect(page.getByRole('option', { name: 'Breadcrumb' })).toBeVisible();
    await page.keyboard.press('Enter');

    await expect(crumbs(page)).toHaveText(['Page 1', 'Page 2', 'Page 3']);
    await expect(crumbs(page).nth(0)).toHaveAttribute('href', '#p1');
    await expect(crumbs(page).nth(2)).toHaveAttribute('aria-current', 'page');
    const saved = await page.evaluate(async () => (window as unknown as { blokInstance: { save: () => Promise<{ blocks: Array<{ type: string; data: unknown }> }> } }).blokInstance.save());

    expect(saved.blocks.find((block) => block.type === 'breadcrumb')?.data).toEqual({});
  });

  test('draws crumbs at Notion\'s sizes', async ({ page }) => {
    await mount(page, [
      { pageId: 'a', title: 'Root' },
      { pageId: 'b', title: 'Mid', icon: { type: 'emoji', value: '🦽' } },
      { pageId: 'c', title: 'Leaf' },
    ], [{ type: 'breadcrumb', data: {} }]);
    await expect(crumbs(page)).toHaveCount(3);

    const [root, mid, leaf] = [crumbs(page).nth(0), crumbs(page).nth(1), crumbs(page).nth(2)];
    const rootBox = await box(root);
    const leafBox = await box(leaf);
    const rootText = await box(root.locator('[data-blok-crumb-title]'));
    const midIcon = await box(mid.locator('[data-blok-crumb-icon]'));
    const midBox = await box(mid);
    const midText = await box(mid.locator('[data-blok-crumb-title]'));
    const sep = await box(page.locator('[data-blok-crumb-separator]').first());
    const leafText = await box(leaf.locator('[data-blok-crumb-title]'));

    expect(rootBox.height).toBe(24);
    expect(leafBox.height).toBe(28);
    expect(rootText.x - rootBox.x).toBe(6);
    expect(midIcon.x - midBox.x).toBe(3);
    expect(midIcon.width).toBe(18);
    expect(midText.x - (midIcon.x + midIcon.width)).toBe(5);
    expect(sep.width).toBe(6);
    expect(leafText.x - leafBox.x).toBe(12);
    expect(await root.evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');
    // A crumb is a link in primary ink, never the editor's blue underlined link.
    expect(await root.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('none');
    expect(await root.evaluate((el) => getComputedStyle(el).color)).toBe(await leaf.evaluate((el) => getComputedStyle(el).color));
    expect(await page.locator('[data-blok-crumb-separator]').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('13px');
  });

  test('cuts a long title at 200px', async ({ page }) => {
    await mount(page, [{ pageId: 'a', title: 'A very long page title that keeps going and going far past the limit' }, { pageId: 'b', title: 'Leaf' }], [{ type: 'breadcrumb', data: {} }]);

    expect((await box(crumbs(page).first().locator('[data-blok-crumb-title]'))).width).toBe(200);
  });

  test('a click on the current page\'s crumb scrolls the page to its top', async ({ page }) => {
    const lines = Array.from({ length: 80 }, (_, index) => ({ type: 'paragraph', data: { text: `Line ${index}` } }));

    await mount(page, trailOf(2), [{ type: 'breadcrumb', data: {} }, ...lines, { type: 'breadcrumb', data: {} }]);
    const lastCurrent = page.locator('[data-blok-crumb-current]').last();

    await lastCurrent.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
    await lastCurrent.click();

    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([]);
  });

  test('a click on the row beside the crumbs selects the block, as in Notion', async ({ page }) => {
    await mount(page, trailOf(2), [{ type: 'paragraph', data: { text: 'Above' } }, { type: 'breadcrumb', data: {} }]);
    const holder = page.locator('[data-blok-component="breadcrumb"]');
    const box = await holder.locator(':scope > [data-blok-element-content]').boundingBox();

    if (box === null) {
      throw new Error('no breadcrumb');
    }
    // Empty room to the right of the last crumb, inside the block box (RULES E2).
    await page.mouse.click(box.x + box.width - 40, box.y + box.height / 2);

    await expect(holder).toHaveAttribute('data-blok-selected', 'true');
    expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([]);
  });

  test('a click on a crumb opens its page and selects nothing', async ({ page }) => {
    await mount(page, trailOf(2), [{ type: 'breadcrumb', data: {} }]);
    await crumbs(page).first().click();

    expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(['p1']);
    await expect(page.locator('[data-blok-component="breadcrumb"]')).not.toHaveAttribute('data-blok-selected', 'true');
  });

  test('its block menu is headed "Breadcrumb" and has no Turn into or Color, as in Notion', async ({ page }) => {
    await mount(page, trailOf(2), [{ type: 'paragraph', data: { text: 'Above' } }, { type: 'breadcrumb', data: {} }]);
    const holder = page.locator('[data-blok-component="breadcrumb"]');

    await holder.hover();
    await page.getByTestId('settings-toggler').click();
    const menu = page.getByTestId('block-tunes-popover');

    await expect(menu.getByTestId('block-menu-title')).toHaveText('Breadcrumb');
    await expect(menu.getByRole('menuitem', { name: 'Turn into' })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: 'Color' })).toHaveCount(0);
  });

  test('opens a page on a plain click on a crumb', async ({ page }) => {
    await mount(page, trailOf(3), [{ type: 'breadcrumb', data: {} }]);
    await crumbs(page).nth(1).click();

    expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(['p2']);
  });

  test('folds past 4 pages and lists the hidden ones under "…", nested ones after a ↳', async ({ page }) => {
    await mount(page, trailOf(7), [{ type: 'breadcrumb', data: {} }]);
    await expect(crumbs(page)).toHaveText(['Page 1', 'Page 5', 'Page 6', 'Page 7']);

    const more = page.locator('[data-blok-crumb-more]');
    const moreBox = await box(more);

    expect(moreBox.height).toBe(24);
    await more.click();
    const menu = page.locator('[data-blok-page-menu]');
    const rows = menu.getByRole('menuitem');

    await expect(rows).toHaveText(['Page 2', 'Page 3', 'Page 4']);
    // The card hangs off <body>, yet takes the editor's font.
    expect(await rows.first().evaluate((el) => getComputedStyle(el).fontFamily)).toBe(await more.evaluate((el) => getComputedStyle(el).fontFamily));
    const card = await box(menu);
    const first = await box(rows.nth(0));
    const second = await box(rows.nth(1));

    // Notion hangs the list straight under "…", 240 wide, rows 28 tall and 1px apart.
    expect(card.x).toBe(moreBox.x);
    expect(card.y).toBe(moreBox.y + moreBox.height);
    expect(card.width).toBe(240);
    expect(first.height).toBe(28);
    expect(second.y - (first.y + first.height)).toBe(1);
    // The label sits on 40, and on 66 after a ↳.
    expect((await box(rows.nth(0).locator('[data-blok-page-menu-title]'))).x - card.x).toBe(40);
    expect((await box(rows.nth(1).locator('[data-blok-page-menu-title]'))).x - card.x).toBe(66);

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();

    await more.click();
    await rows.nth(1).click();
    expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(['p3']);
    await expect(menu).toHaveCount(0);
  });
});

test.describe('Breadcrumb block keyboard', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('arrow keys move through the "…" list, and the editor stays where it was', async ({ page }) => {
    await mount(page, trailOf(7), [{ type: 'breadcrumb', data: {} }, { type: 'paragraph', data: { text: 'A' } }, { type: 'paragraph', data: { text: 'B' } }]);
    const current = (): Promise<number> => page.evaluate(() =>
      (window as unknown as { blokInstance: { blocks: { getCurrentBlockIndex: () => number } } }).blokInstance.blocks.getCurrentBlockIndex());

    await page.locator('[data-blok-crumb-more]').click();
    const rows = page.locator('[data-blok-page-menu]').getByRole('menuitem');

    await expect(rows.first()).toBeFocused();
    const before = await current();

    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(2)).toBeFocused();
    expect(await current()).toBe(before);

    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(['p4']);
  });
});

test.describe('Breadcrumbs, outside the editor', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('the page holds still while a card is open, and scrolls again once it closes', async ({ page }) => {
    await page.evaluate(() => {
      const win = window as unknown as { BlokBreadcrumbs: new (options: unknown) => unknown };
      const holder = document.createElement('div');

      holder.setAttribute('data-blok-testid', 'scroll-bar');
      holder.style.cssText = 'margin:20px 42px';
      document.body.prepend(holder);
      document.body.style.minHeight = '3000px';
      new win.BlokBreadcrumbs({
        holder,
        trail: [{ pageId: 'notes', title: 'Notes' }, { pageId: 'leaf', title: 'Leaf' }],
        pages: { children: async () => [{ pageId: 'notes', title: 'Notes' }, { pageId: 'more', title: 'More' }] },
      });
    });
    await page.getByTestId('scroll-bar').locator('[data-blok-crumb]').first().hover();
    const menus = page.locator('[data-blok-page-menu]');

    await expect(menus).toHaveCount(1);
    await page.mouse.wheel(0, 400);
    await page.keyboard.press('PageDown');

    await expect(menus).toHaveCount(1);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await page.mouse.move(600, 600);
    await expect(menus).toHaveCount(0);
    await page.mouse.wheel(0, 400);

    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });

  test('a long list stops at 70% of the window, as in Notion, and scrolls inside the card', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => {
      const win = window as unknown as { BlokBreadcrumbs: new (options: unknown) => unknown };
      const holder = document.createElement('div');
      const many = Array.from({ length: 60 }, (_, i) => ({ pageId: `p${i}`, title: `Page ${i}` }));

      holder.setAttribute('data-blok-testid', 'tall-bar');
      holder.style.cssText = 'margin:20px 42px';
      document.body.prepend(holder);
      document.body.style.minHeight = '3000px';
      new win.BlokBreadcrumbs({
        holder,
        trail: [{ pageId: 'p0', title: 'Page 0' }, { pageId: 'leaf', title: 'Leaf' }],
        pages: { children: async () => many },
      });
    });
    await page.getByTestId('tall-bar').locator('[data-blok-crumb]').first().hover();
    const card = page.locator('[data-blok-page-menu]');

    await expect(card).toHaveCount(1);
    const more = card.getByRole('menuitem', { name: /more/ });

    if (await more.count() > 0) {
      await more.click();
    }
    await expect.poll(async () => (await card.boundingBox())?.height).toBeCloseTo(630, 0);

    const box = await card.boundingBox();

    if (box === null) {
      throw new Error('no card box');
    }
    await page.mouse.move(box.x + 100, box.y + 300);
    await page.mouse.wheel(0, 300);

    await expect.poll(() => card.locator('[data-blok-page-menu-body]').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('a database page lists its views under "Views" and opens the picked one', async ({ page }) => {
    await page.evaluate(() => {
      const win = window as unknown as { BlokBreadcrumbs: new (options: unknown) => unknown; opened: Array<[string, string | undefined]> };
      const holder = document.createElement('div');

      win.opened = [];
      holder.setAttribute('data-blok-testid', 'views-bar');
      holder.style.cssText = 'position:fixed;top:10px;left:42px';
      document.body.append(holder);
      new win.BlokBreadcrumbs({
        holder,
        trail: [{ pageId: 'notes', title: 'Notes' }, { pageId: 'leaf', title: 'Leaf' }],
        pages: {
          children: async () => [
            { pageId: 'notes', title: 'Notes' },
            { pageId: 'tasks', title: 'Tasks', views: [{ viewId: 'v1', name: 'Table', type: 'table' }, { viewId: 'v2', name: 'Board', type: 'board' }] },
          ],
          open: (id: string, ctx: { viewId?: string }) => win.opened.push([id, ctx.viewId]),
        },
      });
    });
    await page.getByTestId('views-bar').locator('[data-blok-crumb]').first().hover();
    const menus = page.locator('[data-blok-page-menu]');

    await menus.first().getByRole('menuitem', { name: 'Tasks' }).hover();
    await expect(menus).toHaveCount(2);
    await expect(menus.nth(1).locator('[data-blok-page-menu-label]')).toHaveText('Views');
    await expect(menus.nth(1).getByRole('menuitem')).toHaveText(['Table', 'Board']);
    await menus.nth(1).getByRole('menuitem', { name: 'Board' }).click();

    expect(await page.evaluate(() => (window as unknown as { opened: unknown[] }).opened)).toEqual([['tasks', 'v2']]);
  });

  test('opens a crumb\'s sibling pages on hover, and a row\'s children beside it', async ({ page }) => {
    await page.evaluate(() => {
      const win = window as unknown as { BlokBreadcrumbs: new (options: unknown) => unknown };
      const holder = document.createElement('div');
      const tree: Record<string, Array<{ pageId: string; title: string; hasChildren?: boolean }>> = {
        root: [{ pageId: 'home', title: 'Home', hasChildren: true }, { pageId: 'notes', title: 'Notes' }],
        home: [{ pageId: 'plans', title: 'Plans', hasChildren: true }, { pageId: 'ideas', title: 'Ideas' }],
        plans: [{ pageId: 'q1', title: 'Q1' }],
      };

      holder.id = 'bar';
      holder.setAttribute('data-blok-testid', 'bar');
      holder.style.cssText = 'position:fixed;top:10px;left:42px';
      document.body.append(holder);
      new win.BlokBreadcrumbs({
        holder,
        trail: [{ pageId: 'home', title: 'Home' }, { pageId: 'plans', title: 'Plans' }],
        pages: { children: async (id: string | null) => tree[id ?? 'root'] ?? [], href: (id: string) => `#${id}` },
        label: 'Private',
      });
    });
    const home = page.getByTestId('bar').locator('[data-blok-crumb]').first();

    expect(await home.evaluate((el) => getComputedStyle(el).fontSize)).toBe('14px');
    await home.hover();
    const menus = page.locator('[data-blok-page-menu]');

    await expect(menus).toHaveCount(1);
    await expect(menus.first().locator('[data-blok-page-menu-label]')).toHaveText('Private');
    await expect(menus.first().getByRole('menuitem')).toHaveText(['Home', 'Notes']);

    const card = await box(menus.first());
    const crumb = await box(home);

    expect(card.x).toBe(crumb.x);
    expect(card.y).toBe(crumb.y + crumb.height + 4);

    const homeRow = menus.first().getByRole('menuitem', { name: 'Home' });

    await homeRow.hover();
    await expect(menus).toHaveCount(2);
    await expect(menus.nth(1).getByRole('menuitem')).toHaveText(['Plans', 'Ideas']);
    const sub = await box(menus.nth(1));
    const row = await box(homeRow);

    expect(sub.x).toBe(card.x + card.width);
    expect(sub.y).toBe(row.y);

    await page.mouse.move(600, 600);
    await expect(menus).toHaveCount(0);
  });
});
