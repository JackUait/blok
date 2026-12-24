import { test, expect, type Locator, type Page } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from './helpers/ensure-build';
import { definePageTitleTests } from './helpers/adapter-page-title';

declare global {
  interface Window {
    /** Editors of the `?page=bindings` and `?page=features` fixtures, by name. */
    __blokEditors?: Record<string, Blok | undefined>;
  }
}

const ANGULAR_TEST_URL = 'http://localhost:4444/test/playwright/fixtures/angular-test.html';

test.describe('Angular adapter', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  definePageTitleTests(ANGULAR_TEST_URL, 'editor-host');

  test('bootstraps a real Angular app driving the live editor', async ({ page }) => {
    await page.goto(ANGULAR_TEST_URL);

    // The standalone app reports ready from the adapter's (ready) output, which
    // only fires after the partial-Ivy FESM is JIT-linked and Blok core boots.
    await expect(page.getByTestId('status')).toHaveText('ready');

    const host = page.getByTestId('editor-host');
    await expect(host).toBeVisible();
    // The Blok editor wrapper is mounted inside the component's host element.
    await expect(host.locator('[data-blok-editor]')).toBeVisible();

    // Initial [data] seeded an editable paragraph with the seeded content.
    const paragraph = host
      .locator('[contenteditable="true"]')
      .filter({ hasText: 'Hello from Angular' });
    await expect(paragraph).toBeVisible();
  });

  test('serializes edits through the reactive (dataChange) chain', async ({ page }) => {
    await page.goto(ANGULAR_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const host = page.getByTestId('editor-host');
    const paragraph = host
      .locator('[contenteditable="true"]')
      .filter({ hasText: 'Hello from Angular' });
    await expect(paragraph).toBeVisible();

    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' - edited');

    // (dataChange) emits the serialized OutputData on every change batch — the
    // full real-core onSave → adapter → Angular change-detection path.
    await expect(page.getByTestId('output')).toContainText('Hello from Angular - edited');
  });

  test('reactive [readOnly] toggles editability in place', async ({ page }) => {
    await page.goto(ANGULAR_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const host = page.getByTestId('editor-host');
    const paragraph = host.locator('[contenteditable]').filter({ hasText: 'Hello from Angular' });
    await expect(paragraph).toHaveAttribute('contenteditable', 'true');

    await page.getByTestId('toggle-readonly').click();

    // The [readOnly] input change is synced via the adapter's effect into the
    // live core (no remount), flipping contenteditable.
    await expect(paragraph).toHaveAttribute('contenteditable', 'false');
  });

  test('renders a custom createAngularBlock block with its initial data', async ({ page }) => {
    await page.goto(ANGULAR_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    await expect(page.getByTestId('counter-value')).toHaveText('0');
  });

  test('commit() updates the custom block and serializes through dataChange', async ({ page }) => {
    await page.goto(ANGULAR_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    await page.getByTestId('counter-inc').click();

    await expect(page.getByTestId('counter-value')).toHaveText('1');
    // The serialized output reflects the committed value (real core save path).
    await expect(page.getByTestId('output')).toContainText('"count":1');
  });

  test('read-only toggle hides the custom block button in place', async ({ page }) => {
    await page.goto(ANGULAR_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    await expect(page.getByTestId('counter-inc')).toBeVisible();
    await page.getByTestId('toggle-readonly').click();

    await expect(page.getByTestId('counter-inc')).toBeHidden();
    // Value still present — toggled in place, not remounted/destroyed.
    await expect(page.getByTestId('counter-value')).toBeVisible();
  });
});

test.describe('Angular adapter bindings', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  const open = async (page: Page, suffix = ''): Promise<void> => {
    await page.goto(`${ANGULAR_TEST_URL}?page=bindings${suffix}`);
    await expect(page.getByTestId('status')).toHaveText('ready');
  };

  const editable = (page: Page, editor: string): Locator =>
    page.getByTestId(editor).locator('[data-blok-id="p1"] [contenteditable]').first();

  const typeAtEnd = async (page: Page, editor: string, text: string): Promise<void> => {
    await editable(page, editor).click();
    await page.keyboard.press('End');
    await page.keyboard.type(text);
  };

  const slotChildren = (page: Page): Locator =>
    page.locator('[data-blok-id="b"] [data-blok-nested-blocks] [data-blok-id]');

  test('[readOnly] locks an editor whose form control is enabled', async ({ page }) => {
    await open(page, '&locked=1');

    await expect(editable(page, 'form-editor')).toHaveAttribute('contenteditable', 'false');
    await expect(editable(page, 'model-editor')).toHaveAttribute('contenteditable', 'true');
  });

  test('a form reset puts the first document back', async ({ page }) => {
    await open(page);

    await typeAtEnd(page, 'form-editor', ' edited');
    await expect(page.getByTestId('form-value')).toContainText('Form start edited');

    await page.getByTestId('reset').click();

    await expect(editable(page, 'form-editor')).toHaveText('Form start');
    await expect(page.getByTestId('form-value')).not.toContainText('edited');
  });

  test('a recreate right after typing keeps the text', async ({ page }) => {
    const errors: string[] = [];

    page.on('pageerror', (error) => errors.push(error.message));
    // Angular reports a throwing template or effect as "ERROR ...".
    page.on('console', (message) => {
      if (message.type() === 'error' && message.text().startsWith('ERROR')) {
        errors.push(message.text());
      }
    });
    await open(page);

    await typeAtEnd(page, 'model-editor', ' edited');
    // From inside the page, so the recreate lands before the batched save.
    await page.evaluate(async () => {
      document.execCommand('insertText', false, ' twice');
      await new Promise((resolve) => setTimeout(resolve, 50));
      document.querySelector<HTMLElement>('[data-blok-testid="recreate"]')?.click();
    });

    await expect(page.getByTestId('model-value')).toContainText('Model start edited twice');
    await expect(editable(page, 'model-editor')).toHaveText('Model start edited twice');
    await expect(editable(page, 'raw-editor')).toHaveText('Raw start');
    expect(errors).toEqual([]);
  });

  test('a changed [config] reaches <blok-editor> and [blokContent]', async ({ page }) => {
    await open(page);
    await expect(editable(page, 'model-editor')).toHaveAttribute('contenteditable', 'true');
    await expect(editable(page, 'raw-editor')).toHaveAttribute('contenteditable', 'true');

    await page.getByTestId('lock-config').click();

    await expect(editable(page, 'model-editor')).toHaveAttribute('contenteditable', 'false');
    await expect(editable(page, 'raw-editor')).toHaveAttribute('contenteditable', 'false');
  });

  test('a container keeps its children through a turn-into, undo and redo', async ({ page }) => {
    await open(page);
    await expect(slotChildren(page)).toContainText(['First', 'Second']);

    await page.evaluate(async () => {
      await window.__blokEditors?.box?.blocks.convert('b', 'card');
    });
    await expect(page.getByTestId('box-kind')).toHaveText('card');
    await expect(slotChildren(page)).toContainText(['First', 'Second']);

    await page.evaluate(() => window.__blokEditors?.box?.history.undo());
    await expect(page.getByTestId('box-kind')).toHaveText('box');
    await expect(slotChildren(page)).toContainText(['First', 'Second']);

    await page.evaluate(() => window.__blokEditors?.box?.history.redo());
    await expect(page.getByTestId('box-kind')).toHaveText('card');
    await expect(slotChildren(page)).toContainText(['First', 'Second']);
  });

  test('a block reads host providers and re-decorates its children on a signal change', async ({ page }) => {
    await open(page);

    await expect(page.getByTestId('box-surface')).toHaveText('host');
    await expect(slotChildren(page).nth(0)).toHaveAttribute('data-active', 'true');

    await page.getByTestId('next-tab').click();

    await expect(slotChildren(page).nth(0)).toHaveAttribute('data-active', 'false');
    await expect(slotChildren(page).nth(1)).toHaveAttribute('data-active', 'true');
  });

  test('a page opened with a block id in the URL scrolls to that block', async ({ page }) => {
    await open(page, '#r');

    await expect(slotChildren(page).nth(1)).toBeInViewport();
  });
});

test.describe('Angular adapter tools', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.goto(`${ANGULAR_TEST_URL}?page=features`);
    await expect(page.getByTestId('status')).toHaveText('ready');
  });

  const paragraph = (page: Page): Locator =>
    page.getByTestId('editor').locator('[data-blok-id="p1"] [contenteditable]').first();

  const markedText = (root: Locator): Promise<string | null | undefined> =>
    root.evaluate((element) => element.querySelector('mark')?.textContent);

  test('a changed tool config reaches a mounted block', async ({ page }) => {
    await expect(page.getByTestId('note-edit')).toHaveText('note!');
    await page.getByTestId('suffix').click();

    await expect(page.getByTestId('note-edit')).toHaveText('note?');
  });

  test('viewComponent draws the block while the editor is read-only', async ({ page }) => {
    await page.getByTestId('read-only').click();
    await expect(page.getByTestId('note-view')).toHaveText('note');
    await expect(page.getByTestId('note-edit')).toHaveCount(0);

    await page.getByTestId('read-only').click();
    await expect(page.getByTestId('note-edit')).toHaveText('note!');
    await expect(page.getByTestId('note-view')).toHaveCount(0);
  });

  test('a block takes a pasted tag through onPaste', async ({ page }) => {
    await paragraph(page).click();
    await paragraph(page).evaluate((element) => {
      const clipboard: Record<string, string> = { 'text/html': '<p>before</p><hr><p>after</p>', 'text/plain': 'before after' };

      element.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { getData: (type: string): string => clipboard[type] ?? '', types: Object.keys(clipboard) },
      }));
    });

    await expect(page.getByTestId('note-edit').filter({ hasText: 'pasted HR' })).toHaveCount(1);
  });

  test('Backspace joins the next block to a block with merge, and one undo splits them', async ({ page }) => {
    await paragraph(page).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');

    await expect(page.getByTestId('note-edit')).toHaveText('note+Mark this!');
    await expect(paragraph(page)).toHaveCount(0);

    await page.evaluate(() => window.__blokEditors?.features?.history.undo());
    await expect(page.getByTestId('note-edit')).toHaveText('note!');
    await expect(paragraph(page)).toHaveText('Mark this');
  });

  test('an inline tool marks the selection, its icon follows, and <blok-view> shows it', async ({ page }) => {
    const icon = page.getByTestId('highlight-icon');

    await paragraph(page).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await expect(icon).toHaveText('off');
    await icon.click();

    await expect.poll(() => markedText(paragraph(page))).toBe('Mark this');
    await expect(icon).toHaveText('on');
    await expect.poll(() => markedText(page.getByTestId('view'))).toBe('Mark this');
  });

  test('<blok-view> draws the saved document and follows its inputs', async ({ page }) => {
    const view = page.getByTestId('view');
    const plain = page.getByTestId('plain-view');

    await expect(view).toHaveAttribute('data-blok-interface', 'view');
    await expect(view).toHaveText('Mark this');
    await expect(plain).toHaveAttribute('dir', 'rtl');
    await expect(plain.locator('[data-blok-id="p1"]')).toHaveText('Mark this');
    expect(await view.evaluate((element) => element.querySelectorAll('[class]').length)).toBeGreaterThan(0);
    expect(await plain.evaluate((element) => element.querySelectorAll('[class]').length)).toBe(0);

    await paragraph(page).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' now');
    await expect(view).toHaveText('Mark this now');
  });

  test('a component title in the toolbox follows its signal', async ({ page }) => {
    await page.getByTestId('rename').click();
    await paragraph(page).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/angular');

    await expect(page.getByText('Renamed note', { exact: true })).toBeVisible();
  });

  test('[locale] sets the language of the editor, and clear() empties it', async ({ page }) => {
    expect(await page.evaluate(() => window.__blokEditors?.features?.i18n.getLocale())).toBe('de');
    await page.getByTestId('clear').click();

    await expect(page.getByTestId('note-edit')).toHaveCount(0);
    await expect(paragraph(page)).toHaveCount(0);
  });
});
