import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

interface B {
  id: string;
  type: string;
  data: Record<string, unknown>;
  parent?: string;
  content?: string[];
  tunes?: Record<string, unknown>;
}

const P = (id: string, text: string, parent?: string): B =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');
const kids = (parent?: string): B[] => [P('c1', 'first', parent), P('c2', 'second', parent)];

const CTX: Record<string, () => B[]> = {
  top: () => [...kids(), OUT],
  toggle: () => [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2'] }, ...kids('box'), OUT],
  callout: () => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'c2'] },
    ...kids('box'),
    OUT,
  ],
  column: () => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1', 'c2'] },
    ...kids('box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
  ],
  'list-nested': () => [
    { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: ['c1', 'c2'] },
    { id: 'c1', type: 'list', data: { text: 'first', style: 'unordered', depth: 1 }, parent: 'box' },
    { id: 'c2', type: 'list', data: { text: 'second', style: 'unordered', depth: 1 }, parent: 'box' },
    OUT,
  ],
  'table-cell': () => [
    P('a', 'above'),
    {
      id: 'box',
      type: 'table',
      data: { withHeadings: false, content: [[{ blocks: ['c1'] }, { blocks: ['c2'] }]] },
      content: ['c1', 'c2'],
    },
    ...kids('box'),
  ],
};

const editable = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

/** Toggle open state is personal (viewState), so the fixture's isOpen alone leaves it closed. */
const mount = async (page: Page, blocks: B[]): Promise<void> => {
  await mountExact(page, blocks);
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

const blockCount = (page: Page): Promise<number> =>
  page.evaluate(() => document.querySelectorAll('#blok [data-blok-element]').length);

test.describe('CORE part 1 (e2e): gestures that insert blocks undo exactly', () => {
  for (const ctx of ['top', 'toggle', 'callout', 'list-nested', 'column']) {
    test(`CORE-13 Enter at the end of a block (${ctx})`, async ({ page }) => {
      await mount(page, CTX[ctx]());
      await editable(page, 'c1').click();
      await page.keyboard.press('End');
      // Out of the typing window, so Enter opens its own step.
      await pause(page);
      const count = await blockCount(page);

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.press('Enter');
      });

      expect((after.dom as unknown[]).length).toBe(count + 1);
    });

    test(`CORE-13 Enter at the start of a block (${ctx})`, async ({ page }) => {
      await mount(page, CTX[ctx]());
      await editable(page, 'c1').click();
      await page.keyboard.press('Home');
      await pause(page);
      const count = await blockCount(page);

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.keyboard.press('Enter');
      });

      expect((after.dom as unknown[]).length).toBe(count + 1);
    });
  }

  for (const ctx of ['top', 'column', 'table-cell']) {
    test(`CORE-14 click in the bottom zone appends a block (${ctx})`, async ({ page }) => {
      const blocks = ctx === 'top' ? [P('a', 'one'), P('b', 'two')] : CTX[ctx]();

      await mount(page, blocks);
      const count = await blockCount(page);

      const { after } = await expectExactUndoE2E(page, async () => {
        await page.locator('[data-blok-bottom-zone]').click();
      });

      expect((after.dom as unknown[]).length).toBe(count + 1);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`CORE-16 "+" then Heading 2 is one step (${ctx})`, async ({ page }) => {
      await mount(page, CTX[ctx]());

      const { after } = await expectExactUndoE2E(page, async () => {
        await editable(page, 'c1').hover();
        await page.getByTestId('plus-button').click();
        await page.locator('[data-blok-testid="popover-item"][data-blok-item-name="header-2"]').click();
      });

      expect(JSON.stringify(after.saved)).toContain('"header"');
    });
  }
});

/** Mounts with a data-holding block tune called `mark`; config with a class cannot cross page.evaluate. */
const mountWithTune = async (page: Page, blocks: B[]): Promise<void> => {
  await mountExact(page, [P('tmp', 'tmp')]);
  await page.evaluate(async (list) => {
    await window.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);

    class MarkTune {
      public static isTune = true;
      private data: { on: boolean };

      constructor({ data }: { data?: { on: boolean } }) {
        this.data = data ?? { on: false };
      }

      public render(): HTMLElement {
        return document.createElement('div');
      }

      public save(): { on: boolean } {
        return this.data;
      }
    }
    const blok = new window.Blok({ holder: 'blok', tools: { mark: { class: MarkTune } }, tunes: ['mark'], data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, blocks);
  await pause(page);
};

test.describe('CORE part 1 (e2e): Chromium checks of jsdom reds', () => {
  test('CORE-9 insertAt with tunes keeps the tunes through undo and redo (Chromium)', async ({ page }) => {
    await mountWithTune(page, [P('a', 'one'), P('b', 'two')]);

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(() => {
        window.blokInstance?.blocks.insertAt('paragraph', { text: 't' }, { parentId: null, position: 'end', id: 'n1', tunes: { mark: { on: true } } });
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).toContain('"on":true');
  });

  test('CORE-26 a derived update from a text source joins its step (Chromium)', async ({ page }) => {
    await mountExact(page, [P('a', 'one'), P('b', 'two')]);

    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        const blok = window.blokInstance;

        if (blok === undefined) {
          throw new Error('no editor');
        }
        await blok.blocks.update('a', { text: 'x' });
        // Close the step, so only derivedFrom can join the derived write to it.
        (blok as unknown as { module: { yjsManager: { stopCapturing: () => void } } }).module.yjsManager.stopCapturing();
        blok.blocks.transactWithoutCapture?.(() => {
          void blok.blocks.update('a', { textColor: 'red' });
        }, { derivedFrom: 'a', from: ['text'] });
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).toContain('"textColor":"red"');
  });
});
