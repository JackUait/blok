// test/playwright/tests/tools/callout.spec.ts

import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR, MODIFIER_KEY } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { savedAsHtml } from '../helpers/saved-as-html';

const HOLDER_ID = 'blok';
const CALLOUT_BLOCK_SELECTOR = `${BLOK_INTERFACE_SELECTOR} [data-blok-component="callout"]`;

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const resetBlok = async (page: Page): Promise<void> => {
  await page.evaluate(async ({ holder }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');
    container.id = holder;
    document.body.appendChild(container);
  }, { holder: HOLDER_ID });
};

const createBlok = async (page: Page, data?: OutputData): Promise<void> => {
  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(
    async ({ holder, initialData }) => {
      const blok = new window.Blok({ holder, ...(initialData ? { data: initialData } : {}) });
      window.blokInstance = blok;
      await blok.isReady;
    },
    { holder: HOLDER_ID, initialData: data ?? null }
  );
};

const createCalloutData = (overrides = {}): OutputData => ({
  blocks: [{ type: 'callout', data: { emoji: '💡', color: 'default', ...overrides } }],
});

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test('creates callout via slash menu and shows default emoji', async ({ page }) => {
  await createBlok(page);
  const defaultParagraph = page.locator(`${BLOK_INTERFACE_SELECTOR} [data-blok-component="paragraph"] [contenteditable]`);
  await defaultParagraph.click();
  await page.keyboard.type('/callout', { delay: 50 });
  const calloutItem = page.locator('[data-blok-item-name="callout"]');
  await expect(calloutItem).toBeVisible();
  await calloutItem.click();
  await expect(page.locator(CALLOUT_BLOCK_SELECTOR)).toBeVisible();
  await expect(page.getByTestId('callout-emoji-btn')).toHaveText('💡');
});

test('renders callout with auto-created first child paragraph', async ({ page }) => {
  await createBlok(page, createCalloutData());
  await expect(page.locator(CALLOUT_BLOCK_SELECTOR)).toBeVisible();
  // The callout should contain a child paragraph block inside the children container
  const childBlock = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [data-blok-component="paragraph"]`);
  await expect(childBlock).toBeVisible();
});

test('opens emoji picker on emoji button click', async ({ page }) => {
  await createBlok(page, createCalloutData());
  await page.getByTestId('callout-emoji-btn').click();
  await expect(page.locator('[data-emoji-picker-body]')).toBeVisible();
});

test('selects emoji from picker and updates button', async ({ page }) => {
  await createBlok(page, createCalloutData());
  await page.getByTestId('callout-emoji-btn').click();
  await expect(page.locator('[data-emoji-picker-body]')).toBeVisible();
  const targetEmoji = page.locator('[data-emoji-native="👉"]');
  const emojiChar = await targetEmoji.getAttribute('data-emoji-native');
  await targetEmoji.click();
  await expect(page.getByTestId('callout-emoji-btn')).toHaveText(emojiChar ?? '');
});

test('an icon-less callout opens the picker on a smiley and an invitation, and a pointed emoji takes its place', async ({ page }) => {
  await createBlok(page, createCalloutData({ emoji: '' }));
  // With no icon the button has no width to click, so open it from the keyboard.
  await page.getByTestId('callout-emoji-btn').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-emoji-picker-body]')).toBeVisible();
  await page.locator('[data-blok-emoji-picker]')
    .evaluate((picker) => picker.getAnimations().forEach((animation) => animation.finish()));

  const glyph = page.locator('[data-emoji-picker-stage-glyph]');
  const drawing = (): Promise<string | null> => glyph.evaluate((element) => element.firstElementChild?.tagName ?? null);

  await expect.poll(drawing).toBe('svg');
  await expect(page.locator('[data-emoji-picker-stage-kicker]')).toHaveText('No icon yet');
  await expect(page.locator('[data-emoji-picker-stage-name]')).toHaveText('Pick one you like');

  await page.locator('[data-emoji-native="👉"]').hover();

  await expect(glyph).toHaveText('👉');
  await expect.poll(drawing).toBeNull();
});

/**
 * Regression: a hover tooltip inside the picker outlived it.
 * `close()` hides the picker root, which takes the layout box away from every
 * button inside it, so a reveal landing at/after that moment measured an
 * all-zero rect and the viewport clamp parked the bubble at `left: 0; top: 10`
 * — a label flashing in the screen's top-left corner after every pick.
 */
test('leaves no tooltip parked in the corner after picking an emoji', async ({ page }) => {
  await createBlok(page, createCalloutData());
  await page.getByTestId('callout-emoji-btn').click();
  await expect(page.locator('[data-emoji-picker-body]')).toBeVisible();

  /**
   * Settle the picker's 180ms opening animation BEFORE hovering. Hovering
   * while it runs makes Playwright's actionability loop scroll the emoji grid
   * on its own: its first scroll-into-view measures the still-transformed
   * (`translateY/scale`) geometry and scrolls the body down a row, and the
   * one right before the pointer lands scrolls it back — a `scroll` event
   * delivered a frame AFTER `mouseenter` revealed the bubble. The editor then
   * correctly dismisses it (a `position: fixed` tooltip must not outlive a
   * scroll of the container holding its anchor), so the hover assertion below
   * would be racing a scroll no real user performs by moving the mouse.
   */
  await page.locator('[data-blok-emoji-picker]')
    .evaluate((picker) => picker.getAnimations().forEach((animation) => animation.finish()));

  // Emoji name themselves on the stage now; the die still owns a hover hint.
  await page.locator('[data-emoji-native="👉"]').hover();
  await expect(page.locator('[data-emoji-picker-stage-name]')).toHaveText(/right/i);

  const randomButton = page.getByRole('button', { name: 'Pick a random emoji', exact: true });

  await randomButton.hover();

  const tooltip = page.getByTestId('tooltip');

  await expect(tooltip).toHaveAttribute('data-blok-shown', 'true');

  await page.locator('[data-emoji-native="👉"]').click();

  await expect(tooltip).toHaveAttribute('data-blok-shown', 'false');
  expect(await tooltip.evaluate((el) => el.style.left)).not.toBe('0px');
});

test('removes emoji via Remove button', async ({ page }) => {
  await createBlok(page, createCalloutData({ emoji: '💡' }));
  await page.getByTestId('callout-emoji-btn').click();
  await expect(page.locator('[data-emoji-picker-remove]')).toBeVisible();
  await page.locator('[data-emoji-picker-remove]').click();
  await expect(page.getByTestId('callout-emoji-btn')).toHaveText('');
});

test('closes emoji picker on Escape', async ({ page }) => {
  await createBlok(page, createCalloutData());
  await page.getByTestId('callout-emoji-btn').click();
  await expect(page.locator('[data-emoji-picker-body]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-emoji-picker-body]')).not.toBeVisible();
});

test('applies color from block settings menu', async ({ page }) => {
  await createBlok(page, createCalloutData());
  // Click the child paragraph to focus the callout, then hover to reveal toolbar
  const childEditable = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [data-blok-component="paragraph"] [contenteditable]`);
  await childEditable.click();
  const wrapper = page.locator(CALLOUT_BLOCK_SELECTOR);
  await wrapper.hover();
  const settingsBtn = page.getByTestId('settings-toggler');
  await expect(settingsBtn).toBeVisible();
  await settingsBtn.click();
  await page.locator('[data-blok-popover]:not([data-blok-testid="toolbox-popover"])').getByText('Color').click();
  await page.getByTestId('callout-color-swatch-background-color-blue').click();
  await expect(wrapper).toHaveCSS('background-color', /rgb/);
});

test('child blocks support inline tool formatting', async ({ page }) => {
  await createBlok(page, createCalloutData());
  const childEditable = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [data-blok-component="paragraph"] [contenteditable]`);
  await childEditable.click();
  await page.keyboard.type('hello');
  await page.keyboard.press(`${MODIFIER_KEY}+A`);
  await page.keyboard.press(`${MODIFIER_KEY}+B`);
  const hasBold = await childEditable.evaluate((el) => el.querySelector('b, strong') !== null);
  expect(hasBold).toBe(true);
});

test('Enter in child block creates another child block', async ({ page }) => {
  await createBlok(page, createCalloutData());
  const childEditable = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [data-blok-component="paragraph"] [contenteditable]`);
  await childEditable.click();
  await page.keyboard.type('first line');
  await page.keyboard.press('Enter');
  const childBlocks = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [contenteditable]`);
  await expect(childBlocks).toHaveCount(2);
});

/**
 * Notion parity: Enter on the empty last line leaves the callout.
 *
 * The exit used to be gated on the callout having exactly one child, so a
 * callout with any content trapped the caret — each Enter stamped one more
 * empty paragraph inside the panel (measured in a real browser: children
 * 1 → 2 → 3 → 4, panel 52 → 91 → 130 → 169px). Those children are saved, so the
 * callout came back with its text pinned to the top of a panel padded out by
 * invisible blank lines, and Backspace was the only escape.
 */
test('Enter on the empty last line exits the callout instead of padding it', async ({ page }) => {
  await createBlok(page, createCalloutData());
  const childEditable = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [data-blok-component="paragraph"] [contenteditable]`);
  await childEditable.click();
  await page.keyboard.type('first line');

  const panel = page.locator(CALLOUT_BLOCK_SELECTOR);
  const heightWithOneLine = await panel.evaluate((el) => el.getBoundingClientRect().height);

  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');

  // The empty line left the panel — the callout is back to its single line…
  await expect(page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [contenteditable]`)).toHaveCount(1);
  expect(await panel.evaluate((el) => el.getBoundingClientRect().height)).toBe(heightWithOneLine);

  // …and the caret came with it, so typing lands outside the callout.
  await page.keyboard.type('outside');

  const saved = savedAsHtml(await page.evaluate(async () => window.blokInstance?.save()));
  const calloutId = saved?.blocks.find((b) => b.type === 'callout')?.id;

  expect(saved?.blocks.filter((b) => b.parent === calloutId).map((b) => b.data.text)).toEqual(['first line']);
  expect(saved?.blocks.filter((b) => b.parent == null).map((b) => b.data.text ?? null)).toEqual([null, 'outside']);
});

/**
 * The exit block has to clear the callout's whole flat-array span. Children
 * follow their container in the flat array, so inserting at the callout's own
 * index + 1 put the new ROOT block ahead of the callout's own child — an order
 * that reaches save() output, where the block visually after the panel is
 * emitted before the block inside it.
 */
test('Enter out of an empty callout keeps saved block order matching the page', async ({ page }) => {
  await createBlok(page, createCalloutData());
  const childEditable = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [data-blok-component="paragraph"] [contenteditable]`);
  await childEditable.click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('outside');

  const saved = savedAsHtml(await page.evaluate(async () => window.blokInstance?.save()));
  const calloutId = saved?.blocks.find((b) => b.type === 'callout')?.id ?? '';

  expect(saved?.blocks.map((b) => `${b.type}:${b.parent ?? 'root'}`))
    .toEqual(['callout:root', `paragraph:${calloutId}`, 'paragraph:root']);
});

/**
 * The exit is a reparent, and a bare `setBlockParent` splits across two history
 * stacks — the parentId write lands as its own Y.UndoManager stack item, which
 * leaves undo working but redo a silent no-op. The exit runs inside
 * `transactMoves` so both directions replay it as one step.
 */
test('undo and redo of the callout exit both replay in one step', async ({ page }) => {
  const UNDO_SHORTCUT = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
  const REDO_SHORTCUT = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z';

  await createBlok(page, createCalloutData());
  const childEditable = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [data-blok-component="paragraph"] [contenteditable]`);
  await childEditable.click();
  await page.keyboard.type('first line');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');

  const childCount = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [contenteditable]`);

  await expect(childCount).toHaveCount(1);

  // One undo puts the empty line back inside the panel…
  await page.keyboard.press(UNDO_SHORTCUT);
  await expect(childCount).toHaveCount(2);

  // …and one redo takes it back out again.
  await page.keyboard.press(REDO_SHORTCUT);
  await expect(childCount).toHaveCount(1);
});

test('read-only mode: emoji button is not interactive', async ({ page }) => {
  await resetBlok(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ holder }) => {
    const blok = new window.Blok({
      holder,
      readOnly: true,
      data: { blocks: [{ type: 'callout', data: { emoji: '💡', color: 'default' } }] },
    });
    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID });
  await expect(page.getByTestId('callout-emoji-btn')).toBeDisabled();
});

test('header and paragraph inside callout have the same left text position', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { id: 'callout-1', type: 'callout', data: { emoji: '💡', color: 'default' }, content: ['header-1', 'para-1'] },
      { id: 'header-1', type: 'header', data: { text: 'Heading', level: 2 }, parent: 'callout-1' },
      { id: 'para-1', type: 'paragraph', data: { text: 'Paragraph text' }, parent: 'callout-1' },
    ],
  });

  const childrenContainer = `${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children]`;
  const headerEl = page.locator(`${childrenContainer} [data-blok-tool="header"]`);
  const paragraphEl = page.locator(`${childrenContainer} [data-blok-tool="paragraph"]`);

  await expect(headerEl).toBeVisible();
  await expect(paragraphEl).toBeVisible();

  const headerLeft = await headerEl.evaluate(el => el.getBoundingClientRect().left);
  const paragraphLeft = await paragraphEl.evaluate(el => el.getBoundingClientRect().left);

  expect(headerLeft).toBe(paragraphLeft);
});

test('header inside callout has same margin-top as paragraph', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { id: 'callout-1', type: 'callout', data: { emoji: '💡', color: 'default' }, content: ['header-1', 'para-1'] },
      { id: 'header-1', type: 'header', data: { text: 'Heading', level: 2 }, parent: 'callout-1' },
      { id: 'para-1', type: 'paragraph', data: { text: 'Paragraph text' }, parent: 'callout-1' },
    ],
  });

  const childrenContainer = `${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children]`;
  const headerEl = page.locator(`${childrenContainer} [data-blok-tool="header"]`);
  const paragraphEl = page.locator(`${childrenContainer} [data-blok-tool="paragraph"]`);

  await expect(headerEl).toBeVisible();
  await expect(paragraphEl).toBeVisible();

  const headerMarginTop = await headerEl.evaluate(el => getComputedStyle(el).marginTop);
  const paragraphMarginTop = await paragraphEl.evaluate(el => getComputedStyle(el).marginTop);

  expect(headerMarginTop).toBe(paragraphMarginTop);
});

test('emoji is vertically centered against heading first line in callout', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { id: 'callout-1', type: 'callout', data: { emoji: '💡', color: 'default' }, content: ['header-1'] },
      { id: 'header-1', type: 'header', data: { text: 'Heading 1', level: 1 }, parent: 'callout-1' },
    ],
  });

  const emojiBtn = page.getByTestId('callout-emoji-btn');
  const headerEl = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [data-blok-tool="header"]`);

  await expect(emojiBtn).toBeVisible();
  await expect(headerEl).toBeVisible();

  // Compare vertical centers: emoji center should be within 2px of the heading's first line center
  const emojiCenter = await emojiBtn.evaluate(el => {
    const r = el.getBoundingClientRect();

    return (r.top + r.bottom) / 2;
  });
  const headerFirstLineCenter = await headerEl.evaluate(el => {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const paddingTop = parseFloat(style.paddingTop);
    const lineHeight = parseFloat(style.lineHeight);

    // First line center = element top + padding-top + half the line height
    return r.top + paddingTop + lineHeight / 2;
  });

  expect(Math.abs(emojiCenter - headerFirstLineCenter)).toBeLessThanOrEqual(2);
});

test('emoji is vertically centered against H2 heading in callout', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { id: 'callout-1', type: 'callout', data: { emoji: '💡', color: 'default' }, content: ['header-1'] },
      { id: 'header-1', type: 'header', data: { text: 'Heading 2', level: 2 }, parent: 'callout-1' },
    ],
  });

  const emojiBtn = page.getByTestId('callout-emoji-btn');
  const headerEl = page.locator(`${CALLOUT_BLOCK_SELECTOR} [data-blok-toggle-children] [data-blok-tool="header"]`);

  await expect(emojiBtn).toBeVisible();
  await expect(headerEl).toBeVisible();

  const emojiCenter = await emojiBtn.evaluate(el => {
    const r = el.getBoundingClientRect();

    return (r.top + r.bottom) / 2;
  });
  const headerFirstLineCenter = await headerEl.evaluate(el => {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const paddingTop = parseFloat(style.paddingTop);
    const lineHeight = parseFloat(style.lineHeight);

    return r.top + paddingTop + lineHeight / 2;
  });

  expect(Math.abs(emojiCenter - headerFirstLineCenter)).toBeLessThanOrEqual(2);
});

test('emoji picker left edge is offset slightly left of emoji button', async ({ page }) => {
  await createBlok(page, createCalloutData());

  const emojiBtn = page.getByTestId('callout-emoji-btn');
  await emojiBtn.click();

  const picker = page.locator('[data-blok-emoji-picker]');
  await expect(picker).toBeVisible();

  // Wait for the opening animation to complete so the final position is stable
  await expect(picker).toHaveCSS('animation-duration', /.*/);
  await picker.evaluate(el => el.getAnimations().forEach(a => a.finish()));

  const positions = await page.evaluate(() => {
    const btn = document.querySelector('[data-blok-testid="callout-emoji-btn"]');
    const pick = document.querySelector('[data-blok-emoji-picker]');

    if (!btn || !pick) {
      throw new Error('Emoji button or picker not found');
    }

    return {
      btnLeft: btn.getBoundingClientRect().left,
      pickerLeft: pick.getBoundingClientRect().left,
    };
  });

  // Picker starts 8px to the left of the emoji button for visual balance
  // (aligns inner grid content with the callout emoji)
  expect(positions.pickerLeft).toBe(positions.btnLeft - 8);
});

test('search input border is not forced transparent inside colored callout', async ({ page }) => {
  await createBlok(page, {
    blocks: [
      { id: 'callout-1', type: 'callout', data: { emoji: '💡', backgroundColor: 'red' }, content: ['para-1'] },
      { id: 'para-1', type: 'paragraph', data: { text: '' }, parent: 'callout-1' },
    ],
  });

  // The callout wrapper must NOT override --_blok-search-input-border to transparent.
  // Empty string or absent means the theme default border (visible) applies.
  const calloutComponent = page.locator(CALLOUT_BLOCK_SELECTOR);
  const borderVar = await calloutComponent.evaluate(el => {
    const contentEl = el.querySelector('[data-blok-element-content]');
    const wrapperEl = contentEl?.firstElementChild as HTMLElement | null;

    return wrapperEl?.style.getPropertyValue('--_blok-search-input-border') ?? '';
  });

  expect(borderVar).not.toBe('transparent');
});

test('hovering a callout block shows the plus button and settings toggler', async ({ page }) => {
  /**
   * Regression: The toolbar used to hide the plus button for callout blocks,
   * preventing users from inserting a new block adjacent to a callout. The
   * callout block must behave like every other block: plus button + settings
   * toggler both visible on hover.
   */
  await createBlok(page, {
    blocks: [
      { id: 'callout-1', type: 'callout', data: { emoji: '💡' }, content: ['para-1'] },
      { id: 'para-1', type: 'paragraph', data: { text: 'inside callout' }, parent: 'callout-1' },
    ],
  });

  // Hover the callout block itself (emoji area) to aim the toolbar at the callout.
  const emojiBtn = page.getByTestId('callout-emoji-btn');

  await emojiBtn.hover();

  await expect(page.getByTestId('plus-button')).toBeVisible();
  await expect(page.getByTestId('settings-toggler')).toBeVisible();
});

test('dragging callout via settings toggler reorders the callout block', async ({ page }) => {
  /**
   * Regression: The callout drag handle was wired to an invisible inner span
   * ([data-callout-drag-zone]) instead of the standard settings toggler.
   * Users saw the grip-dots icon but dragging it did nothing. The settings
   * toggler must function as the drag handle for callouts, like every other
   * block.
   */
  await createBlok(page, {
    blocks: [
      { id: 'para-before', type: 'paragraph', data: { text: 'before callout' } },
      { id: 'callout-1', type: 'callout', data: { emoji: '💡' }, content: ['inner-1'] },
      { id: 'inner-1', type: 'paragraph', data: { text: 'inside callout' }, parent: 'callout-1' },
      { id: 'para-after', type: 'paragraph', data: { text: 'after callout' } },
    ],
  });

  // Aim the toolbar at the callout block itself by hovering its emoji button.
  const emojiBtn = page.getByTestId('callout-emoji-btn');

  await emojiBtn.hover();

  const settingsToggler = page.getByTestId('settings-toggler');

  await expect(settingsToggler).toBeVisible();

  // Drag the callout from above the target paragraph to below it.
  const targetBlock = page.locator('[data-blok-id="para-after"]');
  const togglerBox = (await settingsToggler.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const targetBox = (await targetBlock.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };

  expect(togglerBox.width).toBeGreaterThan(0);
  expect(targetBox.width).toBeGreaterThan(0);

  await page.mouse.move(togglerBox.x + togglerBox.width / 2, togglerBox.y + togglerBox.height / 2);
  await page.mouse.down();
  // drop BELOW the target paragraph → callout should land after it
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height - 1, { steps: 15 });
  await page.mouse.up();

  // After drop, the order in the flat block list should be:
  //   para-before, para-after, callout-1 (and its child inner-1)
  // Poll instead of a single read — reorder + DOM flush can lag a frame.
  await expect.poll(async () => {
    const order = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-blok-id]'))
        .map((el) => el.getAttribute('data-blok-id'))
        .filter((id): id is string => id !== null && !id.startsWith('inner'))
    );
    const calloutIdx = order.indexOf('callout-1');
    const afterIdx = order.indexOf('para-after');
    const beforeIdx = order.indexOf('para-before');

    return {
      beforeOk: beforeIdx >= 0,
      afterOk: afterIdx >= 0,
      calloutAfterTarget: calloutIdx > afterIdx && afterIdx > beforeIdx,
    };
  }).toStrictEqual({ beforeOk: true, afterOk: true, calloutAfterTarget: true });
});

test.describe('Callout - within-container Backspace merge', () => {
  /**
   * Regression: same bug family as table cells. Pressing Enter inside a
   * callout child splits the paragraph into a sibling child block. Backspace
   * at the start of the new sibling must merge it back into the previous
   * child — keeping both children inside the callout (parent preserved).
   *
   * The defense-in-depth guard in `BlockOperations.mergeBlocks` refuses any
   * cross-parent merge, so this test also locks in that same-parent merges
   * still succeed for callout children.
   */
  test('Backspace at start of second callout child merges into previous child inside callout', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'callout-1', type: 'callout', data: { emoji: '💡', color: 'default' }, content: ['child-1', 'child-2'] },
        { id: 'child-1', type: 'paragraph', data: { text: 'First' }, parent: 'callout-1' },
        { id: 'child-2', type: 'paragraph', data: { text: 'Second' }, parent: 'callout-1' },
        { id: 'root-1', type: 'paragraph', data: { text: 'Root' } },
      ],
    });

    const child2 = page.locator('[data-blok-toggle-children]').locator('[data-blok-id="child-2"]');
    await child2.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');

    const saved = savedAsHtml(await page.evaluate(async () => window.blokInstance?.save()));
    const blocks = saved?.blocks ?? [];

    expect(blocks.find((b) => b.id === 'child-2')).toBeUndefined();

    const mergedChild = blocks.find((b) => b.id === 'child-1');
    expect(mergedChild?.parent).toBe('callout-1');
    expect((mergedChild?.data as { text?: string } | undefined)?.text).toBe('FirstSecond');

    // Root block untouched — no cross-container merge happened
    const root = blocks.find((b) => b.id === 'root-1');
    expect(root?.parent).toBeUndefined();
    expect((root?.data as { text?: string } | undefined)?.text).toBe('Root');
  });

  test('Delete at end of first callout child merges next child into it inside callout', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'callout-1', type: 'callout', data: { emoji: '💡', color: 'default' }, content: ['child-1', 'child-2'] },
        { id: 'child-1', type: 'paragraph', data: { text: 'First' }, parent: 'callout-1' },
        { id: 'child-2', type: 'paragraph', data: { text: 'Second' }, parent: 'callout-1' },
        { id: 'root-1', type: 'paragraph', data: { text: 'Root' } },
      ],
    });

    const child1 = page.locator('[data-blok-toggle-children]').locator('[data-blok-id="child-1"]');
    await child1.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Delete');

    const saved = savedAsHtml(await page.evaluate(async () => window.blokInstance?.save()));
    const blocks = saved?.blocks ?? [];

    expect(blocks.find((b) => b.id === 'child-2')).toBeUndefined();

    const mergedChild = blocks.find((b) => b.id === 'child-1');
    expect(mergedChild?.parent).toBe('callout-1');
    expect((mergedChild?.data as { text?: string } | undefined)?.text).toBe('FirstSecond');

    const root = blocks.find((b) => b.id === 'root-1');
    expect(root?.parent).toBeUndefined();
    expect((root?.data as { text?: string } | undefined)?.text).toBe('Root');
  });

  test('Delete at end of last callout child does NOT cross callout boundary', async ({ page }) => {
    await createBlok(page, {
      blocks: [
        { id: 'callout-1', type: 'callout', data: { emoji: '💡', color: 'default' }, content: ['child-1'] },
        { id: 'child-1', type: 'paragraph', data: { text: 'Inside' }, parent: 'callout-1' },
        { id: 'root-below', type: 'paragraph', data: { text: 'Below' } },
      ],
    });

    const child1 = page.locator('[data-blok-toggle-children]').locator('[data-blok-id="child-1"]');
    await child1.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Delete');

    const saved = savedAsHtml(await page.evaluate(async () => window.blokInstance?.save()));
    const blocks = saved?.blocks ?? [];

    const below = blocks.find((b) => b.id === 'root-below');
    const child = blocks.find((b) => b.id === 'child-1');

    expect(below).toBeDefined();
    expect((below?.data as { text?: string } | undefined)?.text).toBe('Below');
    expect(child).toBeDefined();
    expect(child?.parent).toBe('callout-1');
    expect((child?.data as { text?: string } | undefined)?.text).toBe('Inside');
  });

  test('Backspace at start of first callout child does NOT cross callout boundary', async ({ page }) => {
    // Cross-boundary check: the first child has no previous sibling inside the
    // callout. The previous block in the flat list is some block above the
    // callout. Backspace must NOT pull the callout's first child up to root
    // level and must NOT merge it with the previous block outside.
    await createBlok(page, {
      blocks: [
        { id: 'root-above', type: 'paragraph', data: { text: 'Above' } },
        { id: 'callout-1', type: 'callout', data: { emoji: '💡', color: 'default' }, content: ['child-1'] },
        { id: 'child-1', type: 'paragraph', data: { text: 'Inside' }, parent: 'callout-1' },
      ],
    });

    const child1 = page.locator('[data-blok-toggle-children]').locator('[data-blok-id="child-1"]');
    await child1.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');

    const saved = savedAsHtml(await page.evaluate(async () => window.blokInstance?.save()));
    const blocks = saved?.blocks ?? [];

    // Nothing merged across the callout boundary
    const above = blocks.find((b) => b.id === 'root-above');
    const child = blocks.find((b) => b.id === 'child-1');

    expect(above).toBeDefined();
    expect((above?.data as { text?: string } | undefined)?.text).toBe('Above');
    expect(child).toBeDefined();
    expect(child?.parent).toBe('callout-1');
    expect((child?.data as { text?: string } | undefined)?.text).toBe('Inside');
  });

  test('Backspace at start of first child of the second of two adjacent callouts does NOT merge across containers', async ({ page }) => {
    // Adjacent-containers cross-boundary check: two sibling callouts, each with
    // a child. The user places the caret at the start of the SECOND callout's
    // first child and presses Backspace. The previous block is the first
    // callout's last child — but it belongs to a DIFFERENT container. No merge,
    // no reparent, no ejection.
    await createBlok(page, {
      blocks: [
        { id: 'callout-a', type: 'callout', data: { emoji: '💡', color: 'default' }, content: ['child-a'] },
        { id: 'child-a', type: 'paragraph', data: { text: 'Inside A' }, parent: 'callout-a' },
        { id: 'callout-b', type: 'callout', data: { emoji: '💡', color: 'default' }, content: ['child-b'] },
        { id: 'child-b', type: 'paragraph', data: { text: 'Inside B' }, parent: 'callout-b' },
      ],
    });

    const childB = page.locator('[data-blok-toggle-children]').locator('[data-blok-id="child-b"]');
    await childB.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');

    const saved = savedAsHtml(await page.evaluate(async () => window.blokInstance?.save()));
    const blocks = saved?.blocks ?? [];

    const childAAfter = blocks.find((b) => b.id === 'child-a');
    const childBAfter = blocks.find((b) => b.id === 'child-b');

    // Both children remain, in their own callouts, with untouched content.
    expect(childAAfter).toBeDefined();
    expect(childAAfter?.parent).toBe('callout-a');
    expect((childAAfter?.data as { text?: string } | undefined)?.text).toBe('Inside A');

    expect(childBAfter).toBeDefined();
    expect(childBAfter?.parent).toBe('callout-b');
    expect((childBAfter?.data as { text?: string } | undefined)?.text).toBe('Inside B');

    // Sanity: no surprise orphan paragraphs appeared at root.
    const orphaned = blocks.filter(
      (b) => b.type === 'paragraph' && !b.parent
    );

    expect(orphaned).toHaveLength(0);
  });
});
