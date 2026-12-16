import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { CONTAINER_FIXTURES } from '../../fixtures/selection-paint-fixtures';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { openFixtureToggles } from '../helpers/toggle-open';

const HOLDER_ID = 'blok';
const HANDLE = '[data-blok-interface=blok] [data-blok-testid="settings-toggler"]';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

type Blocks = OutputData['blocks'];

interface Saved {
  ok: boolean;
  error?: string;
  blocks: Array<{ id: string; parent: string | null }>;
}

const list = (id: string, text: string, extra: Partial<Blocks[number]> = {}): Blocks[number] => ({
  id,
  type: 'list',
  data: { text, style: 'unordered' },
  ...extra,
});

const createBlok = async (page: Page, blocks: Blocks): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: blokBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks });
  await openFixtureToggles(page, { blocks });
};

const save = async (page: Page): Promise<Saved> =>
  await page.evaluate(async () => {
    try {
      const output = await window.blokInstance?.save();

      return { ok: true, blocks: (output?.blocks ?? []).map(block => ({ id: block.id ?? '', parent: block.parent ?? null })) };
    } catch (error) {
      return { ok: false, error: String(error), blocks: [] };
    }
  });

const boxOf = async (page: Page, selector: string): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await page.locator(selector).first().boundingBox();

  if (box === null) {
    throw new Error(`missing bounding box for ${selector}`);
  }

  return box;
};

/**
 * Drags block `id` by its handle to just above the bottom edge of block
 * `targetId`, at its text's left edge so the drop does not nest. With `select`,
 * Escape selects the block first: a selected list item is dragged alone, its
 * child is not part of the selection.
 */
const dragBelow = async (page: Page, id: string, targetId: string, select: boolean): Promise<void> => {
  if (select) {
    await page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Escape');
    await expect(page.locator(`[data-blok-id="${id}"]`).first()).toHaveAttribute('data-blok-selected', 'true');
  }

  const title = await boxOf(page, `[data-blok-id="${id}"] [contenteditable="true"]`);

  await page.mouse.move(title.x + 10, title.y + title.height / 2);
  await expect(page.locator(HANDLE)).toBeVisible();

  const handle = await boxOf(page, HANDLE);
  const target = await boxOf(page, `[data-blok-id="${targetId}"] [contenteditable="true"]`);

  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 20, { steps: 5 });
  await page.mouse.move(target.x + 4, target.y + target.height - 3, { steps: 20 });
  await page.mouse.up();
};

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

test.describe('Dragging a list item with children into a container', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  const cases = CONTAINER_FIXTURES.flatMap(fixture => [false, true].flatMap(select =>
    [false, true].flatMap(nested => [false, true].map(above => ({ fixture, select, nested, above })))));

  for (const { fixture, select, nested, above } of cases) {
    test(`${select ? 'a selected' : 'an unselected'} ${nested ? 'nested' : 'top-level'} list item ${above ? 'above' : 'below'} a ${fixture.tool} keeps its child when dropped into it`, async ({ page }) => {
      const childParent = fixture.childParentId('box');
      const source: Blocks = nested
        ? [
          list('lp', 'List parent', { content: ['li'] }),
          list('li', 'List item', { parent: 'lp', content: ['lc'] }),
          list('lc', 'List child', { parent: 'li' }),
        ]
        : [
          list('li', 'List item', { content: ['lc'] }),
          list('lc', 'List child', { parent: 'li' }),
        ];

      const container: Blocks = [
        ...fixture.blocks('box', ['a', 'b']),
        { id: 'a', type: 'paragraph', data: { text: 'Child a' }, parent: childParent },
        { id: 'b', type: 'paragraph', data: { text: 'Child b' }, parent: childParent },
      ];

      await createBlok(page, above ? [...source, ...container] : [...container, ...source]);

      await dragBelow(page, 'li', 'a', select);

      const saved = await save(page);

      expect(saved.error).toBeUndefined();
      expect(saved.ok).toBe(true);

      const ids = saved.blocks.map(block => block.id);
      const parentOf = (id: string): string | null | undefined => saved.blocks.find(block => block.id === id)?.parent;

      const ancestorsOf = (id: string): Array<string | null | undefined> => {
        const parent = parentOf(id);

        return parent === null || parent === undefined ? [] : [parent, ...ancestorsOf(parent)];
      };

      // A selected item is dragged alone, so the drop may nest it under "Child a"; either way it is in the container.
      expect(ancestorsOf('li')).toContain(childParent);
      expect(parentOf('lc')).toBe('li');
      expect(ids.indexOf('lc')).toBe(ids.indexOf('li') + 1);
    });
  }
});
