import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * The block menu on a selection of several blocks, its folding, the Turn into
 * order and the Move to key (RULES M8, M13, M14, M15, K41).
 */

const HOLDER_ID = 'blok';
const IMAGE = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>';
const VIDEO = '/test/playwright/fixtures/video/clip.webm';

type Blocks = OutputData['blocks'];

const mount = async (page: Page, blocks: Blocks): Promise<void> => {
  await page.evaluate(async ({ holder, data }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '760px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);
    const blok = new window.Blok({ holder, data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks });
};

/** Selects the blocks from `first` to `last` with Escape and Shift+Down, as a user does. */
const selectRange = async (page: Page, first: string, extra: number): Promise<void> => {
  await page.locator(`[data-blok-id="${first}"] [contenteditable="true"]`).first().click();
  await page.keyboard.press('Escape');
  for (let step = 0; step < extra; step++) {
    await page.keyboard.press('Shift+ArrowDown');
  }
  await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(extra + 1);
};

const menu = (page: Page): ReturnType<Page['getByTestId']> => page.getByTestId('block-tunes-popover');

const openWithKey = async (page: Page): Promise<void> => {
  await page.keyboard.press('ControlOrMeta+Slash');
  await expect(menu(page).getByTestId('popover-container').first()).toBeVisible();
};

/** The menu's title and its visible top-level row names, separators as '---'. */
const rows = (page: Page): Promise<{ title: string | null; names: string[] }> => page.evaluate(() => {
  const list = document.querySelector('[data-blok-testid="block-tunes-popover"] [data-blok-popover-items]');

  return {
    title: list?.querySelector('[data-blok-testid="block-menu-title"]')?.textContent ?? null,
    names: Array.from(list?.children ?? [])
      .filter((child) => !child.hasAttribute('hidden'))
      .map((child) => (child.getAttribute('role') === 'separator' ? '---' : child.getAttribute('data-blok-item-name') ?? ''))
      .filter((name) => name !== '' && name !== 'block-menu-title' && name !== 'edit-metadata'),
  };
});

const text = (id: string, value: string): Blocks[number] => ({ id, type: 'paragraph', data: { text: value } });

test.describe('the block menu on a selection (RULES M13–M15)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1100, height: 900 });
  });

  test('two text blocks: titled "Text", with Turn into, Color and Copy links to all', async ({ page }) => {
    await mount(page, [ text('a', 'First'), text('b', 'Second') ]);
    await selectRange(page, 'a', 1);
    await openWithKey(page);

    expect(await rows(page)).toEqual({
      title: 'Text',
      names: [ 'convert-to', 'block-color', '---', 'copy-links', 'duplicate', '---', 'delete', '---' ],
    });
  });

  test('text and a heading: titled "2 blocks", and the check sits on the first block\'s kind', async ({ page }) => {
    await mount(page, [ text('a', 'First'), { id: 'h', type: 'header', data: { text: 'Heading', level: 1 } } ]);
    await selectRange(page, 'a', 1);
    await openWithKey(page);

    expect((await rows(page)).title).toBe('2 blocks');
    await menu(page).locator('[data-blok-item-name="convert-to"]').click();
    const checked = page.locator('[data-blok-convert-item="true"][data-blok-popover-item-active="true"]');

    await expect(checked).toHaveCount(1);
    await expect(checked).toHaveAttribute('data-blok-item-name', 'paragraph');
  });

  test('text, image and text: no Turn into and no Color (RULES M14)', async ({ page }) => {
    await mount(page, [ text('a', 'First'), { id: 'i', type: 'image', data: { url: IMAGE } }, text('b', 'Last') ]);
    await selectRange(page, 'a', 2);
    await openWithKey(page);

    expect(await rows(page)).toEqual({
      title: '3 blocks',
      names: [ 'copy-links', 'duplicate', '---', 'delete', '---' ],
    });
  });

  test('video: Blok\'s own rows fold under More options (RULES M7, M8)', async ({ page }) => {
    await mount(page, [ text('a', 'Above'), { id: 'v', type: 'video', data: { url: VIDEO } } ]);
    await page.evaluate(() => {
      const content = document.querySelector('[data-blok-id="v"] > [data-blok-element-content]');

      if (content instanceof HTMLElement) {
        window.blokInstance?.toolbar.toggleBlockSettings(true, content);
      }
    });
    await expect(menu(page).locator('[data-blok-item-name="video-loop"]')).toHaveCount(0);
    await menu(page).locator('[data-blok-item-name="more-options"]').click();

    await expect(page.locator('[data-blok-item-name="video-loop"]')).toBeVisible();
  });

  test('Turn into follows Notion\'s order and checks a toggle heading on its own row (RULES M13)', async ({ page }) => {
    await mount(page, [ text('a', 'Above'), { id: 't', type: 'header', data: { text: 'Toggle heading', level: 1, isToggleable: true } } ]);
    await page.locator('[data-blok-id="t"] [contenteditable="true"]').first().click();
    await page.keyboard.press('Escape');
    await openWithKey(page);

    expect((await rows(page)).title).toBe('Heading 1');
    await menu(page).locator('[data-blok-item-name="convert-to"]').click();
    const names = await page.locator('[data-blok-convert-item="true"]').evaluateAll((items) => items
      .filter((item) => !item.hasAttribute('hidden'))
      .map((item) => item.getAttribute('data-blok-item-name') ?? ''));
    const at = (name: string): number => names.indexOf(name);

    expect(at('paragraph')).toBe(0);
    expect(at('header-1')).toBeLessThan(at('bulleted-list'));
    expect(at('toggle')).toBeLessThan(at('code'));
    expect(at('code')).toBeLessThan(at('quote'));
    expect(at('quote')).toBeLessThan(at('callout'));
    expect(at('callout')).toBeLessThan(at('toggle-header-1'));
    const checked = page.locator('[data-blok-convert-item="true"][data-blok-popover-item-active="true"]');

    await expect(checked).toHaveAttribute('data-blok-item-name', 'toggle-header-1');
  });

  test('Cmd+Shift+P opens Move to, and the menu row shows the key (RULES K41)', async ({ page }) => {
    await mount(page, [
      text('a', 'Moving line'),
      {
        id: 'db',
        type: 'database',
        data: {
          title: 'Tasks',
          schema: [ { id: 'db-name', name: 'Name', type: 'title', position: 'a0' } ],
          views: [ { id: 'db-v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] } ],
          activeViewId: 'db-v',
        },
        content: [ 'db-r1' ],
      },
      { id: 'db-r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { 'db-name': 'First row' } } },
    ]);
    await selectRange(page, 'a', 0);
    await openWithKey(page);
    await expect(menu(page).locator('[data-blok-item-name="move-to"]')).toContainText(/⌘⇧P|⌃⇧P|Ctrl\+Shift\+P/);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator('[data-blok-id="a"]')).toHaveAttribute('data-blok-selected', 'true');

    await page.keyboard.press('ControlOrMeta+Shift+KeyP');

    await expect(page.getByTestId('page-picker-search-input')).toBeFocused();
  });

  test('Color on two blocks colours both, and one undo restores both (RULES M15)', async ({ page }) => {
    await mount(page, [ text('a', 'First'), text('b', 'Second') ]);
    await selectRange(page, 'a', 1);
    await openWithKey(page);
    await menu(page).locator('[data-blok-item-name="block-color"]').click();
    await page.getByTestId('block-color-swatch-textColor-red').click();
    const colours = (): Promise<unknown[]> => page.evaluate(async () => {
      const saved = await window.blokInstance?.save();

      return saved?.blocks.map((block) => block.data.textColor) ?? [];
    });

    await expect.poll(colours).toEqual([ 'red', 'red' ]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(colours).toEqual([ undefined, undefined ]);
  });

  test('Copy links to all copies one link per block, a blank line apart, and keeps the selection (RULES M15, M16a)', async ({ page }) => {
    await page.context().grantPermissions([ 'clipboard-read', 'clipboard-write' ]);
    await mount(page, [ text('a', 'First'), text('b', 'Second') ]);
    await selectRange(page, 'a', 1);
    await openWithKey(page);
    await menu(page).locator('[data-blok-item-name="copy-links"]').click();
    const base = await page.evaluate(() => window.location.href.split('#')[0]);

    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${base}#a\n\n${base}#b`);
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(2);
  });
});

