import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { mountExact, pause, snapshotExact } from '../helpers/undo-exactness';

/**
 * Toolbar "New" adds a row from the default template and opens its page.
 * Undo removes the row and closes its page: the screen is exactly as before. Redo brings the row back (the page
 * stays closed: an open page is screen state, not history).
 */

// A default template with a body: the new row copies it, which is the path
// that left the page open on undo.
const DB = [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0', defaultTemplateId: 'tpl' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'] }],
      activeViewId: 'v',
    },
    content: ['r1', 'tpl'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta' }, position: 'a0' } },
  { id: 'tpl', type: 'database-row', parent: 'db', content: ['tb'], data: { properties: { t: 'Task' }, position: 'a1', template: true } },
  { id: 'tb', type: 'paragraph', parent: 'tpl', data: { text: 'template body' } },
];

const history = (page: Page, kind: 'undo' | 'redo'): Promise<void> => page.evaluate((k) => {
  window.blokInstance?.history[k]();
}, kind);

test('database toolbar New from a template: undo removes the row and closes its page exactly', async ({ page }) => {
  await mountExact(page, DB);
  const before = await snapshotExact(page);

  await page.evaluate(() => {
    (window.blokInstance?.blocks.getById('db') as unknown as { call: (method: string) => unknown }).call('newRow');
  });
  await pause(page);
  const after = await snapshotExact(page);

  // The row and the template body it copied.
  expect((after.saved as unknown[]).length).toBeGreaterThan((before.saved as unknown[]).length);

  await history(page, 'undo');
  await pause(page);
  expect(await snapshotExact(page)).toEqual(before);

  await history(page, 'redo');
  await pause(page);
  const redone = await snapshotExact(page);

  expect(redone.saved).toEqual(after.saved);
  expect(redone.model).toEqual(after.model);
});
