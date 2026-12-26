import { expect, test, type Page } from '@playwright/test';

import type { OutputBlockData } from '@/types';

import { gotoCollabPage, mountCollabEditor } from '../helpers/collab';
import { caretMessage, insertBlocks, people, sendToRoom, type Person } from '../helpers/people';

/** Where other people's carets and selections are drawn, in the places a plain page does not cover. */
const NAME = 'reader';
const TEXT = 'Some words to point at';
const CELLS = [['c00', 'c01'], ['c10', 'c11']];

const DOCUMENT: OutputBlockData[] = [
  { id: 'plain', type: 'paragraph', data: { text: TEXT } },
  { id: 'open', type: 'toggle', data: { text: TEXT, isOpen: true }, content: ['inner'] },
  { id: 'inner', type: 'toggle', data: { text: TEXT, isOpen: true }, parent: 'open', content: ['deep'] },
  { id: 'deep', type: 'paragraph', data: { text: `${TEXT} <b>and bold ones</b>` }, parent: 'inner' },
  { id: 'table', type: 'table', data: { withHeadings: false, content: CELLS.map((row) => row.map((id) => ({ blocks: [id] }))) }, content: CELLS.flat() },
  ...CELLS.flat().map((id) => ({ id, type: 'paragraph', data: { text: TEXT }, parent: 'table' })),
];
const PLACES = ['plain', 'open', 'inner', 'deep', 'c11'];

/** How far the drawn caret is from the character it stands before; null when there is no caret. */
const missOf = (page: Page, id: string, offset: number): Promise<{ x: number; y: number } | null> => page.evaluate(([block, at, words]) => {
  const holder = document.querySelector(`[data-blok-id="${block}"]`);
  const caret = holder?.querySelector(':scope > [data-blok-presence-caret]');
  const text = holder === null ? null : document.createTreeWalker(holder, NodeFilter.SHOW_TEXT, (node) =>
    (node.textContent?.includes(words) === true ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)).nextNode();

  if (caret === null || caret === undefined || text === null) {
    return null;
  }

  const range = document.createRange();

  range.setStart(text, at);
  range.collapse(true);

  const wanted = range.getBoundingClientRect();
  const drawn = caret.getBoundingClientRect();

  return { x: Math.abs(drawn.left + drawn.width / 2 - wanted.left), y: Math.abs(drawn.top - wanted.top) };
}, [id, offset, TEXT] as const);

/** For each block, whether its caret stands before that character. */
const standing = async (page: Page, offset: number, ids: string[] = PLACES): Promise<Record<string, string>> => {
  const states = await Promise.all(ids.map(async (id): Promise<[string, string]> => {
    const miss = await missOf(page, id, offset);

    if (miss === null) {
      return [id, 'no caret'];
    }

    return [id, miss.x < 1.5 && miss.y < 1.5 ? 'in place' : JSON.stringify(miss)];
  }));

  return Object.fromEntries(states);
};

const inPlace = (ids: string[] = PLACES): Record<string, string> => Object.fromEntries(ids.map((id) => [id, 'in place']));

/** How many selections are drawn in each block and in what it holds. */
const selections = (page: Page): Promise<number[]> => Promise.all(PLACES.map((id) =>
  page.locator(`[data-blok-id="${id}"]`).locator('[data-blok-presence-selection]').count()));
const EVERY_SELECTION = [1, 3, 2, 1, 1];

const openWithPeople = async (page: Page, doc: string, direction?: 'rtl'): Promise<Person[]> => {
  const room = people(PLACES.length);

  await gotoCollabPage(page);
  await mountCollabEditor(page, { doc, name: NAME, seedsEmptyRoom: true, direction });
  await insertBlocks(page, NAME, DOCUMENT);
  await sendToRoom(page, doc, room.map((person, index) => caretMessage(person, PLACES[index], 5, 1)));

  return room;
};

test.describe('marks of other people', () => {
  test('stand on their characters in toggles and table cells, also after the page changes above and in width', async ({ page }) => {
    const doc = `marks-${Date.now()}`;

    await openWithPeople(page, doc);
    await expect.poll(() => standing(page, 5)).toEqual(inPlace());
    expect(await selections(page)).toEqual(EVERY_SELECTION);

    await page.evaluate((name) => {
      window.__collabEditors?.[name].blocks.insert('paragraph', { text: 'A new line above' }, undefined, 0);
    }, NAME);
    await expect.poll(() => standing(page, 5)).toEqual(inPlace());
    expect(await selections(page)).toEqual(EVERY_SELECTION);

    await page.setViewportSize({ width: 700, height: 700 });
    await expect.poll(() => standing(page, 5)).toEqual(inPlace());
    expect(await selections(page)).toEqual(EVERY_SELECTION);
  });

  test('move with the text the reader types in front of them', async ({ page }) => {
    const doc = `typing-${Date.now()}`;

    await openWithPeople(page, doc);

    for (const id of ['plain', 'deep', 'c11']) {
      await page.locator(`[data-blok-id="${id}"]`).getByText(TEXT).first().click();
      await page.keyboard.press('Home');
      await page.keyboard.type('abc');
      await expect.poll(() => standing(page, 8, [id])).toEqual(inPlace([id]));
    }
  });

  test('come back when a closed toggle opens', async ({ page }) => {
    const doc = `toggle-${Date.now()}`;

    await openWithPeople(page, doc);

    const caret = page.locator('[data-blok-id="deep"]').locator('[data-blok-presence-caret]');
    const arrow = page.locator('[data-blok-id="open"]').getByRole('button', { expanded: true }).first();

    await expect(caret).toBeVisible();
    await arrow.click();
    await expect(caret).toBeHidden();
    await page.locator('[data-blok-id="open"]').getByRole('button', { expanded: false }).first().click();
    await expect(caret).toBeVisible();
    await expect.poll(() => standing(page, 5, ['deep'])).toEqual(inPlace(['deep']));
  });

  test('stand on their characters in a right-to-left editor', async ({ page }) => {
    const doc = `rtl-${Date.now()}`;

    await openWithPeople(page, doc, 'rtl');
    await expect.poll(() => standing(page, 5)).toEqual(inPlace());
    expect(await selections(page)).toEqual(EVERY_SELECTION);
  });

  test('stay after a switch to read-only, move there, and stay after the switch back', async ({ page }) => {
    const doc = `view-${Date.now()}`;

    const room = await openWithPeople(page, doc);

    await page.evaluate((name) => window.__collabEditors?.[name].readOnly.toggle(true), NAME);
    // Long enough for a draw: a lost caret goes with the first one after the switch.
    await page.evaluate(() => new Promise((resolve) => {
      setTimeout(resolve, 500);
    }));
    expect(await standing(page, 5)).toEqual(inPlace());
    await sendToRoom(page, doc, room.map((person, index) => caretMessage(person, PLACES[index], 7)));
    await expect.poll(() => standing(page, 7)).toEqual(inPlace());

    await page.evaluate((name) => window.__collabEditors?.[name].readOnly.toggle(false), NAME);
    await expect.poll(() => standing(page, 7)).toEqual(inPlace());
  });
});
