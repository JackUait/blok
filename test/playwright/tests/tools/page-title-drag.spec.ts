import type { Page } from '@playwright/test';
import type { OutputData } from '@/types';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt, HOLDER_ID, resetBlok, saveBlok } from './columns-blocks/_helpers';

/**
 * As in Notion, pressing a page block's title and moving drags the block like
 * its ⋮⋮ handle. A plain click still opens the page.
 */

declare global {
  interface Window {
    __opened?: string[];
    defaultBlockTools: Record<string, { class: unknown }>;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const DATA: OutputData = {
  blocks: [
    { id: 'link', type: 'page', data: { pageId: 'roadmap' } },
    { id: 'p1', type: 'paragraph', data: { text: 'First line' } },
    { id: 'p2', type: 'paragraph', data: { text: 'Second line' } },
  ],
};

const createEditor = async (page: Page): Promise<void> => {
  await resetBlok(page);
  await page.evaluate(async ({ holder, data }) => {
    window.__opened = [];

    const blok = new window.Blok({
      holder,
      data,
      tools: {
        page: {
          class: window.defaultBlockTools.page.class,
          config: {
            href: (pageId: string) => `https://workspace.test/pages/${pageId}`,
            resolve: () => ({ title: 'Roadmap' }),
            open: (pageId: string) => {
              window.__opened?.push(pageId);
            },
          },
        },
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: DATA });
};

const opened = async (page: Page): Promise<string[]> => await page.evaluate(() => window.__opened ?? []);

test.describe('Page block title drag', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await createEditor(page);
    await expect(page.getByTestId('page-title')).toHaveText('Roadmap');
  });

  test('pressing the title and moving drags the block, and does not open the page', async ({ page }) => {
    const title = page.getByTestId('page-title');
    const titleBox = await title.boundingBox();
    const target = await page.getByText('Second line').boundingBox();

    if (titleBox === null || target === null) {
      throw new Error('missing boxes');
    }

    await title.hover();
    await page.mouse.down();
    await page.mouse.move(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2 + 12, { steps: 4 });
    await page.mouse.move(target.x + 40, target.y + target.height - 2, { steps: 15 });
    await expect(page.locator('[data-drop-indicator="bottom"]')).toHaveCount(1);
    await page.mouse.up();

    await expect.poll(async () => (await saveBlok(page)).blocks.map(block => block.id)).toEqual(['p1', 'p2', 'link']);
    expect(await opened(page)).toEqual([]);
    expect(page.url()).not.toContain('workspace.test');
  });

  test('a plain click on the title still opens the page', async ({ page }) => {
    await page.getByTestId('page-title').click();

    await expect.poll(async () => await opened(page)).toEqual(['roadmap']);
    expect((await saveBlok(page)).blocks.map(block => block.id)).toEqual(['link', 'p1', 'p2']);
  });
});
