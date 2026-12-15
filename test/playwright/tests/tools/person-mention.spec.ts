import type { Page } from '@playwright/test';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt, HOLDER_ID, resetBlok, saveRaw } from './columns-blocks/_helpers';

/** "@" mentions a person, as in Notion (measured 2026-12-15). */

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const createEditor = async (page: Page): Promise<void> => {
  await resetBlok(page);
  await page.evaluate(async ({ holder }) => {
    const opened: string[] = [];
    const blok = new window.Blok({
      holder,
      user: { id: 'u-me' },
      people: {
        list: () => [
          { id: 'u-me', name: 'Jack Uait', role: 'Workspace Owner', timeZone: 'UTC' },
          { id: 'u-ada', name: 'Ada Lovelace', role: 'Guest', guest: true, email: 'ada@example.com', timeZone: 'UTC' },
        ],
        open: (id: string) => {
          opened.push(id);
        },
      },
      data: { blocks: [{ id: 'target', type: 'paragraph', data: { text: 'Ask' } }] },
    });

    window.blokInstance = blok;
    (window as unknown as { openedPeople: string[] }).openedPeople = opened;
    await blok.isReady;
  }, { holder: HOLDER_ID });
};

const paragraphOf = (page: Page) => page.locator('[data-blok-element-content] [contenteditable="true"]').first();

const mention = async (page: Page, query: string, name: RegExp): Promise<void> => {
  const paragraph = paragraphOf(page);

  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.type(` @${query}`);
  await page.getByRole('option', { name }).click();
};

/** A new empty line after the caret's line, then the copied DataTransfer pasted into it. */
const pasteOnNewLine = async (page: Page): Promise<void> => {
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.evaluate(() => {
    const data = (window as unknown as { copied: DataTransfer }).copied;

    document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  });
};

test.describe('person mention', () => {
  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
    await createEditor(page);
  });

  test('the "@" menu lists people after the days, in Notion\'s 28px rows with 20px avatars', async ({ page }) => {
    const paragraph = paragraphOf(page);

    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' @');

    const people = page.locator('[data-blok-testid="page-picker-person"]');

    await expect(people).toHaveText(['Jack Uait (You)', 'Ada LovelaceGuest']);
    const sections = await page.locator('[data-blok-page-picker-section]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-blok-page-picker-section')));

    expect(sections).toEqual(['date', 'people']);

    // The menu opens with a scale, so the row is read once it has landed.
    await expect.poll(async () => (await people.first().boundingBox())?.height).toBe(28);
    const avatar = await people.first().locator('[data-blok-person-initial], [data-blok-person-avatar]').boundingBox();

    expect(avatar?.width).toBe(20);
    expect(avatar?.height).toBe(20);
  });

  test('a picked person becomes a dim "@" chip; it saves and copies as "@Name", and Backspace removes it whole', async ({ page }) => {
    await mention(page, 'ada', /Ada Lovelace/);

    const paragraph = paragraphOf(page);
    const chip = paragraph.locator('[data-blok-person="u-ada"]');

    await expect(chip).toHaveText('@Ada Lovelace');
    await expect(chip).toHaveAttribute('contenteditable', 'false');
    await expect(page.getByRole('listbox')).toHaveCount(0);

    const ink = await chip.evaluate((element) => ({
      chip: getComputedStyle(element).color,
      at: getComputedStyle(element.firstElementChild as Element).color,
    }));

    expect(ink.at).not.toBe(ink.chip);

    await page.keyboard.type('ok');
    await expect(paragraph).toHaveText('Ask @Ada Lovelace ok');

    const saved = JSON.stringify(await saveRaw(page));

    expect(saved).toContain('<span data-blok-person=\\"u-ada\\">@Ada Lovelace</span>');

    const plain = await paragraph.evaluate((host) => {
      const range = document.createRange();

      range.selectNodeContents(host);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      const data = new DataTransfer();

      host.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }));

      return data.getData('text/plain');
    });

    expect(plain).toContain('@Ada Lovelace');

    await paragraph.click();
    await page.keyboard.press('End');
    for (const _ of 'ok ') {
      await page.keyboard.press('Backspace');
    }
    await page.keyboard.press('Backspace');
    await expect(chip).toHaveCount(0);
  });

  test('hover shows the profile card 6px above the chip, its end on the chip\'s end', async ({ page }) => {
    // Room above and to the left of the line, so the card has its spot; near an edge it moves inside the window.
    await page.evaluate((holder) => {
      document.getElementById(holder)?.style.setProperty('margin', '300px 0 0 400px');
    }, HOLDER_ID);
    await mention(page, 'ada', /Ada Lovelace/);
    const chip = paragraphOf(page).locator('[data-blok-person="u-ada"]');

    await page.mouse.move(0, 0);
    await chip.hover();
    const card = page.getByTestId('person-mention-card');

    await expect(card).toBeVisible();
    await expect(card.locator('[data-blok-person-card-name]')).toHaveText('Ada Lovelace');
    await expect(card.locator('[data-blok-person-card-role]')).toHaveText('Guest');
    await expect(card.getByRole('link', { name: 'Email' })).toHaveAttribute('href', 'mailto:ada@example.com');

    const chipBox = await chip.boundingBox();
    const cardBox = await card.boundingBox();

    expect(cardBox?.width).toBe(280);
    expect(Math.abs((cardBox?.y ?? 0) + (cardBox?.height ?? 0) + 6 - (chipBox?.y ?? 0))).toBeLessThan(1);
    expect(Math.abs((cardBox?.x ?? 0) + (cardBox?.width ?? 0) - (chipBox?.x ?? 0) - (chipBox?.width ?? 0))).toBeLessThan(1);
  });

  test('a chip copied as a text range pastes back as a chip', async ({ page }) => {
    await mention(page, 'ada', /Ada Lovelace/);
    await paragraphOf(page).evaluate((host) => {
      const range = document.createRange();
      const data = new DataTransfer();

      range.selectNodeContents(host);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      host.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }));
      (window as unknown as { copied: DataTransfer }).copied = data;
    });
    await pasteOnNewLine(page);

    const chips = page.locator('[data-blok-person="u-ada"]');

    await expect(chips).toHaveCount(2);
    await expect(chips.nth(1)).toHaveText('@Ada Lovelace');
    await expect(chips.nth(1)).toHaveAttribute('contenteditable', 'false');
  });

  test('a chip copied in a whole selected block pastes back as a chip', async ({ page }) => {
    await mention(page, 'ada', /Ada Lovelace/);
    // Cmd/Ctrl+A twice selects the blocks themselves.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(1);
    await page.evaluate(() => {
      const data = new DataTransfer();

      document.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }));
      (window as unknown as { copied: DataTransfer }).copied = data;
    });
    await paragraphOf(page).click();
    await pasteOnNewLine(page);

    await expect(page.locator('[data-blok-person="u-ada"]')).toHaveCount(2);
    expect(JSON.stringify(await saveRaw(page)).match(/data-blok-person=\\"u-ada\\">@Ada Lovelace</g)).toHaveLength(2);
  });

  test('a click on the chip opens the person', async ({ page }) => {
    await mention(page, 'ada', /Ada Lovelace/);
    await paragraphOf(page).locator('[data-blok-person="u-ada"]').click();

    expect(await page.evaluate(() => (window as unknown as { openedPeople: string[] }).openedPeople)).toEqual(['u-ada']);
  });
});
