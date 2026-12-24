import { expect, test, type Page } from '@playwright/test';

import { TEST_PAGE_URL } from '../helpers/ensure-build';
import { openSyncRoom, type SyncRoom } from '../helpers/sync-room';

const PARAGRAPH = '[data-blok-component="paragraph"]';

/**
 * Opens the test page and joins the room with one editor.
 * @param page - the page to use
 * @param room - the room to join
 */
const join = async (page: Page, room: SyncRoom): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (server) => {
    const holder = document.createElement('div');

    holder.id = 'editor';
    holder.setAttribute('data-blok-testid', 'editor');
    document.body.appendChild(holder);

    const editor = new window.Blok({ holder: 'editor',
      server,
      collaboration: { doc: 'page',
        user: { name: 'Newcomer' } } });

    await editor.isReady;
  }, room.url);
  await expect(page.getByTestId('editor').locator('[data-blok-collab="connected"]')).toHaveCount(1);
};

test.describe('Collaboration over a real WebSocket', () => {
  test('keeps the words typed right before the page is left', async ({ page }) => {
    const room = await openSyncRoom();

    try {
      // An edit without an acknowledgement makes the browser ask before leaving.
      page.on('dialog', (dialog) => void dialog.accept());
      await join(page, room);
      room.holdAcknowledgementsFrom('First');

      await page.getByTestId('editor').locator(PARAGRAPH).first().click();
      await page.keyboard.type('First');
      await expect.poll(room.text).toContain('First');

      // "First" still waits for its answer, so these words cannot go the usual way.
      await page.keyboard.type('Last');
      await page.goto('about:blank');

      await expect.poll(room.text).toContain('FirstLast');
    } finally {
      await room.close();
    }
  });

  test('tells the room who a newcomer is, before they touch the page', async ({ page }) => {
    const room = await openSyncRoom({ present: 'Host' });

    try {
      await join(page, room);

      await expect.poll(room.named).toEqual([ 'person-1' ]);
    } finally {
      await room.close();
    }
  });
});
