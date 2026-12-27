import { expect, test } from '@playwright/test';
import type { OutputData } from '../../../../types';
import { openBlok, PHONE } from '../helpers/touch';

test.use(PHONE);

const CALLOUT: OutputData['blocks'] = [
  { id: 'note', type: 'callout', data: { emoji: '💡' }, content: ['line'] },
  { id: 'line', type: 'paragraph', data: { text: 'A note' }, parent: 'note' },
];
const PICKER = '[data-blok-emoji-picker]:visible';

test('the emoji picker is a full sheet: eight on a line, its groups at the foot', async ({ page }) => {
  await openBlok(page, CALLOUT, 0);
  await page.getByTestId('callout-emoji-btn').tap();
  const sheet = page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]').last().getByTestId('popover-container').first();
  const picker = page.locator(PICKER);

  await expect(picker.locator('[data-emoji-native]').first()).toBeVisible();
  await sheet.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
  const at = await sheet.boundingBox();

  expect(at).toMatchObject({ x: 0, y: 10, width: 390 });
  await expect(picker.getByRole('searchbox')).not.toBeFocused();
  const look = await picker.evaluate((element) => {
    const cells = [...element.querySelectorAll<HTMLElement>('[data-emoji-grid]')].at(-1)?.querySelectorAll<HTMLElement>('[data-emoji-native]') ?? [];
    const top = cells[0].getBoundingClientRect().top;
    const nav = element.querySelector('[data-emoji-picker-nav]')?.getBoundingClientRect();

    return {
      line: [...cells].filter((cell) => cell.getBoundingClientRect().top === top).length,
      height: cells[0].getBoundingClientRect().height,
      font: getComputedStyle(cells[0]).fontSize,
      foot: window.innerHeight - (nav?.bottom ?? 0),
      sideways: element.scrollWidth > element.clientWidth,
    };
  });

  expect(look).toEqual({ line: 8, height: 44, font: '32px', foot: 0, sideways: false });
});

test('a pick goes to the callout and closes the sheet, and it opens again', async ({ page }) => {
  await openBlok(page, CALLOUT, 0);
  const button = page.getByTestId('callout-emoji-btn');

  for (const nth of [3, 5]) {
    await button.tap();
    const cell = page.locator(`${PICKER} [data-emoji-native]`).nth(nth);

    await expect(cell).toBeVisible();
    const native = await cell.getAttribute('data-emoji-native') ?? '';

    await cell.tap();
    await expect(page.locator('[data-blok-popover-sheet][data-blok-popover-opened="true"]')).toHaveCount(0);
    await expect(button).toContainText(native);
  }
});
