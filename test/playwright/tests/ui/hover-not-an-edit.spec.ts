// spec: moving the mouse over a container block never reaches onChange
import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
    reportedChanges?: string[];
  }
}

const line = (id: string, parent?: string): OutputBlockData => ({ id, type: 'paragraph', data: { text: 'Line' }, ...(parent === undefined ? {} : { parent }) });

/** Each block shows something on hover: the toolbar moves into a child, or a button of its own appears. */
const CASES: Record<string, OutputBlockData[]> = {
  columns: [
    { id: 'x', type: 'column_list', data: {}, content: ['left', 'right'] },
    { id: 'left', type: 'column', data: {}, parent: 'x', content: ['a'] },
    { id: 'right', type: 'column', data: {}, parent: 'x', content: ['b'] },
    line('a', 'left'),
    line('b', 'right'),
  ],
  tabs: [
    { id: 'x', type: 'tabs', data: {}, content: ['tab'] },
    { id: 'tab', type: 'tab', data: { title: 'Tab' }, parent: 'x', content: ['a'] },
    line('a', 'tab'),
  ],
  'a database': [
    {
      id: 'x',
      type: 'database',
      data: {
        title: 'Tasks',
        schema: [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }],
        views: [{ id: 'view', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['title'] }],
        activeViewId: 'view',
      },
      content: ['row'],
    },
    { id: 'row', type: 'database-row', data: { properties: { title: 'Line' }, position: 'a0' }, parent: 'x' },
  ],
  'a table': [
    { id: 'x', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] }, content: ['a', 'b'] },
    line('a', 'x'),
    line('b', 'x'),
  ],
};

const settle = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => {
  setTimeout(resolve, 500);
}));

test.beforeAll(ensureBlokBundleBuilt);

test.describe('Moving the mouse is not an edit', () => {
  for (const [name, blocks] of Object.entries(CASES)) {
    test(`over ${name}`, async ({ page }) => {
      await gotoTestPage(page);
      await page.evaluate(async (data) => {
        const holder = document.createElement('div');

        holder.id = 'blok';
        holder.style.cssText = 'max-width:760px;margin:60px auto 0';
        document.body.appendChild(holder);
        window.blokInstance = new window.Blok({
          holder,
          data: { blocks: data },
          onChange: (_api: unknown, event: { type: string } | Array<{ type: string }>) => {
            window.reportedChanges?.push(...[event].flat().map(({ type }) => type));
          },
        });
        await window.blokInstance.isReady;
      }, [line('before'), ...blocks, line('after')]);

      const block = page.locator('[data-blok-id="x"]');

      await expect(block.getByText('Line').first()).toBeVisible();
      await settle(page);
      await page.evaluate(() => {
        window.reportedChanges = [];
      });

      const box = await block.boundingBox();

      if (box === null) {
        throw new Error(`${name} is not on screen`);
      }
      for (const part of [0.1, 0.5, 0.9]) {
        await page.mouse.move(box.x + box.width * part, box.y + box.height * part, { steps: 4 });
      }
      await page.getByText('Line').first().hover();
      await settle(page);

      expect(await page.evaluate(() => window.reportedChanges)).toEqual([]);
    });
  }
});
