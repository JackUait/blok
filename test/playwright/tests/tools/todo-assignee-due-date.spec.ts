import type { Locator, Page } from '@playwright/test';
import { expect, gotoTestPage, test } from '../helpers/shared-page';
import { ensureBlokBundleBuilt, HOLDER_ID, resetBlok, saveRaw } from './columns-blocks/_helpers';

/**
 * Notion's to-do has an assignee and a due date (measured 2026-12-15): a 62×24 box at
 * the end of the first line, whose buttons show only while the pointer is in it.
 */

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const LONG = 'A long to-do whose text runs over more than one line so that the first line wraps early and the second does not wrap early at all because only the first line is shortened by the box';

const createEditor = async (page: Page, blocks: unknown[], options: { people?: boolean; readOnly?: boolean } = {}): Promise<void> => {
  await resetBlok(page);
  await page.evaluate(async ({ holder, blocks: data, people, readOnly }) => {
    const blok = new window.Blok({
      holder,
      user: { id: 'u-me' },
      readOnly,
      ...(people ? {
        people: {
          list: () => [
            { id: 'u-me', name: 'Jack Uait' },
            { id: 'u-ada', name: 'Ada Lovelace' },
          ],
        },
      } : {}),
      data: { blocks: data },
    });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, blocks, people: options.people ?? true, readOnly: options.readOnly ?? false });
};

const todo = (id: string, data: Record<string, unknown> = {}): unknown => ({ id, type: 'list', data: { text: 'Ship it', style: 'checklist', ...data } });

const box = (page: Page, index = 0): Locator => page.locator('[data-blok-todo-box]').nth(index);
const textOf = (page: Page, index = 0): Locator => page.locator('[data-blok-testid="list-checklist-content"]').nth(index);
const addAssignee = (page: Page): Locator => box(page).getByRole('button', { name: 'Add assignee' });
const addDue = (page: Page): Locator => box(page).getByRole('button', { name: 'Add due date' });

const rect = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number; right: number }> => {
  const found = await locator.boundingBox();

  if (found === null) {
    throw new Error('no box');
  }

  return { ...found, right: found.x + found.width };
};

/** The right end of each text line, from the text's client rects. */
const lineEnds = (text: Locator): Promise<number[]> => text.evaluate((element) => {
  const range = document.createRange();

  range.selectNodeContents(element);
  const ends = new Map<number, number>();

  for (const line of Array.from(range.getClientRects())) {
    const top = Math.round(line.top);

    ends.set(top, Math.max(ends.get(top) ?? 0, line.right));
  }

  return [...ends.entries()].sort((a, b) => a[0] - b[0]).map(([, right]) => right);
});

test.describe('to-do assignee and due date', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 15, 10, 0));
    await gotoTestPage(page);
  });

  test('every to-do reserves a 62×24 box at the end of its first line; bullets do not', async ({ page }) => {
    await createEditor(page, [
      todo('a', { text: '' }),
      todo('b', { text: LONG }),
      { id: 'c', type: 'list', data: { text: 'Bullet', style: 'unordered' } },
      { id: 'p', type: 'paragraph', data: { text: 'Paragraph' } },
    ]);

    await expect(page.locator('[data-blok-todo-box]')).toHaveCount(2);

    const empty = await rect(box(page, 0));
    const emptyText = await rect(textOf(page, 0));

    expect(empty.width).toBe(62);
    expect(empty.height).toBe(24);
    expect(empty.right).toBeCloseTo(emptyText.right, 0);
    expect(empty.y).toBeCloseTo(emptyText.y, 0);
    // The line stays 24px: the box never makes a to-do taller.
    expect(emptyText.height).toBe(24);

    const long = await rect(box(page, 1));
    const ends = await lineEnds(textOf(page, 1));

    expect(ends.length).toBeGreaterThan(1);
    expect(ends[0]).toBeLessThanOrEqual(long.x + 2);
    expect(Math.max(...ends.slice(1))).toBeGreaterThan(long.x + 2);
  });

  test('the Add buttons show only while the pointer is in the box', async ({ page }) => {
    await createEditor(page, [todo('a')]);

    await expect(addAssignee(page)).toBeHidden();
    await expect(addDue(page)).toBeHidden();

    await textOf(page).hover();
    await expect(addDue(page)).toBeHidden();
    await textOf(page).click();
    await expect(addDue(page)).toBeHidden();

    await box(page).hover();
    await expect(addAssignee(page)).toBeVisible();
    await expect(addDue(page)).toBeVisible();

    const outer = await rect(box(page));
    const assignee = await rect(addAssignee(page));
    const due = await rect(addDue(page));

    expect([assignee.width, assignee.height, due.width, due.height]).toEqual([24, 24, 24, 24]);
    expect(outer.right - due.right).toBeCloseTo(6, 0);
    expect(outer.right - assignee.right).toBeCloseTo(36, 0);
    // The box keeps its size: showing the buttons never moves the text.
    expect(outer.width).toBe(62);

    await page.mouse.move(0, 0);
    await expect(addDue(page)).toBeHidden();
  });

  test('without people there is no Add assignee', async ({ page }) => {
    await createEditor(page, [todo('a')], { people: false });
    await box(page).hover();

    await expect(addDue(page)).toBeVisible();
    await expect(addAssignee(page)).toHaveCount(0);
  });

  test('Add due date opens the date picker; a picked day shows as "Dec 24" and saves', async ({ page }) => {
    await createEditor(page, [todo('a')]);
    await box(page).hover();
    await addDue(page).click();

    const picker = page.locator('[data-blok-database-date-editor]');

    await expect(picker).toBeVisible();
    await expect(picker.locator('[data-blok-database-date-remind]')).toHaveCount(0);
    await picker.locator('[data-blok-database-date-day="2026-12-24"]').click();
    await page.keyboard.press('Escape');

    const due = box(page).getByRole('button', { name: 'Due: Dec 24' });

    await expect(due).toHaveText('Dec 24');
    expect((await rect(due)).height).toBe(24);
    expect((await saveRaw(page)).blocks[0].data).toMatchObject({ due: '2026-12-24' });
  });

  test('Add assignee opens the person picker; a picked person shows as an avatar and saves', async ({ page }) => {
    await createEditor(page, [todo('a')]);
    await box(page).hover();
    await addAssignee(page).click();

    const picker = page.locator('[data-blok-database-person-editor]');

    await expect(picker).toBeVisible();
    await picker.getByRole('option', { name: /Ada Lovelace/ }).click();
    await page.keyboard.press('Escape');

    const assignee = box(page).getByRole('button', { name: 'Assignee: Ada Lovelace' });

    await expect(assignee).toBeVisible();
    const button = await rect(assignee);
    const avatar = await rect(assignee.locator('[data-blok-person-initial], [data-blok-person-avatar]').first());

    expect([button.width, button.height]).toEqual([30, 24]);
    expect([avatar.width, avatar.height]).toEqual([18, 18]);
    expect((await saveRaw(page)).blocks[0].data).toMatchObject({ assignees: [{ id: 'u-ada' }] });
  });

  test('set values sit at the right, the assignee before the date, 6px apart', async ({ page }) => {
    await createEditor(page, [todo('a', { assignees: [{ id: 'u-ada' }], due: '2026-12-24' })]);

    const assignee = box(page).getByRole('button', { name: 'Assignee: Ada Lovelace' });
    const due = box(page).getByRole('button', { name: 'Due: Dec 24' });

    await expect(assignee).toBeVisible();
    const a = await rect(assignee);
    const d = await rect(due);
    const outer = await rect(box(page));

    expect(d.x - a.right).toBeCloseTo(6, 0);
    expect(outer.right - d.right).toBeCloseTo(6, 0);

    // Corner rule 3: a 24px control is 6. The avatar is a pill.
    const radius = (locator: Locator): Promise<string> => locator.evaluate((element) => getComputedStyle(element).borderTopLeftRadius);

    expect(await radius(assignee)).toBe('6px');
    expect(await radius(due)).toBe('6px');
    expect(await radius(assignee.locator('[data-blok-person-initial], [data-blok-person-avatar]').first())).toMatch(/^(9px|50%|3\.35544e\+07px|calc\(infinity \* 1px\))$/);

    // The box adds no tint of its own when the block is selected.
    await textOf(page).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(1);
    expect(await box(page).evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  });

  test('a copied to-do pastes back with its assignees and due date; the box stays out of the text', async ({ page }) => {
    await createEditor(page, [todo('a', { assignees: [{ id: 'u-ada' }], due: '2026-12-24' }), { id: 'p', type: 'paragraph', data: { text: 'Under' } }]);
    await expect(box(page).getByRole('button', { name: 'Assignee: Ada Lovelace' })).toBeVisible();
    await textOf(page).click();
    // Cmd/Ctrl+A twice selects the block itself.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(1);
    const plain = await page.evaluate(() => {
      const data = new DataTransfer();

      document.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }));
      (window as unknown as { copied: DataTransfer }).copied = data;

      return data.getData('text/plain');
    });

    expect(plain).not.toMatch(/Dec 24|Add|Assignee/);

    await page.locator('[data-blok-id="p"] [contenteditable="true"]').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.evaluate(() => {
      const data = (window as unknown as { copied: DataTransfer }).copied;

      document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    });

    await expect.poll(async () => (await saveRaw(page)).blocks.filter((block) => block.type === 'list').map((block) => block.data))
      .toEqual([
        expect.objectContaining({ assignees: [{ id: 'u-ada' }], due: '2026-12-24' }),
        expect.objectContaining({ assignees: [{ id: 'u-ada' }], due: '2026-12-24' }),
      ]);
  });

  test('a to-do turned into a bullet drops its assignees and due date', async ({ page }) => {
    await createEditor(page, [todo('a', { assignees: [{ id: 'u-ada' }], due: '2026-12-24' })]);
    await page.evaluate(async () => {
      const blocks = window.blokInstance?.blocks;
      const block = blocks?.getById('a');

      if (blocks === undefined || block === undefined || block === null) {
        throw new Error('no block');
      }
      await blocks.convert('a', 'list', { style: 'unordered' });
    });

    await expect(page.locator('[data-blok-todo-box]')).toHaveCount(0);
    const [saved] = (await saveRaw(page)).blocks;

    expect(saved.data).toMatchObject({ style: 'unordered' });
    expect(saved.data).not.toHaveProperty('assignees');
    expect(saved.data).not.toHaveProperty('due');
  });

  test('read-only shows the set values and never the Add buttons', async ({ page }) => {
    await createEditor(page, [todo('a', { due: '2026-12-24' }), todo('b')], { readOnly: true });

    await expect(box(page).getByRole('button', { name: 'Due: Dec 24' })).toBeDisabled();
    await box(page, 1).hover();
    await expect(page.locator('[data-blok-todo-add]')).toHaveCount(0);
  });

  test('"@" in a to-do hints and sets the due date and the assignee; each undoes in one step', async ({ page }) => {
    await createEditor(page, [todo('a', { text: 'Ship' })]);
    await textOf(page).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' @');

    await expect(page.locator('[data-blok-page-picker-section="date"]')).toContainText('Set due date');
    await expect(page.locator('[data-blok-page-picker-section="people"]')).toContainText('Set assignee');
    await page.getByRole('option', { name: /Today/ }).click();

    await expect(box(page).getByRole('button', { name: 'Due: Dec 15' })).toBeVisible();
    expect((await saveRaw(page)).blocks[0].data).toMatchObject({ due: '2026-12-15' });

    // One undo takes back the mention and the due date together.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(box(page).getByRole('button', { name: 'Due: Dec 15' })).toHaveCount(0);
    await expect(textOf(page).locator('[data-blok-date]')).toHaveCount(0);

    await page.keyboard.press('End');
    await page.keyboard.type('ada');
    await page.getByRole('option', { name: /Ada Lovelace/ }).click();
    await expect(box(page).getByRole('button', { name: 'Assignee: Ada Lovelace' })).toBeVisible();
    expect((await saveRaw(page)).blocks[0].data).toMatchObject({ assignees: [{ id: 'u-ada' }] });

    await page.keyboard.press('ControlOrMeta+z');
    await expect(box(page).getByRole('button', { name: 'Assignee: Ada Lovelace' })).toHaveCount(0);
    await expect(textOf(page).locator('[data-blok-person]')).toHaveCount(0);
  });

  test('"@" outside a to-do sets nothing', async ({ page }) => {
    await createEditor(page, [{ id: 'p', type: 'paragraph', data: { text: 'Note' } }]);
    await page.locator('[data-blok-element-content] [contenteditable="true"]').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' @');

    await expect(page.locator('[data-blok-page-picker-section="date"]')).not.toContainText('Set due date');
  });
});
