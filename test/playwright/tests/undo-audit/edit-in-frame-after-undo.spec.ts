/**
 * An edit in the frame right after an undo is a step of its own.
 *
 * Until the next frame the editor takes DOM changes for its own rewrite. Most
 * edits fire no beforeinput, so nothing told them from it.
 * The tests hold that frame open so the race is exact.
 */
import type { Page } from '@playwright/test';

import type { Blok, OutputData } from '@/types';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { modKey } from '../helpers/mod-key';
import { expect, gotoTestPage, test } from '../helpers/shared-page';

// Longer than the typing window, so the next key opens a new step.
const CAPTURE_GAP_MS = 800;

declare global {
  interface Window {
    blokInstance?: Blok;
    heldFrames?: FrameRequestCallback[];
    realRaf?: typeof window.requestAnimationFrame;
  }
}

test.beforeAll(() => {
  ensureBlokBundleBuilt();
});

const BLOCKS: OutputData['blocks'] = [
  ...['a', 'b', 'c'].map((id) => ({ id, type: 'paragraph', data: { text: `Text ${id}` } })),
  { id: 'todo', type: 'list', data: { text: 'Task', style: 'checklist', checked: false } },
  { id: 'empty', type: 'paragraph', data: { text: '' } },
  { id: 'last', type: 'paragraph', data: { text: 'Last' } },
  { id: 'joined', type: 'paragraph', data: { text: 'Joined' } },
];

const gap = (page: Page): Promise<void> => page.evaluate((ms) => new Promise<void>((resolve) => {
  window.setTimeout(resolve, ms);
}), CAPTURE_GAP_MS);

const field = (page: Page, id: string): ReturnType<Page['locator']> => page.locator(`[data-blok-id="${id}"] [contenteditable]`);

/** Select the text of a block, or put the caret at its end. */
const select = (page: Page, id: string, collapse: boolean): Promise<void> => field(page, id).evaluate((element: HTMLElement, toEnd) => {
  element.focus();
  const selection = window.getSelection();

  selection?.selectAllChildren(element);
  if (toEnd) {
    selection?.collapseToEnd();
  }
}, collapse);

/**
 * What came right before the edit. An undone letter holds only its own block; an undone new
 * line and a join of two blocks hold the whole page.
 */
type Before = 'an undone letter' | 'an undone new line' | 'a join of two blocks';

/** Do it, and hold the frame that follows. */
const holdFrameAfter = async (page: Page, before: Before): Promise<void> => {
  await gotoTestPage(page);
  await page.evaluate(async (blocks) => {
    await window.blokInstance?.destroy?.();
    window.blokInstance = undefined;
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder: 'blok', data: { blocks } });
    await window.blokInstance.isReady;
  }, BLOCKS);
  await field(page, 'a').click();
  if (before === 'a join of two blocks') {
    await select(page, 'joined', true);
    await page.keyboard.press('Home');
  } else {
    await select(page, 'a', true);
    await page.keyboard.press(before === 'an undone letter' ? 'x' : 'Enter');
  }
  await gap(page);
  await page.evaluate(() => {
    window.heldFrames = [];
    window.realRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
      window.heldFrames?.push(callback);

      return 0;
    };
  });
  await page.keyboard.press(before === 'a join of two blocks' ? 'Backspace' : `${await modKey(page)}+z`);
};

const releaseFrame = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    if (window.realRaf !== undefined) {
      window.requestAnimationFrame = window.realRaf;
    }
    window.heldFrames?.splice(0).forEach((callback) => callback(performance.now()));
  });
  await gap(page);
};

const saved = (page: Page): Promise<string> => page.evaluate(async () => JSON.stringify((await window.blokInstance?.save())?.blocks.map(({ id, type, data }) => [id, type, data])));

const press = async (page: Page, key: string): Promise<void> => {
  await page.keyboard.press(key);
  await gap(page);
};

/** Send the clipboard event a browser sends, with this content. */
const send = (page: Page, id: string, type: 'paste' | 'cut', html = ''): Promise<void> => field(page, id).evaluate((element, [name, content]) => {
  const clipboardData = new DataTransfer();

  if (content !== '') {
    clipboardData.setData('text/html', content);
    clipboardData.setData('text/plain', content.replace(/<[^>]+>/g, ' '));
  }
  const event = new ClipboardEvent(name, { bubbles: true, cancelable: true });

  // Firefox drops the data given to the constructor.
  Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  element.dispatchEvent(event);
}, [type, html] as const);

/** An edit the browser makes itself: it sends the event, then changes the text. */
const browserEdit = async (page: Page, id: string, inputType: string): Promise<void> => {
  await select(page, id, false);
  await field(page, id).evaluate((element, type) => {
    const init = { bubbles: true, cancelable: true, inputType: type, data: 'Fixed' };

    if (element.dispatchEvent(new InputEvent('beforeinput', init))) {
      element.replaceChildren('Fixed');
      element.dispatchEvent(new InputEvent('input', init));
    }
  }, inputType);
};

type Edit = [name: string, run: (page: Page, id: string) => Promise<unknown>];

const IN_TEXT: Edit[] = [
  ['a paste of one line', async (page, id) => {
    await select(page, id, true);
    await send(page, id, 'paste', '<p>One</p>');
  }],
  ['a paste of two lines', async (page, id) => {
    await select(page, id, true);
    await send(page, id, 'paste', '<p>One</p><p>Two</p>');
  }],
  ['a drop of text', (page, id) => browserEdit(page, id, 'insertFromDrop')],
  ['a cut', async (page, id) => {
    await select(page, id, false);
    await send(page, id, 'cut');
  }],
  ['a mark shortcut', async (page, id) => {
    await select(page, id, false);
    await page.keyboard.press(`${await modKey(page)}+b`);
  }],
  ['a spelling replacement', (page, id) => browserEdit(page, id, 'insertReplacementText')],
  ['text an extension writes with only an input event', async (page, id) => {
    await select(page, id, false);
    await field(page, id).evaluate((element) => {
      element.replaceChildren('Fixed');
      element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    });
  }],
  ['an update through the API', (page, id) => page.evaluate(async (blockId) => {
    await window.blokInstance?.blocks.update(blockId, { text: 'From the host' });
  }, id)],
];

const ELSEWHERE: Edit[] = [
  ['a click on a checkbox', (page) => page.locator('[data-blok-id="todo"]').getByRole('checkbox').evaluate((box: HTMLElement) => box.click())],
  ['a click in the text toolbar', async (page) => {
    await select(page, 'b', false);
    await page.getByRole('menuitemcheckbox', { name: 'Bold', exact: true }).click();
  }],
  ['a click in the block menu', async (page) => {
    await select(page, 'b', true);
    await page.keyboard.press(`${await modKey(page)}+/`);
    await page.getByRole('menuitem').filter({ hasText: 'Duplicate' }).click();
  }],
  ['a markdown shortcut', async (page) => {
    await select(page, 'empty', true);
    await page.keyboard.type('# ');
  }],
  ['a pick in the slash menu', async (page) => {
    await select(page, 'empty', true);
    await page.keyboard.type('/quote');
    await page.keyboard.press('Enter');
  }],
  ['a block shortcut on selected blocks', async (page) => {
    await select(page, 'b', true);
    await page.keyboard.press('Escape');
    await page.keyboard.press(`${await modKey(page)}+d`);
  }],
  ['an insert through the API', (page) => page.evaluate(() => {
    window.blokInstance?.blocks.insert('paragraph', { text: 'From the host' }, undefined, 1);
  })],
];

/** Undo until the page is as `before`, six times at most, then redo as often. */
const undoAndRedo = async (page: Page, before: string): Promise<{ undone: string[]; redone: string[] }> => {
  const mod = await modKey(page);
  const undone = [await saved(page)];
  const redone: string[] = [];

  while (undone.length < 6 && undone[undone.length - 1] !== before) {
    await press(page, `${mod}+z`);
    undone.push(await saved(page));
  }
  redone.push(undone[undone.length - 1]);
  while (redone.length < undone.length) {
    await press(page, `${mod}+Shift+z`);
    redone.push(await saved(page));
  }

  return { undone, redone };
};

const CASES: Array<{ name: string; before: Before; run: Edit[1]; id: string }> = [
  ...IN_TEXT.flatMap(([name, run]) => [
    { name: `${name} in the same block`, before: 'an undone letter' as const, run, id: 'a' },
    { name: `${name} in another block`, before: 'an undone new line' as const, run, id: 'b' },
  ]),
  ...ELSEWHERE.map(([name, run]) => ({ name, before: 'an undone new line' as const, run, id: '' })),
  { name: `${IN_TEXT[1][0]} in another block`, before: 'a join of two blocks', run: IN_TEXT[1][1], id: 'b' },
];

test.describe('an edit in the frame right after a change of the document', () => {
  for (const { name, before, run, id } of CASES) {
    test(`${name}, after ${before}, is a step`, async ({ page }) => {
      await holdFrameAfter(page, before);
      const start = await saved(page);

      await run(page, id);
      await releaseFrame(page);
      const { undone, redone } = await undoAndRedo(page, start);

      expect(undone[0]).not.toBe(start);
      expect(undone[undone.length - 1]).toBe(start);
      expect(redone.reverse()).toEqual(undone);
    });
  }
});
