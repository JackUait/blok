import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Blok } from '@/types';
import type { OutputData } from '@/types';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';

const HOLDER_ID = 'blok';
const PARAGRAPH_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`;
const INLINE_TOOLBAR_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-testid=inline-toolbar]`;
const MARKER_BUTTON_SELECTOR = `${INLINE_TOOLBAR_SELECTOR} [data-blok-item-name="marker"]`;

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
  }, { holder: HOLDER_ID,
    blocks });
};

/**
 * Select text content within a locator by string match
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
 * Open the marker color picker popover by clicking the marker button
 * @param page - The Playwright page object
 */
const openMarkerPicker = async (page: Page): Promise<void> => {
  const markerButton = page.locator(MARKER_BUTTON_SELECTOR);

  await expect(markerButton).toBeVisible();
  await markerButton.click();

  const picker = page.locator('[data-blok-testid="marker-picker"]');

  await expect(picker).toBeVisible();
};

/**
 * Get the correct modifier key based on the browser's user agent.
 * WebKit always uses a macOS-style user agent, so it expects Meta regardless of host OS.
 * @param page - The Playwright page object
 */
const getModifierKey = async (page: Page): Promise<'Meta' | 'Control'> => {
  const isMac = await page.evaluate(() => {
    return navigator.userAgent.toLowerCase().includes('mac');
  });

  return isMac ? 'Meta' : 'Control';
};

test.describe('inline tool marker', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await page.goto(TEST_PAGE_URL);
    await page.waitForFunction(() => typeof window.Blok === 'function');
  });

  test('shows marker tool in inline toolbar when text is selected', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Some text to select',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'Some text');

    const markerButton = page.locator(MARKER_BUTTON_SELECTOR);

    await expect(markerButton).toBeVisible();
  });

  test('applies text color to selected text', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Color this text',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'Color');

    // Open the marker picker
    await openMarkerPicker(page);

    // The picker opens on the Text tab, so its section is the visible one
    const colorSection = page.locator('[data-blok-testid="marker-section-color"]');

    await expect(colorSection).toBeVisible();

    // Click a color swatch (e.g., red)
    const redSwatch = page.locator('[data-blok-testid="marker-swatch-color-red"]');

    await redSwatch.click();

    // Verify <mark> element was created with color style
    await page.waitForFunction(
      ({ selector }) => {
        const el = document.querySelector(selector);

        if (!el) {
          return false;
        }

        const mark = el.querySelector('mark');

        return Boolean(mark && mark.style.color);
      },
      { selector: PARAGRAPH_SELECTOR }
    );

    // Close the picker by clicking outside, which removes fake background spans
    await page.mouse.click(10, 10);

    const html = await paragraph.innerHTML();

    expect(html).toMatch(/<mark style="color:[^"]+">Color<\/mark>/);
  });

  test('applies background color to selected text', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Highlight this text',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'Highlight');

    // Open the marker picker
    await openMarkerPicker(page);

    const yellowSwatch = page.locator('[data-blok-testid="marker-swatch-background-color-yellow"]');

    await yellowSwatch.click();

    // Verify <mark> element was created with background-color style
    await page.waitForFunction(
      ({ selector }) => {
        const el = document.querySelector(selector);

        if (!el) {
          return false;
        }

        const mark = el.querySelector('mark');

        return Boolean(mark && mark.style.backgroundColor);
      },
      { selector: PARAGRAPH_SELECTOR }
    );

    // Close the picker by clicking outside, which removes fake background spans
    await page.mouse.click(10, 10);

    const html = await paragraph.innerHTML();

    expect(html).toMatch(/<mark style="background-color:[^"]+">Highlight<\/mark>/);
  });

  test('removes color with Default swatch', async ({ page }) => {
    // Start with text that already has a mark with color
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<mark style="color: rgb(212, 76, 71);">Colored text</mark> and normal',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    // Select the colored text
    await selectText(paragraph, 'Colored text');

    // Open the marker picker
    await openMarkerPicker(page);

    // Click the Default swatch in the text color section to remove color
    const defaultBtn = page.locator('[data-blok-testid="marker-swatch-color-default"]');

    await defaultBtn.click();

    // Verify the mark element was removed (since it had only color, no background)
    await page.waitForFunction(
      ({ selector }) => {
        const el = document.querySelector(selector);

        if (!el) {
          return false;
        }

        return !el.querySelector('mark');
      },
      { selector: PARAGRAPH_SELECTOR }
    );

    const html = await paragraph.innerHTML();

    expect(html).not.toContain('<mark');
    expect(html).toContain('Colored text');
  });

  test('keeps color picker open after selecting a swatch color', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Keep picker open',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'Keep picker');

    await openMarkerPicker(page);

    // Click a color swatch
    const redSwatch = page.locator('[data-blok-testid="marker-swatch-color-red"]');

    await redSwatch.click();

    // Verify the color picker is still visible after clicking
    const picker = page.locator('[data-blok-testid="marker-picker"]');

    await expect(picker).toBeVisible();
  });

  test('allows applying both text and background color without reopening picker', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Dual color text',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'Dual color');

    await openMarkerPicker(page);

    // Step 1: Apply text color (red) on the tab the picker opens with
    const redSwatch = page.locator('[data-blok-testid="marker-swatch-color-red"]');

    await redSwatch.click();

    // Picker should still be open
    const picker = page.locator('[data-blok-testid="marker-picker"]');

    await expect(picker).toBeVisible();

    // Step 2: switch tabs and apply a background color without reopening

    const yellowSwatch = page.locator('[data-blok-testid="marker-swatch-background-color-yellow"]');

    await yellowSwatch.click();

    // Picker should still be open
    await expect(picker).toBeVisible();

    // Verify the mark has both text AND background color
    await page.waitForFunction(
      ({ selector }) => {
        const el = document.querySelector(selector);

        if (!el) {
          return false;
        }

        const mark = el.querySelector('mark');

        return Boolean(mark && mark.style.color && mark.style.backgroundColor && mark.style.backgroundColor !== 'transparent');
      },
      { selector: PARAGRAPH_SELECTOR }
    );

    // Close the picker to clean up fake background spans before checking HTML
    await page.mouse.click(10, 10);

    const html = await paragraph.innerHTML();

    // Should have both color and background-color on the same mark
    expect(html).toMatch(/<mark[^>]*style="[^"]*color:[^"]*background-color:[^"]*"[^>]*>/);
  });

  test('closes color picker when clicking outside the inline toolbar', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Click outside to close',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'Click outside');

    await openMarkerPicker(page);

    // Apply a color — picker should stay open
    const redSwatch = page.locator('[data-blok-testid="marker-swatch-color-red"]');

    await redSwatch.click();

    const picker = page.locator('[data-blok-testid="marker-picker"]');

    await expect(picker).toBeVisible();

    // Click outside the inline toolbar (on the page body, away from everything)
    await page.mouse.click(10, 10);

    // Picker should be closed now
    await expect(picker).not.toBeVisible();
  });

  test('applies the highlight directly with CMD+SHIFT+H (never opens the picker)', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Shortcut color text',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'Shortcut');

    const markerButton = page.locator(MARKER_BUTTON_SELECTOR);

    // Wait for toolbar to appear first (ensures shortcuts are registered)
    await expect(markerButton).toBeVisible();

    // Re-select text since toolbar appearance might affect selection
    await selectText(paragraph, 'Shortcut');

    const modifierKey = await getModifierKey(page);

    // Press CMD+SHIFT+H. Unlike clicking the toolbar button, the shortcut applies
    // the last-used (default on first use) marker highlight DIRECTLY and never
    // opens the picker (Notion parity — see InlineToolMarker.applyShortcut).
    await page.keyboard.press(`${modifierKey}+Shift+h`);

    // The selection is highlighted in place …
    await expect
      .poll(async () => paragraph.evaluate(el => Boolean(el.querySelector('mark'))))
      .toBe(true);

    const html = await paragraph.innerHTML();

    expect(html).toMatch(/<mark[^>]*>Shortcut<\/mark>/);

    // … and the color picker never appears.
    const picker = page.locator('[data-blok-testid="marker-picker"]');

    await expect(picker).not.toBeVisible();
  });

  test('keeps color picker open after clicking Default swatch', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<mark style="color: rgb(212, 76, 71);">Default test</mark> rest',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'Default test');

    await openMarkerPicker(page);

    const defaultBtn = page.locator('[data-blok-testid="marker-swatch-color-default"]');

    await defaultBtn.click();

    // Picker should still be visible even though mark was fully unwrapped
    const picker = page.locator('[data-blok-testid="marker-picker"]');

    await expect(picker).toBeVisible();
  });

  test('marker button is active when selection is entirely inside a mark element', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<mark style="color: rgb(212, 76, 71);">marked text</mark> and normal',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'marked text');

    const markerButton = page.locator(MARKER_BUTTON_SELECTOR);

    await expect(markerButton).toBeVisible();

    const isActive = markerButton;

    await expect(isActive).toHaveAttribute('data-blok-popover-item-active', 'true');
  });

  for (const style of ['color: rgb(212, 76, 71);', 'background-color: rgb(251, 236, 221);']) {
    test(`marker button shows the same gray selected fill as Bold (${style})`, async ({ page }) => {
      await createBlokWithBlocks(page, [
        {
          type: 'paragraph',
          data: {
            text: `<b><mark style="${style}">marked text</mark></b> and normal`,
          },
        },
      ]);

      await selectText(page.locator(PARAGRAPH_SELECTOR), 'marked text');

      const markerButton = page.locator(MARKER_BUTTON_SELECTOR);
      const boldButton = page.locator(`${INLINE_TOOLBAR_SELECTOR} [data-blok-item-name="bold"]`);

      await expect(markerButton).toHaveAttribute('data-blok-popover-item-active', 'true');
      await expect(boldButton).toHaveAttribute('data-blok-popover-item-active', 'true');

      const boldFill = await boldButton.evaluate((el) => getComputedStyle(el).backgroundColor);

      expect(boldFill).not.toBe('rgba(0, 0, 0, 0)');
      await expect(markerButton).toHaveCSS('background-color', boldFill);
    });
  }

  test('marker button is not active when selection contains no mark ancestor', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'plain text here',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'plain text');

    const markerButton = page.locator(MARKER_BUTTON_SELECTOR);

    await expect(markerButton).toBeVisible();

    const isActive = markerButton;

    await expect(isActive).not.toHaveAttribute('data-blok-popover-item-active', 'true');
  });

  test('each color picker section renders exactly 10 swatch buttons (1 default + 9 colors)', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Swatch count test',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'Swatch count');

    await openMarkerPicker(page);

    const colorSection = page.locator('[data-blok-testid="marker-section-color"]');

    await expect(colorSection).toBeVisible();

    // Scoped to the swatch grid: each section also carries a Default reset button.
    await expect(colorSection.locator('[data-blok-testid^="marker-swatch-"]')).toHaveCount(10);

    const bgSection = page.locator('[data-blok-testid="marker-section-background-color"]');

    await expect(bgSection.locator('[data-blok-testid^="marker-swatch-"]')).toHaveCount(10);
  });

  test('color picker shows the Text and Background sections at once, with no tabs', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Section structure test',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'Section structure');

    await openMarkerPicker(page);

    const picker = page.locator('[data-blok-testid="marker-picker"]');
    const colorSection = page.locator('[data-blok-testid="marker-section-color"]');
    const bgSection = page.locator('[data-blok-testid="marker-section-background-color"]');

    await expect(picker.getByRole('tab')).toHaveCount(0);
    await expect(colorSection).toBeVisible();
    await expect(bgSection).toBeVisible();
  });

  test('Default swatch in Background section removes only background-color and keeps text color', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<mark style="color: rgb(212, 76, 71); background-color: rgb(251, 243, 219);">dual color</mark>',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'dual color');

    await openMarkerPicker(page);

    const defaultBtn = page.locator('[data-blok-testid="marker-swatch-background-color-default"]');

    await defaultBtn.click();

    // Close picker
    await page.mouse.click(10, 10);

    const html = await paragraph.innerHTML();

    // Mark should still exist with text color
    expect(html).toContain('<mark');
    expect(html).toMatch(/color:/);
    // Background should be removed or transparent
    expect(html).not.toMatch(/background-color:\s*rgb\(251/);
  });

  test('Default swatch in Text section removes only text color and keeps background color', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<mark style="color: rgb(212, 76, 71); background-color: rgb(251, 243, 219);">dual color</mark>',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'dual color');

    await openMarkerPicker(page);

    // The picker opens on the Text tab, so its Default swatch is already visible
    const defaultBtn = page.locator('[data-blok-testid="marker-swatch-color-default"]');

    await defaultBtn.click();

    // Close picker
    await page.mouse.click(10, 10);

    const html = await paragraph.innerHTML();

    // Mark should still exist with background color
    expect(html).toContain('<mark');
    expect(html).toMatch(/background-color:/);
  });

  test('text color is preserved in blok.save() output', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Save text color test',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'text');

    await openMarkerPicker(page);

    // Click orange swatch in the text color section
    const orangeSwatch = page.locator('[data-blok-testid="marker-swatch-color-orange"]');

    await orangeSwatch.click();

    // Close picker
    await page.mouse.click(10, 10);

    // Save and check output
    const savedData = await page.evaluate(async () => {
      return window.blokInstance?.save();
    });

    const paragraphData = savedData?.blocks[0]?.data as { text: unknown } | undefined;

    expect(paragraphData?.text).toContainEqual(expect.objectContaining({ marks: expect.objectContaining({ color: expect.any(String) }) }));
  });

  test('background color is preserved in blok.save() output', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Save background color test',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'background');

    await openMarkerPicker(page);

    const purpleSwatch = page.locator('[data-blok-testid="marker-swatch-background-color-purple"]');

    await purpleSwatch.click();

    // Close picker
    await page.mouse.click(10, 10);

    const savedData = await page.evaluate(async () => {
      return window.blokInstance?.save();
    });

    const paragraphData = savedData?.blocks[0]?.data as { text: unknown } | undefined;

    expect(paragraphData?.text).toContainEqual(expect.objectContaining({ marks: expect.objectContaining({ background: expect.any(String) }) }));
  });

  test('both text and background colors are preserved in blok.save() output', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Save dual color test',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'dual');

    await openMarkerPicker(page);

    // Apply text color (red) from the text color section
    const redSwatch = page.locator('[data-blok-testid="marker-swatch-color-red"]');

    await redSwatch.click();

    // Apply background color (yellow) after switching to the Background tab

    const yellowSwatch = page.locator('[data-blok-testid="marker-swatch-background-color-yellow"]');

    await yellowSwatch.click();

    // Close picker
    await page.mouse.click(10, 10);

    const savedData = await page.evaluate(async () => {
      return window.blokInstance?.save();
    });

    const paragraphData = savedData?.blocks[0]?.data as { text: unknown } | undefined;

    expect(paragraphData?.text).toContainEqual(expect.objectContaining({ marks: expect.objectContaining({ color: expect.any(String), background: expect.any(String) }) }));
  });

  test('text can be both bold and color-marked simultaneously', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: 'Bold and colored text',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    // First apply bold
    await selectText(paragraph, 'Bold');

    const boldButton = page.locator(`${INLINE_TOOLBAR_SELECTOR} [data-blok-item-name="bold"]`);

    await expect(boldButton).toBeVisible();
    await boldButton.click();

    // Dismiss toolbar
    await page.mouse.click(10, 10);

    // Re-select and apply color
    await selectText(paragraph, 'Bold');

    await openMarkerPicker(page);

    const blueSwatch = page.locator('[data-blok-testid="marker-swatch-color-blue"]');

    await blueSwatch.click();

    // Close picker
    await page.mouse.click(10, 10);

    const html = await paragraph.innerHTML();

    // Both bold and mark should exist
    expect(html).toContain('<strong');
    expect(html).toContain('<mark');
    expect(html).toContain('Bold');
  });

  test('removing bold from bold-plus-colored text leaves the color mark intact', async ({ page }) => {
    await createBlokWithBlocks(page, [
      {
        type: 'paragraph',
        data: {
          text: '<mark style="color: rgb(212, 76, 71);"><strong>bold colored</strong></mark>',
        },
      },
    ]);

    const paragraph = page.locator(PARAGRAPH_SELECTOR);

    await selectText(paragraph, 'bold colored');

    const boldButton = page.locator(`${INLINE_TOOLBAR_SELECTOR} [data-blok-item-name="bold"]`);

    await expect(boldButton).toBeVisible();

    // Toggle bold off
    await boldButton.click();

    // Close toolbar
    await page.mouse.click(10, 10);

    const html = await paragraph.innerHTML();

    // Bold should be removed but mark should remain
    expect(html).not.toContain('<strong');
    expect(html).toContain('<mark');
    expect(html).toMatch(/color:/);
    expect(html).toContain('bold colored');
  });

  test.describe('marker colors adapt to theme', () => {
    test('color applied in light mode remaps when switching to dark', async ({ page }) => {
      await createBlokWithBlocks(page, [
        { type: 'paragraph', data: { text: 'Hello world' } },
      ]);

      // Force light theme so the test is deterministic regardless of OS preference
      await page.evaluate(() => {
        window.blokInstance?.theme.set('light');
      });

      const paragraph = page.locator(PARAGRAPH_SELECTOR);

      await selectText(paragraph, 'Hello');
      await openMarkerPicker(page);

      // Click the red swatch on the Text tab the picker opens with
      const redSwatch = page.locator('[data-blok-testid="marker-swatch-color-red"]');

      await redSwatch.click();

      // Close the picker before measuring so computed styles are stable
      await page.mouse.click(10, 10);

      // Get the computed color in light mode
      const lightColor = await paragraph.evaluate((el) => {
        const mark = el.querySelector('mark');

        return mark ? window.getComputedStyle(mark).color : null;
      });

      expect(lightColor).not.toBeNull();

      // Switch to dark mode
      await page.evaluate(() => {
        window.blokInstance?.theme.set('dark');
      });

      // Get the computed color in dark mode, and the dark value of the mark's own token
      const dark = await paragraph.evaluate((el) => {
        const mark = el.querySelector('mark');
        const probe = document.createElement('span');

        probe.style.color = mark?.style.color ?? '';
        el.append(probe);
        const token = window.getComputedStyle(probe).color;

        probe.remove();

        return mark ? { inline: mark.style.color, color: window.getComputedStyle(mark).color, token } : null;
      });

      // The mark keeps the theme token, not a baked hex, so it paints the dark value.
      // Notion's red text-soft is #cf5148 in both themes, so the two colors can match.
      expect(dark?.inline).toBe('var(--blok-red-text-soft)');
      expect(dark?.color).toBe(dark?.token);
    });

    test('legacy hex marks are migrated to CSS vars on render', async ({ page }) => {
      // Load a document with a legacy hex mark (as if saved before the CSS-var migration)
      await createBlokWithBlocks(page, [
        {
          type: 'paragraph',
          data: {
            text: '<mark style="color:#d44c47; background-color:transparent">hello</mark>',
          },
        },
      ]);

      // After render, migrateMarkColors should have replaced the raw hex with a CSS var
      const inlineColor = await page.evaluate((selector) => {
        const mark = document.querySelector(selector + ' mark') as HTMLElement;

        return mark ? mark.style.getPropertyValue('color') : null;
      }, BLOK_INTERFACE_SELECTOR);

      expect(inlineColor).not.toBeNull();
      expect(inlineColor).toBe('var(--blok-red-text-soft)');
    });
  });

  test.describe('tooltip does not block swatch clicks', () => {
    /**
     * A hint once took pointer events, so a click aimed at a color under it
     * did nothing. Only the recent tiles have hints now (a row carries its
     * name). Hover each one and hit-test every color in the panel: the color
     * must win, whatever floats over it.
     */
    test('no color is click-shielded while a recent tile hint is open', async ({ page }) => {
      // 8 hovers, each waiting out the 500ms hint delay.
      test.setTimeout(45_000);
      await createBlokWithBlocks(page, [
        {
          type: 'paragraph',
          data: {
            text: '<mark style="background-color: var(--blok-green-fill-soft-overlay);">Highlighted text</mark>',
          },
        },
      ]);
      await page.evaluate(() => {
        const names = ['gray', 'brown', 'orange', 'yellow'];

        localStorage.setItem('blok-recent-colors', JSON.stringify([
          ...names.map((name) => ({ name, field: 'text' })),
          ...names.map((name) => ({ name, field: 'bg' })),
        ]));
      });

      const paragraph = page.locator(PARAGRAPH_SELECTOR);

      await selectText(paragraph, 'Highlighted text');
      await openMarkerPicker(page);

      const colorNames = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
      const recentIds = ['text', 'bg'].flatMap((field) => ['gray', 'brown', 'orange', 'yellow'].map((name) => `marker-swatch-recent-${field}-${name}`));
      const allIds = [
        ...recentIds,
        ...['color', 'background-color'].flatMap((key) => colorNames.map((name) => `marker-swatch-${key}-${name}`)),
      ];

      // Guard the guard: if presets are added or renamed, fail here instead of sweeping a stale list.
      await expect(page.getByTestId('marker-picker').getByRole('button')).toHaveCount(allIds.length);

      const centers = await page.evaluate((ids) => {
        return ids.map((id) => {
          const swatch = document.querySelector(`[data-blok-testid="${id}"]`);

          if (swatch === null) {
            throw new Error(`Cannot measure center: ${id} was not found`);
          }

          const rect = swatch.getBoundingClientRect();

          return {
            id,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          };
        });
      }, allIds);
      const tooltip = page.getByTestId('tooltip');

      for (const hovered of centers.filter(({ id }) => recentIds.includes(id))) {
        await page.mouse.move(hovered.x, hovered.y);
        await expect(tooltip).toHaveAttribute('data-state', 'open');

        // Whatever element the browser would deliver a click to must be the
        // color (or a part of it), never an overlay.
        const shielded = await page.evaluate((points) => {
          const offenders: string[] = [];

          for (const point of points) {
            const swatch = document.querySelector(`[data-blok-testid="${point.id}"]`);

            if (swatch === null) {
              offenders.push(`${point.id}: not found`);
              continue;
            }

            const hit = document.elementFromPoint(point.x, point.y);

            if (hit !== swatch && !swatch.contains(hit)) {
              const hitDescription = hit === null
                ? 'nothing'
                : `<${hit.tagName.toLowerCase()} data-blok-testid="${hit.getAttribute('data-blok-testid') ?? ''}">`;

              offenders.push(`${point.id}: shielded by ${hitDescription}`);
            }
          }

          return offenders;
        }, centers);

        expect(shielded, `while hovering ${hovered.id}`).toEqual([]);
      }
    });
  });

  test.describe('dark mode', () => {
    test.use({ colorScheme: 'dark' });

    test('background-color mark inherits text color instead of turning black', async ({ page }) => {
      await createBlokWithBlocks(page, [
        {
          type: 'paragraph',
          data: {
            text: 'Highlight this text',
          },
        },
      ]);

      const paragraph = page.locator(PARAGRAPH_SELECTOR);

      await selectText(paragraph, 'Highlight');
      await openMarkerPicker(page);

      const yellowSwatch = page.locator('[data-blok-testid="marker-swatch-background-color-yellow"]');

      await yellowSwatch.click();

      // Close toolbar
      await page.mouse.click(10, 10);

      // The mark's computed color must NOT be black — it should inherit the
      // dark-mode text color (#f0efed = rgb(240, 239, 237)) from the parent.
      const markColor = await paragraph.evaluate((el) => {
        const mark = el.querySelector('mark');

        if (!mark) {
          return null;
        }

        return window.getComputedStyle(mark).color;
      });

      expect(markColor).not.toBeNull();
      // rgb(240, 239, 237) = #f0efed (--blok-text in dark mode)
      expect(markColor).toBe('rgb(240, 239, 237)');
    });
  });
});

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}
