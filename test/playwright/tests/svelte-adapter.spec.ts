import { test, expect } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { ensureBlokBundleBuilt } from './helpers/ensure-build';
import { definePageTitleTests } from './helpers/adapter-page-title';

const SVELTE_TEST_URL = 'http://localhost:4444/test/playwright/fixtures/svelte-test.html';

const placeCaretAtEnd = async (editable: Locator): Promise<void> => {
  await editable.focus();
  await editable.evaluate((element) => {
    const range = element.ownerDocument.createRange();

    range.selectNodeContents(element);
    range.collapse(false);

    const selection = element.ownerDocument.getSelection();

    selection?.removeAllRanges();
    selection?.addRange(range);
  });
};

test.describe('Svelte adapter', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  definePageTitleTests(SVELTE_TEST_URL, 'editor-container');

  test('renders a functional editor and supports save', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);

    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');

    await expect(editorContainer).toBeVisible();
    await expect(editorContainer.locator('[data-blok-editor]')).toBeVisible();

    const paragraph = editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Svelte' });

    await expect(paragraph).toBeVisible();
    await expect(paragraph).toContainText('Hello from Svelte');

    await placeCaretAtEnd(paragraph);
    await page.keyboard.type(' - E2E test');

    await page.getByTestId('save').click();
    await expect(page.getByTestId('output')).toContainText('Hello from Svelte - E2E test');
  });

  test('toggles readOnly without remount', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');
    const paragraph = editorContainer.locator('[contenteditable]').filter({ hasText: 'Hello from Svelte' });

    await expect(paragraph).toHaveAttribute('contenteditable', 'true');

    await page.getByTestId('toggle-readonly').click();

    await expect(paragraph).toHaveAttribute('contenteditable', 'false');
  });

  test('survives theme + width toggles without losing content (no remount)', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');
    const paragraph = editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Svelte' });

    await placeCaretAtEnd(paragraph);
    await page.keyboard.type(' - kept');

    await page.getByTestId('toggle-theme').click();
    await page.getByTestId('toggle-width').click();

    await expect(editorContainer.locator('[contenteditable]')).toContainText('Hello from Svelte - kept');

    // Save round-trips the edited content through bind:data and bind:this.
    await page.getByTestId('save').click();
    await expect(page.getByTestId('output')).toContainText('Hello from Svelte - kept');
  });

  test('forwards id and data-* attributes to the editor container', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const container = page.getByTestId('editor-container');

    await expect(container).toHaveAttribute('id', 'editor-container');
    await expect(container.locator('[data-blok-editor]')).toBeVisible();
  });

  test('bind:data follows typing, and the caret stays while it does', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const paragraph = page.getByTestId('editor-container').locator('[contenteditable="true"]').filter({ hasText: 'Hello from Svelte' });

    await placeCaretAtEnd(paragraph);
    await page.keyboard.type(' one');
    await expect(page.getByTestId('bound')).toContainText('Hello from Svelte one');

    // The parent wrote the save back into `data`. A redraw here would lose the caret.
    await page.keyboard.type(' two');
    await expect(page.getByTestId('bound')).toContainText('Hello from Svelte one two');
    await expect(paragraph).toBeFocused();
  });

  test('a new document in the bound variable is drawn in place of the old one', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');

    await page.getByTestId('open-second').click();

    await expect(editorContainer.getByText('Second document')).toBeVisible();
    await expect(editorContainer.getByText('Hello from Svelte')).toHaveCount(0);
  });

  test('unmounting right after typing keeps the last words in the bound variable', async ({ page }) => {
    await page.goto(SVELTE_TEST_URL);
    await expect(page.getByTestId('status')).toHaveText('ready');

    const editorContainer = page.getByTestId('editor-container');

    await placeCaretAtEnd(editorContainer.locator('[contenteditable="true"]').filter({ hasText: 'Hello from Svelte' }));
    await page.keyboard.type(' last');
    // A click from code: a real one would first wait, and give the save time to run.
    await page.getByTestId('toggle-editor').evaluate((button) => (button as HTMLElement).click());

    await expect(editorContainer).toHaveCount(0);
    await expect(page.getByTestId('bound')).toContainText('Hello from Svelte last');

    await page.getByTestId('toggle-editor').click();
    await expect(editorContainer.getByText('Hello from Svelte last')).toBeVisible();
  });
});
