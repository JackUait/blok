import type { Locator, Page } from '@playwright/test';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt, HOLDER_ID, resetBlok, saveRaw } from './columns-blocks/_helpers';

/** "/" Link to page: the search is typed in the block, and the pages list under it. */

declare global {
  interface Window {
    defaultBlockTools: Record<string, { class: unknown }>;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const createEditor = async (page: Page): Promise<void> => {
  await resetBlok(page);
  await page.evaluate(async ({ holder }) => {
    // The fixture's default tools leave page-link out. A variable keeps tsc from resolving the built bundle.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const { PageLink } = await import(toolsUrl) as { PageLink: unknown };
    const pages = [
      { pageId: 'roadmap', title: 'Roadmap', path: ['Work', 'Team'], status: 'draft' as const },
      { pageId: 'notes', title: 'Meeting notes', path: ['Work'] },
    ];
    const config = {
      search: (query: string) => Promise.resolve(pages.filter((p) => p.title.toLowerCase().includes(query.toLowerCase()))),
      resolve: (pageId: string) => {
        const hit = pages.find((p) => p.pageId === pageId);

        return hit === undefined ? null : { title: hit.title, path: hit.path, status: hit.status };
      },
    };
    const blok = new window.Blok({
      holder,
      data: { blocks: [{ id: 'target', type: 'paragraph', data: { text: '' } }] },
      tools: {
        page: { class: window.defaultBlockTools.page.class, config },
        'page-link': { class: PageLink, config },
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID });
};

const paragraphOf = (page: Page): Locator => page.locator('[data-blok-element-content] [contenteditable="true"]').first();

const openLinkToPage = async (page: Page): Promise<void> => {
  await paragraphOf(page).click();
  await page.keyboard.type('/link');
  await expect(page.getByRole('option', { name: 'Link to page' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('page-picker-option').first()).toBeVisible();
};

test.describe('Link to page from the "/" menu', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await createEditor(page);
  });

  test('the block becomes the search: "/link" goes, a placeholder shows, the caret stays', async ({ page }) => {
    await openLinkToPage(page);

    const paragraph = paragraphOf(page);

    await expect(page.getByTestId('page-picker-search-input')).toHaveCount(0);
    await expect(paragraph).toBeFocused();
    await expect(paragraph).toHaveText('');
    await expect(paragraph).toHaveAttribute('data-blok-slash-search', 'Search for a page…');
    await expect(page.getByText('Select a page', { exact: true })).toBeVisible();

    const shown = await paragraph.evaluate((element) => getComputedStyle(element, '::after').content);

    expect(shown).toContain('Search for a page');

    await page.keyboard.type('meet');
    await expect(paragraph).toHaveText('meet');
    await expect(paragraph).toHaveAttribute('data-blok-slash-search', '');
  });

  test('the list opens under the block', async ({ page }) => {
    await openLinkToPage(page);

    const block = await paragraphOf(page).boundingBox();
    const list = await page.getByRole('listbox', { name: 'Link to page' }).boundingBox();

    expect(block).not.toBeNull();
    expect(list).not.toBeNull();
    expect(list?.y ?? 0).toBeGreaterThanOrEqual((block?.y ?? 0) + (block?.height ?? 0) - 1);
  });

  const cardWidth = (page: Page): Promise<number> => page.getByRole('listbox', { name: 'Link to page' }).evaluate(
    (element) => element.closest('[data-blok-popover-container]')?.getBoundingClientRect().width ?? 0
  );

  test('the list is 460px wide, so a title and its path have room', async ({ page }) => {
    await openLinkToPage(page);

    // Polled: the card scales in as it opens.
    await expect.poll(() => cardWidth(page)).toBe(460);
  });

  test('the scrollbar thumb stays out of the card\'s rounded corners', async ({ page }) => {
    await page.evaluate(async ({ holder }) => {
      const toolsUrl = '/dist/tools.mjs?_v=1';
      const { PageLink } = await import(toolsUrl) as { PageLink: unknown };
      const pages = Array.from({ length: 40 }, (_, index) => ({ pageId: `p${index}`, title: `Page ${index}` }));
      const config = { search: () => Promise.resolve(pages), resolve: () => ({ title: 'Page' }) };

      await window.blokInstance?.destroy();
      const blok = new window.Blok({
        holder,
        data: { blocks: [{ id: 'target', type: 'paragraph', data: { text: '' } }] },
        tools: { page: { class: window.defaultBlockTools.page.class, config }, 'page-link': { class: PageLink, config } },
      });

      window.blokInstance = blok;
      await blok.isReady;
    }, { holder: HOLDER_ID });
    await openLinkToPage(page);

    const list = page.getByRole('listbox', { name: 'Link to page' });
    const read = (): Promise<{ top: number; bottom: number; radius: number }> => list.evaluate((element) => {
      const card = element.closest('[data-blok-popover-container]');
      const thumb = card?.querySelector('[data-blok-popover-scrollbar]');

      if (card === null || card === undefined || thumb === null || thumb === undefined) {
        throw new Error('no card or thumb');
      }
      const cardBox = card.getBoundingClientRect();
      const thumbBox = thumb.getBoundingClientRect();

      return {
        top: thumbBox.top - cardBox.top,
        bottom: cardBox.bottom - thumbBox.bottom,
        radius: parseFloat(getComputedStyle(card).borderTopRightRadius),
      };
    });

    await expect(page.getByTestId('page-picker-option')).toHaveCount(40);

    const atTop = await read();

    expect(atTop.radius).toBeGreaterThan(0);
    expect(atTop.top).toBeGreaterThanOrEqual(atTop.radius - 1);

    await page.keyboard.press('End');
    await expect(page.getByTestId('page-picker-option').last()).toBeInViewport();
    await expect.poll(async () => (await read()).bottom).toBeGreaterThanOrEqual(atTop.radius - 1);
  });

  test('searches pages and inserts a link to the picked one', async ({ page }) => {
    await openLinkToPage(page);

    const options = page.getByTestId('page-picker-option');

    await expect(options).toHaveCount(2);
    await expect(options.first().getByTestId('page-picker-option-path')).toHaveText(/Work.*Team/);
    await expect(options.first().getByTestId('page-draft-badge')).toBeVisible();

    await page.keyboard.type('meet');
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText('Meeting notes');
    await page.keyboard.press('Enter');

    await expect(options).toHaveCount(0);
    await expect(page.getByTestId('page-link')).toContainText('Meeting notes');

    const saved = await saveRaw(page);

    expect(saved.blocks.map((block) => ({ type: block.type, data: block.data }))).toEqual([
      { type: 'page-link', data: { pageId: 'notes' } },
      // A block with no text input gets an empty line after it, as with any toolbox insert.
      { type: 'paragraph', data: { text: [] } },
    ]);
  });

  test('the arrows move through the pages and Enter picks the active one', async ({ page }) => {
    await openLinkToPage(page);
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('page-picker-option').nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('page-link')).toContainText('Meeting notes');
  });

  test('a click picks a page', async ({ page }) => {
    await openLinkToPage(page);
    await page.getByTestId('page-picker-option').filter({ hasText: 'Roadmap' }).click();

    await expect(page.getByTestId('page-link')).toContainText('Roadmap');
  });

  test('Escape inserts nothing and leaves the typed text in the paragraph', async ({ page }) => {
    await openLinkToPage(page);
    await page.keyboard.type('meet');
    await page.keyboard.press('Escape');

    await expect(page.getByTestId('page-picker-option')).toHaveCount(0);
    await expect(page.getByTestId('page-link')).toHaveCount(0);

    const paragraph = paragraphOf(page);

    await expect(paragraph).toBeFocused();
    await expect(paragraph).not.toHaveAttribute('data-blok-slash-search');
    await page.keyboard.type('x');
    await expect(paragraph).toHaveText('meetx');

    const saved = await saveRaw(page);

    expect(saved.blocks.map((block) => block.type)).toEqual(['paragraph']);
  });

  test('Backspace with nothing typed closes the list and keeps the block', async ({ page }) => {
    await openLinkToPage(page);
    await page.keyboard.press('Backspace');

    await expect(page.getByTestId('page-picker-option')).toHaveCount(0);

    const paragraph = paragraphOf(page);

    await expect(paragraph).toBeFocused();
    await expect(paragraph).not.toHaveAttribute('data-blok-slash-search');

    // An empty paragraph is not saved, so the block is read from the editor.
    const ids = await page.evaluate(() => {
      const count = window.blokInstance?.blocks.getBlocksCount() ?? 0;

      return Array.from({ length: count }, (_, index) => window.blokInstance?.blocks.getBlockByIndex(index)?.id);
    });

    expect(ids).toEqual(['target']);
  });

  test('a press outside closes the list and inserts nothing', async ({ page }) => {
    await openLinkToPage(page);
    await page.mouse.click(5, 5);

    await expect(page.getByTestId('page-picker-option')).toHaveCount(0);
    await expect(page.getByTestId('page-link')).toHaveCount(0);
    await expect(paragraphOf(page)).not.toHaveAttribute('data-blok-slash-search');
  });

  test('a "/link" typed mid-text removes only "/link" and keeps the text on both sides', async ({ page }) => {
    const paragraph = paragraphOf(page);

    await paragraph.click();
    await page.keyboard.type('Before after');
    for (const _ of 'after') {
      await page.keyboard.press('ArrowLeft');
    }
    await page.keyboard.type('/link');
    await expect(page.getByRole('option', { name: 'Link to page' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('page-picker-option')).toHaveCount(2);
    await expect(paragraph).toHaveText('Before after');
    await page.keyboard.type('road');
    await expect(paragraph).toHaveText('Before roadafter');
    await expect(page.getByTestId('page-picker-option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('page-picker-option')).toHaveCount(0);

    const saved = await saveRaw(page);

    expect(saved.blocks[0]?.type).toBe('paragraph');
    expect(saved.blocks[0]?.data.text).toEqual([{ text: 'Before after' }]);
    expect(saved.blocks[1]).toMatchObject({ type: 'page-link', data: { pageId: 'roadmap' } });
  });

  test('a search with no match shows Nothing found', async ({ page }) => {
    await openLinkToPage(page);
    await page.keyboard.type('zzz');

    await expect(page.getByTestId('page-picker-option')).toHaveCount(0);
    // The closed slash menu keeps its own hidden empty state.
    await expect(page.getByTestId('popover-nothing-found').filter({ visible: true })).toHaveText('Nothing found');
  });
});
