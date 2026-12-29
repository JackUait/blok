import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { gotoCollabPage, mountCollabEditor, savedBlocks } from '../../helpers/collab';
import { modKey } from '../../helpers/mod-key';

/**
 * Undo of a cell's alignment keeps a sync window open until the next frame.
 * Every change made in that window has to reach the document, so each test
 * reads it from a second editor: the first one would save its own DOM.
 */

interface HeldFrames {
  waiting: FrameRequestCallback[];
  release: () => void;
}

declare global {
  interface Window {
    heldUndoFrames?: HeldFrames;
  }
}

const ROWS = 4;
const COLS = 3;
const TYPED = 4;
const ALIGNED = { row: 2, col: 1 };
const ALIGNED_CELL = ALIGNED.row * COLS + ALIGNED.col;
/** Longer than the 400ms write buffer, so each change is an undo step of its own. */
const STEP_MS = 700;

const cellTexts = (): string[] => Array.from({ length: ROWS * COLS }, (_, i) => `Cell ${i}`);

const cells = (page: Page, name: string): ReturnType<Page['getByRole']> => page.getByTestId(name).getByRole('cell');

/** Keeps the undo's sync window open: it closes in an animation frame. */
const holdFrames = (page: Page): Promise<void> => page.evaluate(() => {
  const real = window.requestAnimationFrame;
  const waiting: FrameRequestCallback[] = [];

  window.requestAnimationFrame = (callback) => waiting.push(callback);
  window.heldUndoFrames = {
    waiting,
    release: () => {
      window.requestAnimationFrame = real;
      waiting.forEach((callback) => real(callback));
    },
  };
});

const releaseFrames = (page: Page): Promise<void> => page.evaluate(() => window.heldUndoFrames?.release());

/** Puts the caret at the end of a cell without a click: a click waits for frames. */
const caretInCell = (page: Page, index: number): Promise<void> => page.evaluate((nth) => {
  const cell = document.querySelectorAll('[data-blok-testid="alpha"] [data-blok-table-cell]')[nth];
  const field = cell?.querySelector<HTMLElement>('[contenteditable="true"]');

  field?.focus();
  document.getSelection()?.selectAllChildren(field ?? document.body);
  document.getSelection()?.collapseToEnd();
}, index);

const placementOf = async (page: Page, name: string): Promise<unknown> => {
  const table = (await savedBlocks(page, name)).find((block) => block.id === 'grid');
  const content = (table?.data as { content: { placement?: string }[][] }).content;

  return content[ALIGNED.row][ALIGNED.col].placement;
};

/** Two editors on one table. In alpha, "one" was typed in cell 0, then a cell was aligned. */
const openAlignedTable = async (context: BrowserContext): Promise<{ alpha: Page; beta: Page }> => {
  const doc = `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const alpha = await context.newPage();
  const beta = await context.newPage();

  await gotoCollabPage(alpha);
  await mountCollabEditor(alpha, { doc, name: 'alpha', seedsEmptyRoom: true });
  await alpha.evaluate(({ texts, cols }) => {
    const content = Array.from({ length: texts.length / cols }, (_, row) => texts.slice(row * cols, (row + 1) * cols));

    window.__collabEditors?.alpha.blocks.insert('table', { withHeadings: false, content }, undefined, undefined, false, false, 'grid');
  }, { texts: cellTexts(), cols: COLS });
  await gotoCollabPage(beta);
  await mountCollabEditor(beta, { doc, name: 'beta', seedsEmptyRoom: false });
  await expect(cells(beta, 'beta')).toHaveText(cellTexts());

  await alpha.waitForTimeout(STEP_MS);
  await caretInCell(alpha, 0);
  await alpha.keyboard.type(' one');
  await alpha.waitForTimeout(STEP_MS);
  await alpha.evaluate(async ({ row, col }) => {
    const editor = window.__collabEditors?.alpha;
    const table = (await editor?.save())?.blocks.find(({ id }) => id === 'grid');
    const content = structuredClone((table?.data as { content: Record<string, unknown>[][] }).content);

    content[row][col].placement = 'middle-center';
    await editor?.blocks.update('grid', { content });
  }, ALIGNED);
  await alpha.waitForTimeout(STEP_MS);
  await expect.poll(() => placementOf(beta, 'beta')).toBe('middle-center');

  return { alpha, beta };
};

const undo = async (page: Page): Promise<void> => page.keyboard.press(`${await modKey(page)}+z`);

/** Both editors show `texts`, and the alignment stays undone. */
const expectBoth = async (pages: { alpha: Page; beta: Page }, texts: string[]): Promise<void> => {
  await expect(cells(pages.beta, 'beta')).toHaveText(texts);
  await expect(cells(pages.alpha, 'alpha')).toHaveText(texts);
  await expect.poll(() => placementOf(pages.beta, 'beta')).toBeUndefined();
  await expect.poll(() => placementOf(pages.alpha, 'alpha')).toBeUndefined();
};

const withText = (changes: Record<number, string>): string[] => cellTexts().map((text, i) => changes[i] ?? text);

test.describe('a change made while the undo of a cell alignment still draws', () => {
  const typed: [name: string, text: string, act: (page: Page) => Promise<void>][] = [
    ['one letter', 'x', (page) => page.keyboard.press('x')],
    ['a held key', 'xxxx', async (page) => {
      await page.keyboard.down('x');
      await page.keyboard.down('x');
      await page.keyboard.down('x');
      await page.keyboard.down('x');
      await page.keyboard.up('x');
    }],
  ];

  for (const [name, text, act] of typed) {
    test(`${name} typed in another cell is saved, and one undo takes it back`, async ({ context }) => {
      const pages = await openAlignedTable(context);

      await holdFrames(pages.alpha);
      await undo(pages.alpha);
      await caretInCell(pages.alpha, TYPED);
      await act(pages.alpha);
      await releaseFrames(pages.alpha);
      await expectBoth(pages, withText({ 0: 'Cell 0 one', [TYPED]: `Cell ${TYPED}${text}` }));

      await pages.alpha.waitForTimeout(STEP_MS);
      await undo(pages.alpha);
      await expectBoth(pages, withText({ 0: 'Cell 0 one' }));
      await expect(cells(pages.alpha, 'alpha').nth(TYPED)).toHaveText(`Cell ${TYPED}`);
    });
  }

  test('text composed with an input method is saved, and one undo takes it back', async ({ context, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium can drive an input method');
    const pages = await openAlignedTable(context);
    const cdp = await context.newCDPSession(pages.alpha);

    await holdFrames(pages.alpha);
    await undo(pages.alpha);
    await caretInCell(pages.alpha, TYPED);
    await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    await cdp.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
    await releaseFrames(pages.alpha);
    await cdp.send('Input.insertText', { text: '日本' });
    await expectBoth(pages, withText({ 0: 'Cell 0 one', [TYPED]: `Cell ${TYPED}日本` }));

    await pages.alpha.waitForTimeout(STEP_MS);
    await undo(pages.alpha);
    await expectBoth(pages, withText({ 0: 'Cell 0 one' }));
    await expect(cells(pages.alpha, 'alpha').nth(TYPED)).toHaveText(`Cell ${TYPED}`);
  });

  test('text another person types arrives, and one more undo leaves it', async ({ context }) => {
    const pages = await openAlignedTable(context);

    await holdFrames(pages.alpha);
    await undo(pages.alpha);
    await cells(pages.beta, 'beta').nth(TYPED).click();
    await pages.beta.keyboard.press('End');
    await pages.beta.keyboard.type(' theirs');
    await expect(cells(pages.alpha, 'alpha').nth(TYPED)).toHaveText(`Cell ${TYPED} theirs`);
    await releaseFrames(pages.alpha);
    await expectBoth(pages, withText({ 0: 'Cell 0 one', [TYPED]: `Cell ${TYPED} theirs` }));

    await undo(pages.alpha);
    await expectBoth(pages, withText({ [TYPED]: `Cell ${TYPED} theirs` }));
  });

  test('a row another person adds arrives with its text, and one more undo leaves it', async ({ context }) => {
    const pages = await openAlignedTable(context);
    const row = ['new 0', 'new 1', 'new 2'];

    await holdFrames(pages.alpha);
    await undo(pages.alpha);
    await pages.beta.evaluate(async (texts) => {
      const editor = window.__collabEditors?.beta;
      const table = (await editor?.save())?.blocks.find(({ id }) => id === 'grid');
      const { content } = table?.data as { content: unknown[][] };

      await editor?.blocks.update('grid', { content: [...content, texts] });
    }, row);
    await expect(cells(pages.alpha, 'alpha')).toHaveCount((ROWS + 1) * COLS);
    await releaseFrames(pages.alpha);
    await expect(cells(pages.beta, 'beta')).toHaveText([...withText({ 0: 'Cell 0 one' }), ...row]);
    await expect(cells(pages.alpha, 'alpha')).toHaveText([...withText({ 0: 'Cell 0 one' }), ...row]);

    await pages.alpha.waitForTimeout(STEP_MS);
    await undo(pages.alpha);
    await expect(cells(pages.alpha, 'alpha')).toHaveText([...cellTexts(), ...row]);
    await expect(cells(pages.beta, 'beta')).toHaveText([...cellTexts(), ...row]);
  });

  const rewrites = [
    { how: 'its DOM', afterUndo: { [ALIGNED_CELL]: 'by the host' } },
    { how: 'the API', afterUndo: { 0: 'Cell 0 one' } },
  ];

  for (const { how, afterUndo } of rewrites) {
    test(`a cell that host code rewrites through ${how} during the redraw is saved, and one more undo is right`, async ({ context }) => {
      const pages = await openAlignedTable(context);

      await pages.alpha.evaluate(({ viaApi, nth }) => {
        const cell = document.querySelectorAll('[data-blok-testid="alpha"] [data-blok-table-cell]')[nth];
        const field = cell?.querySelector<HTMLElement>('[contenteditable="true"]');
        const id = cell?.querySelector('[data-blok-id]')?.getAttribute('data-blok-id') ?? '';
        const observer = new MutationObserver(() => {
          observer.disconnect();
          if (viaApi) {
            void window.__collabEditors?.alpha.blocks.update(id, { text: 'by the host' });
          } else {
            field?.replaceChildren('by the host');
          }
        });

        observer.observe(cell, { attributes: true, subtree: true, attributeFilter: ['data-blok-cell-placement'] });
      }, { viaApi: how === 'the API', nth: ALIGNED_CELL });
      await holdFrames(pages.alpha);
      await undo(pages.alpha);
      await releaseFrames(pages.alpha);

      await expectBoth(pages, withText({ 0: 'Cell 0 one', [ALIGNED_CELL]: 'by the host' }));

      await pages.alpha.waitForTimeout(STEP_MS);
      await undo(pages.alpha);
      await expectBoth(pages, withText(afterUndo));
      await expect(cells(pages.alpha, 'alpha').nth(TYPED)).toHaveText(`Cell ${TYPED}`);
    });
  }
});
