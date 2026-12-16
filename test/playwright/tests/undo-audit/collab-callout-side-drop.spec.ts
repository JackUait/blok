import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

import { gotoCollabPage, mountCollabEditor, savedBlocks, seedDocument } from '../helpers/collab';

const UNDO = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const BEFORE = ['co<-ROOT', 'a<-co', 'src<-ROOT'];

const wait = (page: Page, ms: number): Promise<void> =>
  page.evaluate(async (t) => {
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, t);
    });
  }, ms);

const shape = async (page: Page, name: string): Promise<string[]> =>
  (await savedBlocks(page, name)).map((block) => `${block.id}<-${block.parent || 'ROOT'}`);

const sideDrop = async (page: Page, sourceId: string, target: Locator): Promise<void> => {
  const source = page.getByTestId('alpha').locator(`[data-blok-id="${sourceId}"]`).first();
  const sourceBox = await source.boundingBox();

  if (sourceBox === null) {
    throw new Error('no source box');
  }
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);

  const handle = page.getByTestId('alpha').getByTestId('settings-toggler').filter({ visible: true });

  await expect(handle).toBeVisible();

  const handleBox = await handle.boundingBox();
  const targetBox = await target.locator('[data-blok-element-content]').first().boundingBox();

  if (handleBox === null || targetBox === null) {
    throw new Error('no drag boxes');
  }
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width + 10, targetBox.y + targetBox.height / 2, { steps: 15 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-blok-testid="drag-preview"]') === null);
};

/**
 * Alpha and beta join one room. `author` writes a callout `co` holding `a`,
 * and a root paragraph `src` after it.
 */
const setup = async (browser: Browser, author: 'alpha' | 'beta'): Promise<{ alpha: Page; beta: Page }> => {
  const context = await browser.newContext();
  const alpha = await context.newPage();
  const beta = await context.newPage();
  const doc = `callout-drop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  await gotoCollabPage(alpha);
  await mountCollabEditor(alpha, { doc, name: 'alpha', seedsEmptyRoom: true });
  await gotoCollabPage(beta);
  await mountCollabEditor(beta, { doc, name: 'beta', seedsEmptyRoom: false });

  const writer = author === 'alpha' ? alpha : beta;

  // Root inserts land at the top, so the source goes in before the callout.
  await seedDocument(writer, author, [
    { id: 'src', data: { text: 'asdasd' } },
    { id: 'co', type: 'callout', data: { emoji: '💡' } },
    { id: 'a', data: { text: 'Inside the callout, long enough to fill the row.' }, parent: 'co' },
  ]);
  await writer.evaluate(async (name) => {
    const editor = window.__collabEditors?.[name];
    const keep = new Set(['co', 'a', 'src']);

    for (const block of (await editor?.save())?.blocks ?? []) {
      const index = block.id !== undefined && !keep.has(block.id) ? editor?.blocks.getBlockIndex(block.id) : undefined;

      if (index !== undefined) {
        await editor?.blocks.delete(index);
      }
    }
  }, author);

  await expect.poll(() => shape(alpha, 'alpha')).toEqual(BEFORE);
  await expect.poll(() => shape(beta, 'beta')).toEqual(BEFORE);
  await alpha.evaluate(() => window.__collabEditors?.alpha.history.clear());
  await alpha.bringToFront();

  return { alpha, beta };
};

const dropAndUndo = async (alpha: Page): Promise<void> => {
  await sideDrop(alpha, 'src', alpha.getByTestId('alpha').locator('[data-blok-id="a"]'));
  await expect(alpha.getByTestId('alpha').locator('[data-blok-id="co"] [data-blok-column]')).toHaveCount(2);
  await wait(alpha, 800);

  await alpha.keyboard.press(UNDO);
  await expect(alpha.getByTestId('alpha').locator('[data-blok-column]')).toHaveCount(0);
  await wait(alpha, 500);
};

const srcInsideCallout = (page: Page, name: string): Promise<boolean | null> =>
  page.evaluate((holderId) => {
    const root = document.getElementById(holderId);

    return root?.querySelector('[data-blok-id="co"]')?.contains(root.querySelector('[data-blok-id="src"]')) ?? null;
  }, name);

test.describe('collab: undo a side drop beside a callout child', () => {
  // A server-seeded document arrives written by another client.
  test('puts a block another client wrote back outside the callout', async ({ browser }) => {
    const { alpha } = await setup(browser, 'beta');

    await dropAndUndo(alpha);

    expect(await shape(alpha, 'alpha')).toEqual(BEFORE);
    expect(await srcInsideCallout(alpha, 'alpha')).toBe(false);
  });

  test('a peer watching the undo keeps the callout and its child', async ({ browser }) => {
    const { alpha, beta } = await setup(browser, 'alpha');

    await dropAndUndo(alpha);

    await expect.poll(() => shape(beta, 'beta')).toEqual(BEFORE);
    expect(await shape(alpha, 'alpha')).toEqual(BEFORE);
    expect(await srcInsideCallout(beta, 'beta')).toBe(false);
  });
});
