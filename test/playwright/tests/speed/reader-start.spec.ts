/**
 * What a page downloads to be read, and what the switch to editing changes.
 * Editing code is one chunk, from src/components/modules/editing/kit.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Blok, OutputBlockData, ToolConstructable } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const EDITING_KIT = /\/kit-[\w-]+\.mjs/;
/** Chunks named like the sheets a document of text has no use for. Code chunks can share the name. */
const SHEET_NAMES = /\/(?:database|media|block-preview)-[\w-]+\.mjs/;

const TEXT = 'A line of text that a reader can select.';
const documentOfText: OutputBlockData[] = [
  { id: 'open', type: 'toggle', data: { text: 'Open' }, content: ['inside-open'] },
  { id: 'inside-open', type: 'paragraph', data: { text: TEXT }, parent: 'open' },
  { id: 'closed', type: 'toggle', data: { text: 'Closed' }, content: ['inside-closed'] },
  { id: 'inside-closed', type: 'paragraph', data: { text: TEXT }, parent: 'closed' },
  ...Array.from({ length: 80 }, (_, index): OutputBlockData => ({ id: `p${index}`, type: 'paragraph', data: { text: `${index}. ${TEXT}` } })),
];

const open = async (page: Page, readOnly: boolean, blocks = documentOfText, hostListens = false): Promise<string[]> => {
  const requests: string[] = [];

  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ readOnly: isReading, blocks: given, hostListens: listens }) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const blok = new window.Blok({ holder, readOnly: isReading, data: { blocks: given }, ...(listens ? { onChange: () => undefined } : {}) });

    window.blokInstance = blok;
    await blok.isReady;
    // The idle work runs before this one.
    await new Promise((resolve) => {
      setTimeout(resolve, 500);
    });
  }, { readOnly, blocks, hostListens });

  return requests;
};

const sheetsIn = async (page: Page, requests: string[]): Promise<string[]> => {
  const named = [...new Set(requests.filter((path) => SHEET_NAMES.test(path)))];
  const bodies = await Promise.all(named.map(async (path) => (await page.request.get(new URL(path, page.url()).href)).text()));

  return named.filter((_path, index) => bodies[index].includes('tailwindcss v'));
};

/** Holds a chunk back, a sheet only when `isSheet`, until the returned call. */
const holdBack = async (page: Page, chunk: RegExp, isSheet = false): Promise<() => void> => {
  const held = { open: (): void => undefined };
  const gate = new Promise<void>((resolve) => {
    held.open = resolve;
  });

  await page.route(chunk, async (route) => {
    const response = await route.fetch();

    if (!isSheet || (await response.text()).includes('tailwindcss v')) {
      await gate;
    }
    await route.fulfill({ response });
  });

  return () => held.open();
};

const ADDED = {
  image: { url: '/test/playwright/fixtures/image/shot.png' },
  video: { url: '/public/samples/big-buck-bunny.mp4' },
  database: { title: 'Tasks', schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'] }], activeViewId: 'v' },
};

/** A host adds one block at the top of the page. */
const insertWhileReading = (page: Page, type: keyof typeof ADDED): Promise<void> => page.evaluate(({ tool, data }) => {
  window.blokInstance?.blocks.insert(tool, data, {}, 0, false, false, 'added');
}, { tool: type, data: ADDED[type] });

/** The block's height in every frame drawn while the rule its sheet replaces was still there. */
const watchUnstyled = (page: Page, sheet: string): Promise<void> => page.evaluate((name) => {
  const heights: number[] = [];
  const marker = new RegExp(`data-blok-sheet=["']?${name}["']?\\]`);
  const look = (): void => {
    const added = document.querySelector('[data-blok-id="added"]');

    if (added !== null && marker.test(document.getElementById('blok-styles')?.textContent ?? '')) {
      heights.push(added.getBoundingClientRect().height);
    }
    requestAnimationFrame(look);
  };

  Object.assign(window, { unstyledHeights: heights });
  look();
}, sheet);

const unstyledHeights = (page: Page): Promise<number[]> =>
  page.evaluate(() => (window as unknown as { unstyledHeights: number[] }).unstyledHeights);

/** Starts the switch to editing without waiting for it. */
const startEditing = (page: Page): Promise<void> => page.evaluate(() => {
  Object.assign(window, { switched: window.blokInstance?.readOnly.toggle(false) });
});

const editingStarted = (page: Page): Promise<boolean> =>
  page.evaluate(() => (window as unknown as { switched: Promise<boolean> }).switched);

const setReadOnly = (page: Page, state: boolean): Promise<boolean | undefined> =>
  page.evaluate((next) => window.blokInstance?.readOnly.toggle(next), state);

const block = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

test.describe('A page that is only read', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test('downloads no editing code and no unused sheet until editing turns on', async ({ page }) => {
    const requests = await open(page, true);

    expect(requests.filter((path) => EDITING_KIT.test(path))).toEqual([]);
    expect(await sheetsIn(page, requests)).toEqual([]);

    await setReadOnly(page, false);
    expect(requests.filter((path) => EDITING_KIT.test(path))).toHaveLength(1);
    await expect.poll(async () => (await sheetsIn(page, requests)).length).toBe(3);
  });

  test('gets the editing code while idle when its host listens for edits, so editing turns on at once', async ({ page }) => {
    const requests = await open(page, true, documentOfText, true);

    await expect.poll(async () => (await sheetsIn(page, requests)).length).toBeGreaterThan(0);
    // A sheet written while someone reads restyles the page and drops frames.
    expect(await page.evaluate(() => document.getElementById('blok-styles')?.textContent)).toMatch(/data-blok-sheet=["']?database/);
    expect(requests.filter((path) => EDITING_KIT.test(path))).toHaveLength(1);
    await expect.poll(() => page.evaluate(() => {
      void window.blokInstance?.readOnly.toggle(true);
      void window.blokInstance?.readOnly.toggle(false);

      return window.blokInstance?.readOnly.isEnabled;
    })).toBe(false);
  });

  test('a page that can be edited has its editing code when it is ready', async ({ page }) => {
    const requests = await open(page, false);

    expect(requests.filter((path) => EDITING_KIT.test(path))).toHaveLength(1);
    await block(page, 'p0').getByText(TEXT).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Typed.');
    await expect(block(page, 'p0')).toContainText('Typed.');
  });

  test('keeps its place, its toggles and its text over the switch to editing and back', async ({ page }) => {
    await open(page, true);
    const top = (): Promise<number> => block(page, 'p60').evaluate((node) => Math.round(node.getBoundingClientRect().top));

    // Open is personal, so a reader opens it.
    await block(page, 'open').getByRole('button').first().click();
    await expect(block(page, 'inside-open')).toBeVisible();
    await expect(block(page, 'inside-closed')).toBeHidden();
    await block(page, 'p60').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    const before = await top();

    for (const state of [false, true, false]) {
      await setReadOnly(page, state);
      await expect.poll(top).toBe(before);
      expect(await block(page, 'inside-open').evaluate((node) => node.getClientRects().length > 0)).toBe(true);
      expect(await block(page, 'inside-closed').evaluate((node) => node.getClientRects().length > 0)).toBe(false);
    }

    await block(page, 'p60').getByText(TEXT).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' /');
    await expect(page.getByTestId('toolbox-popover').getByTestId('popover-container')).toBeVisible();
  });

  test('a reader still selects blocks with the keys and copies them', async ({ page }) => {
    await open(page, true);
    await block(page, 'p0').getByText(TEXT).selectText();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('[data-blok-selected="true"]').first()).toBeAttached();
    const copied = await page.evaluate(() => {
      const data = new DataTransfer();

      document.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));

      return data.getData('text/plain');
    });

    expect(copied).toContain(TEXT);
    await page.keyboard.press('Backspace');
    expect(await page.evaluate(() => window.blokInstance?.blocks.getBlocksCount())).toBe(documentOfText.length);
  });

  test('stays readable when the download fails, and the next switch can edit', async ({ page }) => {
    const failures = { left: 1 };

    await page.route(EDITING_KIT, (route) => {
      failures.left -= 1;

      return failures.left >= 0 ? route.abort() : route.continue();
    });
    await open(page, true);

    expect(await setReadOnly(page, false)).toBe(true);
    await expect(block(page, 'p0')).toContainText(TEXT);
    expect(await setReadOnly(page, false)).toBe(false);
    await block(page, 'p0').getByText(TEXT).click();
    await page.keyboard.type('X');
    await expect(block(page, 'p0')).toContainText('X');
  });

  for (const [type, sheet] of [['image', 'media'], ['video', 'media'], ['database', 'database']] as const) {
    test(`a host that adds a block (${type}) never shows it without its styles`, async ({ page }) => {
      const release = await holdBack(page, new RegExp(`/${sheet}-[\\w-]+\\.mjs`), true);

      await open(page, true);
      await watchUnstyled(page, sheet);
      await insertWhileReading(page, type);
      await expect.poll(async () => (await unstyledHeights(page)).length).toBeGreaterThan(5);
      await expect(block(page, 'added')).toBeAttached();
      expect(Math.max(...await unstyledHeights(page))).toBe(0);

      release();
      await expect.poll(() => block(page, 'added').evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThan(20);
      await expect(block(page, 'added')).toHaveCSS('visibility', 'visible');
      expect(Math.max(...await unstyledHeights(page))).toBe(0);
    });
  }

  test('shows an added block after a while when its styles stall, and at once when they fail', async ({ page }) => {
    const height = (): Promise<number> => block(page, 'added').evaluate((node) => node.getBoundingClientRect().height);

    await holdBack(page, /\/media-[\w-]+\.mjs/, true);
    await open(page, true);
    await insertWhileReading(page, 'image');
    expect(await height()).toBe(0);
    await expect.poll(height, { timeout: 6000 }).toBeGreaterThan(20);

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.route(/\/media-[\w-]+\.mjs/, async (route) => {
      const response = await route.fetch();

      await ((await response.text()).includes('tailwindcss v') ? route.abort() : route.fulfill({ response }));
    });
    await open(page, true);
    await insertWhileReading(page, 'image');
    await expect.poll(height, { timeout: 1000 }).toBeGreaterThan(20);
  });

  test('keys and clicks made while the editing code downloads count once it is in', async ({ page }) => {
    const errors: string[] = [];

    page.on('pageerror', (error) => errors.push(error.message));
    const release = await holdBack(page, EDITING_KIT);

    await open(page, true, [
      { id: 'a', type: 'paragraph', data: { text: 'First' } },
      { id: 'b', type: 'paragraph', data: { text: 'Second word' } },
      { id: 'todo', type: 'list', data: { text: 'Task', style: 'checklist', checked: false } },
    ]);
    // Before the switch a key means nothing.
    await block(page, 'a').getByText('First').click();
    await page.keyboard.type('no');

    await startEditing(page);
    await block(page, 'a').getByText('First').click({ position: { x: 1, y: 8 } });
    await page.keyboard.type('Oh ');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Xy');
    await page.keyboard.press('Backspace');
    // Where the word stands depends on the font.
    const word = await block(page, 'b').getByText('Second word').evaluate((field) => {
      const range = document.createRange();

      range.setStart(field.firstChild ?? field, 'Second '.length);
      range.setEnd(field.firstChild ?? field, 'Second word'.length);
      const { left, top, width, height } = range.getBoundingClientRect();

      return { x: left + width / 2, y: top + height / 2 };
    });

    await page.mouse.dblclick(word.x, word.y);
    await page.keyboard.type('line');
    await expect(block(page, 'a')).toHaveText('First');

    release();
    expect(await editingStarted(page)).toBe(false);
    await page.keyboard.type('!');
    await expect(page.locator('[data-blok-tool="paragraph"]')).toHaveText(['Oh', 'XFirst', 'Second line!']);
    const saved = await page.evaluate(async () => JSON.stringify((await window.blokInstance?.save())?.blocks.map(({ data }) => data)));

    ['Oh ', 'XFirst', 'Second line!'].forEach((text) => expect(saved).toContain(JSON.stringify(text)));
    expect(errors).toEqual([]);
  });

  test('typing in a field of the host during that wait stays there', async ({ page }) => {
    const release = await holdBack(page, EDITING_KIT);

    await open(page, true);
    await page.evaluate(() => {
      const field = document.createElement('input');

      field.setAttribute('aria-label', 'Title');
      document.body.prepend(field);
    });
    await startEditing(page);
    await block(page, 'p0').getByText(TEXT).click();
    await page.getByRole('textbox', { name: 'Title' }).click();
    await page.keyboard.type('Mine');
    release();
    await editingStarted(page);

    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Mine');
    await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
    await expect(block(page, 'p0')).toHaveText(`0. ${TEXT}`);
  });

  test('a shortcut of the toolbox works after the first switch to editing', async ({ page }) => {
    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await page.evaluate(async () => {
      const holder = document.createElement('div');

      document.body.appendChild(holder);
      const { Blok } = window;
      const { Header } = Blok as unknown as { Header: ToolConstructable };

      window.blokInstance = new Blok({
        holder,
        readOnly: true,
        tools: { header: { class: Header, shortcut: 'CMD+SHIFT+H' } },
        data: { blocks: [{ id: 'a', type: 'paragraph', data: { text: 'Title' } }] },
      });
      await window.blokInstance.isReady;
    });
    const types = (): Promise<Array<string | undefined>> => page.evaluate(() => {
      const blocks = window.blokInstance?.blocks;

      return Array.from({ length: blocks?.getBlocksCount() ?? 0 }, (_, index) => blocks?.getBlockByIndex(index)?.name);
    });

    await block(page, 'a').getByText('Title').click();
    await page.keyboard.press('ControlOrMeta+Shift+h');
    expect(await types()).toEqual(['paragraph']);

    await setReadOnly(page, false);
    await block(page, 'a').getByText('Title').click();
    await page.keyboard.press('ControlOrMeta+Shift+h');
    await expect.poll(types).toEqual(['header']);
  });
});
