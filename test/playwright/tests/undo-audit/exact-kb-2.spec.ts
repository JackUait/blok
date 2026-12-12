import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * Undo exactness in Chromium, area KB part 2: code-block keys, list
 * select-all Backspace, multi-block to-do toggle (KB-31, KB-32, KB-34, KB-55),
 * and the browser runs of the jsdom reds in test/unit/undo-audit/exact-kb-2.test.ts.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const L = (id: string, text: string, extra: Record<string, unknown> = {}, parent?: string): Saved =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra }, ...(parent === undefined ? {} : { parent }) });
const TODO = (id: string, text: string, parent?: string): Saved => L(id, text, { style: 'checklist', checked: false }, parent);
const CODE = (id: string, code: string): Saved => ({ id, type: 'code', data: { code, language: 'javascript' } });

const withParent = (blocks: Saved[], parent: string): Saved[] =>
  blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));
const topIds = (blocks: Saved[]): string[] => blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');

/** Puts `kids` (blocks with no parent) inside a container, with a root block `out` after it. */
const CONTAINERS: Record<string, (kids: Saved[]) => Saved[]> = {
  top: kids => [...kids, P('out', 'outside')],
  toggle: kids => [
    { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  callout: kids => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  column: kids => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    P('out', 'outside'),
  ],
  'list-nested': kids => [
    { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
};

/** Clicks block `id`'s own editable and puts a collapsed caret `offset` characters in, or at the end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  const holder = page.locator(`[data-blok-id="${id}"]`);
  const own = holder.locator('[contenteditable]:not([contenteditable="false"])').first();

  await own.click();
  await page.evaluate(({ blockId, at }) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable]:not([contenteditable="false"])') ?? [])
      .find(e => e.closest('[data-blok-id]') === h);

    if (el === undefined) {
      throw new Error(`no editable in ${blockId}`);
    }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];

    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      texts.push(n as Text);
    }
    const range = document.createRange();
    const total = texts.reduce((s, t) => s + t.length, 0);
    let left = at === null ? total : at;

    if (texts.length === 0) {
      range.setStart(el, 0);
    } else {
      const hit = texts.find((t) => {
        if (left <= t.length) {
          return true;
        }
        left -= t.length;

        return false;
      }) ?? texts[texts.length - 1];

      range.setStart(hit, Math.min(left, hit.length));
    }
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, { blockId: id, at: offset ?? null });
  await pause(page, 100);
};

const byId = (after: { saved: unknown }, id: string): Saved | undefined => (after.saved as Saved[]).find(x => x.id === id);

test.describe('undo exactness, KB part 2 (Chromium)', () => {
  test('KB-31 Cmd/Ctrl+Enter with three to-dos block-selected toggles each (top)', async ({ page }) => {
    await mountExact(page, [TODO('t1', 'One'), TODO('t2', 'Two'), TODO('t3', 'Three')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 't1');
      // Text, then the current block, then every block.
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('ControlOrMeta+a');
      }
      await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(3);
      await page.keyboard.press('ControlOrMeta+Enter');
    });

    expect(['t1', 't2', 't3'].map(id => byId(after, id)?.data.checked)).toEqual([true, true, true]);
  });

  test('KB-31 Cmd/Ctrl+Enter with three to-dos Shift+ArrowDown-selected toggles each (top)', async ({ page }) => {
    await mountExact(page, [TODO('t1', 'One'), TODO('t2', 'Two'), TODO('t3', 'Three')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 't1');
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Shift+ArrowDown');
      }
      await expect(page.locator('[data-blok-selected="true"]')).toHaveCount(3);
      await page.keyboard.press('ControlOrMeta+Enter');
    });

    expect(['t1', 't2', 't3'].map(id => byId(after, id)?.data.checked)).toEqual([true, true, true]);
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column']) {
    test(`KB-32 Enter between braces in a code block inserts an indented line (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([CODE('code', 'if (x) {}'), P('c2', 'x')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'code', 8);
        await page.keyboard.press('Enter');
      });

      expect(String(byId(after, 'code')?.data.code)).toContain('\n');
    });
  }

  test('KB-34 Tab at a code line start inserts indentation (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([CODE('code', 'let a = 1'), P('c2', 'x')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'code', 0);
      await page.keyboard.press('Tab');
    });

    expect(String(byId(after, 'code')?.data.code)).not.toBe('let a = 1');
  });

  test('KB-34 Shift+Tab on an indented code line removes indentation (top)', async ({ page }) => {
    await mountExact(page, CONTAINERS.top([CODE('code', '\tlet a = 1'), P('c2', 'x')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'code', 4);
      await page.keyboard.press('Shift+Tab');
    });

    expect(byId(after, 'code')?.data.code).toBe('let a = 1');
  });

  for (const ctx of ['top', 'list-nested']) {
    test(`KB-55 Backspace with the whole list item text selected empties it (${ctx})`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([L('c1', 'Item text'), P('c2', 'x')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 'c1');
        await page.keyboard.press('Shift+Home');
        await page.keyboard.press('Backspace');
      });

      expect(JSON.stringify(byId(after, 'c1')?.data)).not.toContain('Item text');
    });
  }

  test('KB-29 Enter on an empty flat-depth list item outdents it (top, Chromium run)', async ({ page }) => {
    await mountExact(page, [L('a', 'A'), L('b', '', { depth: 1 }), L('c', 'C', { depth: 2 }), P('out', 'outside')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'b', 0);
      await page.keyboard.press('Enter');
    });

    expect(byId(after, 'b')?.data.depth ?? 0).toBe(0);
  });

  for (const ctx of ['top', 'toggle', 'list-nested']) {
    test(`KB-30 Cmd/Ctrl+Enter in a to-do toggles its checkbox (${ctx}, Chromium run)`, async ({ page }) => {
      await mountExact(page, CONTAINERS[ctx]([TODO('t1', 'Task'), P('c2', 'x')]));
      const { after } = await expectExactUndoE2E(page, async () => {
        await caretIn(page, 't1', 2);
        await page.keyboard.press('ControlOrMeta+Enter');
      });

      expect(byId(after, 't1')?.data.checked).toBe(true);
    });
  }

  test('KB-54 Backspace at a flat-depth list item start decrements depth (top, Chromium run)', async ({ page }) => {
    await mountExact(page, [L('a', 'A'), L('b', 'B', { depth: 1 }), L('c', 'C', { depth: 2 }), P('out', 'outside')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'b', 0);
      await page.keyboard.press('Backspace');
    });

    expect(byId(after, 'b')?.data.depth ?? 0).toBe(0);
  });
});
