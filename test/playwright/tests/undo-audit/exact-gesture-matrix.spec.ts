import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * The core keyboard gestures, in every container a block can live in, must
 * undo to the exact previous document and redo to the exact result. Each
 * context holds paragraphs c1 ("first") and c2 ("second") under its container.
 */

type Block = Record<string, unknown>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const kids = (parent?: string): Block[] => [P('c1', 'first', parent), P('c2', 'second', parent)];

const CONTEXTS: Array<{ name: string; blocks: Block[] }> = [
  { name: 'top level', blocks: [P('top', 'anchor'), ...kids()] },
  {
    name: 'toggle',
    blocks: [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2'] }, ...kids('box')],
  },
  {
    name: 'callout',
    blocks: [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'c2'] }, ...kids('box')],
  },
  {
    name: 'column',
    blocks: [
      { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
      { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1', 'c2'] },
      ...kids('box'),
      { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
      P('x', 'right', 'col2'),
    ],
  },
  {
    name: 'tab',
    blocks: [
      { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
      { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['c1', 'c2'] },
      ...kids('box'),
      { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
      P('y', 'beta body', 'tab2'),
    ],
  },
  {
    name: 'nested paragraph',
    blocks: [{ id: 'box', type: 'paragraph', data: { text: 'parent' }, content: ['c1', 'c2'] }, ...kids('box')],
  },
];

const editable = (page: Page, id: string): ReturnType<Page['locator']> =>
  page.locator(`[data-blok-id="${id}"] [contenteditable="true"]`).first();

/** Puts the caret in block `id` at `offset` characters, or at the end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  await editable(page, id).click();
  await page.evaluate(({ blockId, at }) => {
    const el = document.querySelector(`[data-blok-id="${blockId}"] [contenteditable="true"]`);
    const text = el?.firstChild;

    if (el === null || text === null || text === undefined) {
      return;
    }
    const range = document.createRange();
    const length = text.textContent?.length ?? 0;

    range.setStart(text, at === null ? length : Math.min(at, length));
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, { blockId: id, at: offset ?? null });
  await pause(page, 100);
};

interface Gesture {
  name: string;
  /** Markdown shortcuts are two steps by design: the conversion, then the typed marker. */
  steps?: number;
  /** Contexts where the gesture changes nothing by design (no parent to leave, a column edge). */
  skip?: string[];
  run: (page: Page) => Promise<void>;
}

const GESTURES: Gesture[] = [
  { name: 'type at the end', run: async page => { await caretIn(page, 'c1'); await page.keyboard.type(' more'); } },
  { name: 'Enter in the middle splits', run: async page => { await caretIn(page, 'c1', 2); await page.keyboard.press('Enter'); } },
  { name: 'Enter at the end makes a new block', run: async page => { await caretIn(page, 'c2'); await page.keyboard.press('Enter'); } },
  { name: 'Backspace at the start merges up', run: async page => { await caretIn(page, 'c2', 0); await page.keyboard.press('Backspace'); } },
  { name: 'Delete at the end merges down', run: async page => { await caretIn(page, 'c1'); await page.keyboard.press('Delete'); } },
  { name: 'Tab nests under the previous block', run: async page => { await caretIn(page, 'c2', 0); await page.keyboard.press('Tab'); } },
  { name: 'Shift+Tab unnests', skip: ['top level', 'column', 'tab'], run: async page => { await caretIn(page, 'c1', 0); await page.keyboard.press('Shift+Tab'); } },
  { name: '"- " turns the block into a list', steps: 2, run: async page => { await caretIn(page, 'c2', 0); await page.keyboard.type('- '); } },
  { name: '"# " turns the block into a heading', steps: 2, run: async page => { await caretIn(page, 'c2', 0); await page.keyboard.type('# '); } },
  { name: '"> " turns the block into a toggle', steps: 2, run: async page => { await caretIn(page, 'c2', 0); await page.keyboard.type('> '); } },
  {
    name: 'select the whole block text and delete it',
    run: async (page) => {
      await caretIn(page, 'c1');
      await page.keyboard.press('Shift+Home');
      await page.keyboard.press('Backspace');
    },
  },
];

test.describe('keyboard gestures undo exactly in every container', () => {
  for (const ctx of CONTEXTS) {
    test.describe(ctx.name, () => {
      for (const gesture of GESTURES.filter(g => !(g.skip ?? []).includes(ctx.name))) {
        test(gesture.name, async ({ page }) => {
          await mountExact(page, structuredClone(ctx.blocks) as never);
          const { before, after } = await expectExactUndoE2E(page, () => gesture.run(page), { steps: gesture.steps });

          expect(after.saved).not.toEqual(before.saved);
        });
      }
    });
  }
});
