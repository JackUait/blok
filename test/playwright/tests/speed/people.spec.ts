/**
 * Speed law for other people in the document: a room that moves at once is laid
 * out once per frame, not once per person, and a caret far from the screen
 * costs nothing. It counts layouts, not milliseconds. See .claude/rules/speed.md.
 */
import { expect, test, type Page } from '@playwright/test';

import { gotoCollabPage, mountCollabEditor } from '../helpers/collab';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { caretMessage, insertBlocks, people, sendToRoom } from '../helpers/people';

const PEOPLE = 50;
const BLOCKS = 400;
const NAME = 'reader';
/** Two frames of drawing, each read once and painted once, and some room for the editor's own work. */
const LAYOUTS = 12;

const layoutsOf = async (page: Page, act: () => Promise<void>): Promise<number> => {
  const cdp = await page.context().newCDPSession(page);

  await cdp.send('Performance.enable');

  const read = async (): Promise<number> => {
    const { metrics } = await cdp.send('Performance.getMetrics');

    return metrics.find(({ name }) => name === 'LayoutCount')?.value ?? NaN;
  };
  const before = await read();

  await act();

  const after = await read();

  await cdp.detach();

  return after - before;
};

const carets = (page: Page): Promise<string[]> => page.locator('[data-blok-presence-caret]').evaluateAll(
  (all) => all.map((caret) => caret.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? '')
);

const openRoom = async (page: Page, doc: string): Promise<void> => {
  await gotoCollabPage(page);
  await mountCollabEditor(page, { doc, name: NAME, seedsEmptyRoom: true });
  await insertBlocks(page, NAME, Array.from({ length: BLOCKS }, (_, index) => ({
    id: `b${index}`,
    type: 'paragraph',
    data: { text: `Line ${index} with a few more words` },
  })));
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
};

test.describe('speed with a room full of people', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.skip(({ browserName }) => browserName !== 'chromium', 'layouts are counted through the DevTools protocol');

  test('fifty carets that move at once are laid out once per frame', async ({ page }) => {
    const doc = `people-${Date.now()}`;
    const room = people(PEOPLE);

    await openRoom(page, doc);
    await sendToRoom(page, doc, room.map((person, index) => caretMessage(person, `b${index % 10}`, 2)));
    expect(await carets(page)).toHaveLength(PEOPLE);

    const layouts = await layoutsOf(page, () => sendToRoom(page, doc, room.map((person, index) => caretMessage(person, `b${(index + 1) % 10}`, 5))));

    expect(await carets(page)).toHaveLength(PEOPLE);
    expect(layouts).toBeLessThanOrEqual(LAYOUTS);
  });

  test('a caret far away is not drawn, and is there in the first frame after a jump', async ({ page }) => {
    const doc = `far-${Date.now()}`;
    const target = `b${BLOCKS - 5}`;

    await openRoom(page, doc);
    await sendToRoom(page, doc, people(PEOPLE).map((person) => caretMessage(person, target, 2)));
    expect(await carets(page)).toEqual([]);

    const seen = await page.evaluate((id) => new Promise<{ frame: number; carets: number; faces: number }>((resolve) => {
      const holder = document.querySelector(`[data-blok-id="${id}"]`);
      const count = { frame: 0 };
      const channel = new MessageChannel();
      const tick = (): void => {
        count.frame += 1;
        if (count.frame === 1) {
          channel.port2.postMessage(0);
        }
        requestAnimationFrame(tick);
      };

      // Runs after the first frame is painted and before the next one starts.
      channel.port1.onmessage = () => resolve({
        frame: count.frame,
        carets: holder?.querySelectorAll('[data-blok-presence-caret]').length ?? 0,
        faces: holder?.querySelectorAll('[data-blok-presence-face]').length ?? 0,
      });
      holder?.scrollIntoView({ block: 'center', behavior: 'instant' });
      requestAnimationFrame(tick);
    }), target);

    expect(seen).toEqual({ frame: 1, carets: PEOPLE, faces: 3 });
  });
});
