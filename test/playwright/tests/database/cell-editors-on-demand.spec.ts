/** The date and person editors are downloaded apart from the page. A click and typing before they are there are not lost. */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import type { OutputBlockData, OutputData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { holdBack } from '../helpers/hold-back';

const EDITORS = /\/late-editors-[\w-]+\.mjs/;

const BLOCKS: OutputBlockData[] = [
  {
    id: 'db',
    type: 'database',
    data: {
      schema: [
        { id: 't', name: 'Name', type: 'title', position: 'a0' },
        { id: 'due', name: 'Due', type: 'date', position: 'a1' },
        { id: 'who', name: 'Who', type: 'person', position: 'a2' },
      ],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t', 'due', 'who'] }],
      activeViewId: 'v',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { t: 'One', due: '2026-12-20' } } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { position: 'a1', properties: { t: 'Two' } } },
];

const open = async (page: Page, readOnly = false): Promise<string[]> => {
  const requests: string[] = [];

  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ blocks, isReading }) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    const people = [{ id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }];
    const blok = new window.Blok({
      holder,
      readOnly: isReading,
      data: { blocks },
      tools: { database: { class: (window as unknown as Record<string, unknown>).BlokDatabase, config: { people: { list: () => Promise.resolve(people) } } } },
    });

    Object.assign(window, { blokInstance: blok });
    await blok.isReady;
  }, { blocks: BLOCKS, isReading: readOnly });

  return requests;
};

const cell = (page: Page, row: string, property: string): Locator =>
  page.locator(`[data-blok-database-table-row][data-row-id="${row}"] [role="gridcell"][data-property-id="${property}"]`);

const editor = (page: Page): Locator => page.locator('[data-blok-database-cell-editor]');

const valueOf = (page: Page, row: string, property: string): Promise<unknown> => page.evaluate(async ({ id, key }) => {
  const saved = await (window as unknown as { blokInstance: { save: () => Promise<OutputData> } }).blokInstance.save();
  const data = saved.blocks.find((block) => block.id === id)?.data as { properties: Record<string, unknown> } | undefined;

  return data?.properties[key];
}, { id: row, key: property });

/** The open editor marks the cell it belongs to. */
const showsAt = async (page: Page, target: Locator): Promise<void> => {
  await expect(editor(page)).toBeVisible();
  await expect(target).toHaveAttribute('data-blok-database-editor-open', /.*/);
};

test.beforeAll(ensureBlokBundleBuilt);

test('the editors are there before the first click, and a reader never downloads them', async ({ page, browser }) => {
  const requests = await open(page);

  await expect.poll(() => requests.filter((path) => EDITORS.test(path)).length).toBe(1);

  const reader = await browser.newPage();
  const read = await open(reader, true);

  await cell(reader, 'r1', 'due').click();
  await expect.poll(() => reader.evaluate(() => document.readyState)).toBe('complete');
  expect(read.filter((path) => EDITORS.test(path))).toEqual([]);
  await reader.close();
});

test('a click before the date editor is there opens it in that cell, with the date typed meanwhile', async ({ page }) => {
  const release = await holdBack(page, EDITORS);

  await open(page);
  await cell(page, 'r1', 'due').click();
  await page.keyboard.type('12/24/2026');
  await expect(page.getByRole('textbox', { name: 'Due' })).toBeAttached();
  await expect(editor(page)).toHaveCount(0);
  release();
  await showsAt(page, cell(page, 'r1', 'due'));
  await page.keyboard.press('Enter');

  await expect.poll(() => valueOf(page, 'r1', 'due')).toBe('2026-12-24');
});

test('letters and Enter typed before the person editor is there pick the person', async ({ page }) => {
  const release = await holdBack(page, EDITORS);

  await open(page);
  await cell(page, 'r2', 'who').click();
  await page.keyboard.type('boo');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  release();

  await expect.poll(() => valueOf(page, 'r2', 'who')).toEqual([{ id: 'bob' }]);
  await expect(editor(page)).toBeVisible();
});

test('nothing opens when the person has gone on to another cell', async ({ page }) => {
  const release = await holdBack(page, EDITORS);

  await open(page);
  await cell(page, 'r1', 'due').click();
  await cell(page, 'r2', 't').click();
  const arrived = page.waitForResponse(EDITORS);

  release();
  await arrived;
  await expect(page.locator('[data-blok-database-date-editor]')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Due' })).toHaveCount(0);
});

test('Escape before the editor is there gives the cell back, and the next click opens it', async ({ page }) => {
  const release = await holdBack(page, EDITORS);

  await open(page);
  await cell(page, 'r1', 'due').click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Due' })).toHaveCount(0);
  const arrived = page.waitForResponse(EDITORS);

  release();
  await arrived;
  await expect(editor(page)).toHaveCount(0);
  await cell(page, 'r1', 'due').click();
  await showsAt(page, cell(page, 'r1', 'due'));
});
