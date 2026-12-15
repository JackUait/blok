import type { Locator, Page } from '@playwright/test';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt } from './columns-blocks/_helpers';
import { historyKeys } from '../helpers/history-keys';

/*
 * Notion's block equation, measured 2026-12-15
 * (~/Packages/.blok-undo/equation-lab/notion-block-equation.md).
 */

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const mount = async (page: Page, blocks: unknown[]): Promise<void> => {
  await page.evaluate(async (input) => {
    const win = window as unknown as {
      Blok: new (config: unknown) => { isReady: Promise<void>; destroy?: () => void };
      BlokBlockEquation: unknown;
      blokInstance?: { destroy?: () => void };
    };

    win.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    holder.style.cssText = 'max-width:720px;margin:120px auto 0';
    document.body.append(holder);
    const blok = new win.Blok({ holder, tools: { math: { class: win.BlokBlockEquation } }, data: { blocks: input } });

    win.blokInstance = blok;
    await blok.isReady;
  }, blocks);
};

const save = (page: Page): Promise<Array<{ type: string; data: Record<string, unknown> }>> =>
  page.evaluate(async () => {
    const win = window as unknown as { blokInstance: { save: () => Promise<{ blocks: Array<{ type: string; data: Record<string, unknown> }> }> } };

    return (await win.blokInstance.save()).blocks;
  });

const box = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await locator.boundingBox();

  if (found === null) {
    throw new Error('not rendered');
  }

  return found;
};

const card = (page: Page): Locator => page.locator('[data-blok-math-card]').first();
const editor = (page: Page): Locator => page.getByRole('dialog', { name: 'Equation (LaTeX)' });
const field = (page: Page): Locator => page.getByRole('textbox', { name: 'Equation (LaTeX)' });
const selectedMath = (page: Page): Locator => page.locator('[data-blok-component="math"][data-blok-selected="true"]');

test.describe('Block equation', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  test('is in the "/" menu and opens its editor right away', async ({ page }) => {
    await mount(page, [{ type: 'paragraph', data: { text: '' } }]);
    await page.locator('[contenteditable="true"]').first().click();
    await page.keyboard.type('/latex');
    await expect(page.getByRole('option', { name: 'Block equation' })).toBeVisible();
    await page.keyboard.press('Enter');

    await expect(editor(page)).toBeVisible();
    await expect(field(page)).toBeFocused();
    await expect(page.getByText('Add a TeX equation')).toBeVisible();
  });

  test('draws the formula while typing, then Enter closes and selects the block', async ({ page }) => {
    await mount(page, [{ type: 'math', data: { latex: '' } }]);
    await card(page).click();
    await page.keyboard.type('E = mc^2');

    await expect(card(page).locator('[data-blok-math-body] annotation')).toHaveText('E = mc^2');
    await page.keyboard.press('Enter');

    await expect(editor(page)).toBeHidden();
    await expect(selectedMath(page)).toHaveCount(1);
    expect(await save(page)).toEqual([expect.objectContaining({ type: 'math', data: { latex: 'E = mc^2' } })]);
  });

  test('opens under the card, on its left edge, 400 wide, with the source selected', async ({ page }) => {
    await mount(page, [{ type: 'math', data: { latex: 'a^2+b^2=c^2' } }]);
    await card(page).click();

    // The card settles once KaTeX's fonts load; the editor follows it a frame later.
    await expect.poll(async () => {
      const shown = await box(card(page));

      return Math.abs((await box(editor(page))).y - (shown.y + shown.height));
    }).toBeLessThan(0.5);

    const cardBox = await box(card(page));
    const editorBox = await box(editor(page));

    expect(editorBox.x).toBeCloseTo(cardBox.x, 0);
    expect(editorBox.width).toBeCloseTo(400, 0);
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('a^2+b^2=c^2');

    // A taller formula grows the card; the editor moves down with it.
    await page.keyboard.type('\\sum_{i=1}^n \\frac{a}{b}');
    await expect.poll(async () => (await box(card(page))).height).toBeGreaterThan(cardBox.height + 10);
    await expect.poll(async () => {
      const grown = await box(card(page));

      return Math.abs((await box(editor(page))).y - (grown.y + grown.height));
    }).toBeLessThan(0.5);
  });

  test('shift+Enter adds a line; Escape keeps what was typed and selects the block', async ({ page }) => {
    await mount(page, [{ type: 'math', data: { latex: '' } }]);
    await card(page).click();
    await page.keyboard.type('a');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('b');
    await expect(editor(page)).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(editor(page)).toBeHidden();
    await expect(selectedMath(page)).toHaveCount(1);
    expect((await save(page))[0].data).toEqual({ latex: 'a\nb' });
  });

  test('a line break typed at the end survives the highlight pass', async ({ page }) => {
    await mount(page, [{ type: 'math', data: { latex: '' } }]);
    await card(page).click();
    await page.keyboard.type('\\frac{1}{2}');
    // The highlight pass has rewritten the field.
    await expect(field(page).getByText('\\frac', { exact: true })).toBeVisible();
    await page.keyboard.press('Shift+Enter');
    // The next highlight pass has run: the brace's token holds only the brace again.
    await expect.poll(() => field(page).evaluate((el) => {
      const tokens = Array.from(el.children);

      return `${tokens[tokens.length - 1]?.textContent ?? ''}|${el.textContent ?? ''}`;
    })).toBe('}|\\frac{1}{2}\n\n');
    await page.keyboard.type('x');
    await page.keyboard.press('Enter');

    expect((await save(page))[0].data).toEqual({ latex: '\\frac{1}{2}\nx' });
  });

  test('an equation that does not parse shows its error and turns Done off', async ({ page }) => {
    await mount(page, [{ type: 'math', data: { latex: '' } }]);
    await card(page).click();
    await page.keyboard.type('\\frac{1}{');

    await expect(editor(page).getByRole('alert')).toContainText('Invalid equation:');
    await expect(page.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-disabled', 'true');
    await expect(card(page)).toContainText('KaTeX parse error:');
    await page.keyboard.press('Enter');
    await expect(editor(page)).toBeVisible();

    await page.keyboard.type('2}');
    await expect(editor(page).getByRole('alert')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(editor(page)).toBeHidden();
  });

  test('Enter on the selected block opens the editor', async ({ page }) => {
    await mount(page, [{ type: 'math', data: { latex: 'x' } }]);
    await card(page).click();
    await page.keyboard.press('Enter');
    await expect(selectedMath(page)).toHaveCount(1);
    await page.keyboard.press('Enter');

    await expect(editor(page)).toBeVisible();
    await expect(field(page)).toBeFocused();
  });

  test('undo after editing steps back one typed chunk at a time, as in Notion', async ({ page }) => {
    const { undo, redo } = await historyKeys(page);

    await mount(page, [{ type: 'math', data: { latex: 'x' } }]);
    await card(page).click();
    await page.keyboard.press('ArrowRight');
    for (const chunk of ['+y', '+z']) {
      await page.keyboard.type(chunk);
      // A pause ends the history step, as a person typing would.
      await expect.poll(async () => (await save(page))[0].data.latex).toBe(chunk === '+y' ? 'x+y' : 'x+y+z');
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1200)));
    }
    await page.keyboard.press('Enter');
    await expect(selectedMath(page)).toHaveCount(1);

    await page.keyboard.press(undo);
    await expect.poll(async () => (await save(page))[0].data.latex).toBe('x+y');
    await page.keyboard.press(undo);
    await expect.poll(async () => (await save(page))[0].data.latex).toBe('x');
    await page.keyboard.press(redo);
    await expect.poll(async () => (await save(page))[0].data.latex).toBe('x+y');
    await expect(card(page).locator('[data-blok-math-body] annotation')).toHaveText('x+y');
  });

  test('pasting $$ Markdown makes a Block equation, as in Notion', async ({ page }) => {
    await mount(page, [{ type: 'paragraph', data: { text: '' } }]);
    const line = page.locator('[contenteditable="true"]').first();

    await line.click();
    await line.evaluate((element: HTMLElement) => {
      const data = new DataTransfer();

      data.setData('text/plain', '$$\na^2+b^2=c^2\n$$');
      element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    });

    await expect.poll(async () => (await save(page)).map((block) => block.type)).toContain('math');
    expect((await save(page)).find((block) => block.type === 'math')?.data).toEqual({ latex: 'a^2+b^2=c^2' });
  });

  test('keeps 8px above and below its card', async ({ page }) => {
    await mount(page, [
      { type: 'paragraph', data: { text: 'Above' } },
      { type: 'math', data: { latex: '' } },
      { type: 'paragraph', data: { text: 'Below' } },
    ]);

    const holder = await box(page.locator('[data-blok-component="math"]'));
    const shown = await box(page.locator('[data-blok-math-empty-state]'));

    expect(shown.y - holder.y).toBeCloseTo(8, 1);
    expect(holder.y + holder.height - (shown.y + shown.height)).toBeCloseTo(8, 1);
    expect(shown.height).toBeCloseTo(49, 0);
  });
});
