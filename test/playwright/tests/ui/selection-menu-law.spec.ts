import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { SELECTION_BEHAVIOUR_FIXTURES, SELECTION_PAGE_TITLES } from '../../fixtures/selection-behaviour-fixtures';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * The block menu law (RULES M3–M8): every tool's ⋮⋮ menu is headed by its
 * registry `menuTitle`, and its first group (the rows before the first line)
 * is the registry's `menuFirstGroup`, in order.
 */

const HOLDER_ID = 'blok';
const EMBED_ROUTE = 'https://codepen.io/**';

/** Tools whose menu the law cannot open, with the reason. */
const NO_MENU: Record<string, string> = {
  column_list: 'Has no ⋮⋮ of its own: hovering shows the handle of a block in a column (RULES C5, Q1).',
};

type Blocks = OutputData['blocks'];

const mount = async (page: Page, blocks: Blocks): Promise<void> => {
  await page.evaluate(async ({ holder, data, titles }) => {
    const host = document.createElement('div');

    host.id = holder;
    host.style.width = '760px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    // A variable keeps tsc from resolving the built bundle.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const { PageLink } = await import(toolsUrl) as { PageLink: unknown };
    // Edit icon and Rename show only when the host can do them.
    const pageConfig = {
      resolve: (pageId: string) => ({ title: titles[pageId] ?? pageId }),
      open: () => undefined,
      setIcon: () => undefined,
      rename: () => undefined,
    };
    const blok = new window.Blok({
      holder,
      data: { blocks: data },
      tools: {
        page: { class: window.defaultBlockTools.page.class, config: pageConfig },
        'page-link': { class: PageLink, config: pageConfig },
      },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, data: blocks, titles: SELECTION_PAGE_TITLES });
};

/** Opens the block's ⋮⋮ menu through the toolbar API, anchored on its content. */
const openMenu = async (page: Page, id: string): Promise<void> => {
  await page.evaluate((blockId) => {
    const content = document.querySelector(`[data-blok-id="${blockId}"] > [data-blok-element-content]`);

    if (!(content instanceof HTMLElement)) {
      throw new Error(`no content for ${blockId}`);
    }
    window.blokInstance?.toolbar.toggleBlockSettings(true, content);
  }, id);
  await expect(page.getByTestId('block-tunes-popover').getByTestId('popover-container').first()).toBeVisible();
};

/** The title line, and the rows before the first line or the manage rows, which follow at once when the kind has nothing of its own. */
const readMenu = (page: Page): Promise<{ title: string | null; first: string[] }> => page.evaluate(() => {
  const manage = new Set([ 'copy-link', 'copy-links', 'duplicate', 'move-to', 'delete' ]);
  const menu = document.querySelector('[data-blok-testid="block-tunes-popover"]');
  const list = menu?.querySelector('[data-blok-popover-items]');
  const title = list?.querySelector('[data-blok-testid="block-menu-title"]')?.textContent ?? null;
  const first: string[] = [];

  for (const child of Array.from(list?.children ?? [])) {
    if (child.getAttribute('role') === 'separator') {
      break;
    }
    const name = child.getAttribute('data-blok-item-name');

    if (name !== null && manage.has(name)) {
      break;
    }
    if (name !== null && name !== 'block-menu-title' && !child.hasAttribute('hidden')) {
      first.push(name);
    }
  }

  return { title, first };
});

test.describe('every block menu is headed by its kind and starts with its declared rows (RULES M3–M8)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.route(EMBED_ROUTE, (route) => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1100, height: 900 });
  });

  test.afterEach(async ({ page }) => {
    await page.unroute(EMBED_ROUTE);
  });

  for (const fixture of SELECTION_BEHAVIOUR_FIXTURES.filter((row) => !(row.tool in NO_MENU))) {
    test(`${fixture.tool}: "${fixture.menuTitle}" then ${fixture.menuFirstGroup.join(', ') || 'nothing of its own'}`, async ({ page }) => {
      const id = `menu-${fixture.tool}`;

      await mount(page, [
        { id: 'line-above', type: 'paragraph', data: { text: 'Line above' } },
        ...fixture.blocks(id),
        { id: 'line-below', type: 'paragraph', data: { text: 'Line below' } },
      ]);
      await openMenu(page, id);

      expect(await readMenu(page)).toEqual({ title: fixture.menuTitle, first: fixture.menuFirstGroup });
    });
  }

  test('every tool the law skips still has a registry row', () => {
    const tools = SELECTION_BEHAVIOUR_FIXTURES.map((row) => row.tool);

    expect(Object.keys(NO_MENU).filter((tool) => !tools.includes(tool))).toEqual([]);
  });
});
