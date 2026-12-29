import { expect, test, type Page } from '@playwright/test';

import type Blok from '../../../../types';
import type { OutputData } from '../../../../types';
import type { CollaborationStatusChangedPayload } from '../../../../types/events/editor-events';
import { TEST_PAGE_URL } from '../helpers/ensure-build';
import { historyKeys } from '../helpers/history-keys';
import { openSyncRoom, type SyncRoom } from '../helpers/sync-room';

declare global {
  interface Window {
    blokInstance?: Blok;
    heard?: CollaborationStatusChangedPayload[];
    saved?: OutputData;
    copied?: string;
  }
}

const PARAGRAPH = '[data-blok-component="paragraph"]';
const LINES = 24;
const LIMIT = 64 * 1024;
const text = (index: number): string => `line-${index} ${'word '.repeat(800)}end`;

const join = async (page: Page, room: SyncRoom, offline: boolean): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ server, copy }) => {
    const holder = document.createElement('div');

    holder.id = 'editor';
    holder.setAttribute('data-blok-testid', 'editor');
    document.body.appendChild(holder);

    const editor = new window.Blok({ holder: 'editor',
      server,
      onSave: (data: OutputData) => {
        window.saved = data;
      },
      collaboration: { doc: 'page',
        user: { name: 'Person' },
        ...(copy ? { offline: true,
          offlineScope: 'person' } : {}) } });

    window.blokInstance = editor;
    window.heard = [];
    await editor.isReady;
    editor.events.on('collaboration:status', (payload) => window.heard?.push(payload));
  }, { server: room.url,
    copy: offline });
  await expect(page.getByTestId('editor').locator('[data-blok-collab="connected"]')).toHaveCount(1);
};

const lines = (page: Page): ReturnType<Page['locator']> => page.getByTestId('editor').locator(PARAGRAPH).filter({ hasText: 'line-' });
const lastSave = (page: Page): Promise<CollaborationStatusChangedPayload['save']> => page.evaluate(() => window.heard?.at(-1)?.save);
const linesIn = (value: string): number => value.split('line-').length - 1;

const isLocked = (page: Page): Promise<boolean | undefined> => page.evaluate(() => window.blokInstance?.readOnly.isEnabled);

/**
 * Two people see the same lines. One deletes them all, and the undo gives them
 * back in one update over the limit.
 * @param page - the author's page
 * @param other - the other person's page
 * @param room - the room of both
 * @param offline - whether the author keeps an offline copy
 */
const undoOverTheLimit = async (page: Page, other: Page, room: SyncRoom, offline: boolean): Promise<void> => {
  page.on('dialog', (dialog) => void dialog.accept());
  await join(page, room, offline);
  const { undo } = await historyKeys(page);
  const selectAll = undo.replace('z', 'a');

  for (const index of Array.from({ length: LINES }, (_, at) => at)) {
    await page.evaluate((line) => window.blokInstance?.blocks.insert('paragraph', { text: line }), text(index));
    await expect.poll(room.text).toContain(`line-${index} `);
  }

  await join(other, room, false);
  await expect(lines(other)).toHaveCount(LINES);
  await lines(page).first().click();
  // The first presses take the text and then the block; a later one takes the page.
  await expect(async () => {
    await page.keyboard.press(selectAll);
    expect(await page.getByTestId('editor').locator('[data-blok-id][data-blok-selected="true"]').count()).toBeGreaterThanOrEqual(LINES);
  }).toPass();
  await page.keyboard.press('Backspace');
  await expect(lines(other)).toHaveCount(0);
  await page.evaluate(() => {
    window.saved = undefined;
  });
  await page.keyboard.press(undo);
  await expect(lines(page)).toHaveCount(LINES);
  await expect.poll(() => lastSave(page)).toMatchObject({ state: 'pending',
    cause: 'oversized-update',
    quarantinedOperations: 0 });
  await expect.poll(() => isLocked(page)).toBe(true);
  expect(linesIn(room.text())).toBe(0);
};

test.describe('An edit bigger than the server takes', () => {
  // 24 separate edits, two people and up to two reconnects.
  test.setTimeout(90_000);

  test('stays with its author, who can get it out, and goes out by itself later', async ({ page, context }) => {
    const room = await openSyncRoom({ maxMessageBytes: LIMIT });
    const other = await context.newPage();

    try {
      await undoOverTheLimit(page, other, room, false);

      // The three ways out: save(), the host's onSave, and copy.
      expect(linesIn(await page.evaluate(async () => JSON.stringify(await window.blokInstance?.save())))).toBe(LINES);
      await expect.poll(async () => linesIn(await page.evaluate(() => JSON.stringify(window.saved ?? {})))).toBe(LINES);
      await page.evaluate(() => {
        window.addEventListener('copy', (event) => {
          window.copied = event.clipboardData?.getData('text/plain') || String(window.getSelection());
        });
        window.getSelection()?.selectAllChildren(document.querySelector('[data-blok-testid="editor"]') ?? document.body);
      });
      await page.keyboard.press('ControlOrMeta+c');
      await expect.poll(async () => linesIn(await page.evaluate(() => window.copied ?? ''))).toBe(LINES);

      // The other person goes on, and a reconnect with the same limit takes nothing away.
      await other.evaluate(() => window.blokInstance?.blocks.insert('paragraph', { text: 'from the other person' }));
      await expect(page.getByTestId('editor').getByText('from the other person')).toHaveCount(1);
      room.drop();
      await expect.poll(() => page.evaluate(() => window.heard?.filter((one) => one.status === 'connecting').length)).toBeGreaterThan(0);
      await expect(page.getByTestId('editor').locator('[data-blok-collab="connected"]')).toHaveCount(1);
      await expect(lines(page)).toHaveCount(LINES);
      await expect.poll(() => lastSave(page)).toMatchObject({ cause: 'oversized-update' });

      // A server that takes the size gets the edit without anybody's help.
      room.allow(16 * LIMIT);
      room.drop();
      await expect(lines(other)).toHaveCount(LINES, { timeout: 15_000 });
      await expect.poll(() => lastSave(page)).toMatchObject({ state: 'saved',
        pendingOperations: 0 });
      await expect.poll(() => isLocked(page)).toBe(false);
      await expect(page.getByTestId('editor').getByText('from the other person')).toHaveCount(1);
    } finally {
      await room.close();
    }
  });

  test('is set aside by a reload, and the page opens as the others see it', async ({ page, context }) => {
    const room = await openSyncRoom({ maxMessageBytes: LIMIT });
    const other = await context.newPage();

    try {
      await undoOverTheLimit(page, other, room, true);
      await join(page, room, true);

      await expect.poll(() => lastSave(page), { timeout: 15_000 }).toMatchObject({ state: 'quarantined',
        cause: 'oversized-update' });
      await expect.poll(() => isLocked(page)).toBe(false);
      await expect(lines(page)).toHaveCount(0);
      await page.evaluate(() => window.blokInstance?.blocks.insert('paragraph', { text: 'after the reload' }));
      await expect(other.getByTestId('editor').getByText('after the reload')).toHaveCount(1);
    } finally {
      await room.close();
    }
  });
});
