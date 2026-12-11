import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * Undo exactness in Chromium: redo must bring back a data key an update
 * added at its default value (depth: 0, checked, isToggleable: false).
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const L = (id: string, text: string, extra: Record<string, unknown> = {}, parent?: string): Saved =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra }, ...(parent === undefined ? {} : { parent }) });
const TODO = (id: string, text: string, parent?: string): Saved => L(id, text, { style: 'checklist', checked: false }, parent);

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
};
const headerToggle = (id: string, content: string[]): Saved =>
  ({ id, type: 'header', data: { text: `H ${id}`, level: 2, isToggleable: true, isOpen: true }, content });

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

test.describe('undo exactness: redo keeps keys added at their default value (Chromium)', () => {
  test('KB-29 Enter on an empty flat-depth list item outdents it (top, Chromium run)', async ({ page }) => {
    await mountExact(page, [L('a', 'A'), L('b', '', { depth: 1 }), L('c', 'C', { depth: 2 }), P('out', 'outside')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'b', 0);
      await page.keyboard.press('Enter');
    });

    expect(byId(after, 'b')?.data.depth ?? 0).toBe(0);
  });

  for (const ctx of ['top', 'toggle']) {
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

  test('CORE-52 toggle heading to plain heading releases children (browser)', async ({ page }) => {
    await mountExact(page, [headerToggle('h', ['k1', 'k2']), P('k1', 'one', 'h'), P('k2', 'two', 'h'), P('out', 'out')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        await window.blokInstance?.blocks.convert('h', 'header', { isToggleable: false });
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).not.toContain('"parent":"h"');
  });
});
