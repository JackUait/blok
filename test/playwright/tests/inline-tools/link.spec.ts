import type { Locator, Page } from '@playwright/test';
import type { Blok } from '@/types';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR, INLINE_TOOLBAR_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { modKey } from '../helpers/mod-key';

const HOLDER_ID = 'blok';
const PARAGRAPH_CONTENT_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`;
const INLINE_TOOLBAR_SELECTOR = INLINE_TOOLBAR_INTERFACE_SELECTOR;
const LINK_BUTTON_SELECTOR = `${INLINE_TOOLBAR_SELECTOR} [data-blok-item-name="link"]`;
const LINK_INPUT_SELECTOR = '[data-blok-link-tool-input-opened="true"]';
// An invalid URL is surfaced via the accessible inline field error
// (aria-invalid + error region), not a toast notification.
const LINK_ERROR_SELECTOR = '[data-blok-link-tool-error]';

const getParagraphByText = (page: Page, text: string): Locator => {
  return page.locator(PARAGRAPH_CONTENT_SELECTOR, { hasText: text });
};

const ensureLinkInputOpen = async (page: Page): Promise<Locator> => {
  await expect(page.locator(INLINE_TOOLBAR_SELECTOR)).toBeVisible();

  const linkInput = page.locator(LINK_INPUT_SELECTOR);

  if (await linkInput.isVisible()) {
    return linkInput;
  }

  const linkButton = page.locator(LINK_BUTTON_SELECTOR);

  await expect(linkButton).toBeVisible();
  await linkButton.click();
  await expect(linkInput).toBeVisible();

  return linkInput;
};

const selectAll = async (locator: Locator): Promise<void> => {
  await locator.evaluate((element) => {
    const el = element as HTMLElement;
    const doc = el.ownerDocument;
    const range = doc.createRange();
    const selection = doc.getSelection();

    if (!selection) {
      throw new Error('Selection is not available');
    }

    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const textNodes: Node[] = [];

    while (walker.nextNode()) {
      textNodes.push(walker.currentNode);
    }

    if (textNodes.length === 0) {
      throw new Error('Nothing to select');
    }

    const startNode = textNodes[0];
    const endNode = textNodes[textNodes.length - 1];
    const endOffset = endNode.textContent?.length ?? 0;

    range.setStart(startNode, 0);
    range.setEnd(endNode, endOffset);

    selection.removeAllRanges();
    selection.addRange(range);
    doc.dispatchEvent(new Event('selectionchange'));
  });
};

/**
 * Reset the blok holder and destroy any existing instance
 * @param page - The Playwright page object
 */
const resetBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }

    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    container.style.border = '1px dotted #388AE5';

    document.body.appendChild(container);
  }, { holder: HOLDER_ID });
};

/**
 * Create blok with provided blocks
 * @param page - The Playwright page object
 * @param blocks - The blocks data to initialize the blok with
 */
const createBlokWithBlocks = async (page: Page, blocks: OutputData['blocks']): Promise<void> => {
  await resetBlok(page);
  await page.evaluate(async ({ holder, blocks: blokBlocks }) => {
    const blok = new window.Blok({
      holder: holder,
      data: { blocks: blokBlocks },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, {
    holder: HOLDER_ID,
    blocks,
  });
};

/**
 * Select text content within a locator by string match using Playwright's built-in methods
 * @param locator - The Playwright locator for the element containing the text
 * @param text - The text string to select within the element
 */
const selectText = async (locator: Locator, text: string): Promise<void> => {
  await locator.evaluate((element, targetText) => {
    const root = element as HTMLElement;
    const doc = root.ownerDocument;

    if (!doc) {
      throw new Error('Unable to access ownerDocument for selection');
    }

    const fullText = root.textContent ?? '';

    if (!fullText.includes(targetText)) {
      throw new Error(`Text "${targetText}" was not found in element`);
    }

    const selection = doc.getSelection();

    if (!selection) {
      throw new Error('Selection is not available');
    }

    const startIndex = fullText.indexOf(targetText);
    const endIndex = startIndex + targetText.length;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);

    let accumulatedLength = 0;
    let startNode: Node | null = null;
    let startOffset = 0;
    let endNode: Node | null = null;
    let endOffset = 0;

    while (walker.nextNode()) {
      const currentNode = walker.currentNode;
      const nodeText = currentNode.textContent ?? '';
      const nodeStart = accumulatedLength;
      const nodeEnd = nodeStart + nodeText.length;

      if (!startNode && startIndex >= nodeStart && startIndex < nodeEnd) {
        startNode = currentNode;
        startOffset = startIndex - nodeStart;
      }

      if (!endNode && endIndex <= nodeEnd) {
        endNode = currentNode;
        endOffset = endIndex - nodeStart;
        break;
      }

      accumulatedLength = nodeEnd;
    }

    if (!startNode || !endNode) {
      throw new Error('Failed to locate text nodes for selection');
    }

    const range = doc.createRange();

    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);

    selection.removeAllRanges();
    selection.addRange(range);

    if (root instanceof HTMLElement) {
      root.focus();
    }

    doc.dispatchEvent(new Event('selectionchange'));
  }, text);
};

/**
 * Submit a URL via the inline link input
 * @param page - The Playwright page object
 * @param url - URL to submit
 */
const submitLink = async (page: Page, url: string): Promise<void> => {
  const linkInput = page.locator(LINK_INPUT_SELECTOR);

  await expect(linkInput).toBeVisible();
  await linkInput.fill(url);
  await linkInput.press('Enter');
};

test.describe('inline tool link', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('should create a link via Enter key', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'First block text',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'First block text');

    await selectText(paragraph, 'First block text');
    await ensureLinkInputOpen(page);
    await submitLink(page, 'https://google.com');

    await expect(paragraph.getByRole('link')).toHaveAttribute('href', 'https://google.com');
  });

  test('should create a link via toolbar button', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Link me please',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Link me please');

    await selectText(paragraph, 'Link me');

    await ensureLinkInputOpen(page);
    await submitLink(page, 'example.com');

    const anchor = paragraph.getByRole('link');

    await expect(anchor).toHaveAttribute('href', 'http://example.com');
    await expect(anchor).toHaveText('Link me');
  });

  test('should show validation error for invalid URL', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Invalid URL test',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Invalid URL test');

    await selectText(paragraph, 'Invalid URL test');
    const linkInput = await ensureLinkInputOpen(page);

    await linkInput.fill('https://example .com');
    await linkInput.press('Enter');

    await expect(linkInput).toBeVisible();
    await expect(linkInput).toHaveValue('https://example .com');
    await expect(paragraph.getByRole('link')).toHaveCount(0);

    // The failure is surfaced via the accessible inline field error, and the
    // input is marked aria-invalid.
    await expect(page.locator(LINK_ERROR_SELECTOR)).toContainText('Invalid link');
    await expect(linkInput).toHaveAttribute('aria-invalid', 'true');
  });

  test('should fill in and update existing link', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<a href="https://google.com">First block text</a>',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'First block text');

    await selectAll(paragraph);
    const linkInput = await ensureLinkInputOpen(page);

    await expect(linkInput).toHaveValue('https://google.com');

    // Verify button state - find button by data attributes directly
    const linkButton = page.locator('[data-blok-link-tool-unlink="true"][data-blok-link-tool-active="true"]');

    await expect(linkButton).toBeVisible();

    await submitLink(page, 'example.org');

    await expect(paragraph.getByRole('link')).toHaveAttribute('href', 'http://example.org');
  });

  test('edit mode (opening an existing link) shows the title field, labels and remove action', async ({ page }) => {
    // Guards the full edit UI end-to-end: a regression that stops the edit menu
    // opening, or that drops the title/remove/label affordances, must fail here.
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<a href="https://google.com">First block text</a>',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'First block text');

    await selectAll(paragraph);
    await ensureLinkInputOpen(page);

    // URL prefilled + edit-only affordances present.
    await expect(page.getByTestId('inline-tool-input')).toHaveValue('https://google.com');
    await expect(page.getByTestId('inline-tool-title-input')).toBeVisible();
    await expect(page.getByTestId('inline-tool-title-input')).toHaveValue('First block text');
    await expect(page.getByTestId('inline-tool-url-label')).toBeVisible();
    await expect(page.getByTestId('inline-tool-title-label')).toBeVisible();
    await expect(page.getByTestId('inline-tool-remove-link')).toBeVisible();
  });

  test('remove-link button in edit mode unlinks the anchor but keeps its text', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<a href="https://google.com">Remove via button</a>',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Remove via button');

    await selectAll(paragraph);
    await ensureLinkInputOpen(page);

    const removeButton = page.getByTestId('inline-tool-remove-link');

    await expect(removeButton).toBeVisible();
    await removeButton.click();

    await expect(paragraph.getByRole('link')).toHaveCount(0);
    await expect(paragraph).toContainText('Remove via button');
  });

  test('keyboard focus on the remove-link button tints its icon like its label', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<a href="https://google.com">Remove via keyboard</a>',
        },
      },
    ]);

    await selectAll(getParagraphByText(page, 'Remove via keyboard'));
    await ensureLinkInputOpen(page);

    const removeButton = page.getByTestId('inline-tool-remove-link');

    await expect(removeButton).toBeVisible();
    await expect.poll(async () => {
      await page.keyboard.press('Tab');

      return removeButton.evaluate(button => button === document.activeElement);
    }).toBe(true);

    await expect.poll(() => removeButton.evaluate(button => button.getAnimations({ subtree: true }).length)).toBe(0);
    const colors = await removeButton.evaluate(button => ({
      icon: getComputedStyle(button.firstElementChild ?? button).color,
      label: getComputedStyle(button).color,
    }));

    expect(colors.icon).toBe(colors.label);
  });

  test('editing the title field in edit mode rewrites the link text', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<a href="https://google.com">Old label</a>',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Old label');

    await selectAll(paragraph);
    await ensureLinkInputOpen(page);

    const titleInput = page.getByTestId('inline-tool-title-input');

    await expect(titleInput).toHaveValue('Old label');
    await titleInput.fill('New label');
    await titleInput.press('Enter');

    // Locate the anchor via a role locator (not via the paragraph's original
    // text, which has just been rewritten by the edit).
    const anchor = page.locator(PARAGRAPH_CONTENT_SELECTOR).getByRole('link');

    await expect(anchor).toHaveText('New label');
    await expect(anchor).toHaveAttribute('href', 'https://google.com');
  });

  test('create mode (new link) hides the title field, labels and remove action', async ({ page }) => {
    // The edit-only affordances must NOT leak into link creation.
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Plain text here',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Plain text here');

    await selectText(paragraph, 'Plain text');
    await ensureLinkInputOpen(page);

    await expect(page.getByTestId('inline-tool-input')).toBeVisible();
    await expect(page.getByTestId('inline-tool-title-input')).toBeHidden();
    await expect(page.getByTestId('inline-tool-url-label')).toBeHidden();
    await expect(page.getByTestId('inline-tool-title-label')).toBeHidden();
    await expect(page.getByTestId('inline-tool-remove-link')).toBeHidden();
  });

  test('should remove link when toggled', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<a href="https://google.com">Link to remove</a>',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Link to remove');

    await selectAll(paragraph);
    await ensureLinkInputOpen(page);

    // Find the unlink button by its data attributes
    const linkButton = page.locator('[data-blok-link-tool-unlink="true"]');

    await expect(linkButton).toBeVisible();
    await linkButton.click();

    await expect(paragraph.getByRole('link')).toHaveCount(0);
  });

  test('should persist link in saved output', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Persist me',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Persist me');

    await selectText(paragraph, 'Persist me');
    await ensureLinkInputOpen(page);
    await submitLink(page, 'https://google.com');

    const savedData = await page.evaluate<OutputData | undefined>(async () => {
      return window.blokInstance?.save();
    });

    expect(savedData).toBeDefined();

    const paragraphBlock = savedData?.blocks.find((block) => block.type === 'paragraph');

     
    expect(paragraphBlock?.data.text).toEqual([{ text: 'Persist me', marks: { link: { href: 'https://google.com', rel: 'nofollow', target: '_blank' } } }]);
  });

  test('should work in read-only mode', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Clickable link',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Clickable link');

    // Create a link
    await selectText(paragraph, 'Clickable link');
    await ensureLinkInputOpen(page);
    await submitLink(page, 'https://example.com');

    // Verify link was created
    const anchor = paragraph.getByRole('link');

    await expect(anchor).toHaveAttribute('href', 'https://example.com');
    await expect(anchor).toHaveText('Clickable link');

    // Enable read-only mode
    await page.evaluate(async () => {
      if (window.blokInstance) {
        await window.blokInstance.readOnly.toggle(true);
      }
    });

    // Verify read-only mode is enabled
    const isReadOnly = await page.evaluate(() => {
      return window.blokInstance?.readOnly.isEnabled ?? false;
    });

    expect(isReadOnly).toBe(true);

    // Verify link still exists and has correct href
    await expect(anchor).toHaveAttribute('href', 'https://example.com');
    await expect(anchor).toHaveText('Clickable link');

    // Verify link is clickable by checking it's not disabled and has proper href
    const href = anchor;

    await expect(href).toHaveAttribute('href', 'https://example.com');

    // Verify link element is visible and interactive
    await expect(anchor).toBeVisible();
    const isDisabled = await anchor.evaluate((el) => {
      return el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true';
    });

    expect(isDisabled).toBe(false);
  });

  test('should open link input via Shortcut (CMD+K)', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Shortcut text',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Shortcut text');

    await selectText(paragraph, 'Shortcut');

    await expect(page.locator(INLINE_TOOLBAR_SELECTOR)).toBeVisible();

    await page.keyboard.press(`${await modKey(page)}+k`);

    const linkInput = page.locator(LINK_INPUT_SELECTOR);

    await expect(linkInput).toBeVisible();
    await expect(linkInput).toBeFocused();

    await submitLink(page, 'https://shortcut.com');
    await expect(paragraph.getByRole('link')).toHaveAttribute('href', 'https://shortcut.com');
  });

  test('CMD+K opens ONLY the link menu, not the format-button row', async ({ page }) => {
    // Notion parity: the link shortcut replaces the inline toolbar with just the
    // link menu — the B/i/link/… format buttons must not flank a fly-out input.
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Shortcut text',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Shortcut text');

    await selectText(paragraph, 'Shortcut');

    await expect(page.locator(INLINE_TOOLBAR_SELECTOR)).toBeVisible();

    await page.keyboard.press(`${await modKey(page)}+k`);

    const linkInput = page.locator(LINK_INPUT_SELECTOR);

    await expect(linkInput).toBeVisible();

    // The format-button row must NOT be rendered — only the link menu shows.
    await expect(page.locator(`${INLINE_TOOLBAR_SELECTOR} [data-blok-item-name="bold"]`)).toHaveCount(0);
  });

  test('CMD+K link menu is placed right below the selection, not below the whole block', async ({ page }) => {
    // Regression: the direct menu's popover root is inline-block; once its height
    // collapsed to 0 (the absolute container carries the size), baseline
    // alignment dropped it ~one line-height too low, so on a multi-line block the
    // menu landed below the wrong line. It must sit just under the selection.
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'This is a deliberately long paragraph that wraps onto more than one visual line so the gap between the selection and the menu is easy to measure precisely here.',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'This is a deliberately');

    // Select a word on the FIRST visual line.
    await selectText(paragraph, 'deliberately');

    const selectionBottom = await page.evaluate(() => {
      const range = window.getSelection()?.getRangeAt(0);

      return range ? range.getBoundingClientRect().bottom : -1;
    });

    await page.keyboard.press(`${await modKey(page)}+k`);

    const menu = page.locator(`${INLINE_TOOLBAR_SELECTOR} [data-blok-popover-container]`);

    await expect(menu).toBeVisible();

    const menuTop = await menu.evaluate((el) => el.getBoundingClientRect().top);

    // The menu should hug the selection (a few px of toolbar margin), not be
    // pushed a full line-height (~16px) below it.
    expect(menuTop - selectionBottom).toBeGreaterThanOrEqual(0);
    expect(menuTop - selectionBottom).toBeLessThanOrEqual(12);
  });

  test('should unlink if input is cleared and Enter is pressed', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<a href="https://google.com">Link to remove</a>',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Link to remove');

    await selectAll(paragraph);
    // Opening link tool on existing link opens the input pre-filled
    const linkInput = await ensureLinkInputOpen(page);

    await expect(linkInput).toHaveValue('https://google.com');

    await linkInput.fill('');
    await linkInput.press('Enter');

    await expect(paragraph.getByRole('link')).toHaveCount(0);
  });

  test('should auto-prepend http:// to domain-only links', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Auto-prepend protocol',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Auto-prepend protocol');

    await selectText(paragraph, 'Auto-prepend');
    await ensureLinkInputOpen(page);
    await submitLink(page, 'google.com');

    await expect(paragraph.getByRole('link')).toHaveAttribute('href', 'http://google.com');
  });

  test('should NOT prepend protocol to internal links', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Internal link',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Internal link');

    await selectText(paragraph, 'Internal');
    await ensureLinkInputOpen(page);
    await submitLink(page, '/about-us');

    await expect(paragraph.getByRole('link')).toHaveAttribute('href', '/about-us');
  });

  test('should NOT prepend protocol to anchors', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Anchor link',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Anchor link');

    await selectText(paragraph, 'Anchor');
    await ensureLinkInputOpen(page);
    await submitLink(page, '#section-1');

    await expect(paragraph.getByRole('link')).toHaveAttribute('href', '#section-1');
  });

  test('should NOT prepend protocol to protocol-relative URLs', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Protocol relative',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Protocol relative');

    await selectText(paragraph, 'Protocol');
    await ensureLinkInputOpen(page);
    await submitLink(page, '//cdn.example.com/lib.js');

    await expect(paragraph.getByRole('link')).toHaveAttribute('href', '//cdn.example.com/lib.js');
  });

  test('should close input when Escape is pressed', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Escape me',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Escape me');

    await selectText(paragraph, 'Escape');
    await ensureLinkInputOpen(page);

    const linkInput = page.locator(LINK_INPUT_SELECTOR);

    await expect(linkInput).toBeVisible();
    await expect(linkInput).toBeFocused();

    await page.keyboard.press('Escape');

    await expect(linkInput).toBeHidden();
    // Escape closes only the link input (nested popover), not the entire inline toolbar.
    // The toolbar remains visible so users can select other formatting options.
    await expect(page.locator(INLINE_TOOLBAR_SELECTOR)).toBeVisible();
  });

  test('should not create link if input is empty and Enter is pressed (new link)', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Empty link test',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Empty link test');

    await selectText(paragraph, 'Empty link');
    const linkInput = await ensureLinkInputOpen(page);

    await linkInput.fill('');
    await linkInput.press('Enter');

    await expect(linkInput).toBeHidden();
    await expect(paragraph.getByRole('link')).toHaveCount(0);
  });

  test('should restore selection after Escape', async ({ page }) => {
    page.on('console', msg => console.log('PAGE LOG:', msg.text()));
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Selection restoration',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Selection restoration');
    const textToSelect = 'Selection';

    await selectText(paragraph, textToSelect);
    await ensureLinkInputOpen(page);

    await page.keyboard.press('Escape');

    // Verify text is still selected
    const selection = await page.evaluate(() => {
      const sel = window.getSelection();

      return sel ? sel.toString() : '';
    });

    expect(selection).toBe(textToSelect);
  });

  test('should unlink when button is clicked while input is open', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<a href="https://example.com">Unlink me</a>',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Unlink me');

    await selectAll(paragraph);
    const linkInput = await ensureLinkInputOpen(page);

    await expect(linkInput).toBeVisible();
    await expect(linkInput).toHaveValue('https://example.com');

    // Click the button again (it should be in unlink state)
    const linkButton = page.locator('[data-blok-link-tool-unlink="true"]');

    await expect(linkButton).toBeVisible();
    await linkButton.click();

    await expect(paragraph.getByRole('link')).toHaveCount(0);
  });

  test('should support IDN URLs', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'IDN Link',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'IDN Link');
    const url = 'https://пример.рф';

    await selectText(paragraph, 'IDN Link');
    await ensureLinkInputOpen(page);
    await submitLink(page, url);

    const anchor = paragraph.getByRole('link');

    await expect(anchor).toHaveAttribute('href', url);
  });

  test('should allow pasting URL into input', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Paste Link',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Paste Link');
    const url = 'https://pasted-example.com';

    await selectText(paragraph, 'Paste Link');
    const linkInput = await ensureLinkInputOpen(page);

    // Fill the input using Playwright's fill method
    await linkInput.fill(url);

    await linkInput.press('Enter');

    const anchor = paragraph.getByRole('link');

    await expect(anchor).toHaveAttribute('href', url);
  });

  test('should not open tool via Shortcut (CMD+K) when selection is collapsed', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Collapsed selection',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'Collapsed selection');

    // Place caret without selection
    await paragraph.click();

    // Ensure inline toolbar is not visible initially
    await expect(page.locator(INLINE_TOOLBAR_SELECTOR)).toBeHidden();

    await page.keyboard.press(`${await modKey(page)}+k`);

    // Should still be hidden because there is no range
    await expect(page.locator(INLINE_TOOLBAR_SELECTOR)).toBeHidden();
    await expect(page.locator(LINK_INPUT_SELECTOR)).toBeHidden();
  });

  test('should reject javascript: links (security check)', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'XSS Link',
        },
      },
    ]);

    const paragraph = getParagraphByText(page, 'XSS Link');
    const url = 'javascript:alert(1)';

    await selectText(paragraph, 'XSS Link');
    await ensureLinkInputOpen(page);
    await submitLink(page, url);

    // javascript: URLs are rejected at input time — no anchor is created
    await expect(paragraph.getByRole('link')).toHaveCount(0);
    await expect(page.getByText('Invalid link')).toBeVisible();
  });

  test.describe('link field placement', () => {
    /**
     * Viewport-relative rects of the toolbar card and the opened link field,
     * plus the nested popover's resolved side stamp.
     */
    const readPlacementGeometry = async (page: Page): Promise<{
      side: string | null;
      toolbar: { left: number; top: number; bottom: number };
      field: { left: number; top: number; bottom: number };
      viewportHeight: number;
    }> => {
      return page.evaluate(({ toolbarSelector }) => {
        const input = document.querySelector('[data-blok-testid="inline-tool-input"]');
        const toolbar = document.querySelector(`${toolbarSelector} [data-blok-popover-container]`);
        const nestedPopover = input?.closest('[data-blok-popover]');
        const nestedContainer = input?.closest('[data-blok-popover-container]');

        if (!toolbar || !nestedPopover || !nestedContainer) {
          throw new Error('Link field geometry is not available');
        }

        const toolbarRect = toolbar.getBoundingClientRect();
        const fieldRect = nestedContainer.getBoundingClientRect();

        return {
          side: nestedPopover.getAttribute('data-side'),
          toolbar: { left: toolbarRect.left, top: toolbarRect.top, bottom: toolbarRect.bottom },
          field: { left: fieldRect.left, top: fieldRect.top, bottom: fieldRect.bottom },
          viewportHeight: window.innerHeight,
        };
      }, { toolbarSelector: INLINE_TOOLBAR_SELECTOR });
    };

    test('drops the link field from the link button, over the toolbar card', async ({ page }) => {
      await createBlokWithBlocks(page, [
        {
          type: 'paragraph',
          data: {
            text: 'Place the link field below the toolbar',
          },
        },
      ]);

      const paragraph = getParagraphByText(page, 'Place the link field below the toolbar');

      await selectText(paragraph, 'link field');
      await ensureLinkInputOpen(page);

      const { left: buttonLeft, bottom: buttonBottom } = await page.locator(LINK_BUTTON_SELECTOR)
        .evaluate((el) => {
          const rect = el.getBoundingClientRect();

          return { left: rect.left, bottom: rect.bottom };
        });
      const { side, toolbar, field } = await readPlacementGeometry(page);

      // The button sits far from the toolbar's left edge, so the two
      // placements are told apart.
      expect(buttonLeft - toolbar.left).toBeGreaterThan(100);
      expect(side).toBe('bottom');
      expect(Math.abs(field.top - (buttonBottom + 4))).toBeLessThanOrEqual(1);
      expect(field.top).toBeLessThan(toolbar.bottom);
      expect(Math.abs(field.left - buttonLeft)).toBeLessThanOrEqual(1);
    });

    // Placement bugs cluster at viewport extremes (see the LAW sweep in
    // test/unit/utils/popover-nested-position.test.ts) — with the selection at
    // the very bottom of the screen the toolbar card itself hangs past the
    // viewport edge, and the field must flip above it rather than open
    // offscreen. Locator clicks auto-scroll the target into view and would
    // silently undo the extreme position, so the field is opened
    // programmatically.
    test('keeps the link field inside the viewport when the selection sits at the bottom edge', async ({ page }) => {
      await createBlokWithBlocks(page, [
        {
          type: 'paragraph',
          data: {
            text: 'Selection parked at the bottom edge of the screen',
          },
        },
      ]);

      await page.evaluate(({ holder }) => {
        const container = document.getElementById(holder);

        if (!container) {
          throw new Error('Holder is not available');
        }

        container.style.marginTop = '1500px';
        container.style.marginBottom = '300px';
      }, { holder: HOLDER_ID });

      const paragraph = getParagraphByText(page, 'Selection parked at the bottom edge of the screen');

      await paragraph.evaluate((element) => {
        element.scrollIntoView();
        window.scrollBy(0, element.getBoundingClientRect().top - (window.innerHeight - 40));
      });

      await selectText(paragraph, 'bottom edge');
      await expect(page.locator(INLINE_TOOLBAR_SELECTOR)).toBeAttached();

      await page.locator(LINK_BUTTON_SELECTOR).evaluate((button) => {
        (button as HTMLElement).click();
      });

      await expect(page.locator(LINK_INPUT_SELECTOR)).toBeVisible();

      const { field, viewportHeight } = await readPlacementGeometry(page);

      expect(field.top).toBeGreaterThanOrEqual(0);
      expect(field.bottom).toBeLessThanOrEqual(viewportHeight);
    });

    // A long typed link must not push the card offscreen near the right edge.
    test('keeps the growing link field inside the viewport at the right edge', async ({ page }) => {
      await createBlokWithBlocks(page, [
        {
          type: 'paragraph',
          data: {
            text: 'edgeword',
          },
        },
      ]);

      await page.evaluate(({ holder }) => {
        const container = document.getElementById(holder);

        if (!container) {
          throw new Error('Holder is not available');
        }

        container.style.marginLeft = 'calc(100vw - 260px)';
      }, { holder: HOLDER_ID });

      const paragraph = getParagraphByText(page, 'edgeword');

      await selectText(paragraph, 'edgeword');
      const linkInput = await ensureLinkInputOpen(page);

      await linkInput.fill('https://a-very-long-link.example.com/with/a/deep/path?and=query');

      await expect(async () => {
        const geometry = await page.evaluate(() => {
          const input = document.querySelector('[data-blok-testid="inline-tool-input"]');
          const nestedContainer = input?.closest('[data-blok-popover-container]');
          const toolbar = document.querySelector('[data-blok-interface="inline-toolbar"] [data-blok-popover-container]');

          if (!(nestedContainer instanceof HTMLElement)) {
            throw new Error('Link field container is not available');
          }

          const rect = nestedContainer.getBoundingClientRect();

          return {
            right: rect.right,
            left: rect.left,
            offsetWidth: nestedContainer.offsetWidth,
            styleLeft: nestedContainer.style.left,
            toolbarLeft: toolbar?.getBoundingClientRect().left ?? null,
            viewportWidth: window.innerWidth,
          };
        });

        expect(geometry.right, JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.viewportWidth - 7);
      }).toPass();
    });
  });

  test.describe('link field width', () => {
    test('keeps one card width whatever is typed', async ({ page }) => {
      await createBlokWithBlocks(page, [
        {
          type: 'paragraph',
          data: {
            text: 'Size the link field by its content',
          },
        },
      ]);

      const paragraph = getParagraphByText(page, 'Size the link field by its content');

      await selectText(paragraph, 'link field');
      const linkInput = await ensureLinkInputOpen(page);

      // offsetWidth: the popover's 120ms entrance transform (scale 0.98)
      // distorts boundingBox() mid-animation; layout width is transform-free.
      // The card is measured too: it clips its content, so an input-only
      // assertion would pass while the card cuts the field off.
      const widths = (): Promise<{ input: number; card: number }> => linkInput.evaluate((el) => {
        const card = el.closest('[data-blok-popover-container]');

        if (!(card instanceof HTMLElement)) {
          throw new Error('Link field card is not available');
        }

        return { input: (el as HTMLElement).offsetWidth, card: card.offsetWidth };
      });

      const initial = await widths();

      expect(initial.card).toBeGreaterThanOrEqual(320);
      expect(initial.input).toBeLessThan(initial.card);

      await linkInput.fill('https://a-very-long-link.example.com/with/a/deep/path?and=query-that-keeps-going');

      expect(await widths()).toEqual(initial);

      await linkInput.fill('');

      expect(await widths()).toEqual(initial);
    });
  });
});

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}
