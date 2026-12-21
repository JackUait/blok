/**
 * Table cell chrome against Notion's measured values (notion-spec-2 §18.1, §20.1, §20.11).
 * The table wraps (set on the view), unlike database-look-parity.spec.ts.
 */

import type { Locator, Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
  }
}

const FILE_URL = 'https://example.com/a.pdf';

const SCHEMA = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-file', name: 'Files', type: 'files', position: 'a1' },
  {
    id: 'p-status',
    name: 'Status',
    type: 'status',
    position: 'a2',
    config: { options: [{ id: 'o-ip', label: 'In progress', color: 'blue', position: 'a0', groupId: 'inProgress' }] },
  },
  { id: 'p-person', name: 'Person', type: 'person', position: 'a3' },
  { id: 'p-cb', name: 'Created by', type: 'createdBy', position: 'a4' },
  { id: 'p-lb', name: 'Last edited by', type: 'lastEditedBy', position: 'a5' },
  { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a6' },
  { id: 'p-rel', name: 'Related', type: 'relation', position: 'a7', relation: { targetDatabaseId: 'db-1' } },
];

const META = { createdAt: Date.UTC(2026, 9, 28, 7, 39), createdBy: 'u-ada', lastEditedAt: Date.UTC(2026, 9, 28, 7, 39), lastEditedBy: 'u-ada' };

const ROWS: Array<{ id: string; properties: Record<string, unknown> }> = [
  {
    id: 'r1',
    properties: {
      'p-title': 'A',
      'p-file': [{ id: 'f1', name: FILE_URL, url: FILE_URL }],
      'p-status': 'o-ip',
      'p-person': ['u-ada'],
      'p-done': true,
      'p-rel': [{ id: 'r2' }],
    },
  },
  { id: 'r2', properties: { 'p-title': 'B' } },
];

const blocks = (rows = ROWS): OutputBlockData[] => [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: SCHEMA,
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], wrapCells: true }],
      activeViewId: 'v1',
    },
    content: rows.map((r) => r.id),
  },
  ...rows.map((r, i) => ({
    id: r.id,
    type: 'database-row',
    parent: 'db-1',
    ...META,
    data: { position: `a${i}`, properties: r.properties },
  })),
];

const mount = async (page: Page, rows = ROWS): Promise<void> => {
  await page.evaluate(async (input) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:1400px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks: input } });
    await window.blokInstance.isReady;
  }, blocks(rows));
  await expect(page.getByRole('grid')).toBeVisible();
};

const cell = (page: Page, rowId: string, propertyId: string): Locator =>
  page.locator(`[data-blok-database-table-row][data-row-id="${rowId}"] [role="gridcell"][data-property-id="${propertyId}"]`);

const style = (locator: Locator, props: string[]): Promise<Record<string, string>> => locator.evaluate((el, names) => {
  const cs = getComputedStyle(el);

  return Object.fromEntries(names.map((name) => [name, cs.getPropertyValue(name)]));
}, props);

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 717 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.emulateMedia({ colorScheme: 'light' });
  await mount(page);
});

test('a file name in a wrapping table stays on one line in its 24px chip, cut with "…" (§18.1)', async ({ page }) => {
  const link = cell(page, 'r1', 'p-file').locator('[data-blok-database-cell-link]');

  expect((await link.boundingBox())?.height).toBe(24);
  expect(await style(link, ['white-space', 'text-overflow'])).toEqual({ 'white-space': 'nowrap', 'text-overflow': 'ellipsis' });
  expect(await link.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
});

test('the link hover card uses Blok\'s sans font on a page that sets none', async ({ page }) => {
  await page.evaluate(async () => {
    await window.blokInstance?.destroy?.();
    window.blokInstance = undefined;
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: [{ id: 'p1', type: 'paragraph', data: { text: 'see <a href="https://example.com/">this link</a> now' } }] },
    });
    await window.blokInstance.isReady;
  });
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).not.toMatch(/sans/);

  await page.getByText('this link').hover();
  const card = page.getByTestId('link-hover-card');

  await expect(card).toBeVisible();
  expect((await style(card, ['font-family']))['font-family']).toMatch(/^ui-sans-serif/);
});

test('hovering a file chip shows its full link in a hint, not the link card (§20.11, files-hover.png)', async ({ page }) => {
  const link = cell(page, 'r1', 'p-file').locator('[data-blok-database-cell-link]');

  await link.hover();
  await expect(page.getByRole('tooltip')).toHaveText(FILE_URL);
  await expect(page.getByTestId('link-hover-card')).toHaveCount(0);
});

// Own context: this test opens a tab, and the shared page's context is for specs that never do.
test('a plain click on a file chip opens the files box and no new page; Cmd/Ctrl-click opens the file', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1512, height: 717 } });

  try {
    // The new tab must not reach the real network.
    await context.route('https://example.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'file' }));
    const page = await context.newPage();

    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
    await mount(page);
    const link = cell(page, 'r1', 'p-file').locator('[data-blok-database-cell-link]');
    const opened: string[] = [];

    context.on('page', (p) => opened.push(p.url()));
    await link.click();
    await expect(page.locator('[data-blok-database-files-editor]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-blok-database-files-editor]')).toHaveCount(0);
    expect(opened).toEqual([]);

    const [request] = await Promise.all([
      context.waitForEvent('request', (r) => r.url() === FILE_URL),
      link.click({ modifiers: ['ControlOrMeta'] }),
    ]);

    // The file loads in a new tab; this page stays put.
    expect(request.isNavigationRequest()).toBe(true);
    expect(page.url()).toBe(TEST_PAGE_URL);
  } finally {
    await context.close();
  }
});

test('rows stay 38px with Status, Person, Created by, Last edited by and Relation columns, filled or empty (§18, recon §0)', async ({ page }) => {
  for (const rowId of ['r1', 'r2']) {
    expect((await page.locator(`[data-blok-database-table-row][data-row-id="${rowId}"]`).boundingBox())?.height).toBe(38);
  }
});

// notion-motion.md Round 47 §B7: a loaded Notion table's wrapped rows are 37, 57 and 78 for 1, 2 and 3 lines.
// A one-line row is 38: Notion's body rows sat 38 apart, text to text (2026-12-14).
test('wrapped title rows are 38, 57 and 78px for one, two and three lines (Round 47 §B7)', async ({ page }) => {
  const words = (n: number): string => Array.from({ length: n }, () => 'word').join(' ');

  await mount(page, [
    { id: 'w1', properties: { 'p-title': 'A' } },
    { id: 'w2', properties: { 'p-title': words(10) } },
    { id: 'w3', properties: { 'p-title': words(16) } },
  ]);
  const lines = async (rowId: string): Promise<number> => Math.round(((await cell(page, rowId, 'p-title').locator('[data-blok-database-cell]').boundingBox())?.height ?? 0) / 21);
  const height = async (rowId: string): Promise<number | undefined> => (await page.locator(`[data-blok-database-table-row][data-row-id="${rowId}"]`).boundingBox())?.height;

  expect([await height('w1'), await height('w2'), await height('w3')]).toEqual([38, 57, 78]);
  expect([await lines('w1'), await lines('w2'), await lines('w3')]).toEqual([1, 2, 3]);
});

test('Status, Created by, Last edited by and Relation cells pad 8px on every side (§18.1, §20.1, §21.5)', async ({ page }) => {
  for (const propertyId of ['p-status', 'p-cb', 'p-lb', 'p-rel']) {
    expect(await style(cell(page, 'r1', propertyId), ['padding'])).toEqual({ padding: '8px' });
  }
});

test('a checked box is a 16px blue square with no border (§18.1)', async ({ page }) => {
  const box = cell(page, 'r1', 'p-done').locator('[data-blok-database-checkbox]');

  expect(await style(box, ['border-top-width', 'background-color', 'width', 'height'])).toEqual({
    'border-top-width': '0px',
    'background-color': 'rgb(39, 131, 222)',
    'width': '16px',
    'height': '16px',
  });
  const inset = await box.evaluate((el) => {
    const glyph = el.querySelector('svg')?.getBoundingClientRect();

    return glyph === undefined ? null : glyph.x - el.getBoundingClientRect().x;
  });

  expect(inset).toBe(0);
});

// r6-notion-b item 21 (file-drop-files-property.retry-drop-after.png): an image file shows as its picture,
// on the label column, 8px under the row's top; then "Download all" and the add row.
test('the files box shows an image file as its picture, with "Download all" before the add row', async ({ page }) => {
  const picture = 'http://localhost:4444/test/playwright/fixtures/image/shot.png';

  await mount(page, [{ id: 'r1', properties: { 'p-title': 'A', 'p-file': [{ id: 'f1', name: 'shot.png', url: picture }] } }]);
  await cell(page, 'r1', 'p-file').click();

  const box = page.locator('[data-blok-database-files-editor]');
  const thumb = box.locator('[data-blok-database-file-thumb]');

  await expect(thumb).toBeVisible();
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(800);

  const card = await box.boundingBox();
  const row = await box.locator('[data-blok-database-file-row]').boundingBox();
  const pic = await thumb.boundingBox();

  if (card === null || row === null || pic === null) throw new Error('no box');
  expect(Math.abs(pic.x - (card.x + 40))).toBeLessThan(0.5);
  expect(Math.abs(pic.y - (row.y + 8))).toBeLessThan(0.5);
  expect(Math.abs(row.y + row.height - (pic.y + pic.height + 8))).toBeLessThan(0.5);
  expect(Math.abs(pic.height - pic.width * 600 / 800)).toBeLessThan(1);
  // The picture never widens the box past Notion's 240.
  expect(card.width).toBeLessThan(260);

  const order = await box.evaluate((el) => [...el.querySelectorAll('[data-blok-database-file-row], [data-blok-database-files-download], [data-blok-database-files-add]')]
    .map((r) => ['data-blok-database-file-row', 'data-blok-database-files-download', 'data-blok-database-files-add'].find((name) => r.hasAttribute(name))));

  expect(order).toEqual(['data-blok-database-file-row', 'data-blok-database-files-download', 'data-blok-database-files-add']);
  // The box's rounded corner would leave the cell's ring showing at its corner.
  expect((await style(cell(page, 'r1', 'p-file'), ['box-shadow']))['box-shadow']).toBe('none');
});
