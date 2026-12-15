import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

import { HIGHLIGHT_SECTIONS } from '../../../../src/playground/highlight-gallery';

/**
 * The playground's Highlights page (/design-system/highlights) shows every highlight rule on real editors.
 * Local mode only: `?collab=off`.
 */

const ROOT = resolve(__dirname, '../../../..');

let vite: ViteDevServer | undefined;
let baseUrl: string;
let cacheDir: string | undefined;

test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
  cacheDir = mkdtempSync(join(tmpdir(), 'blok-vite-'));
  vite = await createServer({
    root: ROOT,
    logLevel: 'error',
    // A private deps dir: another Vite in the shared node_modules/.vite deletes the deps this one serves.
    cacheDir,
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false },
  });
  await vite.listen();

  const address = vite.httpServer?.address();

  if (address === null || address === undefined || typeof address === 'string') {
    throw new Error('Playground Vite server did not bind a port');
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  await vite?.close();
  if (cacheDir !== undefined) {
    rmSync(cacheDir, { recursive: true, force: true });
  }
});

/** Within 0.5px, as the selection plate law measures. */
const TOLERANCE = 0.5;

/** The cells of the table row whose first cell is this label. */
const rowCells = async (table: Locator, label: string): Promise<string[]> => {
  const row = table.getByRole('row').filter({ has: table.page().getByRole('cell', { name: label, exact: true }) });

  return row.getByRole('cell').allTextContents();
};

/** The px value a two-column readout table shows for a label. */
const pxOf = async (table: Locator, label: string): Promise<number> => parseFloat((await rowCells(table, label))[1] ?? '');

const near = (value: number, expected: number): boolean => Math.abs(value - expected) <= TOLERANCE;

test('the Highlights page shows every section and measures real plates', async ({ page }) => {
  // A cold Vite start compiles every specimen's tools first.
  test.setTimeout(180_000);
  await page.goto(`${baseUrl}/design-system/highlights?collab=off`, { waitUntil: 'domcontentloaded' });

  const gallery = page.getByTestId('highlight-gallery');

  await expect(gallery.getByRole('heading', { level: 1, name: 'Highlights' })).toBeVisible({ timeout: 60_000 });
  for (const title of HIGHLIGHT_SECTIONS) {
    await expect(gallery.getByRole('heading', { level: 2, name: title })).toBeVisible();
  }

  const plateSection = gallery.getByRole('region', { name: 'Selection plate' });
  const selected = plateSection.locator('[data-blok-selected="true"]');

  await expect(plateSection.locator('[data-blok-id="s12a"]')).toBeVisible({ timeout: 30_000 });

  await plateSection.getByRole('button', { name: 'Select all' }).click();
  await expect(selected.first()).toBeAttached();
  const edges = plateSection.getByRole('table', { name: 'Plate edges' });

  // One row per painted plate, after the header row.
  await expect(edges.getByRole('row').filter({ hasText: 'paragraph' }).first()).toBeVisible();
  await expect(plateSection.getByRole('status')).toContainText('Color rgba');

  await plateSection.getByRole('button', { name: 'Clear' }).click();
  await expect(selected).toHaveCount(0);

  await plateSection.getByRole('button', { name: 'Select some' }).click();
  await expect(plateSection.locator('[data-blok-id="s3"][data-blok-selected="true"]')).toBeAttached();
  await expect(plateSection.locator('[data-blok-id="s6"][data-blok-selected="true"]')).toBeAttached();
  await expect(plateSection.locator('[data-blok-id="s1"][data-blok-selected="true"]')).toHaveCount(0);

  const tokens = gallery.getByRole('region', { name: 'Tokens' });

  await expect(tokens.getByRole('row').filter({ hasText: '--blok-blue-fill-text-selection-overlay' })).toBeVisible();
  await expect(tokens.getByRole('row').filter({ hasText: '--blok-blue-fill-text-selection-overlay' })).toContainText('#2383e247');
});

test('the new highlight sections read Notion\'s numbers off real blocks', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${baseUrl}/design-system/highlights?collab=off`, { waitUntil: 'domcontentloaded' });

  const gallery = page.getByTestId('highlight-gallery');
  const region = (name: string): Locator => gallery.getByRole('region', { name });

  await expect(gallery.getByRole('heading', { level: 1, name: 'Highlights' })).toBeVisible({ timeout: 60_000 });

  await test.step('plate corners share a centre with the frame', async () => {
    const section = region('Plate corners');
    const table = section.getByRole('table', { name: 'Plate corners' });

    await expect(section.locator('[data-blok-id="c8"]')).toBeVisible({ timeout: 30_000 });
    await section.getByRole('button', { name: 'Select all' }).click();
    // Block: frame corner, gap, plate corner (CLAUDE.md corner rule 7).
    const expected: Record<string, [string, string, number]> = {
      callout: ['10', '6', 16],
      code: ['10', '6', 16],
      image: ['10', '6', 16],
      tabs: ['16', '6', 22],
      table: ['none', '—', 0],
      paragraph: ['none', '—', 4],
      bookmark: ['10', '6', 4],
      audio: ['10', '6', 4],
    };

    for (const [block, [frame, gap, corner]] of Object.entries(expected)) {
      await expect.poll(async () => {
        const [, seenFrame, seenGap, seenCorner] = await rowCells(table, block);

        return seenFrame === frame && seenGap === gap && near(parseFloat(seenCorner ?? ''), corner);
      }, { message: block }).toBe(true);
    }
  });

  await test.step('the text column, the plate and the handle', async () => {
    const section = region('Text column');
    const table = section.getByRole('table', { name: 'Text column' });

    await section.getByRole('button', { name: 'Select the line' }).click();
    await expect.poll(() => pxOf(table, 'Plate width')).toBeCloseTo(716, 0);
    const expected: Record<string, number> = {
      'Block box width': 720,
      'Content box width': 708,
      'Text column width': 704,
      'Text into the content box': 2,
      'Text into the block box': 8,
      'Plate past the text': 6,
      'Plate inside the block box': 2,
    };

    for (const [label, value] of Object.entries(expected)) {
      expect(near(await pxOf(table, label), value), label).toBe(true);
    }
    await section.locator('[data-blok-id="tc1"] [contenteditable]').hover();
    await expect.poll(async () => near(await pxOf(table, '⋮⋮ handle before the text'), 18)).toBe(true);
  });

  await test.step('a narrow picture and video: the plate hugs them', async () => {
    const section = region('Picture plates');
    const table = section.getByRole('table', { name: 'Picture plates' });

    await expect(section.locator('[data-blok-id="pp2"]')).toBeVisible();
    await section.getByRole('button', { name: 'Select both' }).click();
    for (const block of ['image', 'video']) {
      await expect.poll(async () => (await rowCells(table, block)).length, { message: block }).toBe(9);
      const [, blockWidth, plateWidth, ...rest] = (await rowCells(table, block)).map((value) => parseFloat(value));
      const [left, right, top, bottom, frame, corner] = rest;

      expect([left, right, top, bottom].every((gap) => near(gap, 6)), `${block} gaps`).toBe(true);
      expect(near(corner, frame + 6), `${block} corner`).toBe(true);
      expect(plateWidth).toBeLessThan(blockWidth * 0.75);
    }
  });

  await test.step('a database shows one plate per part', async () => {
    const section = region('Plate parts');
    const table = section.getByRole('table', { name: 'Plate parts' });

    await section.getByRole('button', { name: 'Select the database' }).click();
    await expect(table.getByRole('row')).toHaveCount(3);
    const second = (await rowCells(table, 'Part 2')).map((value) => parseFloat(value));

    expect(near((await rowCells(table, 'Part 1')).map((value) => parseFloat(value))[3], 4)).toBe(true);
    expect(near(second[3], 4)).toBe(true);
    expect(near(second[4], 4)).toBe(true);
  });

  await test.step('a page link\'s plate is its row plus 4', async () => {
    const section = region('Page link plate');
    const table = section.getByRole('table', { name: 'Page link plate' });

    await section.getByRole('button', { name: 'Select the link' }).click();
    await expect.poll(() => pxOf(table, 'Row height')).toBeCloseTo(28, 0);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(near(await pxOf(table, `Ring ${side}`), 4), side).toBe(true);
    }
  });

  await test.step('the fake selection is gray beside the blue text selection', async () => {
    const section = region('Text selection');

    await section.getByRole('button', { name: 'Select a word' }).click();
    await expect(section).toContainText('Text selection (--blok-blue-fill-text-selection-overlay) rgba(35, 131, 226, 0.28)');
    await section.getByRole('button', { name: 'Show the fake selection' }).click();
    await expect(section).toContainText('Fake selection (--blok-gray-fill-soft-overlay) rgba(42, 28, 0, 0.07)');
  });

  await test.step('only the innermost ⋮⋮ shows on a database row', async () => {
    const section = region('Only the innermost controls');

    await section.locator('[data-blok-database-table-row] [role="gridcell"]').first().hover();
    await expect(section.getByRole('status')).toHaveText('1 ⋮⋮ showing: the row\'s.');
  });

  await test.step('drop paint spans the block box', async () => {
    const table = region('Drag and drop').getByRole('table', { name: 'Drop paint' });

    await expect.poll(() => pxOf(table, 'Drop line width')).toBeGreaterThan(0);
    const value = (label: string): Promise<number> => pxOf(table, label);
    const box = await value('Its block box width (line)');

    // The 708 content box plus 6 on each side.
    expect(near(box, 720)).toBe(true);
    expect(near(await value('Drop line width'), box)).toBe(true);
    expect(near(await value('Drop line thickness'), 4)).toBe(true);
    expect(near(await value('Drop line notch'), 2)).toBe(true);
    expect(near(await value('Drop line below the block'), 0)).toBe(true);
    expect(near(await value('Side bar height'), await value('Its block height (bar)'))).toBe(true);
    expect(near(await value('Side bar width'), 4)).toBe(true);
    expect(near(await value('Side bar out of the block box'), 8)).toBe(true);
    expect(near(await value('Drop-into fill width'), await value('Its block box width (fill)'))).toBe(true);
    expect(near(await value('Drop-into fill height'), await value('Its block height (fill)'))).toBe(true);
    expect(near(await value('Drop-into fill corner'), 0)).toBe(true);
    expect((await rowCells(table, 'Drop-into other paint'))[1]).toBe('none');
  });

  await test.step('database cell selection: fill, ring, corner and the round handle', async () => {
    const section = region('Database cell selection');
    const table = section.getByRole('table', { name: 'Cell selection' });

    await section.getByRole('button', { name: 'Select cells' }).click();
    await expect.poll(async () => (await rowCells(table, 'Cell fill'))[1]).toBe('rgba(35, 131, 226, 0.07)');
    expect(near(await pxOf(table, 'Start cell ring'), 2)).toBe(true);
    expect(near(await pxOf(table, 'Start cell corner'), 2)).toBe(true);
    expect(near(await pxOf(table, 'Handle width'), 9)).toBe(true);
    expect(near(await pxOf(table, 'Handle height'), 9)).toBe(true);
    expect((await rowCells(table, 'Handle corner'))[1]).toBe('50%');
    expect(near(await pxOf(table, 'Handle off the range corner'), 0)).toBe(true);
  });
});
