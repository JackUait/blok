import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { modKey } from '../helpers/mod-key';
import { gotoTestPage } from '../helpers/shared-page';

test.beforeAll(ensureBlokBundleBuilt);

const FORMATTED = '<strong>one</strong> <i>two</i> <a href="https://example.com/">three</a>';

const mount = async (page: Page, texts: string[]): Promise<void> => {
  await gotoTestPage(page);
  await page.evaluate(async (list) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    // The test page leaves this tool out. A non-literal specifier: the built bundle has no types to resolve.
    const toolsUrl = '/dist/tools.mjs?_v=1';
    const { ClearFormat } = await import(toolsUrl) as Record<string, unknown>;

    window.blokInstance = new window.Blok({
      holder,
      tools: { clearFormat: { class: ClearFormat as never } },
      data: { blocks: list.map((text, at) => ({ id: `p${at}`, type: 'paragraph', data: { text } })) },
    });
    await window.blokInstance.isReady;
  }, texts);
};

const fieldsOf = (page: Page): ReturnType<Page['locator']> => page.locator('[data-blok-component="paragraph"] [contenteditable="true"]');

/** The tags in each paragraph. */
const tags = (page: Page): Promise<string[][]> => fieldsOf(page)
  .evaluateAll((fields) => fields.map((field) => [...field.querySelectorAll('*')].map(({ tagName }) => tagName)));

const field = (page: Page, at: number): ReturnType<Page['locator']> => page.locator(`[data-blok-id="p${at}"] [contenteditable="true"]`);

/** Selects from the start of one paragraph to the end of another. */
const select = async (page: Page, first: number, last: number): Promise<void> => {
  await field(page, first).click();
  await fieldsOf(page).evaluateAll((fields, [from, to]) => {
    const range = document.createRange();

    range.setStart(fields[from], 0);
    range.setEnd(fields[to], fields[to].childNodes.length);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, [first, last]);
};

test.describe('the key of "Clear formatting"', () => {
  for (const key of ['Control', 'Meta']) {
    test(`${key}+Backslash clears the selected text and keeps links, as one undo step`, async ({ page }) => {
      await mount(page, [FORMATTED]);
      const mod = await modKey(page);

      test.skip(key === 'Control' && mod === 'Meta', 'On a Mac Control belongs to the text');
      await expect.poll(() => tags(page)).toEqual([['STRONG', 'I', 'A']]);
      await select(page, 0, 0);
      await page.keyboard.press(`${key}+Backslash`);
      await expect.poll(() => tags(page)).toEqual([['A']]);
      await expect(field(page, 0)).toHaveText('one two three');

      await page.keyboard.press(`${mod}+z`);
      await expect.poll(() => tags(page)).toEqual([['STRONG', 'I', 'A']]);
      await page.keyboard.press(`${mod}+Shift+z`);
      await expect.poll(() => tags(page)).toEqual([['A']]);
    });
  }

  test('clears text selected across blocks, as one undo step', async ({ page }) => {
    await mount(page, [FORMATTED, FORMATTED, FORMATTED]);
    await select(page, 0, 2);
    await page.keyboard.press(`${await modKey(page)}+Backslash`);
    await expect.poll(() => tags(page)).toEqual([['A'], ['A'], ['A']]);

    await page.keyboard.press(`${await modKey(page)}+z`);
    await expect.poll(() => tags(page)).toEqual([['STRONG', 'I', 'A'], ['STRONG', 'I', 'A'], ['STRONG', 'I', 'A']]);
  });

  test('changes nothing at a plain caret and leaves the key to the host', async ({ page }) => {
    await mount(page, [FORMATTED]);
    await field(page, 0).getByText('one').click();
    await page.evaluate(() => {
      window.addEventListener('keydown', (event) => {
        if (event.code === 'Backslash') {
          Object.assign(window, { backslashTaken: event.defaultPrevented });
        }
      });
    });
    await page.keyboard.press(`${await modKey(page)}+Backslash`);

    expect(await page.evaluate(() => Reflect.get(window, 'backslashTaken') as unknown)).toBe(false);
    expect(await tags(page)).toEqual([['STRONG', 'I', 'A']]);
    await expect(field(page, 0)).toHaveText('one two three');
  });
});
