import type { Page } from '@playwright/test';

import type { Blok, OutputBlockData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { blocksAsHtml } from '../helpers/saved-as-html';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const HOLDER_ID = 'blok';

const createBlok = async (page: Page, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async ({ holder, initialBlocks }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById(holder)?.remove();

    const container = document.createElement('div');

    container.id = holder;
    container.setAttribute('data-blok-testid', holder);
    document.body.appendChild(container);

    const blok = new window.Blok({ holder, data: { blocks: initialBlocks } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { holder: HOLDER_ID, initialBlocks: blocks });
};

/** Own text of every block, read from the DOM: a hidden block still has its text. */
const texts = async (page: Page): Promise<Record<string, string>> => page.evaluate(() => Object.fromEntries(
  Array.from(document.querySelectorAll('[data-blok-id]')).map(holder => {
    const own = Array.from(holder.querySelectorAll('[contenteditable]')).find(element => element.closest('[data-blok-id]') === holder);

    return [holder.getAttribute('data-blok-id') ?? '', own?.textContent ?? ''];
  })
));

const p = (id: string, text: string, parent?: string): OutputBlockData => ({
  id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }),
});

test.describe('sweep G1: paste and typing over a selection', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  /** Id of the one line in `scope` whose own text is exactly `x`. */
  const typedLine = (page: Page, scope: string): Promise<string[]> => page.evaluate(root => Array.from(
    document.querySelectorAll(`[data-blok-id="${root}"] [data-blok-id]`)
  ).filter(holder => {
    const own = Array.from(holder.querySelectorAll('[contenteditable="true"]')).find(element => element.closest('[data-blok-id]') === holder);

    return own?.textContent === 'x';
  }).map(holder => holder.getAttribute('data-blok-id') ?? ''), scope);

  /**
   * Selects `from` and the line after it with Shift+ArrowDown and types a letter.
   * The letter must land in `from` itself: that is the in-place replace path.
   */
  const typeOver = async (page: Page, from: string, next: string, scope: string): Promise<void> => {
    await page.locator(`[data-blok-id="${from}"] [contenteditable="true"]`).first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(page.locator(`[data-blok-id="${from}"]`)).toHaveAttribute('data-blok-selected', 'true');
    await expect(page.locator(`[data-blok-id="${next}"]`)).toHaveAttribute('data-blok-selected', 'true');

    await page.keyboard.type('x');
    await expect.poll(() => typedLine(page, scope)).toEqual([from]);
  };

  /** Redo after the undo: the letter line is back alone, visible. */
  const expectRedone = async (page: Page, from: string, next: string, scope: string): Promise<void> => {
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(() => typedLine(page, scope)).toEqual([from]);
    await expect(page.locator(`[data-blok-id="${next}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-blok-id="${from}"]`)).toBeVisible();
  };

  test('G1-20: typing over a callout\'s selected lines, then one undo brings both lines back with their text, and redo is exact', async ({ page }) => {
    await createBlok(page, [
      { id: 'g1-co', type: 'callout', data: {}, content: ['g1-a', 'g1-b'] },
      p('g1-a', 'alpha', 'g1-co'),
      p('g1-b', 'beta', 'g1-co'),
      p('g1-z', 'zed'),
    ]);

    await typeOver(page, 'g1-a', 'g1-b', 'g1-co');
    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(async () => {
      const after = await texts(page);

      return [after['g1-a'], after['g1-b']];
    }).toEqual(['alpha', 'beta']);
    await expectRedone(page, 'g1-a', 'g1-b', 'g1-co');
  });

  test('G1-21: typing over lines in the active tab, then one undo brings both lines back with their text', async ({ page }) => {
    await createBlok(page, [
      { id: 'g1-tb', type: 'tabs', data: {}, content: ['g1-t1', 'g1-t2'] },
      { id: 'g1-t1', type: 'tab', data: { title: 'Alpha' }, parent: 'g1-tb', content: ['g1-a', 'g1-b'] },
      p('g1-a', 'alpha', 'g1-t1'),
      p('g1-b', 'beta', 'g1-t1'),
      { id: 'g1-t2', type: 'tab', data: { title: 'Beta' }, parent: 'g1-tb', content: ['g1-s'] },
      p('g1-s', 'secret', 'g1-t2'),
      p('g1-z', 'zed'),
    ]);

    await typeOver(page, 'g1-a', 'g1-b', 'g1-t1');
    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(async () => {
      const after = await texts(page);

      return [after['g1-a'], after['g1-b'], after['g1-s']];
    }).toEqual(['alpha', 'beta', 'secret']);
    await expect(page.locator('[data-blok-id="g1-a"]')).toBeVisible();
    await expectRedone(page, 'g1-a', 'g1-b', 'g1-t1');
  });

  test('G1-23: typing over lines in an open row page, then one undo brings both lines back with their text', async ({ page }) => {
    await createBlok(page, [
      {
        id: 'g1-db',
        type: 'database',
        data: {
          title: 'Tasks',
          schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
          views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'], openPagesIn: 'side' }],
          activeViewId: 'v',
        },
        content: ['g1-r1'],
      },
      { id: 'g1-r1', type: 'database-row', parent: 'g1-db', data: { properties: { t: 'Row' }, position: 'a0' }, content: ['g1-b1', 'g1-b2'] },
      p('g1-b1', 'row body', 'g1-r1'),
      p('g1-b2', 'row body two', 'g1-r1'),
      p('g1-z', 'zed'),
    ]);
    await page.locator('[data-row-id="g1-r1"] [data-blok-database-table-open]').first().dispatchEvent('click');
    await expect(page.locator('[data-blok-id="g1-b1"] [contenteditable="true"]').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);

    await typeOver(page, 'g1-b1', 'g1-b2', 'g1-r1');
    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(async () => {
      const after = await texts(page);

      return [after['g1-b1'], after['g1-b2']];
    }).toEqual(['row body', 'row body two']);
    await expect(page.locator('[data-blok-id="g1-b1"]')).toBeVisible();
    await expectRedone(page, 'g1-b1', 'g1-b2', 'g1-r1');
  });

  /** Puts the caret in `code` through the API, pastes `pasted` with real keys, types `y`. */
  const apiPasteIntoCode = async (page: Page, code: string): Promise<boolean | undefined> => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() => navigator.clipboard.writeText('pasted'));
    const placed = await page.evaluate(id => window.blokInstance?.caret.setToBlock(id, 'end'), code);

    await page.keyboard.press('ControlOrMeta+v');
    await page.keyboard.type('y');

    return placed;
  };

  test('G1-26-control: the same API caret and paste on a visible code block edit it', async ({ page }) => {
    await createBlok(page, [
      p('g1-top', 'top'),
      { id: 'g1-code', type: 'code', data: { code: 'let a', language: 'javascript' } },
      p('g1-below', 'below'),
    ]);

    expect(await apiPasteIntoCode(page, 'g1-code')).toBe(true);
    await expect.poll(async () => (await texts(page))['g1-code']).toBe('let apastedy');
  });

  test('G1-26: a line pasted after the API puts the caret in a code block inside a collapsed toggle never edits it while hidden', async ({ page }) => {
    await createBlok(page, [
      p('g1-top', 'top'),
      { id: 'g1-t', type: 'toggle', data: { text: 'Outer' }, content: ['g1-code'] },
      { id: 'g1-code', type: 'code', parent: 'g1-t', data: { code: 'let a', language: 'javascript' } },
      p('g1-below', 'below'),
    ]);
    await expect(page.locator('[data-blok-id="g1-code"]')).toBeHidden();

    const placed = await apiPasteIntoCode(page, 'g1-code');
    const after = await texts(page);
    const codeHidden = await page.locator('[data-blok-id="g1-code"]').isHidden();

    expect({ editedWhileHidden: after['g1-code'] !== 'let a' && codeHidden, placed, code: after['g1-code'], codeHidden, texts: after })
      .toEqual(expect.objectContaining({ editedWhileHidden: false }));
  });

  test('G1-22: typing over a table cell\'s block (Cmd+A twice), then one undo brings its text back, and redo is exact', async ({ page }) => {
    await createBlok(page, [
      p('g1-top', 'top'),
      {
        id: 'g1-tbl',
        type: 'table',
        data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['g1-x1'] }, { blocks: ['g1-x2'] }]] },
        content: ['g1-x1', 'g1-x2'],
      },
      p('g1-x1', 'A', 'g1-tbl'),
      p('g1-x2', 'B', 'g1-tbl'),
      p('g1-z', 'zed'),
    ]);

    await page.locator('[data-blok-id="g1-x1"] [contenteditable="true"]').first().click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('[data-blok-id="g1-x1"]')).toHaveAttribute('data-blok-selected', 'true');

    await page.keyboard.type('x');
    await expect.poll(() => typedLine(page, 'g1-tbl')).toEqual(['g1-x1']);

    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => {
      const after = await texts(page);

      return [after['g1-x1'], after['g1-x2']];
    }).toEqual(['A', 'B']);

    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(() => typedLine(page, 'g1-tbl')).toEqual(['g1-x1']);
    expect((await texts(page))['g1-x2']).toBe('B');
  });

  test('G1-09: pasting two lines at the end of a paragraph with nested lines keeps the document saveable', async ({ page }) => {
    await createBlok(page, [
      { ...p('g1-p', 'para'), content: ['g1-k1', 'g1-k2'] },
      p('g1-k1', 'kid one', 'g1-p'),
      p('g1-k2', 'kid two', 'g1-p'),
      p('g1-z', 'zed'),
    ]);

    await page.locator('[data-blok-id="g1-p"] [contenteditable="true"]').first().click();
    await page.keyboard.press('End');
    await page.evaluate(() => {
      const transfer = new DataTransfer();

      transfer.setData('text/plain', 'one\ntwo');
      (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }));
    });
    await expect.poll(async () => (await texts(page))['g1-p']).toBe('paraone');

    const output = await page.evaluate(async () => {
      try {
        return (await window.blokInstance?.save())?.blocks ?? [];
      } catch (error) {
        return String(error);
      }
    });
    // Saved text is rich text: read it back as HTML.
    const saved = typeof output === 'string'
      ? [output]
      : blocksAsHtml(output).map(block => `${String(block.data.text)}@${block.parent ?? 'root'}`);

    // Where 'two' goes (after the nested lines, or as their first) is still open; save must work either way.
    expect(saved).toEqual(expect.arrayContaining(['paraone@root', 'kid one@g1-p', 'kid two@g1-p', 'zed@root']));
    expect(saved.filter(entry => entry.startsWith('two@'))).toHaveLength(1);
  });
});
