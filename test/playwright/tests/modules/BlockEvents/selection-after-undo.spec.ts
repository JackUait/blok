import type { Page } from '@playwright/test';
import type { Blok } from '@/types';
import { ensureBlokBundleBuilt } from '../../helpers/ensure-build';
import { expect, gotoTestPage, test } from '../../helpers/shared-page';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

/** Who puts the new selection where. The last two are Blok's own. */
const SETTERS = [
  'addRange in plain text',
  'setBaseAndExtent in plain text',
  'addRange in a block',
  'setBaseAndExtent in a block',
  'focus on a field',
  'focus on a block, then a caret',
  'caret.setToBlock',
  'caret.focus',
] as const;

const CASES = (['undo', 'redo'] as const).flatMap((direction) =>
  SETTERS.flatMap((setter) => ['at once', 'in a microtask'].map((when) => ({ direction, setter, when }))));

interface Answers {
  /** Whether the page has the new selection. */
  isSet: boolean;
  /** What Blok kept with `selection.save()`, and what the page had: the node's text and the offset. */
  blok: string | null;
  page: string | null;
}

const blocksOnPage = (page: Page): Promise<number> =>
  page.evaluate(() => window.blokInstance?.blocks.getBlocksCount() ?? 0);

/** Three blocks, all of them duplicated and selected. For a redo the duplicate is undone first. */
const prepare = async (page: Page, direction: 'undo' | 'redo'): Promise<void> => {
  await page.evaluate(async () => {
    document.getElementById('undo-selection')?.remove();
    const root = document.createElement('div');

    root.id = 'undo-selection';
    root.innerHTML = '<p data-blok-testid="plain">plain text</p><div contenteditable="true" data-blok-testid="field">field text</div><div data-blok-testid="editor"></div>';
    document.body.append(root);
    window.blokInstance = new window.Blok({
      holder: root.lastElementChild as HTMLElement,
      data: { blocks: ['one', 'two', 'three'].map((text) => ({ id: text, type: 'paragraph', data: { text: `block ${text}` } })) },
      onChange: () => document.dispatchEvent(new Event('told-the-host')),
    });
    await window.blokInstance.isReady;
  });
  // As Blok reads it: Playwright's WebKit says it is a Mac on Linux too.
  const modifier = await page.evaluate(() => (navigator.userAgent.toLowerCase().includes('mac') ? 'Meta' : 'Control'));

  await page.getByText('block two').click();
  for (const key of ['a', 'a', 'a', 'd']) {
    await page.keyboard.press(`${modifier}+${key}`);
  }
  await expect.poll(() => blocksOnPage(page)).toBe(6);
  if (direction === 'redo') {
    await page.keyboard.press(`${modifier}+z`);
    await expect.poll(() => blocksOnPage(page)).toBe(3);
  }
  // The step ends, and its changes are told.
  await page.evaluate(() => new Promise((resolve) => {
    setTimeout(resolve, 700);
  }));
};

/** Undoes or redoes, sets a selection and asks Blok for it, all before a timer can run. */
const answersFor = (page: Page, direction: 'undo' | 'redo', setter: string, when: string): Promise<Answers> =>
  page.evaluate(async ([way, how, moment]) => {
    const blok = window.blokInstance;
    const selection = window.getSelection();
    const textOf = (selector: string): Node => {
      const walker = document.createTreeWalker(document.querySelector(selector) ?? document.body, NodeFilter.SHOW_TEXT);

      return walker.nextNode() ?? document.body;
    };
    const place = (): string | null => {
      const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

      return range === null ? null : `${range.startContainer.textContent} ${range.startOffset}`;
    };
    const addRange = (node: Node): void => {
      const range = document.createRange();

      range.setStart(node, 2);
      range.setEnd(node, 4);
      selection?.removeAllRanges();
      selection?.addRange(range);
    };
    const plain = textOf('[data-blok-testid="plain"]');
    const inBlock = (): Node => textOf('[data-blok-id="two"] [contenteditable="true"]');
    const setters: Record<string, () => unknown> = {
      'addRange in plain text': () => addRange(plain),
      'setBaseAndExtent in plain text': () => selection?.setBaseAndExtent(plain, 4, plain, 1),
      'addRange in a block': () => addRange(inBlock()),
      'setBaseAndExtent in a block': () => selection?.setBaseAndExtent(inBlock(), 1, inBlock(), 4),
      'focus on a field': () => document.querySelector<HTMLElement>('[data-blok-testid="field"]')?.focus(),
      'focus on a block, then a caret': () => {
        document.querySelector<HTMLElement>('[data-blok-id="two"] [contenteditable="true"]')?.focus();
        selection?.collapse(inBlock(), 3);
      },
      'caret.setToBlock': () => blok?.caret.setToBlock('two', 'end'),
      'caret.focus': () => blok?.caret.focus(true),
    };
    const ask = (): Answers => {
      setters[how]();
      blok?.selection.save();
      const onPage = place();

      selection?.removeAllRanges();
      blok?.selection.restore();

      return { isSet: onPage !== null, blok: place(), page: onPage };
    };

    if (way === 'undo') {
      blok?.history.undo();
    } else {
      blok?.history.redo();
    }
    if (moment === 'in a microtask') {
      await Promise.resolve();
    }

    return ask();
  }, [direction, setter, when]);

test.describe('a selection made right after an undo or a redo', () => {
  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  test.beforeEach(async ({ page }) => {
    await gotoTestPage(page);
  });

  for (const { direction, setter, when } of CASES) {
    test(`${direction}, then ${setter} ${when}: Blok knows it`, async ({ page }) => {
      await prepare(page, direction);
      const answers = await answersFor(page, direction, setter, when);

      expect(answers.isSet || setter === 'focus on a field').toBe(true);
      expect(answers.blok).toBe(answers.page);
    });
  }

  for (const direction of ['undo', 'redo'] as const) {
    test(`${direction}, then a selection: the onChange handler gets it`, async ({ page }) => {
      await prepare(page, direction);
      const kept = await page.evaluate((way) => new Promise<string | null>((resolve) => {
        const blok = window.blokInstance;
        const plain = document.querySelector('[data-blok-testid="plain"]')?.firstChild;
        const selection = window.getSelection();
        const ask = (): void => {
          blok?.selection.save();
          selection?.removeAllRanges();
          blok?.selection.restore();
          resolve(selection !== null && selection.rangeCount > 0 ? `${selection.getRangeAt(0).startContainer.textContent}` : null);
        };

        if (way === 'undo') {
          blok?.history.undo();
        } else {
          blok?.history.redo();
        }
        if (plain !== null && plain !== undefined) {
          selection?.setBaseAndExtent(plain, 1, plain, 4);
        }
        document.addEventListener('told-the-host', ask, { once: true });
        blok?.blocks.insert('paragraph', { text: 'new' }, undefined, undefined, false);
      }), direction);

      expect(kept).toBe('plain text');
    });
  }
});
