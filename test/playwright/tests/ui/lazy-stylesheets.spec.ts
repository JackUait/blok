import type { Browser, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { countStyled } from '../helpers/style-trace';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
  }
}

/** A 1×1 PNG, so an image block renders without the network. */
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/** A database with one table row, the smallest block that needs the database sheet. */
const DATABASE: OutputBlockData[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', data: { position: 'a0', properties: { 'p-title': 'Alpha' } } },
];

const mount = async (page: Page, id: string, blocks: OutputBlockData[], nonce?: string): Promise<void> => {
  await page.evaluate(async ({ holderId, input, styleNonce }) => {
    const holder = document.createElement('div');

    holder.id = holderId;
    document.body.appendChild(holder);
    const blok = new window.Blok({
      holder,
      data: { blocks: input },
      ...(styleNonce === undefined ? {} : { style: { nonce: styleNonce } }),
    });

    await blok.isReady;
  }, { holderId: id, input: blocks, styleNonce: nonce });
};

/** Blok's <style> elements in document order, and the sheets still to come. */
const blokStyles = async (page: Page): Promise<{ ids: string[]; nonces: string[]; pending: string[]; faces: number }> =>
  page.evaluate(() => {
    const tags = [...document.head.querySelectorAll<HTMLStyleElement>('#blok-styles, style[data-blok-styles]')];
    const css = tags.map((tag) => tag.textContent ?? '').join('');

    return {
      ids: tags.map((tag) => tag.id),
      nonces: [...new Set(tags.map((tag) => tag.nonce))],
      pending: [...css.matchAll(/\[data-blok-sheet=([a-z0-9-]+)\]/g)].map((match) => match[1]),
      faces: css.match(/@font-face/g)?.length ?? 0,
    };
  });

/** A fresh page whose stylesheet chunk matching `pattern` fails to load. */
const pageWithoutChunk = async (
  browser: Browser,
  pattern: RegExp
): Promise<{ page: Page; errors: string[]; aborted: string[]; close: () => Promise<void> }> => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors: string[] = [];
  const aborted: string[] = [];

  page.on('pageerror', (error) => errors.push(error.message));
  // A tool's code chunk can share the sheet's name, so only the chunk that
  // carries the compiled CSS is dropped.
  await page.route(pattern, async (route) => {
    const response = await route.fetch();

    if ((await response.text()).includes('/*! tailwindcss')) {
      aborted.push(route.request().url());
      await route.abort();
    } else {
      await route.fulfill({ response });
    }
  });
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');

  return { page, errors, aborted, close: () => context.close() };
};

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test.describe('lazy stylesheets', () => {
  test('a database is styled the moment the editor is ready, with one #blok-styles in front', async ({ page }) => {
    await mount(page, 'blok', DATABASE, 'n0nce');

    const { ids, nonces, pending } = await blokStyles(page);

    expect(ids[0]).toBe('blok-styles');
    expect(ids.slice(1).every((id) => id === '')).toBe(true);
    expect(nonces).toEqual(['n0nce']);
    // Fonts, database and media (the page has media tools) are in. Ask AI needs
    // an assistant, the phone sheet a phone. Core loads the toolbox preview
    // sheet at idle, so whether it is in yet depends on timing.
    expect(pending.filter((name) => name !== 'presence' && name !== 'block-preview')).toEqual(['phone-sheet', 'askai']);
    // database.css paints the wrapper in the database ink.
    await expect(page.locator('[data-blok-database-wrapper]').first()).toHaveCSS('color', 'rgb(44, 44, 43)');
  });

  test('an image block is styled the moment the editor is ready', async ({ page }) => {
    await mount(page, 'blok', [{ type: 'image', data: { url: PNG, caption: 'An image' } }]);

    // image.css places the block; unstyled it would be `static`.
    await expect(page.locator('[data-blok-tool="image"]').first()).toHaveCSS('position', 'relative', { timeout: 1 });
    expect((await blokStyles(page)).pending.some((name) => name.startsWith('media'))).toBe(false);
  });

  test('with an assistant, the Ask AI sheet is in the moment the editor is ready', async ({ page }) => {
    await page.evaluate(async () => {
      const holder = document.createElement('div');

      holder.id = 'blok';
      document.body.appendChild(holder);
      const blok = new window.Blok({ holder, agent: { assistant: { model: () => undefined } } });

      await blok.isReady;
    });

    expect((await blokStyles(page)).pending.includes('askai')).toBe(false);
  });

  test('"Nothing found" never shows its drawing unstyled, in an editor with no media tool', async ({ browser }) => {
    // A fresh page: the loaded sheets are page-wide, and another test may have loaded media.
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await page.evaluate(async () => {
      const holder = document.createElement('div');

      holder.id = 'blok';
      document.body.appendChild(holder);
      const { BlokOriginal, BlokParagraph } = window as unknown as { BlokOriginal: typeof window.Blok; BlokParagraph: unknown };
      // The "/" menu ends in "Close menu" and shows no drawing; the page picker has no footer.
      const toolsUrl = '/dist/tools.mjs?_v=1';
      const { PageLink } = await import(toolsUrl) as { PageLink: unknown };
      const config = { search: () => Promise.resolve([]), resolve: () => null };
      const blok = new BlokOriginal({
        holder,
        tools: { paragraph: BlokParagraph, 'page-link': { class: PageLink, config } },
        data: { blocks: [{ type: 'paragraph', data: { text: '' } }] },
      });

      await blok.isReady;
    });
    expect((await blokStyles(page)).pending.includes('media')).toBe(true);

    const paragraph = page.locator('[data-blok-testid="block-wrapper"][data-blok-component="paragraph"]');

    await paragraph.click();
    await paragraph.type('/link');
    await expect(page.getByRole('option', { name: 'Link to page' })).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.type('qqqzzzxx');

    const art = page.getByTestId('popover-nothing-found').filter({ visible: true }).locator('[data-blok-media-preview="search"]');

    await expect(art).toBeVisible();
    // media-empty.css sizes the drawing; it may show only once that is in.
    expect((await blokStyles(page)).pending.includes('media-2')).toBe(false);
    await expect(art).toHaveCSS('display', 'block');
    await context.close();
  });

  for (const [sheet, pattern] of [
    // `database-csv-<hash>` is code; the hash is exactly 8 characters.
    ['fonts', /\/dist\/(?:pure-)?chunks\/fonts-[\w-]{8}\.mjs$/],
    ['database', /\/dist\/(?:pure-)?chunks\/database-[\w-]{8}\.mjs$/],
  ] as const) {
    test(`the editor still boots when the ${sheet} chunk fails to load`, async ({ browser }) => {
      const { page, errors, aborted, close } = await pageWithoutChunk(browser, pattern);

      await mount(page, 'blok', DATABASE);

      expect(aborted).toHaveLength(1);

      await expect(page.locator('[data-blok-database-wrapper]').first()).toBeVisible();
      expect((await blokStyles(page)).pending.includes(sheet)).toBe(true);
      expect(errors).toEqual([]);
      await close();
    });
  }

  test('the bundled faces exist once the editor is ready', async ({ page }) => {
    await mount(page, 'blok', []);

    const families = await page.evaluate(() => [...document.fonts].map((face) => face.family.replace(/"/g, '')));

    expect(families).toEqual(expect.arrayContaining(['Inter', 'Source Serif 4', 'JetBrains Mono', 'Permanent Marker']));
  });

  test('a second editor adds no second copy of any sheet', async ({ page }) => {
    await mount(page, 'one', DATABASE);
    const before = (await blokStyles(page)).ids.length;

    await mount(page, 'two', DATABASE);

    const { ids, faces } = await blokStyles(page);

    expect(ids).toHaveLength(before);
    expect(ids.filter((id) => id === 'blok-styles')).toHaveLength(1);
    // Each sheet is in once: the four bundled faces appear four times, not eight.
    expect(faces).toBe(4);
  });

  test('a sheet that arrives late makes the browser parse that sheet alone', async ({ browser }) => {
    // A fresh page: the loaded sheets are page-wide, and another test may have loaded media.
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await page.evaluate(async () => {
      const holder = document.createElement('div');

      holder.id = 'blok';
      document.body.appendChild(holder);
      const { BlokOriginal, BlokParagraph } = window as unknown as { BlokOriginal: typeof window.Blok; BlokParagraph: unknown };
      const blok = new BlokOriginal({ holder, tools: { paragraph: BlokParagraph } });

      await blok.isReady;
    });
    // Core loads this one when the page is idle.
    await expect.poll(async () => (await blokStyles(page)).pending.includes('block-preview')).toBe(false);

    const parsedAgain = await page.evaluate(async () => {
      const tags = [...document.head.querySelectorAll<HTMLStyleElement>('#blok-styles, style[data-blok-styles]')];
      // An element whose text is written again gets a new sheet object.
      const before = tags.map((tag) => tag.sheet);
      const toolsUrl = '/dist/tools.mjs';
      const { Image } = await import(toolsUrl) as { Image: unknown };
      const holder = document.createElement('div');

      document.body.appendChild(holder);
      const { BlokOriginal } = window as unknown as { BlokOriginal: typeof window.Blok };
      const second = new BlokOriginal({ holder, tools: { image: { class: Image } } });

      await second.isReady;

      return tags.filter((tag, index) => tag.sheet !== before[index]).map((tag) => tag.dataset.blokStyles ?? '');
    });

    expect(parsedAgain.length).toBeGreaterThan(0);
    expect(parsedAgain.filter((name) => !name.startsWith('media'))).toEqual([]);
    await context.close();
  });

  test('the toolbox preview card is styled when it first opens', async ({ page }) => {
    await mount(page, 'blok', [{ type: 'paragraph', data: { text: '' } }]);

    const paragraph = page.locator('[data-blok-testid="block-wrapper"][data-blok-component="paragraph"]');

    await paragraph.click();
    await paragraph.type('/');
    await page.getByTestId('toolbox-popover').locator('[data-blok-item-name="header-1"]').hover();

    const card = page.getByTestId('toolbox-preview');

    await expect(card).toBeVisible();
    // block-preview.css fixes the card at 248px.
    await expect(card).toHaveCSS('width', '248px');
  });

  test('the toolbox preview sheet comes in after the blocks and restyles none of them', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const release: { now: () => void } = { now: () => undefined };
    const held = new Promise<void>((resolve) => {
      release.now = resolve;
    });

    await page.route(/\/dist\/(?:pure-)?chunks\/block-preview-[\w-]{8}\.mjs$/, async (route) => {
      const response = await route.fetch();

      if ((await response.text()).includes('/*! tailwindcss')) {
        await held;
      }
      await route.fulfill({ response });
    });
    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    const asked = page.waitForRequest(/block-preview-[\w-]{8}\.mjs$/);

    await mount(page, 'blok', Array.from({ length: 200 }, (_, at) => ({ id: `p${at}`, type: 'paragraph', data: { text: `Line ${at}` } })));
    await asked;
    // The page's other idle work ends before the count starts.
    await page.waitForLoadState('load');
    await page.evaluate(() => new Promise<void>((resolve) => {
      setTimeout(resolve, 500);
    }));
    const elements = await page.evaluate(() => document.querySelectorAll('*').length);

    const styled = await countStyled(page, async () => {
      release.now();
      await page.waitForFunction(() => [...document.querySelectorAll('style')].some((tag) => /--blok-preview-video-second:\s*8/.test(tag.textContent ?? '')));
      await page.evaluate(() => new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }));
    });

    expect(elements).toBeGreaterThan(1000);
    expect(styled).toBeLessThan(elements / 10);
    await context.close();
  });

  test('under a nonce-only style policy the lazy sheets still apply', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.route(TEST_PAGE_URL, async (route) => {
      const response = await route.fetch();

      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "style-src 'nonce-n0nce'" } });
    });
    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    // The policy is live: a style tag without the nonce does nothing.
    const blocked = await page.evaluate(() => {
      const probe = document.createElement('style');

      probe.textContent = 'html { --probe: on; }';
      document.head.append(probe);

      return getComputedStyle(document.documentElement).getPropertyValue('--probe') === '';
    });

    expect(blocked).toBe(true);
    await mount(page, 'blok', DATABASE, 'n0nce');

    await expect(page.locator('[data-blok-database-wrapper]').first()).toHaveCSS('color', 'rgb(44, 44, 43)');
    expect(await page.evaluate(() => [...document.fonts].some((face) => face.family.replace(/"/g, '') === 'JetBrains Mono'))).toBe(true);
    await context.close();
  });
});
