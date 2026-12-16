import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/**
 * Lane G of the selection rules (selection lab RULES.md): the clipboard keys,
 * duplicate and copy link on a block selection, matched to Notion.
 */

// A real paste reads the browser clipboard, so tests must not run side by side.
test.describe.configure({ mode: 'default' });

type Blocks = OutputData['blocks'];
type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const SETTLE_MS = 250;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const P = (id: string, text: string, parent?: string): Blocks[number] =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const mount = async (page: Page, blocks: Blocks): Promise<void> => {
  await gotoTestPage(page);
  await page.context().grantPermissions([ 'clipboard-read', 'clipboard-write' ]);
  await page.evaluate(async (data) => {
    const host = document.createElement('div');

    host.id = 'blok';
    host.style.width = '650px';
    host.style.margin = '40px auto';
    document.body.appendChild(host);

    const blok = new window.Blok({ holder: 'blok', data: { blocks: data } });

    window.blokInstance = blok;
    await blok.isReady;
  }, blocks);
  await openFixtureToggles(page, { blocks });
};

const settle = async (page: Page): Promise<void> => {
  await page.evaluate((wait) => new Promise((done) => {
    setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), wait);
  }), SETTLE_MS);
};

const saved = (page: Page): Promise<Saved[]> => page.evaluate(async () =>
  ((await window.blokInstance?.save())?.blocks ?? []) as never);

const selectedIds = (page: Page): Promise<string[]> => page.evaluate(() =>
  Array.from(document.querySelectorAll('[data-blok-selected="true"]')).map((el) => el.getAttribute('data-blok-id') ?? ''));

/** A caret or text range in the page, as the block it sits in; null when there is none. */
const caretBlock = (page: Page): Promise<string | null> => page.evaluate(() => {
  const selection = window.getSelection();
  const node = selection !== null && selection.rangeCount > 0 ? selection.anchorNode : null;
  const element = node instanceof Element ? node : node?.parentElement;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
});

const textOf = (block: Saved | undefined): string => {
  const value = block?.data.text;

  if (Array.isArray(value)) {
    return value.map((run) => (typeof (run as { text?: unknown }).text === 'string' ? (run as { text: string }).text : '')).join('');
  }

  return typeof value === 'string' ? value : '';
};

/** Block texts in document order, `parent>` prefixed for nested blocks. */
const outline = (blocks: Saved[]): string[] => blocks.map((block) => {
  const label = textOf(block) === '' ? block.type : textOf(block);

  return block.parent === undefined ? label : `${blocks.find((other) => other.id === block.parent)?.id ?? '?'}>${label}`;
});

const input = (page: Page, id: string) => page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

/** Escape from a caret at the end of `first`, then Shift+ArrowDown for each extra block. */
const selectByEscape = async (page: Page, first: string, extra = 0): Promise<void> => {
  await input(page, first).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  for (let i = 0; i < extra; i++) {
    await page.keyboard.press('Shift+ArrowDown');
  }
  await settle(page);
};

/** Puts text flavours on the real clipboard through a real copy. */
const plant = async (page: Page, flavours: Record<string, string>): Promise<void> => {
  await page.evaluate((f) => {
    window.addEventListener('copy', (event) => {
      Object.entries(f).forEach(([type, value]) => event.clipboardData?.setData(type, value));
      event.preventDefault();
      event.stopImmediatePropagation();
    }, { capture: true, once: true });
  }, flavours);
  await page.keyboard.press('ControlOrMeta+c');
};

test.describe('clipboard keys on a block selection (selection RULES lane G)', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1100, height: 800 });
  });

  test.describe('Cmd+V pastes after the selection (E36)', () => {
    test('copied blocks land after the last selected block, the selection stays, and the copies become the selection', async ({ page }) => {
      await mount(page, [ P('a', 'Alpha'), P('b', 'Bravo'), P('c', 'Charlie'), P('d', 'Delta') ]);
      await selectByEscape(page, 'a', 1);
      await page.keyboard.press('ControlOrMeta+c');
      await selectByEscape(page, 'c');

      await page.keyboard.press('ControlOrMeta+v');
      await expect.poll(async () => outline(await saved(page))).toEqual([ 'Alpha', 'Bravo', 'Charlie', 'Alpha', 'Bravo', 'Delta' ]);
      await settle(page);

      const blocks = await saved(page);

      expect(await selectedIds(page)).toEqual([ blocks[3].id, blocks[4].id ]);
      expect(await caretBlock(page), 'no caret on a block selection').toBeNull();
    });

    test('one undo takes the pasted blocks away and leaves the document as it was', async ({ page }) => {
      await mount(page, [ P('a', 'Alpha'), P('b', 'Bravo'), P('c', 'Charlie') ]);
      await selectByEscape(page, 'a');
      await page.keyboard.press('ControlOrMeta+c');
      await selectByEscape(page, 'b');
      const before = await saved(page);

      await page.keyboard.press('ControlOrMeta+v');
      await expect.poll(async () => (await saved(page)).length).toBe(4);
      await settle(page);
      await page.keyboard.press('ControlOrMeta+z');

      await expect.poll(async () => saved(page)).toEqual(before);
    });

    test('plain text pastes as new text blocks after the selection, all selected', async ({ page }) => {
      await mount(page, [ P('a', 'Alpha'), P('b', 'Bravo'), P('c', 'Charlie') ]);
      await plant(page, { 'text/plain': 'one\n\ntwo' });
      await selectByEscape(page, 'a', 1);

      await page.keyboard.press('ControlOrMeta+v');
      await expect.poll(async () => outline(await saved(page))).toEqual([ 'Alpha', 'Bravo', 'one', 'two', 'Charlie' ]);
      await settle(page);

      const blocks = await saved(page);

      expect(await selectedIds(page)).toEqual([ blocks[2].id, blocks[3].id ]);
    });

    test('a selection inside a toggle takes the paste inside the toggle, after its last selected child', async ({ page }) => {
      await mount(page, [
        { id: 'tg', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: [ 'k1', 'k2' ] },
        P('k1', 'Kid one', 'tg'),
        P('k2', 'Kid two', 'tg'),
        P('out', 'Outside'),
      ]);
      await plant(page, { 'text/plain': 'pasted' });
      await selectByEscape(page, 'k1');

      await page.keyboard.press('ControlOrMeta+v');
      await expect.poll(async () => outline(await saved(page))).toEqual([ 'Toggle', 'tg>Kid one', 'tg>pasted', 'tg>Kid two', 'Outside' ]);
    });

    test('a copied parent pastes with its children, and the whole copy is selected', async ({ page }) => {
      await mount(page, [
        { id: 'tg', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: [ 'k1' ] },
        P('k1', 'Kid one', 'tg'),
        P('out', 'Outside'),
      ]);
      await selectByEscape(page, 'tg');
      await page.keyboard.press('ControlOrMeta+c');
      await selectByEscape(page, 'out');

      await page.keyboard.press('ControlOrMeta+v');
      await expect.poll(async () => (await saved(page)).length).toBe(5);
      await settle(page);

      const blocks = await saved(page);
      const copy = blocks[3];

      expect(outline(blocks)).toEqual([ 'Toggle', 'tg>Kid one', 'Outside', 'Toggle', `${copy.id}>Kid one` ]);
      expect(await selectedIds(page)).toEqual([ copy.id, blocks[4].id ]);
    });
  });

  test.describe('Cmd+C and Cmd+X (K27, K28)', () => {
    test('a cut takes the selected parent with its children, and one undo brings them all back', async ({ page }) => {
      await mount(page, [
        P('a', 'Alpha'),
        { id: 'tg', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: [ 'k1' ] },
        P('k1', 'Kid one', 'tg'),
        P('z', 'Zulu'),
      ]);
      const before = await saved(page);

      await selectByEscape(page, 'tg');
      await page.keyboard.press('ControlOrMeta+x');
      await expect.poll(async () => outline(await saved(page))).toEqual([ 'Alpha', 'Zulu' ]);
      await settle(page);
      await page.keyboard.press('ControlOrMeta+z');

      await expect.poll(async () => saved(page)).toEqual(before);
    });

    test('an image selected by a click on its box copies on Cmd+C and goes on Backspace', async ({ page }) => {
      await mount(page, [ P('a', 'Alpha'), { id: 'im', type: 'image', data: { url: PNG, caption: 'An image', alt: 'A dot' } }, P('z', 'Zulu') ]);
      const holder = page.locator('[data-blok-id="im"]');

      await expect(holder.getByRole('img', { name: 'A dot' })).toBeVisible();
      // RULES E2: the holder's space above the picture is the block's box.
      const point = await holder.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const content = el.querySelector('[data-blok-element-content]')?.getBoundingClientRect() ?? box;

        return { x: content.left + 20, y: box.top + 2 };
      });

      await page.mouse.click(point.x, point.y);
      await settle(page);
      expect(await selectedIds(page)).toEqual([ 'im' ]);

      await page.evaluate(() => {
        window.addEventListener('copy', (event) => {
          (window as unknown as { copiedBlok?: string }).copiedBlok = '';
          queueMicrotask(() => {
            (window as unknown as { copiedBlok?: string }).copiedBlok = event.clipboardData?.getData('application/x-blok') ?? '';
          });
        }, { once: true });
      });
      await page.keyboard.press('ControlOrMeta+c');
      await expect.poll(() => page.evaluate(() => (window as unknown as { copiedBlok?: string }).copiedBlok ?? '')).toContain('"tool":"image"');

      await page.keyboard.press('Backspace');
      await expect.poll(async () => outline(await saved(page))).toEqual([ 'Alpha', 'Zulu' ]);
    });
  });

  test.describe('Cmd+D (E35, C4)', () => {
    test('a closed toggle is duplicated with its children and stays closed', async ({ page }) => {
      await mount(page, [
        { id: 'tg', type: 'toggle', data: { text: 'Toggle', isOpen: false }, content: [ 'k1' ] },
        P('k1', 'Kid one', 'tg'),
        P('z', 'Zulu'),
      ]);
      await selectByEscape(page, 'tg');

      await page.keyboard.press('ControlOrMeta+d');
      await expect.poll(async () => (await saved(page)).length).toBe(5);
      await settle(page);

      const blocks = await saved(page);
      const copy = blocks[2];

      expect(outline(blocks)).toEqual([ 'Toggle', 'tg>Kid one', 'Toggle', `${copy.id}>Kid one`, 'Zulu' ]);
      expect(await selectedIds(page)).toContain(copy.id);
      await expect(page.locator(`[data-blok-id="${blocks[3].id}"]`)).toBeHidden();
    });

    test('copies of a Shift+Arrow selection are selected and leave no caret', async ({ page }) => {
      await mount(page, [ P('a', 'Alpha'), P('b', 'Bravo'), P('c', 'Charlie') ]);
      await input(page, 'a').click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+ArrowDown');
      await settle(page);
      expect(await selectedIds(page)).toEqual([ 'a', 'b' ]);

      await page.keyboard.press('ControlOrMeta+d');
      await expect.poll(async () => (await saved(page)).length).toBe(5);
      await settle(page);

      const blocks = await saved(page);

      expect(await caretBlock(page), 'no caret on a block selection').toBeNull();
      expect(await selectedIds(page)).toEqual([ blocks[2].id, blocks[3].id ]);
    });
  });

  test.describe('Ctrl+Cmd+L copies a link to one block (K38, M16b)', () => {
    const readClipboard = (page: Page): Promise<string> => page.evaluate(() => navigator.clipboard.readText());
    const toasts = (page: Page) => page.getByText('Link copied to clipboard');

    test('one selected block: its link goes on the clipboard, with one toast', async ({ page }) => {
      await mount(page, [ P('a', 'Alpha'), P('b', 'Bravo') ]);
      await page.evaluate(() => navigator.clipboard.writeText('before'));
      await selectByEscape(page, 'b');

      await page.keyboard.press('Control+Meta+l');

      await expect.poll(() => readClipboard(page)).toMatch(/#b$/);
      await expect(toasts(page)).toHaveCount(1);
      expect(await selectedIds(page)).toEqual([ 'b' ]);
    });

    test('several selected blocks: the key does nothing, as in Notion', async ({ page }) => {
      await mount(page, [ P('a', 'Alpha'), P('b', 'Bravo'), P('c', 'Charlie') ]);
      await page.evaluate(() => navigator.clipboard.writeText('before'));
      await selectByEscape(page, 'a', 1);

      await page.keyboard.press('Control+Meta+l');
      await settle(page);

      expect(await readClipboard(page)).toBe('before');
      await expect(toasts(page)).toHaveCount(0);
      expect(await selectedIds(page)).toEqual([ 'a', 'b' ]);
    });
  });

  test.describe('undo after a drop (E34)', () => {
    test('undo and redo of a drop keep the moved block selected', async ({ page }) => {
      await mount(page, [ P('b', 'Bravo'), P('a', 'Alpha'), P('c', 'Charlie') ]);
      await input(page, 'b').hover();
      const handle = page.locator('[data-blok-interface] [data-blok-testid="settings-toggler"]');

      await expect(handle).toBeVisible();
      const from = await handle.boundingBox();
      const target = await page.locator('[data-blok-id="a"]').boundingBox();

      if (from === null || target === null) {
        throw new Error('no handle or target box');
      }
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(target.x + 60, target.y + target.height * 0.8, { steps: 12 });
      await page.mouse.up();
      await expect.poll(async () => outline(await saved(page))).toEqual([ 'Alpha', 'Bravo', 'Charlie' ]);
      await settle(page);
      expect(await selectedIds(page)).toEqual([ 'b' ]);

      await page.keyboard.press('ControlOrMeta+z');
      await expect.poll(async () => outline(await saved(page))).toEqual([ 'Bravo', 'Alpha', 'Charlie' ]);
      await settle(page);
      expect(await selectedIds(page)).toEqual([ 'b' ]);

      await page.keyboard.press('ControlOrMeta+Shift+z');
      await expect.poll(async () => outline(await saved(page))).toEqual([ 'Alpha', 'Bravo', 'Charlie' ]);
      await settle(page);
      expect(await selectedIds(page)).toEqual([ 'b' ]);
    });
  });
});
