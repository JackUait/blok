import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

/**
 * Neighbour lab 2, open/closed state (user decisions, 2026-12-12), in Chromium:
 * - 8: a collapsed toggle heading opens on a level change and on Turn into Toggle list.
 * - 9: an Alt-drag copy of a collapsed toggle is collapsed, like Cmd+D.
 * - 17: a peer moving my line into a collapsed toggle opens it; my caret stays.
 * - 1, 14: kept as they are.
 */

const HOLDER_ID = 'blok';
const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

type Fixture = OutputData['blocks'];
type Point = { x: number; y: number };

interface SavedBlock {
  id: string;
  type: string;
  parent: string | null;
  content: string[];
  text: string;
  level: number | null;
}

/** Ids get a per-test prefix: toggle open state outlives a test on the shared page. */
const prefixed = (prefix: string, blocks: Fixture): Fixture => blocks.map(block => ({
  ...block,
  id: `${prefix}${String(block.id)}`,
  ...(block.parent === undefined ? {} : { parent: `${prefix}${block.parent}` }),
  ...(block.content === undefined ? {} : { content: block.content.map(id => `${prefix}${id}`) }),
}));

const P = (id: string, text: string, parent?: string, content?: string[]): Fixture[number] => ({
  id,
  type: 'paragraph',
  data: { text },
  ...(parent === undefined ? {} : { parent }),
  ...(content === undefined ? {} : { content }),
});

const createBlok = async (page: Page, blocks: Fixture): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: blokBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks });
  await openFixtureToggles(page, { blocks });
};

const save = async (page: Page, prefix: string): Promise<SavedBlock[]> =>
  await page.evaluate(async (pre) => {
    const output = await window.blokInstance?.save();
    const strip = (id: string): string => id.startsWith(pre) ? id.slice(pre.length) : id;

    return (output?.blocks ?? []).map(block => ({
      id: strip(block.id ?? ''),
      type: block.type,
      parent: block.parent === undefined ? null : strip(block.parent),
      content: (block.content ?? []).map(strip),
      // Saved text is a list of rich text runs.
      text: ((block.data as { text?: Array<{ text?: string }> | string }).text ?? '') instanceof Array
        ? ((block.data as { text: Array<{ text?: string }> }).text).map(run => run.text ?? '').join('')
        : String((block.data as { text?: string }).text ?? ''),
      level: typeof (block.data as { level?: unknown }).level === 'number' ? (block.data as { level: number }).level : null,
    }));
  }, prefix);

const holder = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

const openState = (page: Page, id: string): ReturnType<Page['locator']> =>
  holder(page, id).locator('[data-blok-toggle-open]').first();

const boxOf = async (page: Page, selector: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await page.locator(selector).first().boundingBox();

  if (box === null) {
    throw new Error(`missing bounding box for ${selector}`);
  }

  return box;
};

const titleSelector = (id: string): string => `[data-blok-id="${id}"] [contenteditable="true"]`;

/** Clicks the toggle's own arrow twice: a closed state is stored, as after a user's click. */
const collapseByHand = async (page: Page, id: string): Promise<void> => {
  const arrow = holder(page, id).locator('[data-blok-toggle-arrow]').first();

  await arrow.click();
  await expect(openState(page, id)).toHaveAttribute('data-blok-toggle-open', 'true');
  await arrow.click();
  await expect(openState(page, id)).toHaveAttribute('data-blok-toggle-open', 'false');
};

const turnInto = async (page: Page, id: string, target: string): Promise<void> => {
  await holder(page, id).getByRole('heading').first().click();
  await page.getByTestId('settings-toggler').click();
  await page.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
  await page.getByRole('menuitem', { name: target, exact: true }).click();
};

/** Real pointer drag from the handle shown on `fromId`'s text to just below `toId`'s middle. */
const altDrag = async (page: Page, fromId: string, toId: string): Promise<void> => {
  const title = await boxOf(page, titleSelector(fromId));

  await page.mouse.move(title.x + 10, title.y + title.height / 2);
  await expect(page.locator(HANDLE)).toBeVisible();
  const handle = await boxOf(page, HANDLE);
  const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10, { steps: 3 });
  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') === 'true'
  );
  await page.keyboard.down('Alt');
  const row = await boxOf(page, titleSelector(toId));
  const content = await boxOf(page, `[data-blok-id="${toId}"] [data-blok-element-content]`);
  // Low on the title row, mid-width: the bottom edge. Near the side edges a drop makes columns.
  const drop: Point = { x: content.x + content.width / 2, y: row.y + row.height * 0.8 };

  await page.mouse.move(drop.x, drop.y, { steps: 15 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.waitForFunction(
    () => document.querySelector('[data-blok-interface=blok]')?.getAttribute('data-blok-dragging') !== 'true'
  );
  await page.waitForFunction(() => document.querySelector('[data-blok-testid="drag-preview"]') === null);
};

test.describe('decisions, neighbour lab 2: open and closed state (Chromium)', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test.describe('card 8: a collapsed toggle heading opens when it changes', () => {
    const fixture = (pre: string): Fixture => prefixed(pre, [
      { id: 'h', type: 'header', data: { text: 'Section', level: 2, isToggleable: true }, content: ['k'] },
      P('k', 'Hidden kid', 'h'),
      P('x', 'After'),
    ]);

    test('Turn into Toggle heading 3 opens a toggle heading the user collapsed', async ({ page }) => {
      const pre = 'c8a-';

      await createBlok(page, fixture(pre));
      await collapseByHand(page, `${pre}h`);
      await expect(holder(page, `${pre}k`)).toBeHidden();

      await turnInto(page, `${pre}h`, 'Toggle heading 3');

      await expect(holder(page, `${pre}h`).getByRole('heading', { level: 3 })).toBeVisible();
      await expect(openState(page, `${pre}h`)).toHaveAttribute('data-blok-toggle-open', 'true');
      await expect(page.getByText('Hidden kid', { exact: true })).toBeVisible();
      const saved = await save(page, pre);

      expect(saved.find(block => block.id === 'h')?.level).toBe(3);
      expect(saved.find(block => block.id === 'h')?.content).toEqual(['k']);
    });

    test('Turn into Toggle list opens a toggle heading the user collapsed; its child shows', async ({ page }) => {
      const pre = 'c8b-';

      await createBlok(page, fixture(pre));
      await collapseByHand(page, `${pre}h`);

      await turnInto(page, `${pre}h`, 'Toggle list');

      await expect(openState(page, `${pre}h`)).toHaveAttribute('data-blok-toggle-open', 'true');
      await expect(page.getByText('Hidden kid', { exact: true })).toBeVisible();
      const saved = await save(page, pre);

      expect(saved.find(block => block.id === 'h')?.type).toBe('toggle');
    });
  });

  test.describe('card 9: an Alt-drag copy of a collapsed toggle is collapsed, like Cmd+D', () => {
    test('the copy is collapsed with its child hidden; the original stays collapsed', async ({ page }) => {
      const pre = 'c9a-';

      await createBlok(page, prefixed(pre, [
        { id: 't', type: 'toggle', data: { text: 'Folded' }, content: ['k'] },
        P('k', 'Inside', 't'),
        P('x', 'Target line'),
      ]));

      await altDrag(page, `${pre}t`, `${pre}x`);

      const saved = await save(page, pre);
      const copy = saved[3];

      expect(saved.slice(0, 3).map(block => block.id)).toEqual(['t', 'k', 'x']);
      expect(copy?.type).toBe('toggle');
      expect(copy?.content).toHaveLength(1);
      // Copies get fresh ids, without the test prefix.
      await expect(openState(page, copy?.id ?? '')).toHaveAttribute('data-blok-toggle-open', 'false');
      await expect(holder(page, copy?.content[0] ?? '')).toBeHidden();
      await expect(openState(page, `${pre}t`)).toHaveAttribute('data-blok-toggle-open', 'false');
    });
  });

  test.describe('card 17: a peer moves my line into a collapsed toggle', () => {
    /** The peer is a second DocumentStore built in the page from the editor's own classes. */
    const peerMoves = async (page: Page, id: string, parentId: string, afterId: string | null): Promise<void> => {
      await page.evaluate(({ moved, parent, after }) => {
        interface Store {
          serializer: Record<string, unknown>;
          applyRemoteUpdate: (u: Uint8Array) => void;
          moveBlockTo: (id: string, placement: { parentId: string | null; afterId: string | null }) => void;
          encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
          destroy: () => void;
        }
        const yjs = (window.blokInstance as unknown as {
          module: {
            yjsManager: {
              documentStore: Store;
              encodeStateAsUpdate: () => Uint8Array;
              getStateVector: () => Uint8Array;
              applyRemoteUpdate: (u: Uint8Array, o: unknown) => void;
            };
          };
        }).module.yjsManager;
        const own = yjs.documentStore;
        const StoreClass = own.constructor as new (serializer: Record<string, unknown>) => Store;
        const SerializerClass = own.serializer.constructor as new () => Record<string, unknown>;
        const peer = new StoreClass(new SerializerClass());

        peer.applyRemoteUpdate(yjs.encodeStateAsUpdate());
        const stateVector = yjs.getStateVector();

        peer.moveBlockTo(moved, { parentId: parent, afterId: after });
        const update = peer.encodeStateAsUpdate(stateVector);

        peer.destroy();
        yjs.applyRemoteUpdate(update, 'peer');
      }, { moved: id, parent: parentId, after: afterId });
    };

    test('the toggle opens for me, and what I type next lands where my caret was', async ({ page }) => {
      const pre = 'c17a-';

      await createBlok(page, prefixed(pre, [
        { id: 't', type: 'toggle', data: { text: 'Folded' }, content: ['k'] },
        P('k', 'Inside', 't'),
        P('m', 'mine'),
      ]));
      const line = page.locator(titleSelector(`${pre}m`)).first();

      await line.click();
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');

      await peerMoves(page, `${pre}m`, `${pre}t`, `${pre}k`);

      await expect(openState(page, `${pre}t`)).toHaveAttribute('data-blok-toggle-open', 'true');
      await expect(line).toBeVisible();
      await expect(page.getByText('Inside', { exact: true })).toBeVisible();

      await page.keyboard.type('X');

      await expect(line).toHaveText('miXne');
      const saved = await save(page, pre);

      expect(saved.find(block => block.id === 'm')?.parent).toBe('t');
    });

    test('a peer moving a line my caret is not in leaves the toggle collapsed', async ({ page }) => {
      const pre = 'c17b-';

      await createBlok(page, prefixed(pre, [
        { id: 't', type: 'toggle', data: { text: 'Folded' }, content: ['k'] },
        P('k', 'Inside', 't'),
        P('m', 'mine'),
        P('y', 'yours'),
      ]));
      await page.locator(titleSelector(`${pre}m`)).first().click();

      await peerMoves(page, `${pre}y`, `${pre}t`, `${pre}k`);

      await expect.poll(async () => (await save(page, pre)).find(block => block.id === 'y')?.parent).toBe('t');
      await expect(openState(page, `${pre}t`)).toHaveAttribute('data-blok-toggle-open', 'false');
      await expect(holder(page, `${pre}y`)).toBeHidden();
    });
  });

  test.describe('kept as they are (cards 1 and 14)', () => {
    test('card 1: lines pasted at the end of an open toggle title leave the title and become its first children', async ({ page }) => {
      const pre = 'c1-';

      await createBlok(page, prefixed(pre, [
        { id: 't', type: 'toggle', data: { text: 'Title', isOpen: true }, content: ['k'] },
        P('k', 'kid', 't'),
        P('z', 'zed'),
      ]));
      const title = page.locator(titleSelector(`${pre}t`)).first();

      await title.click();
      await page.keyboard.press('End');
      await page.evaluate(() => {
        const data = new DataTransfer();

        data.setData('text/plain', 'one\ntwo');
        document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      });

      await expect(page.getByText('two', { exact: true })).toBeVisible();
      const saved = await save(page, pre);
      const kids = saved.find(block => block.id === 't')?.content ?? [];

      expect(saved.find(block => block.id === 't')?.text).toBe('Title');
      expect(kids.map(id => saved.find(block => block.id === id)?.text)).toEqual(['one', 'two', 'kid']);
      await expect(page.getByText('one', { exact: true })).toBeVisible();
      await expect(page.getByText('kid', { exact: true })).toBeVisible();
    });

    test('card 14: + under a line with children puts the new line after all its children, at the line\'s level', async ({ page }) => {
      const pre = 'c14-';

      await createBlok(page, prefixed(pre, [P('x', 'Parent line', undefined, ['m']), P('m', 'milk', 'x'), P('z', 'zed')]));
      const title = await boxOf(page, titleSelector(`${pre}x`));

      await page.mouse.move(title.x + 10, title.y + title.height / 2);
      await page.getByTestId('plus-button').click();
      await expect(page.getByTestId('toolbox-popover')).toHaveAttribute('data-blok-popover-opened', 'true');

      // save() leaves the empty new line out, so read the document.
      const saved = await page.evaluate((p) => {
        const strip = (id: string): string => id.startsWith(p) ? id.slice(p.length) : id;
        const json = (window.blokInstance as unknown as {
          module: { yjsManager: { toJSON: () => Array<{ id?: string; parent?: string; content?: string[] }> } };
        }).module.yjsManager.toJSON();

        return json.map(block => ({
          id: strip(block.id ?? ''),
          parent: block.parent === undefined ? null : strip(block.parent),
          content: (block.content ?? []).map(strip),
        }));
      }, pre);
      const made = saved.find(block => !['x', 'm', 'z'].includes(block.id));

      expect(saved.map(block => block.id)).toEqual(['x', 'm', made?.id, 'z']);
      expect(made?.parent).toBeNull();
      expect(saved.find(block => block.id === 'x')?.content).toEqual(['m']);
    });
  });
});
