/**
 * A board card dragged out of its database onto the page becomes a page block
 * there (USER DECISION 2026-12-25, scenario db-card-drag-out-to-page). Notion
 * shows a 720x4 page line on the seam under the paragraph, drops the row there
 * as a page, and one undo brings the row back.
 */

import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
    madePages?: string[];
  }
}

const GROUPS = [
  { id: 'todo', kind: 'todo', name: 'To-do', color: 'gray', position: 'a0' },
  { id: 'inProgress', kind: 'inProgress', name: 'In progress', color: 'blue', position: 'a1' },
];

const BLOCKS: OutputBlockData[] = [
  { id: 'p-above', type: 'paragraph', data: { text: 'Above the database.' } },
  {
    id: 'db',
    type: 'database',
    data: {
      schema: [
        { id: 't', name: 'Name', type: 'title', position: 'a0' },
        {
          id: 'st',
          name: 'Status',
          type: 'status',
          position: 'a1',
          status: { groups: GROUPS },
          config: {
            options: [
              { id: 's1', label: 'Not started', groupId: 'todo', position: 'a0' },
              { id: 's2', label: 'In progress', color: 'blue', groupId: 'inProgress', position: 'a1' },
            ],
          },
        },
      ],
      views: [{ id: 'v1', name: 'Board', type: 'board', position: 'a0', groupBy: 'st', sorts: [], filters: [], properties: [] }],
      activeViewId: 'v1',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { t: 'Alpha', st: 's1' } } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { position: 'a1', properties: { t: 'Beta', st: 's1' } } },
  { id: 'p-below', type: 'paragraph', data: { text: 'Below the database.' } },
];

const mount = async (page: Page, withHost: boolean): Promise<void> => {
  await page.evaluate(async ({ data, host }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.madePages = [];
    const pageClass = (window as unknown as { defaultBlockTools: Record<string, { class: unknown }> }).defaultBlockTools.page.class;

    window.blokInstance = new window.Blok({
      holder,
      data: { blocks: data },
      ...(host
        ? {
          tools: {
            page: {
              class: pageClass,
              config: {
                databasePages: true,
                create: (init: { title?: string }) => {
                  window.madePages?.push(init.title ?? '');

                  return { pageId: 'made' };
                },
              },
            },
          },
        }
        : {}),
    });
    await window.blokInstance.isReady;
  }, { data: BLOCKS, host: withHost });
};

const topLevel = (page: Page): Promise<string[]> => page.evaluate(async () => {
  const saved = await window.blokInstance?.save();

  return (saved?.blocks ?? []).filter((block) => block.parent === undefined).map((block) => `${block.type}:${block.type === 'page' ? String(block.data.pageId) : block.id ?? ''}`);
});

const rowIds = (page: Page): Promise<string[]> => page.evaluate(async () => {
  const saved = await window.blokInstance?.save();

  return (saved?.blocks ?? []).filter((block) => block.type === 'database-row').map((block) => block.id ?? '');
});

/** Presses Alpha's card and holds it at 75% of the paragraph above the database. */
const holdOverParagraph = async (page: Page): Promise<void> => {
  const card = await page.locator('[data-blok-database-card][data-row-id="r1"]').boundingBox();
  const paragraph = await page.locator('[data-blok-id="p-above"]').boundingBox();

  if (card === null || paragraph === null) throw new Error('no card or paragraph');
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2 - 20, { steps: 4 });
  await page.mouse.move(paragraph.x + 75, paragraph.y + paragraph.height * 0.75, { steps: 12 });
};

const visibleLine = (page: Page): Promise<{ left: number; top: number; width: number; height: number } | null> => page.evaluate(() => {
  const line = [...document.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]')].find((el) => el.style.opacity !== '0');
  const box = line?.getBoundingClientRect();

  return box === undefined ? null : { left: box.left, top: box.top, width: box.width, height: box.height };
});

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await gotoTestPage(page);
});

test('a card held over the paragraph shows the page line on the seam below it, as wide as a block drag\'s line', async ({ page }) => {
  await mount(page, true);
  await holdOverParagraph(page);

  const expected = await page.evaluate(() => {
    const paragraph = document.querySelector('[data-blok-id="p-above"]');
    const content = paragraph?.querySelector('[data-blok-element-content]')?.getBoundingClientRect();
    const database = document.querySelector('[data-blok-id="db"]')?.getBoundingClientRect();
    const overhang = parseFloat(getComputedStyle(paragraph ?? document.body).getPropertyValue('--blok-dnd-drop-indicator-overhang'));

    return {
      left: (content?.left ?? 0) - overhang,
      width: (content?.width ?? 0) + overhang * 2,
      seam: ((paragraph?.getBoundingClientRect().bottom ?? 0) + (database?.top ?? 0)) / 2,
    };
  });
  const line = await visibleLine(page);

  expect(line).not.toBeNull();
  expect(line?.height).toBe(4);
  expect(line?.left).toBeCloseTo(expected.left, 1);
  expect(line?.width).toBeCloseTo(expected.width, 1);
  expect((line?.top ?? 0) + 2).toBeCloseTo(expected.seam, 1);
  await page.mouse.up();
});

test('the drop makes the row a page block under the paragraph, and one undo brings the row back', async ({ page }) => {
  await mount(page, true);
  await holdOverParagraph(page);
  await page.mouse.up();

  await expect.poll(() => topLevel(page)).toEqual(['paragraph:p-above', 'page:made', 'database:db', 'paragraph:p-below']);
  expect(await rowIds(page)).toEqual(['r2']);
  expect(await page.evaluate(() => window.madePages)).toEqual(['Alpha']);
  await expect(page.locator('[data-blok-database-card][data-row-id="r1"]')).toHaveCount(0);

  await page.keyboard.press('ControlOrMeta+z');

  await expect.poll(() => topLevel(page)).toEqual(['paragraph:p-above', 'database:db', 'paragraph:p-below']);
  expect(await rowIds(page)).toEqual(['r1', 'r2']);
  await expect(page.locator('[data-blok-database-card][data-row-id="r1"]')).toHaveCount(1);
});

test('without a page host the card stays in its board', async ({ page }) => {
  await mount(page, false);
  await holdOverParagraph(page);
  await page.mouse.up();

  await expect(page.locator('[data-blok-database-card][data-row-id="r1"]')).toHaveCount(1);
  expect(await topLevel(page)).toEqual(['paragraph:p-above', 'database:db', 'paragraph:p-below']);
  expect(await rowIds(page)).toEqual(['r1', 'r2']);
});
