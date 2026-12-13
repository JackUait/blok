// test/playwright/tests/tools/callout-notion-look.spec.ts
//
// The callout card measured against Notion's (live, 2026-12-10 and 2026-12-14):
// a 704px card whose left edge is the page text's edge, 12px padding inside a
// 1px border on every side, the text 45px in (21px with no emoji), 13px from the
// last child to the bottom. The emoji is a 16.8px glyph in a 20x26 box, 16.59px
// in, its top 1.91px above the text's line box.

import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { BLOK_INTERFACE_SELECTOR } from '../../../../src/components/constants';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

const HOLDER_ID = 'blok';
const CARD = `${BLOK_INTERFACE_SELECTOR} [data-blok-tool="callout"]`;

declare global {
  interface Window {
    blokInstance?: Blok;
    Blok: new (...args: unknown[]) => Blok;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const createBlok = async (page: Page, data: OutputData): Promise<void> => {
  await page.evaluate(async ({ holder, initialData }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();
    const container = document.createElement('div');

    container.id = holder;
    document.body.appendChild(container);
    const blok = new window.Blok({ holder, data: initialData });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialData: data });
};

const callout = (emoji: string, backgroundColor: string | null, text = 'One line of callout text'): OutputData => ({
  blocks: [
    { id: 'p', type: 'paragraph', data: { text: 'Page text' } },
    { id: 'c', type: 'callout', data: { emoji, textColor: null, backgroundColor }, content: ['k'] },
    { id: 'k', type: 'paragraph', data: { text }, parent: 'c' },
  ],
});

interface CardGeometry {
  height: number;
  padding: string;
  borderWidth: string;
  borderColor: string;
  fill: string;
  emojiX: number | null;
  emojiFontSize: string | null;
  emojiWidth: number | null;
  emojiHeight: number | null;
  /** Emoji box top minus the text's first line box top. */
  emojiTopToLineBox: number | null;
  textX: number;
  /** Card left minus the page paragraph's text left. */
  cardToPageText: number;
  bottomGap: number;
}

const measure = async (page: Page): Promise<CardGeometry> => page.locator(CARD).first().evaluate((card, pageTextSelector) => {
  const box = card.getBoundingClientRect();
  const style = getComputedStyle(card);
  const face = card.querySelector('[data-blok-testid="callout-emoji-face"]');
  const faceBox = face !== null && face.textContent !== '' ? face.getBoundingClientRect() : null;
  const editable = card.querySelector('[contenteditable="true"]');

  if (editable === null) {
    throw new Error('callout has no editable child');
  }
  const range = document.createRange();

  range.selectNodeContents(editable);
  const firstLine = range.getClientRects()[0] ?? editable.getBoundingClientRect();
  const editableStyle = getComputedStyle(editable);
  // The line box, not the glyph rect: it does not depend on the font's metrics.
  const lineBoxTop = editable.getBoundingClientRect().top + parseFloat(editableStyle.paddingTop);
  const pageEditable = document.querySelector(pageTextSelector);

  if (pageEditable === null) {
    throw new Error('no page paragraph');
  }
  const pageRange = document.createRange();

  pageRange.selectNodeContents(pageEditable);
  const pageTextLeft = pageRange.getClientRects()[0].left;
  // The children column, like Notion's: a child's own margins sit inside it.
  const children = card.querySelector('[data-blok-toggle-children]');

  if (children === null) {
    throw new Error('callout has no children column');
  }

  return {
    height: box.height,
    padding: style.padding,
    borderWidth: style.borderTopWidth,
    borderColor: style.borderTopColor,
    fill: style.backgroundColor,
    emojiX: faceBox === null ? null : faceBox.left - box.left,
    emojiFontSize: face === null || faceBox === null ? null : getComputedStyle(face).fontSize,
    emojiWidth: faceBox === null ? null : faceBox.width,
    emojiHeight: faceBox === null ? null : faceBox.height,
    emojiTopToLineBox: faceBox === null ? null : faceBox.top - lineBoxTop,
    textX: firstLine.left - box.left,
    cardToPageText: box.left - pageTextLeft,
    bottomGap: box.bottom - children.getBoundingClientRect().bottom,
  };
}, `${BLOK_INTERFACE_SELECTOR} [data-blok-id="p"] [contenteditable="true"]`);

/** Size the editor so the card is Notion's 704px wide. */
const sizeCardTo704 = async (page: Page): Promise<void> => {
  const width = (await page.locator(CARD).first().boundingBox())?.width ?? 0;

  await page.evaluate((delta) => {
    const holder = document.getElementById('blok');

    if (holder !== null) {
      holder.style.width = `${holder.getBoundingClientRect().width + delta}px`;
    }
  }, 704 - width);
};

test.beforeEach(async ({ page }) => {
  await gotoTestPage(page);
});

test.describe('callout card matches Notion', () => {
  test('a one-line gray callout is 66px tall with a 12px inset inside a clear 1px border', async ({ page }) => {
    await createBlok(page, callout('💡', 'gray'));
    await sizeCardTo704(page);
    const card = await measure(page);

    expect(card.height).toBeCloseTo(66, 0);
    expect(card.padding).toBe('12px');
    expect(card.borderWidth).toBe('1px');
    expect(card.borderColor).toBe('rgba(0, 0, 0, 0)');
    expect(card.fill).toBe('rgb(249, 248, 247)');
    expect(card.bottomGap).toBeCloseTo(13, 0);
  });

  test('the card starts on the page text edge and its text 45px in', async ({ page }) => {
    await createBlok(page, callout('💡', 'gray'));
    const card = await measure(page);

    expect(card.cardToPageText).toBeCloseTo(0, 1);
    expect(card.textX).toBeCloseTo(45, 1);
  });

  test('the emoji is a 16.8px glyph in a 20x26 box, 16.59px in and 1.91px above the text line', async ({ page }) => {
    await createBlok(page, callout('💡', 'gray'));
    const card = await measure(page);

    // Computed size and box, not painted glyph height: emoji fonts draw differently.
    expect(card.emojiFontSize).toBe('16.8px');
    expect(card.emojiWidth).toBeCloseTo(20, 1);
    expect(card.emojiHeight).toBeCloseTo(26, 1);
    expect(card.emojiX).toBeCloseTo(16.59, 1);
    // Notion: 4.91 above an 18px glyph rect centred in a 24px line box.
    expect(card.emojiTopToLineBox).toBeCloseTo(-1.91, 1);
  });

  test('a wider emoji font does not move the text', async ({ page }) => {
    await createBlok(page, callout('💡', 'gray'));
    // Linux CI's Noto Color Emoji is 30px wide at 24px, not 24px like Apple's.
    await page.addStyleTag({ content: '[data-blok-testid="callout-emoji-face"] { letter-spacing: 6px; }' });
    const card = await measure(page);
    const faceWidth = await page.getByTestId('callout-emoji-face').evaluate((face) => face.getBoundingClientRect().width);

    expect(card.textX).toBeCloseTo(45, 1);
    expect(faceWidth).toBeCloseTo(20, 1);
    expect(card.emojiX).toBeCloseTo(16.59, 1);
  });

  test('with no emoji the text starts 21px in', async ({ page }) => {
    await createBlok(page, callout('', 'gray'));
    const card = await measure(page);

    expect(card.textX).toBeCloseTo(21, 1);
    expect(card.cardToPageText).toBeCloseTo(0, 1);
  });

  test('an uncolored callout keeps the same size and draws Notion\'s warm line', async ({ page }) => {
    await createBlok(page, callout('💡', null));
    const card = await measure(page);

    expect(card.height).toBeCloseTo(66, 0);
    expect(card.fill).toBe('rgba(0, 0, 0, 0)');
    expect(card.borderColor).toBe('rgba(28, 19, 1, 0.11)');
  });

  const LIGHT_FILLS: Array<[string, string]> = [
    ['gray', 'rgb(249, 248, 247)'],
    ['brown', 'rgb(245, 237, 233)'],
    ['orange', 'rgb(251, 235, 222)'],
    ['yellow', 'rgb(249, 243, 220)'],
    ['green', 'rgb(232, 241, 236)'],
    ['blue', 'rgb(229, 242, 252)'],
    ['purple', 'rgb(243, 235, 249)'],
    ['pink', 'rgb(250, 233, 241)'],
    ['red', 'rgb(252, 233, 231)'],
  ];

  for (const [name, fill] of LIGHT_FILLS) {
    test(`a ${name} callout takes Notion's ${name} callout fill`, async ({ page }) => {
      await createBlok(page, callout('💡', name));

      expect((await measure(page)).fill).toBe(fill);
    });
  }

  test.describe('dark', () => {
    // The shared page outlives test.use, so set the scheme on it directly.
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
    });

    test.afterEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light' });
    });

    const DARK_FILLS: Array<[string, string]> = [
      ['gray', 'rgb(56, 56, 54)'],
      ['brown', 'rgb(69, 54, 45)'],
      ['orange', 'rgb(83, 54, 31)'],
      ['yellow', 'rgb(80, 68, 37)'],
      ['green', 'rgb(38, 61, 48)'],
      ['blue', 'rgb(35, 56, 80)'],
      ['purple', 'rgb(60, 45, 71)'],
      ['pink', 'rgb(78, 43, 60)'],
      ['red', 'rgb(80, 44, 41)'],
    ];

    for (const [name, fill] of DARK_FILLS) {
      test(`a ${name} callout takes Notion's dark ${name} callout fill`, async ({ page }) => {
        await createBlok(page, callout('💡', name));

        await expect.poll(async () => (await measure(page)).fill).toBe(fill);
      });
    }

    test('an uncolored callout draws a faint warm line, not a light gray one', async ({ page }) => {
      await createBlok(page, callout('💡', null));

      await expect.poll(async () => (await measure(page)).borderColor).toBe('rgba(255, 255, 235, 0.1)');
    });
  });
});
