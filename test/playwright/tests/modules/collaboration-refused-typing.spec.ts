import { expect, test, type Locator, type Page } from '@playwright/test';
import * as Y from 'yjs';

import { TEST_PAGE_URL } from '../helpers/ensure-build';
import { openSyncRoom, type SyncRoom } from '../helpers/sync-room';
import { PHONE, typeOnScreen } from '../helpers/touch';
import { DocumentStore } from '../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer, type YjsOutputBlockData } from '../../../../src/components/modules/yjs/serializer';

const PARAGRAPH = '[data-blok-component="paragraph"] [contenteditable="true"]';

/** Text as segments: HTML can only be read in a browser. */
const paragraph = (id: string, text: string): YjsOutputBlockData => ({ id,
  type: 'paragraph',
  data: { text: text === '' ? [] : [{ text }] } });

const DATABASE: YjsOutputBlockData[] = [
  paragraph('line-0', 'Plan'),
  { id: 'db-1',
    type: 'database',
    data: {
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'p-notes', name: 'Notes', type: 'text', position: 'a1' },
      ],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
    content: ['r1'] },
  { id: 'r1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'p-title': 'Alpha', 'p-notes': 'old' } } },
];

/** Puts blocks into a room as an editor stores them. In another shape the first letter would rewrite the whole line. */
const fillWith = (blocks: YjsOutputBlockData[]) => (doc: Y.Doc): void => {
  const store = new DocumentStore(new YBlockSerializer());

  store.fromJSON(blocks);
  Y.applyUpdate(doc, store.encodeStateAsUpdate());
  store.destroy();
};

const fill = (texts: readonly string[]): ((doc: Y.Doc) => void) =>
  fillWith(texts.map((text, index) => paragraph(`line-${index}`, text)));

const textOf = (doc: Y.Doc, id: string): Y.Text => {
  const data = doc.getMap<Y.Map<unknown>>('blocks').get(id)?.get('data');
  const text: unknown = data instanceof Y.Map ? data.get('text') : undefined;

  if (!(text instanceof Y.Text)) {
    throw new Error(`${id} has no text`);
  }

  return text;
};

const join = async (page: Page, room: SyncRoom, offline: { offline?: boolean; offlineScope?: string } = {}, wait = 5_000): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ server, stored }) => {
    const holder = document.createElement('div');

    holder.id = 'editor';
    holder.setAttribute('data-blok-testid', 'editor');
    document.body.appendChild(holder);

    const editor = new window.Blok({ holder: 'editor',
      server,
      collaboration: { doc: 'page',
        ...stored } });

    await editor.isReady;
  }, { server: room.url,
    stored: offline });
  await expect(page.getByTestId('editor').locator('[data-blok-collab="connected"]')).toHaveCount(1, { timeout: wait });
};

const lines = (page: Page): Locator => page.getByTestId('editor').locator(PARAGRAPH);

/** Types a refused letter at the end of the first line. The page has asked for the room's document then, and does not have it yet. */
const getRefused = async (page: Page, room: SyncRoom): Promise<void> => {
  const asked = room.wholeCopies();

  room.refuse('#');
  room.holdCopies();
  await lines(page).first().click();
  await page.keyboard.press('End');
  await page.keyboard.type('#');
  await expect.poll(room.wholeCopies, { message: 'the editor never asked for the page after the refusal' }).toBeGreaterThan(asked);
};

/** Lets the page have the room's document. The refused letter leaves when it is taken. */
const takeCopy = async (page: Page, room: SyncRoom): Promise<void> => {
  room.releaseCopies();
  await expect(lines(page).first(), 'the refused letter is still there').not.toContainText('#');
};

/** Selects from the start of the second line to the end of the last one. */
const selectAfterFirst = (page: Page): Promise<void> => lines(page).evaluateAll((all) => {
  const last = all[all.length - 1];
  const range = document.createRange();

  range.setStart(all[1], 0);
  range.setEnd(last, last.childNodes.length);
  window.getSelection()?.removeAllRanges();
  // WebKit keeps a range over several blocks only when it is added whole.
  window.getSelection()?.addRange(range);
});

const withRoom = async (content: readonly string[] | ((doc: Y.Doc) => void), run: (room: SyncRoom) => Promise<void>): Promise<void> => {
  const room = await openSyncRoom({ seed: typeof content === 'function' ? content : fill(content) });

  try {
    await run(room);
  } finally {
    await room.close();
  }
};

const randomFrom = (seed: number): (() => number) => {
  const state = { value: seed + 1 };

  return () => {
    state.value = (state.value * 48271) % 2147483647;

    return state.value / 2147483647;
  };
};

/** Notes every letter that a field of the editor takes. */
const noteTyping = async (page: Page): Promise<() => Promise<string>> => {
  await page.evaluate(() => {
    const seen = { letters: '' };

    document.getElementById('editor')?.addEventListener('beforeinput', (event) => {
      seen.letters += event.data ?? '';
    });
    Object.assign(window, { typed: seen });
  });

  return () => page.evaluate(() => (window as unknown as { typed: { letters: string } }).typed.letters);
};

/** The letters in the changes that this browser keeps to offer them. */
const offeredLetters = async (page: Page): Promise<string> => {
  const changes = await page.evaluate(async () => {
    const answer = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
      request.addEventListener('success', () => resolve(request.result));
      request.addEventListener('error', () => reject(new Error('the browser store gave no answer')));
    });
    const names = (await indexedDB.databases()).flatMap(({ name }) => (name?.startsWith('blok-ops-') === true ? [name] : []));
    const rows = await Promise.all(names.map(async (name) => {
      const db = await answer(indexedDB.open(name));
      const kept = await answer(db.transaction('quarantine').objectStore('quarantine').getAll() as IDBRequest<{ kind: string; bytes: Uint8Array }[]>);

      db.close();

      return kept;
    }));

    return rows.flat().filter(({ kind }) => kind === 'operation').map(({ bytes }) => [...bytes]);
  });

  return changes.flatMap((bytes) => Y.decodeUpdate(new Uint8Array(bytes)).structs)
    .map((struct) => (struct instanceof Y.Item && struct.content instanceof Y.ContentString ? struct.content.str : ''))
    .join('');
};

/** Lines with text, in no order. */
const written = (texts: readonly string[]): string[] => texts.filter((text) => text !== '').sort();

const roomLines = (room: SyncRoom): string[] =>
  written(Object.values(JSON.parse(room.text()) as Record<string, { data: { text: string } }>).map(({ data }) => data.text));

const lettersOf = (text: string): string => [...text.replace(/[^A-Za-z0-9]/g, '')].sort().join('');

test.describe('Typing after the room refused a change', () => {
  // They type at the pace of a person, and not every engine starts as fast.
  test.describe.configure({ timeout: 30_000 });

  test('goes on in the same line, with the caret where it was', async ({ page }) => {
    await withRoom(['Plan', 'Below'], async (room) => {
      await join(page, room);
      const connections = room.connections();

      await getRefused(page, room);
      await page.keyboard.type(' one', { delay: 40 });
      await expect(lines(page).first(), 'the line took no letters').toContainText('one');
      // Typed on both sides of the moment the copy arrives.
      await page.keyboard.type(' two three', { delay: 60 });
      room.releaseCopies();
      await page.keyboard.type(' four five six seven eight', { delay: 60 });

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
      await takeCopy(page, room);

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
        const paste = new ClipboardEvent('paste', { clipboardData: data,
          bubbles: true,
          cancelable: true });

        // Firefox may put an empty one of its own there.
        Object.defineProperty(paste, 'clipboardData', { value: data });
        line.dispatchEvent(paste);
      });
      await takeCopy(page, room);

      await expect(lines(page).first()).toHaveText('Plan pasted');
      await expect.poll(room.text).toContain('pasted');
    });
  });

  test('keeps what somebody else writes in the line, and selected letters over two lines', async ({ page }) => {
    await withRoom(['Plan', 'Below', 'Last'], async (room) => {
      await join(page, room);
      await getRefused(page, room);
      await page.keyboard.type(' mine');
      room.write((doc) => textOf(doc, 'line-0').insert(0, 'Their '));
      await lines(page).nth(1).click();
      await selectAfterFirst(page);
      // Buttons beside a line are in the range too, and engines put different breaks between lines.
      const both = /^Below[^]*Last$/;
      const selected = (): Promise<string> => page.evaluate(() => window.getSelection()?.getRangeAt(0).toString() ?? '');

      await expect.poll(selected, { message: 'the letters were not selected' }).toMatch(both);
      await takeCopy(page, room);

      await expect(lines(page).first()).toHaveText('Their Plan mine');
      await expect.poll(room.text).toContain('Their Plan mine');
      expect(await selected()).toMatch(both);
    });
  });

  test('keeps two chosen lines', async ({ page }) => {
    await withRoom(['Plan', 'Below', 'Last'], async (room) => {
      const chosen = page.getByTestId('editor').locator('[data-blok-selected="true"]');

      await join(page, room);
      await getRefused(page, room);
      await page.keyboard.type(' mine');
      await lines(page).nth(1).click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Shift+ArrowDown');
      await expect(chosen).toHaveText(['Below', 'Last']);
      await takeCopy(page, room);

      await expect.poll(room.text).toContain('Plan mine');
      await expect(chosen).toHaveText(['Below', 'Last']);
    });
  });

  test('keeps an open menu in another line', async ({ page }) => {
    await withRoom(['Plan', ''], async (room) => {
      await join(page, room);
      await getRefused(page, room);
      await lines(page).nth(1).click();
      await page.keyboard.type('/');
      const menu = page.locator('[data-blok-testid="toolbox-popover"][data-blok-popover-opened="true"]');

      await expect(menu).toHaveCount(1);
      await takeCopy(page, room);
      await expect(menu).toHaveCount(1);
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
      room.releaseCopies();
      // Comes after the copy on the same connection, so the page has both.
      room.write((doc) => textOf(doc, 'line-1').insert(0, 'Further '));
      await expect(lines(page).nth(1)).toHaveText('Further Below');
      await cdp.send('Input.imeSetComposition', { text: 'kanj', selectionStart: 4, selectionEnd: 4 });
      await cdp.send('Input.insertText', { text: 'kanji' });

      await expect(lines(page).first()).toHaveText('Plankanji');
      await expect.poll(room.text).toContain('Plankanji');
    });
  });

  test('keeps the text nodes of the other lines, so marks painted on them stay', async ({ page }) => {
    await withRoom(['Plan', 'Below'], async (room) => {
      await join(page, room);
      await getRefused(page, room);
      await lines(page).nth(1).evaluate((line) => {
        const range = document.createRange();

        range.selectNodeContents(line);
        Object.assign(window, { markedText: range });
      });
      await page.keyboard.type(' typed');
      await takeCopy(page, room);
      await expect.poll(room.text).toContain('Plan typed');

      expect(await page.evaluate(() => {
        const range = (window as unknown as { markedText: Range }).markedText;

        return [range.toString(), range.startContainer.isConnected];
      })).toEqual(['Below', true]);
    });
  });

  test('keeps the caret of somebody else, once, on both pages', async ({ page, context }) => {
    await withRoom(['Plan', 'Below'], async (room) => {
      const other = await context.newPage();
      const carets = (on: Page) => on.getByTestId('editor').locator('[data-blok-presence-caret]:not([data-blok-presence-selection])');

      await join(page, room);
      await join(other, room);
      await other.bringToFront();
      await lines(other).nth(1).click();
      await expect(carets(page)).toHaveCount(1);

      await page.bringToFront();
      await getRefused(page, room);
      await page.keyboard.type(' typed');
      await takeCopy(page, room);
      await expect.poll(room.text).toContain('Plan typed');

      await expect(carets(page)).toHaveCount(1);
      await expect(carets(other)).toHaveCount(1);
    });
  });

  test('keeps an open menu, and what is picked in it', async ({ page }) => {
    await withRoom(['Plan', 'Below'], async (room) => {
      await join(page, room);
      await getRefused(page, room);
      const menu = page.locator('[data-blok-testid="toolbox-popover"][data-blok-popover-opened="true"]');

      await page.keyboard.press('Enter');
      await page.keyboard.type('/');
      await expect(menu).toHaveCount(1);
      await takeCopy(page, room);
      await expect(menu).toHaveCount(1);
      await menu.locator('[data-blok-item-name="header-2"]').first().click();
      await page.keyboard.type('Ropes');

      await expect(page.getByRole('heading', { level: 2, name: 'Ropes' })).toBeVisible();
      await expect.poll(room.text).toContain('Ropes');
      await expect(lines(page)).toHaveText(['Plan', 'Below']);
    });
  });

  test('keeps an open cell editor and the letters in it', async ({ page }) => {
    await withRoom(fillWith(DATABASE), async (room) => {
      await join(page, room);
      await getRefused(page, room);
      const editor = page.locator('[data-blok-database-cell-editor]');

      await page.locator('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="p-notes"]').click();
      await expect(editor).toBeVisible();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('half');
      await takeCopy(page, room);
      await expect(editor).toBeVisible();
      await page.keyboard.type(' done');
      await page.keyboard.press('Enter');

      await expect.poll(room.text).toContain('half done');
    });
  });

  test('keeps an opened row and the letters in its title', async ({ page }) => {
    await withRoom(fillWith(DATABASE), async (room) => {
      await join(page, room);
      await getRefused(page, room);
      const row = page.locator('[data-blok-database-table-row][data-row-id="r1"]');
      const drawer = page.locator('[data-blok-database-drawer]');

      await row.hover();
      await row.locator('[data-blok-database-table-open]').click();
      await expect(drawer).toBeVisible();
      const title = drawer.locator('[data-blok-database-drawer-title]');

      await title.click();
      await page.keyboard.press('End');
      await page.keyboard.type(' one');
      await takeCopy(page, room);
      await expect(drawer).toBeVisible();
      await page.keyboard.type(' two');

      await expect(title).toHaveValue('Alpha one two');
      await expect.poll(room.text).toContain('Alpha one two');
    });
  });

  for (const seed of [1, 2, 3]) {
    test(`loses and doubles no letter when changes are refused at random moments, seed ${seed}`, async ({ page }) => {
      test.setTimeout(60_000);
      // Each letter once, so a missing or a doubled one shows.
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
      const random = randomFrom(seed);
      const chance = (share: number): boolean => random() < share;

      await withRoom(['((', '))', '!!'], async (room) => {
        await join(page, room, { offline: true,
          offlineScope: 'me' });
        const typed = await noteTyping(page);
        const asked = room.wholeCopies();

        for (const [index, letter] of [...letters].entries()) {
          // A line whose Enter was refused leaves with the caret in it.
          const isOut = await page.evaluate(() => document.activeElement?.closest('#editor') === null);

          if (isOut || chance(0.15)) {
            await lines(page).nth(Math.floor(random() * 3)).click();
            await page.keyboard.press(chance(0.5) ? 'Home' : 'End');
          }
          if (chance(0.08)) {
            await page.keyboard.press('End');
            await page.keyboard.press('Enter');
          }
          if (chance(0.15)) {
            room.refuseNext();
          }
          if (chance(0.15)) {
            room.holdCopies();
          }
          if (chance(0.2)) {
            room.releaseCopies();
          }
          if (chance(0.1)) {
            room.write((doc) => textOf(doc, `line-${index % 3}`).insert(0, '+'));
          }
          await page.keyboard.type(letter, { delay: Math.floor(random() * 60) });
        }
        room.releaseCopies();

        const taken = lettersOf(await typed());

        expect(taken.length, 'the page took few letters').toBeGreaterThan(50);
        expect(room.wholeCopies() - asked, 'nothing was refused').toBeGreaterThan(0);
        await expect.poll(async () => lettersOf(`${roomLines(room).join('')}${await offeredLetters(page)}`)).toBe(taken);
        await expect.poll(async () => written(await lines(page).allTextContents())).toEqual(roomLines(room));
      });
    });
  }

  test.describe('on a phone', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'Only this browser can type as an on-screen keyboard does.');
    test.use(PHONE);

    test('takes the letters of an on-screen keyboard, and keeps it up', async ({ page }) => {
      await withRoom(['Plan', 'Below'], async (room) => {
        await join(page, room);
        await getRefused(page, room);
        // The keyboard goes down when the focus leaves, even for a moment.
        await lines(page).first().evaluate((line) => {
          const seen = { left: 0 };

          line.addEventListener('blur', () => {
            seen.left += 1;
          });
          Object.assign(window, { focusSeen: seen });
        });
        for (const word of [' one', ' two', ' three']) {
          await typeOnScreen(page, word);
          if (word === ' two') {
            await takeCopy(page, room);
          }
        }

        await expect(lines(page).first()).toHaveText('Plan one two three');
        await expect.poll(room.text).toContain('Plan one two three');
        expect(await page.evaluate(() => (window as unknown as { focusSeen: { left: number } }).focusSeen.left)).toBe(0);
      });
    });
  });

  for (const count of [3000, 10_000]) {
    test(`draws only the changed line on a page of ${count} lines`, async ({ page, browserName }) => {
      test.skip(count > 3000 && browserName !== 'chromium', 'The longest page is timed in one browser.');
      test.setTimeout(180_000);
      await withRoom(Array.from({ length: count }, (_, index) => `Line ${index}`), async (room) => {
        await join(page, room, {}, 60_000);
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
        room.releaseCopies();
        await expect.poll(room.text, { timeout: 60_000 }).toContain('Line 0 typed');
        await expect(lines(page).first()).toHaveText('Line 0 typed');

        const seen = await page.evaluate(() => (window as unknown as { seenAtSwap: { added: number; removed: number; longest: number } }).seenAtSwap);

        // The list reporter prints no annotations.
        console.log(`Longest frame at the swap, ${browserName}, ${count} lines: ${Math.round(seen.longest)} ms`);
        expect([seen.added, seen.removed], 'lines that were drawn anew').toEqual([0, 0]);
      });
    });
  }
});
