import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

/**
 * User decisions on toggle open state, with real keys and a real mouse:
 * Shift+Tab that puts lines into a collapsed toggle opens it, a copy of a
 * collapsed toggle is collapsed, and Turn into a toggle gives an open toggle.
 */

const HOLDER_ID = 'blok';
const TUNES_POPOVER = '[data-blok-testid="block-tunes-popover"] [data-blok-testid="popover-container"]';
const NESTED_POPOVER = '[data-blok-nested="true"] [data-blok-testid="popover-container"]';

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

interface SavedBlock {
  id: string;
  type: string;
  parent: string | null;
  content: string[];
}

type Fixture = OutputData['blocks'];

const P = (id: string, parent?: string): Fixture[number] => ({
  id,
  type: 'paragraph',
  data: { text: `Line ${id}` },
  ...(parent === undefined ? {} : { parent }),
});

const toggle = (id: string, content: string[], parent?: string): Fixture[number] => ({
  id,
  type: 'toggle',
  data: { text: `Toggle ${id}` },
  content,
  ...(parent === undefined ? {} : { parent }),
});

const createBlok = async (page: Page, blocks: Fixture): Promise<void> => {
  await page.evaluate(async ({ holder, blokBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    localStorage.clear();
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: blokBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blokBlocks: blocks });
};

const save = async (page: Page): Promise<SavedBlock[]> =>
  await page.evaluate(async () => {
    const output = await window.blokInstance?.save();

    return (output?.blocks ?? []).map(block => ({
      id: block.id ?? '',
      type: block.type,
      parent: block.parent ?? null,
      content: block.content ?? [],
    }));
  });

const holder = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"]`);

const openState = (page: Page, id: string): Promise<string | null> =>
  holder(page, id).locator('[data-blok-toggle-open]').first().getAttribute('data-blok-toggle-open');

/** Click the end of a block's own text, so the caret sits there. */
const clickEnd = async (page: Page, text: string): Promise<void> => {
  const target = page.getByText(text, { exact: true });
  const box = await target.boundingBox();

  if (box === null) {
    throw new Error(`no box for ${text}`);
  }
  await page.mouse.click(box.x + box.width - 1, box.y + box.height / 2);
};

const openBlockMenu = async (page: Page, text: string): Promise<void> => {
  await page.getByText(text, { exact: true }).hover();
  await page.getByTestId('settings-toggler').click();
  await expect(page.locator(TUNES_POPOVER)).toBeVisible();
};

const turnInto = async (page: Page, text: string, itemName: string): Promise<void> => {
  await openBlockMenu(page, text);
  await page.locator(`${TUNES_POPOVER} [data-blok-item-name="convert-to"]`).hover();
  await page.locator(`${NESTED_POPOVER} [data-blok-item-name="${itemName}"]`).click();
};

test.describe('decisions: toggle open state', () => {
  test.beforeAll(ensureBlokBundleBuilt);

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('card 2: Shift+Tab on a collapsed toggle takes the line below inside and opens, undo puts the line back', async ({ page }) => {
    await createBlok(page, [toggle('o', ['t', 'y']), toggle('t', ['k'], 'o'), P('k', 't'), P('y', 'o')]);
    await holder(page, 'o').getByRole('button', { name: 'Expand' }).first().click();
    await expect(page.getByText('Line y', { exact: true })).toBeVisible();
    await expect(page.getByText('Line k', { exact: true })).toBeHidden();

    await clickEnd(page, 'Toggle t');
    await page.keyboard.press('Shift+Tab');

    await expect.poll(async () => (await save(page)).find(block => block.id === 'y')?.parent).toBe('t');
    expect((await save(page)).find(block => block.id === 't')?.parent).toBeNull();
    expect(await openState(page, 't')).toBe('true');
    await expect(page.getByText('Line y', { exact: true })).toBeVisible();
    await expect(page.getByText('Line k', { exact: true })).toBeVisible();

    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(async () => (await save(page)).find(block => block.id === 'y')?.parent).toBe('o');
    expect((await save(page)).find(block => block.id === 't')?.parent).toBe('o');
    await expect(page.getByText('Line y', { exact: true })).toBeVisible();
  });

  test('card 13: Cmd+D on a collapsed toggle makes a collapsed copy', async ({ page }) => {
    await createBlok(page, [toggle('t', ['k']), P('k', 't'), P('x')]);

    await clickEnd(page, 'Toggle t');
    await page.keyboard.press('ControlOrMeta+d');

    await expect.poll(async () => (await save(page)).length).toBe(5);
    const copyId = (await save(page))[2].id;

    expect(await openState(page, copyId)).toBe('false');
    expect(await openState(page, 't')).toBe('false');
    await expect(page.getByText('Line k', { exact: true })).toHaveCount(2);
    await expect(page.getByText('Line k', { exact: true }).nth(1)).toBeHidden();
  });

  test('card 13: block menu Duplicate on a collapsed toggle makes a collapsed copy', async ({ page }) => {
    await createBlok(page, [toggle('t', ['k']), P('k', 't'), P('x')]);

    await openBlockMenu(page, 'Toggle t');
    await page.locator(`${TUNES_POPOVER} [data-blok-item-name="duplicate"]`).click();

    await expect.poll(async () => (await save(page)).length).toBe(5);
    const copyId = (await save(page))[2].id;

    expect(await openState(page, copyId)).toBe('false');
    await expect(page.getByText('Line k', { exact: true }).nth(1)).toBeHidden();
  });

  test('card 13: Cmd+D on an open toggle makes an open copy', async ({ page }) => {
    await createBlok(page, [toggle('t', ['k']), P('k', 't'), P('x')]);
    await holder(page, 't').getByRole('button', { name: 'Expand' }).first().click();

    await clickEnd(page, 'Toggle t');
    await page.keyboard.press('ControlOrMeta+d');

    await expect.poll(async () => (await save(page)).length).toBe(5);
    const copyId = (await save(page))[2].id;

    expect(await openState(page, copyId)).toBe('true');
    await expect(page.getByText('Line k', { exact: true }).nth(1)).toBeVisible();
  });

  test('card 14: a toggle the user collapsed, turned into text and back into a toggle, is open', async ({ page }) => {
    await createBlok(page, [toggle('t', ['k']), P('k', 't'), P('x')]);
    await holder(page, 't').getByRole('button', { name: 'Expand' }).first().click();
    await expect(page.getByText('Line k', { exact: true })).toBeVisible();
    await holder(page, 't').getByRole('button', { name: 'Collapse' }).first().click();
    await expect(page.getByText('Line k', { exact: true })).toBeHidden();

    await turnInto(page, 'Toggle t', 'paragraph');
    await expect.poll(async () => (await save(page))[0].type).toBe('paragraph');
    await expect(page.getByText('Line k', { exact: true })).toBeVisible();

    await page.keyboard.press('Escape');
    await turnInto(page, 'Toggle t', 'toggle');
    await expect.poll(async () => (await save(page))[0].type).toBe('toggle');

    expect(await openState(page, 't')).toBe('true');
    await expect(page.getByText('Line k', { exact: true })).toBeVisible();
  });
});
