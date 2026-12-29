/**
 * Speed law for one message that changes many blocks, as the first sync after a
 * reconnect does: the page is laid out as often for 1,000 changed blocks as for
 * 200. It counts layouts, not milliseconds. See .claude/rules/speed.md.
 */
import { expect, test, type Page } from '@playwright/test';
import { applyUpdate, Doc, encodeStateAsUpdate, encodeStateVector, Map as YMap, Text as YText } from 'yjs';

import { gotoCollabPage, mountCollabEditor } from '../helpers/collab';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { layoutsOf } from '../helpers/layout-count';
import { insertBlocks } from '../helpers/people';

const NAME = 'reader';
/** The change itself, its frames, and some room for the editor's own work. */
const LAYOUTS = 12;
/** What the peer adds: no block and no control shows it before. */
const MARK = 'Ж';
const KINDS = ['paragraph', 'header', 'list', 'quote', 'code'];

const varUint = (value: number): number[] => value < 128 ? [value] : [(value % 128) + 128, ...varUint(Math.floor(value / 128))];

const readVarUint = (bytes: number[], at: number): { value: number; next: number } => {
  const { value, next } = bytes[at] < 128 ? { value: 0, next: at + 1 } : readVarUint(bytes, at + 1);

  return { value: (bytes[at] % 128) + value * 128, next };
};

/** The whole document, as the editor answers somebody who has nothing. */
const documentOf = async (page: Page, doc: string): Promise<Doc> => {
  const answer = await page.evaluate((room) => new Promise<number[]>((resolve) => {
    const channel = new BroadcastChannel(`blok-collab:${room}`);

    channel.onmessage = ({ data }: MessageEvent<Uint8Array>): void => {
      if (data[0] === 0 && data[1] === 1) {
        channel.close();
        resolve(Array.from(data));
      }
    };
    channel.postMessage(new Uint8Array([0, 0, 1, 0]));
  }), doc);
  const { next } = readVarUint(answer, 2);
  const copy = new Doc();

  applyUpdate(copy, new Uint8Array(answer.slice(next)));

  return copy;
};

/** One message in which a peer adds a letter to the start of every block. */
const everyBlockChanged = (copy: Doc): number[] => {
  const before = encodeStateVector(copy);

  copy.transact(() => copy.getMap<YMap<unknown>>('blocks').forEach((block) => {
    const data = block.get('data');
    const text: unknown = data instanceof YMap ? data.get('text') ?? data.get('code') : null;

    if (text instanceof YText) {
      text.insert(0, MARK);
    }
  }));

  const update = Array.from(encodeStateAsUpdate(copy, before));

  return [0, 2, ...varUint(update.length), ...update];
};

const openRoom = async (page: Page, doc: string, blocks: number, kinds = KINDS): Promise<number[]> => {
  await gotoCollabPage(page);
  await mountCollabEditor(page, { doc, name: NAME, seedsEmptyRoom: true });
  await insertBlocks(page, NAME, Array.from({ length: blocks }, (_, index) => ({
    id: `b${index}`,
    type: kinds[index % kinds.length],
    data: kinds[index % kinds.length] === 'code' ? { code: `line ${index}\n` } : { text: `Line ${index} with a few more words` },
  })));

  return everyBlockChanged(await documentOf(page, doc));
};

/** Sends the message and waits until every block shows it and the page is drawn. */
const deliver = (page: Page, doc: string, message: number[], blocks: number): Promise<void> => page.evaluate(async ([room, bytes, count, mark]) => {
  const channel = new BroadcastChannel(`blok-collab:${room}`);
  // Asked anew each time: a block that is rebuilt gets another holder.
  const arrived = (): boolean => Array.from({ length: count }, (_, index) => document.querySelector(`[data-blok-id="b${index}"]`))
    .every((holder) => holder?.textContent?.includes(mark));
  const frame = (): Promise<void> => new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });

  channel.postMessage(new Uint8Array(bytes));
  while (!arrived()) {
    await frame();
  }
  await frame();
  await frame();
  channel.close();
}, [doc, message, blocks, MARK] as const);

test.describe('speed when one message changes many blocks', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const blocks of [200, 1000]) {
    test(`${blocks} changed blocks do not lay the page out once for each`, async ({ page }) => {
      const doc = `changes-${blocks}-${Date.now()}`;
      const message = await openRoom(page, doc, blocks);

      await page.evaluate(() => {
        const active = document.activeElement;

        if (active instanceof HTMLElement) {
          active.blur();
        }
        window.getSelection()?.removeAllRanges();
      });

      expect(await layoutsOf(page, () => deliver(page, doc, message, blocks))).toBeLessThanOrEqual(LAYOUTS);
    });
  }

  test('a caret in one of the blocks stays at its letter, for no more layouts', async ({ page }) => {
    const blocks = 200;
    const doc = `caret-${Date.now()}`;
    const message = await openRoom(page, doc, blocks, ['paragraph']);
    const field = page.locator('[data-blok-id="b5"] [contenteditable="true"]');

    await field.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');

    expect(await layoutsOf(page, () => deliver(page, doc, message, blocks))).toBeLessThanOrEqual(LAYOUTS);
    await page.keyboard.type('!');
    await expect(field).toHaveText(`${MARK}Li!ne 5 with a few more words`);
  });
});
