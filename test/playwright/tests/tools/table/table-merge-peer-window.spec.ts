import { expect, test, type Page } from '@playwright/test';

import { gotoCollabPage, mountCollabEditor, savedBlocks } from '../../helpers/collab';

const TEXTS = ['a0', 'b0', 'a1', 'b1'];
const MERGED = ['a0a1', 'b0', 'b1!'];

const cells = (page: Page, name: string): ReturnType<Page['getByRole']> => page.getByTestId(name).getByRole('cell');

/** Texts of the table's children in the order they are saved. */
const savedChildren = async (page: Page, name: string): Promise<unknown[]> => {
  const blocks = await savedBlocks(page, name);
  const ids = blocks.find((block) => block.id === 'grid')?.content ?? [];

  return ids.map((id) => blocks.find((block) => block.id === id)?.text);
};

test('cells merged in the moment another person\'s change arrives are saved in grid order', async ({ context }) => {
  const doc = `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const alpha = await context.newPage();
  const beta = await context.newPage();

  await gotoCollabPage(alpha);
  await mountCollabEditor(alpha, { doc, name: 'alpha', seedsEmptyRoom: true });
  await alpha.evaluate(() => {
    window.__collabEditors?.alpha.blocks.insert(
      'table', { withHeadings: false, content: [['a0', 'b0'], ['a1', 'b1']] }, undefined, undefined, false, false, 'grid'
    );
  });
  await gotoCollabPage(beta);
  await mountCollabEditor(beta, { doc, name: 'beta', seedsEmptyRoom: false });
  await expect(cells(beta, 'beta')).toHaveText(TEXTS);

  await cells(alpha, 'alpha').nth(0).click();
  await alpha.keyboard.press('Shift+ArrowDown');
  await alpha.keyboard.press('Shift+ArrowDown');
  const pill = alpha.locator('[data-blok-table-selection-pill]');

  await expect(pill).toBeAttached();
  await pill.hover();
  await pill.click();
  const mergeItem = alpha.getByText('Merge cells', { exact: true });

  await expect(mergeItem).toBeVisible();

  // The window a peer's change opens closes in a frame. The merge comes before it.
  await alpha.evaluate(() => {
    const real = window.requestAnimationFrame;
    const waiting: FrameRequestCallback[] = [];
    const item = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-popover-item]'))
      .find((element) => element.textContent?.includes('Merge cells'));
    const field = document.querySelectorAll('[data-blok-testid="alpha"] [data-blok-table-cell]')[3];
    const observer = new MutationObserver(() => {
      // The other person's caret changes the cell before their text does.
      if (!(field.textContent ?? '').includes('!')) {
        return;
      }
      observer.disconnect();
      Object.assign(window, { windowWasOpen: window.__collabEditors?.alpha.blocks.isSyncingFromYjs });
      item?.click();
      window.requestAnimationFrame = real;
      waiting.forEach((callback) => real(callback));
    });

    window.requestAnimationFrame = (callback) => waiting.push(callback);
    observer.observe(field, { childList: true, characterData: true, subtree: true });
  });
  await cells(beta, 'beta').nth(3).click();
  await beta.keyboard.press('End');
  await beta.keyboard.type('!');

  await expect(cells(alpha, 'alpha')).toHaveText(MERGED);
  await expect(cells(beta, 'beta')).toHaveText(MERGED);
  expect(await alpha.evaluate(() => (window as unknown as { windowWasOpen?: boolean }).windowWasOpen)).toBe(true);
  expect(await savedChildren(alpha, 'alpha')).toEqual(['a0', 'a1', 'b0', 'b1!']);
  expect(await savedChildren(beta, 'beta')).toEqual(['a0', 'a1', 'b0', 'b1!']);
});
