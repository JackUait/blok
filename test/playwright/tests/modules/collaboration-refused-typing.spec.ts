import { expect, test, type Locator, type Page } from '@playwright/test';
import * as Y from 'yjs';

import { TEST_PAGE_URL } from '../helpers/ensure-build';
import { openSyncRoom, type SyncRoom } from '../helpers/sync-room';

const PARAGRAPH = '[data-blok-component="paragraph"] [contenteditable="true"]';
/** Longer than a person types one word, so every word falls before the copy. */
const LATE = 1500;

/** Puts lines into a room, in the shape the editor writes. */
const fill = (lines: readonly string[]) => (doc: Y.Doc): void => {
  const blocks = doc.getMap<Y.Map<unknown>>('blocks');

  lines.forEach((text, index) => {
    const block = new Y.Map<unknown>();
    const data = new Y.Map<unknown>();

    data.set('text', new Y.Text(text));
    block.set('id', `line-${index}`);
    block.set('type', 'paragraph');
    block.set('data', data);
    block.set('tunes', new Y.Map());
    block.set('contentIds', new Y.Array());
    blocks.set(`line-${index}`, block);
  });
  doc.getArray<string>('root').push(lines.map((_, index) => `line-${index}`));
};

const textOf = (doc: Y.Doc, id: string): Y.Text => {
  const data = doc.getMap<Y.Map<unknown>>('blocks').get(id)?.get('data');
  const text = data instanceof Y.Map ? data.get('text') : undefined;

  if (!(text instanceof Y.Text)) {
    throw new Error(`${id} has no text`);
  }

  return text;
};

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
      collaboration: { doc: 'page' } });

    await editor.isReady;
  }, room.url);
  await expect(page.getByTestId('editor').locator('[data-blok-collab="connected"]')).toHaveCount(1);
};

const lines = (page: Page): Locator => page.getByTestId('editor').locator(PARAGRAPH);

/** Types a refused letter at the end of the first line and waits until the room has refused it. */
const getRefused = async (page: Page, room: SyncRoom): Promise<void> => {
  const asked = room.wholeCopies();

  room.refuse('#');
  room.slowCopies(LATE);
  await lines(page).first().click();
  await page.keyboard.press('End');
  await page.keyboard.type('#');
  await expect.poll(room.wholeCopies, { message: 'the editor never asked for the page after the refusal' }).toBeGreaterThan(asked);
};

const withRoom = async (texts: readonly string[], run: (room: SyncRoom) => Promise<void>): Promise<void> => {
  const room = await openSyncRoom({ seed: fill(texts) });

  try {
    await run(room);
  } finally {
    await room.close();
  }
};

test.describe('Typing after the room refused a change', () => {
  test('goes on in the same line, with the caret where it was', async ({ page }) => {
    await withRoom(['Plan', 'Below'], async (room) => {
      await join(page, room);
      const connections = room.connections();

      await getRefused(page, room);
      await page.keyboard.type(' one', { delay: 40 });
      await expect(lines(page).first(), 'the line took no letters').toContainText('one');
      // Typed on both sides of the moment the copy arrives.
      await page.keyboard.type(' two three four five six seven eight', { delay: 60 });

      await expect(lines(page).first()).toHaveText('Plan one two three four five six seven eight');
      await expect(lines(page).first()).toBeFocused();
      await expect.poll(room.text).toContain('Plan one two three four five six seven eight');
      expect(room.connections(), 'the editor connected anew').toBe(connections);
    });
  });

  test('goes on in a new line, with Enter, Backspace, bold and undo', async ({ page }) => {
    await withRoom(['Plan', 'Below'], async (room) => {
      await join(page, room);
      await getRefused(page, room);
      await page.keyboard.press('Enter');
      await page.keyboard.type('newx');
      await page.keyboard.press('Backspace');
      await page.keyboard.press('ControlOrMeta+b');
      await page.keyboard.type('bold');
      await page.keyboard.press('ControlOrMeta+b');
      await page.waitForTimeout(LATE);

      await expect(lines(page)).toHaveText(['Plan', 'newbold', 'Below']);
      await expect(lines(page).nth(1)).toBeFocused();
      await expect.poll(room.text).toContain('bold');
      await page.keyboard.type(' end');
      await expect.poll(room.text).toContain(' end');
      await page.keyboard.press('ControlOrMeta+z');
      await expect(lines(page).first(), 'undo brought the refused letter back').toHaveText('Plan');
      expect(room.text()).not.toContain('#');
    });
  });

  test('keeps pasted text', async ({ page }) => {
    await withRoom(['Plan', 'Below'], async (room) => {
      await join(page, room);
      await getRefused(page, room);
      await lines(page).first().evaluate((line) => {
        const data = new DataTransfer();

        data.setData('text/plain', ' pasted');
        line.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data,
          bubbles: true,
          cancelable: true }));
      });
      await page.waitForTimeout(LATE);

      await expect(lines(page).first()).toHaveText('Plan pasted');
      await expect.poll(room.text).toContain('pasted');
    });
  });

  test('keeps what somebody else writes in the line, and a selection over two lines', async ({ page }) => {
    await withRoom(['Plan', 'Below', 'Last'], async (room) => {
      await join(page, room);
      await getRefused(page, room);
      await page.keyboard.type(' mine');
      room.write((doc) => textOf(doc, 'line-0').insert(0, 'Their '));
      await lines(page).nth(1).click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('Shift+ArrowDown');
      const selected = await page.evaluate(() => document.querySelectorAll('[data-blok-selected="true"]').length);

      await page.waitForTimeout(LATE);

      await expect(lines(page).first()).toHaveText('Their Plan mine');
      await expect.poll(room.text).toContain('Their Plan mine');
      expect(selected, 'nothing was selected').toBeGreaterThan(0);
      expect(await page.evaluate(() => document.querySelectorAll('[data-blok-selected="true"]').length)).toBe(selected);
    });
  });

  test('keeps an open menu', async ({ page }) => {
    await withRoom(['Plan', ''], async (room) => {
      await join(page, room);
      await getRefused(page, room);
      await lines(page).nth(1).click();
      await page.keyboard.type('/');
      const menu = page.locator('[data-blok-testid="toolbox-popover"][data-blok-popover-opened="true"]');

      await expect(menu).toBeVisible();
      await page.waitForTimeout(LATE);
      await expect(menu).toBeVisible();
      await page.keyboard.press('Escape');
    });
  });

  test('waits for a composition to end', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only this browser can be told to compose.');
    await withRoom(['Plan', 'Below'], async (room) => {
      await join(page, room);
      await getRefused(page, room);
      const cdp = await page.context().newCDPSession(page);

      for (const text of ['k', 'ka', 'kan']) {
        await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
      }
      await page.waitForTimeout(LATE);
      await cdp.send('Input.imeSetComposition', { text: 'kanj', selectionStart: 4, selectionEnd: 4 });
      await cdp.send('Input.insertText', { text: 'kanji' });

      await expect(lines(page).first()).toHaveText('Plankanji');
      await expect.poll(room.text).toContain('Plankanji');
    });
  });

  for (const count of [3000, 10_000]) {
    test(`draws only the changed line on a page of ${count} lines`, async ({ page }) => {
      test.setTimeout(180_000);
      await withRoom(Array.from({ length: count }, (_, index) => `Line ${index}`), async (room) => {
        await join(page, room);
        await expect(lines(page).first()).toHaveText('Line 0');
        await getRefused(page, room);
        await page.keyboard.type(' typed');
        await page.evaluate(() => {
          const seen = { added: 0, removed: 0, longest: 0, last: performance.now() };
          const watch = new MutationObserver((records) => records.forEach((record) => {
            const blocks = (nodes: NodeList): number => [...nodes].filter((node) => node instanceof HTMLElement && node.hasAttribute('data-blok-element')).length;

            seen.added += blocks(record.addedNodes);
            seen.removed += blocks(record.removedNodes);
          }));
          const frame = (now: number): void => {
            seen.longest = Math.max(seen.longest, now - seen.last);
            seen.last = now;
            requestAnimationFrame(frame);
          };

          watch.observe(document.body, { childList: true, subtree: true });
          requestAnimationFrame(frame);
          Object.assign(window, { seenAtSwap: seen });
        });
        await expect.poll(room.text, { timeout: 60_000 }).toContain('Line 0 typed');
        await expect(lines(page).first()).toHaveText('Line 0 typed');

        const seen = await page.evaluate(() => (window as unknown as { seenAtSwap: { added: number; removed: number; longest: number } }).seenAtSwap);

        test.info().annotations.push({ type: 'longest frame at the swap', description: `${count} lines: ${Math.round(seen.longest)} ms` });
        expect([seen.added, seen.removed], 'lines that were drawn anew').toEqual([0, 0]);
      });
    });
  }
});
