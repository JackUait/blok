import type { Locator, Page } from '@playwright/test';

import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    Blok: new (...args: unknown[]) => Blok;
    blokInstance?: Blok;
    /** The source, as the host keeps it. */
    remoteRows?: Array<{ id: string; position: string; properties: Record<string, unknown> }>;
    /** Tells Blok the source changed. */
    remoteChanged?: () => void;
  }
}

const mount = async (page: Page, writable = true): Promise<void> => {
  await page.evaluate(async (canWrite) => {
    await window.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();
    localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:900px;margin:40px auto 0';
    document.body.appendChild(holder);
    window.remoteRows = [
      { id: 'one', position: 'a0', properties: { name: 'Pear', note: 'green' } },
      { id: 'two', position: 'a1', properties: { name: 'Apple', note: 'red' } },
    ];
    const listeners = new Set<() => void>();
    const told = (): void => listeners.forEach((listener) => listener());

    window.remoteChanged = told;
    const gone = new Map<string, NonNullable<Window['remoteRows']>[number]>();
    const linkedSources = {
      resolve: async () => ({
        title: 'Fruit',
        writable: canWrite,
        schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }, { id: 'note', name: 'Note', type: 'text', position: 'a1' }],
        rows: structuredClone(window.remoteRows ?? []),
      }),
      subscribe: (_ref: unknown, onChange: () => void) => {
        listeners.add(onChange);

        return () => listeners.delete(onChange);
      },
      rows: {
        create: async ({ rows }: { rows: NonNullable<Window['remoteRows']> }) => {
          window.remoteRows?.push(...structuredClone(rows));
          told();
        },
        update: async ({ rows }: { rows: Array<{ id: string; properties: Record<string, unknown> }> }) => {
          for (const change of rows) Object.assign(window.remoteRows?.find((row) => row.id === change.id)?.properties ?? {}, change.properties);
          told();
        },
        delete: async ({ rowIds }: { rowIds: string[] }) => {
          window.remoteRows?.filter((row) => rowIds.includes(row.id)).forEach((row) => gone.set(row.id, row));
          window.remoteRows = window.remoteRows?.filter((row) => !rowIds.includes(row.id));
          told();
        },
        restore: async ({ rowIds }: { rowIds: string[] }) => {
          window.remoteRows?.push(...rowIds.flatMap((id) => gone.get(id) ?? []));
          told();
        },
      },
    };

    window.blokInstance = new window.Blok({
      holder,
      tools: { database: { class: (window as unknown as { defaultBlockTools: { database: { class: unknown } } }).defaultBlockTools.database.class, config: { linkedSources } } },
      data: { blocks: [{ id: 'linked', type: 'database', data: {
        source: { documentId: 'doc-2', databaseId: 'fruit' },
        schema: [{ id: 'stub', name: 'Name', type: 'title', position: 'a0' }],
        views: [{ id: 'v1', name: 'Mine', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['note'] }],
        activeViewId: 'v1',
      } }] },
    });
    await window.blokInstance.isReady;
  }, writable);
  await expect(page.locator('[data-blok-database-table-row]')).toHaveCount(2);
};

const cell = (page: Page, row: string, property: string): Locator =>
  page.locator(`[data-blok-database-table-row][data-row-id="${row}"] [data-property-id="${property}"]`);
const remote = (page: Page): Promise<unknown[]> => page.evaluate(() => (window.remoteRows ?? []).map((row) => row.properties));

test.beforeAll(ensureBlokBundleBuilt);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
});

test.describe('linked view of a source in another document', () => {
  test('a cell is edited in the source, undo and redo included', async ({ page }) => {
    await mount(page);
    await cell(page, 'one', 'note').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('yellow');
    await page.keyboard.press('Enter');

    await expect.poll(() => remote(page)).toEqual([{ name: 'Pear', note: 'yellow' }, { name: 'Apple', note: 'red' }]);
    await expect(cell(page, 'one', 'note')).toHaveText('yellow');

    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => remote(page)).toEqual([{ name: 'Pear', note: 'green' }, { name: 'Apple', note: 'red' }]);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(() => remote(page)).toEqual([{ name: 'Pear', note: 'yellow' }, { name: 'Apple', note: 'red' }]);
  });

  test('a change of the source while a cell is open keeps the typed text', async ({ page }) => {
    await mount(page);
    await cell(page, 'one', 'note').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('half');
    await page.evaluate(() => {
      const row = window.remoteRows?.find((entry) => entry.id === 'two');

      if (row !== undefined) row.properties.note = 'changed elsewhere';
      window.remoteChanged?.();
    });
    await page.keyboard.type(' done');
    await page.keyboard.press('Enter');

    await expect(cell(page, 'one', 'note')).toHaveText('half done');
  });

  test('a deleted row comes back from its message, and by undo', async ({ page }) => {
    await mount(page);
    const names = async (): Promise<unknown[]> => (await remote(page)).map((row) => (row as { name: string }).name).sort();
    const remove = async (): Promise<void> => {
      await cell(page, 'one', 'note').click({ button: 'right' });
      await page.locator('[data-blok-item-name="database-row-delete"]').click();
      await expect.poll(names).toEqual(['Apple']);
    };

    await remove();
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect.poll(names).toEqual(['Apple', 'Pear']);
    await expect(cell(page, 'one', 'note')).toHaveText('green');

    await remove();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(names).toEqual(['Apple', 'Pear']);
  });

  test('its own tabs can be added when the rows are read-only', async ({ page }) => {
    await mount(page, false);
    await expect(page.locator('[data-blok-database-new]')).toBeHidden();
    await page.locator('[data-blok-database-add-view]').click();
    await page.locator('[data-blok-database-view-option="list"]').click();

    await expect(page.locator('[data-blok-database-tab]')).toHaveCount(2);
    const saved = await page.evaluate(async () => JSON.stringify(await window.blokInstance?.save()));

    expect(saved).toContain('"type":"list"');
    expect(saved).not.toContain('Pear');
  });
});
