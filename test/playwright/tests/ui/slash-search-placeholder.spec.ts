import type { Blok } from '../../../../types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';
const CONTENT_EDITABLE_SELECTOR = '[contenteditable="true"]';

test.describe('slash search placeholder', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await page.waitForFunction(() => typeof window.Blok === 'function');

    await page.evaluate(async (holder) => {
      const container = document.createElement('div');
      container.id = holder;
      document.body.appendChild(container);

      const blok = new window.Blok({ holder });
      window.blokInstance = blok;
      await blok.isReady;
    }, HOLDER_ID);
  });

  test('should show placeholder when slash is typed and hide it when query is entered', async ({ page }) => {
    const paragraph = page.locator(CONTENT_EDITABLE_SELECTOR);
    await paragraph.click();

    // Type "/" to open toolbox
    await page.keyboard.type('/');

    // Attribute should be set with placeholder text
    await expect(paragraph).toHaveAttribute('data-blok-slash-search', /.+/);

    // The search pill is painted by ::before
    const bgColor = await paragraph.evaluate(
      (el) => window.getComputedStyle(el, '::before').backgroundColor
    );
    expect(bgColor).not.toBe('rgba(0, 0, 0, 0)');

    // Type a query — placeholder value should become empty
    await page.keyboard.type('head');
    await expect(paragraph).toHaveAttribute('data-blok-slash-search', '');

    // Clear query back to just "/" — placeholder should return
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expect(paragraph).toHaveAttribute('data-blok-slash-search', /.+/);
  });

  test('should render slash and placeholder on the same line (inline layout)', async ({ page }) => {
    const paragraph = page.locator(CONTENT_EDITABLE_SELECTOR);
    await paragraph.click();

    await page.keyboard.type('/');
    await expect(paragraph).toHaveAttribute('data-blok-slash-search', /.+/);

    // "/" and the ::after placeholder must share one line — not stack vertically.
    // Asserted on geometry rather than on a specific `display` value: the pill box
    // may never grow past a single line box (plus its 2px block padding).
    const { height, lineHeight } = await paragraph.evaluate((el) => {
      const styles = window.getComputedStyle(el);

      return {
        height: el.getBoundingClientRect().height,
        lineHeight: parseFloat(styles.lineHeight),
      };
    });

    expect(height).toBeLessThan(lineHeight * 1.6);
  });

  /**
   * Regression: the caret in the slash-search input was drawn at the height of the
   * whole block (line box + the pill's 9px top margin — 38px measured), starting at
   * the pill's left border instead of inside its padding.
   *
   * Root cause: the pill made the block's contenteditable a flex container. A flex
   * container establishes no inline formatting context, so an EMPTY editable has no
   * line box for the engine to size the caret from and it falls back to the
   * containing block's box. (With text typed the caret sizes off the text run, which
   * is why only the empty state — the + button path, which inserts no "/" — was
   * visibly broken.)
   *
   * The invariant: the pill must lay its content out inline, so its own line box
   * always sizes the caret.
   */
  test('should not make the search input a flex container (caret sizing)', async ({ page }) => {
    const paragraph = page.locator(CONTENT_EDITABLE_SELECTOR);
    await paragraph.click();

    await page.keyboard.type('/');
    await expect(paragraph).toHaveAttribute('data-blok-slash-search', /.+/);

    const display = await paragraph.evaluate(
      (el) => window.getComputedStyle(el).display
    );

    expect(['flex', 'inline-flex', 'grid', 'inline-grid']).not.toContain(display);
  });

  test('should paint the pill across the whole empty (+ button) search input', async ({ page }) => {
    const paragraph = page.locator(CONTENT_EDITABLE_SELECTOR);

    await paragraph.click();
    await paragraph.hover();

    const plusButton = page.locator('[data-blok-testid="plus-button"]');

    await expect(plusButton).toBeVisible();
    await plusButton.click();

    const pill = page.locator('[data-blok-slash-search]');

    await expect(pill).toHaveAttribute('data-blok-slash-search', /.+/);
    await expect(pill).toHaveText('');

    // An empty block also matches the placeholder's `empty:before:w-0`, which
    // would shrink the pill to nothing.
    // The pill reaches past the box on each side, as Notion's outline does.
    const widths = await pill.evaluate((el) => ({
      pill: parseFloat(window.getComputedStyle(el, '::before').width),
      box: el.getBoundingClientRect().width,
      reach: parseFloat(window.getComputedStyle(el).getPropertyValue('--_blok-slash-search-reach')),
    }));

    expect(widths.reach).toBe(3.5);
    expect(widths.pill).toBeCloseTo(widths.box + 2 * widths.reach, 0);
  });

  test('should not make the empty (+ button) search input a flex container', async ({ page }) => {
    const paragraph = page.locator(CONTENT_EDITABLE_SELECTOR);

    await paragraph.click();
    await paragraph.hover();

    const plusButton = page.locator('[data-blok-testid="plus-button"]');

    await expect(plusButton).toBeVisible();
    await plusButton.click();

    const pill = page.locator('[data-blok-slash-search]');

    await expect(pill).toHaveAttribute('data-blok-slash-search', /.+/);
    // The + button path inserts no "/", so the editable stays empty — the state
    // where a flex container leaves the caret without a line box of its own.
    await expect(pill).toHaveText('');

    const display = await pill.evaluate((el) => window.getComputedStyle(el).display);

    expect(['flex', 'inline-flex', 'grid', 'inline-grid']).not.toContain(display);
  });

  /**
   * The pill must not move the text or resize the block: the "/" has to land
   * where the empty editable's text line was, and the content below must stay
   * put, or the page jumps as the search starts. Each tool keeps its spacing
   * in a different place (editable padding, item wrapper, cell), so the pill
   * may not restyle the editable's box at all.
   */
  const TARGET_ID = 'slash-target';
  const BELOW_TEXT = 'Content below';
  const LAYOUT_CASES = [
    { name: 'paragraph', block: { type: 'paragraph', data: { text: '' } }, above: true, tokens: null },
    { name: 'paragraph at the top of the document', block: { type: 'paragraph', data: { text: '' } }, above: false, tokens: null },
    { name: 'paragraph with custom block padding tokens', block: { type: 'paragraph', data: { text: '' } }, above: true, tokens: { top: '12px', bottom: '3px' } },
    { name: 'heading', block: { type: 'header', data: { text: '', level: 2 } }, above: true, tokens: null },
    { name: 'list item', block: { type: 'list', data: { text: '', style: 'unordered' } }, above: true, tokens: null },
    { name: 'toggle', block: { type: 'toggle', data: { text: '' } }, above: true, tokens: null },
    { name: 'quote', block: { type: 'quote', data: { text: '' } }, above: true, tokens: null },
    { name: 'table cell', block: { type: 'table', data: { withHeadings: false, content: [['', ''], ['', '']] } }, above: true, tokens: null },
  ];

  for (const layoutCase of LAYOUT_CASES) {
    test(`should not move the text line or the content below when "/" is typed (${layoutCase.name})`, async ({ page }) => {
      await page.evaluate(async ({ holder, block, above, tokens, targetId, belowText }) => {
        const container = document.getElementById(holder);

        if (tokens !== null) {
          container?.style.setProperty('--blok-block-padding-top', tokens.top);
          container?.style.setProperty('--blok-block-padding-bottom', tokens.bottom);
        }

        await window.blokInstance?.render({
          blocks: [
            ...(above ? [{ type: 'paragraph', data: { text: 'Content above' } }] : []),
            { id: targetId, ...block },
            { type: 'paragraph', data: { text: belowText } },
          ],
        });
      }, { holder: HOLDER_ID, block: layoutCase.block, above: layoutCase.above, tokens: layoutCase.tokens, targetId: TARGET_ID, belowText: BELOW_TEXT });

      const editable = page.locator(`[data-blok-id="${TARGET_ID}"] ${CONTENT_EDITABLE_SELECTOR}`).first();
      const below = page.getByText(BELOW_TEXT);

      await editable.click();

      const measure = async (): Promise<{ textTop: number; textBottom: number; belowTop: number }> => {
        const text = await editable.evaluate((el) => {
          const styles = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();

          return {
            textTop: rect.top + parseFloat(styles.borderTopWidth) + parseFloat(styles.paddingTop),
            textBottom: rect.bottom - parseFloat(styles.borderBottomWidth) - parseFloat(styles.paddingBottom),
          };
        });
        const belowTop = await below.evaluate((el) => el.getBoundingClientRect().top);

        return { ...text, belowTop };
      };

      const before = await measure();

      await page.keyboard.type('/');
      await expect(editable).toHaveAttribute('data-blok-slash-search', /.+/);

      const after = await measure();

      expect(after.textTop).toBeCloseTo(before.textTop, 1);
      expect(after.textBottom).toBeCloseTo(before.textBottom, 1);
      expect(after.belowTop).toBeCloseTo(before.belowTop, 1);
    });
  }

  test('should keep "/" text visible (not transparent) in the search input', async ({ page }) => {
    const paragraph = page.locator(CONTENT_EDITABLE_SELECTOR);
    await paragraph.click();

    await page.keyboard.type('/');
    await expect(paragraph).toHaveAttribute('data-blok-slash-search', /.+/);

    // The text color must NOT be transparent — "/" and typed query should be visible
    const color = await paragraph.evaluate(
      (el) => window.getComputedStyle(el).color
    );
    expect(color).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('should remove slash search styling when toolbox closes', async ({ page }) => {
    const paragraph = page.locator(CONTENT_EDITABLE_SELECTOR);
    await paragraph.click();

    await page.keyboard.type('/');
    await expect(paragraph).toHaveAttribute('data-blok-slash-search', /.+/);

    // Press Escape to close toolbox
    await page.keyboard.press('Escape');

    // Attribute should be removed
    await expect(paragraph).not.toHaveAttribute('data-blok-slash-search');
  });
});
