import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause } from '../helpers/undo-exactness';

/**
 * Undo exactness in Chromium for list items nested under a list item: moves,
 * merges, deletes, typing and Enter. Their depth comes from the parent.
 */

type Saved = { id?: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };
type Api = Record<string, (...args: unknown[]) => unknown>;

const P = (id: string, text: string, parent?: string): Saved =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const L = (id: string, text: string, extra: Record<string, unknown> = {}, parent?: string, content?: string[]): Saved =>
  ({
    id,
    type: 'list',
    data: { text, style: 'unordered', ...extra },
    ...(parent === undefined ? {} : { parent }),
    ...(content === undefined ? {} : { content }),
  });

/** `kids` under a list item, with a root paragraph after it. */
const underList = (kids: Saved[]): Saved[] => [
  L('box', 'Item', {}, undefined, kids.map(kid => kid.id ?? '')),
  ...kids.map(kid => ({ ...kid, parent: 'box' })),
  P('out', 'outside'),
];

const mount = (page: Page, blocks: Saved[]): Promise<void> => mountExact(page, blocks);

/** Clicks block `id`'s own editable and puts a collapsed caret `offset` characters in, or at the end. */
const caretIn = async (page: Page, id: string, offset?: number): Promise<void> => {
  const holder = page.locator(`[data-blok-id="${id}"]`);

  await holder.locator('[contenteditable="true"], [contenteditable="plaintext-only"]').first().click();
  await page.evaluate(({ blockId, at }) => {
    const h = document.querySelector(`[data-blok-id="${blockId}"]`);
    const el = Array.from(h?.querySelectorAll<HTMLElement>('[contenteditable="true"], [contenteditable="plaintext-only"]') ?? [])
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

const savedOf = (after: { saved: unknown }): Saved[] => after.saved as Saved[];
const byId = (after: { saved: unknown }, id: string): Saved | undefined => savedOf(after).find(x => x.id === id);

const moveOut = async (page: Page, id: string, position: unknown): Promise<void> => {
  await page.evaluate(({ blockId, at }) => {
    (window.blokInstance?.blocks as unknown as Api).moveTo(blockId, { parentId: null, position: at });
  }, { blockId: id, at: position });
};

test.describe('undo exactness: list items nested under a list item (Chromium)', () => {
  test('API-23 moveTo a nested list item out to the root (list-nested)', async ({ page }) => {
    await mount(page, [L('l1', 'Level one', {}, undefined, ['l2']), L('l2', 'Level two', { depth: 1 }, 'l1'), P('out', 'outside')]);
    const { after } = await expectExactUndoE2E(page, () => moveOut(page, 'l2', 'end'), { via: 'api' });

    expect(after.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'l2', parent: null })]));
  });

  for (const withDepth of [true, false]) {
    test(`API-91 useBlocks.unnest of a nested list item (list-nested${withDepth ? '' : ', loaded without depth'})`, async ({ page }) => {
      const depth = withDepth ? { depth: 1 } : {};

      await mount(page, [
        L('box', 'item', {}, undefined, ['c1', 'c2']),
        L('c1', 'first', depth, 'box'),
        L('c2', 'second', depth, 'box'),
        P('out', 'outside'),
      ]);
      // What useBlocks.unnest does (blocks-api.ts unnest).
      const { after } = await expectExactUndoE2E(page, () => moveOut(page, 'c1', { after: 'box' }), { via: 'api' });

      expect(byId(after, 'c1')?.parent).toBeUndefined();
    });
  }

  test('API-63 agent text.insert on a nested list item loaded without depth (Chromium)', async ({ page }) => {
    await mount(page, [L('l0', 'parent', {}, undefined, ['c1']), L('c1', 'first', {}, 'l0'), P('out', 'outside')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      const ok = await page.evaluate(async () => {
        const agent = (window.blokInstance as unknown as {
          agent: { begin: (o: unknown) => { execute: (b: unknown) => Promise<{ ok: boolean }>; end: () => void } };
        }).agent;
        const turn = agent.begin({ agent: { id: 'bot', name: 'Bot' } });
        const result = await turn.execute({ commands: [{ name: 'text.insert', args: { id: 'c1', at: 0, text: 'pre ' } }] });

        turn.end();

        return result.ok;
      });

      expect(ok).toBe(true);
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).toContain('pre first');
  });

  test('CORE-29 delete a list item with nested items (browser)', async ({ page }) => {
    await mount(page, [L('box', 'parent', {}, undefined, ['c1', 'c2']), L('c1', 'one', {}, 'box'), L('c2', 'two', {}, 'box'), P('out', 'out')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        const blok = window.blokInstance;

        await blok?.blocks.delete(blok.blocks.getBlockIndex('box'));
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).not.toContain('"id":"box"');
  });

  test('CORE-59 merge a list item with a nested child, in Chromium (list-nested)', async ({ page }) => {
    await mount(page, [L('a', 'Alpha'), L('b', 'Beta', {}, undefined, ['k']), L('k', 'kid', {}, 'b'), P('out', 'outside')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        const m = (window.blokInstance as unknown as {
          module: {
            blockManager: { getBlockById: (id: string) => unknown; mergeBlocks: (a: unknown, b: unknown) => Promise<void> };
            yjsManager: { beginGesture: (k: string) => void };
          };
        }).module;

        m.yjsManager.beginGesture('discrete');
        await m.blockManager.mergeBlocks(m.blockManager.getBlockById('a'), m.blockManager.getBlockById('b'));
      });
    }, { via: 'api' });

    expect(byId(after, 'k')?.parent).toBe('a');
  });

  test('CORE-67 typing in a block (list-nested)', async ({ page }) => {
    await mount(page, [L('p', 'Parent', {}, undefined, ['a']), L('a', 'one', {}, 'p'), P('out', 'outside')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'a', 3);
      await page.keyboard.type(' more');
    });

    expect(JSON.stringify(after.saved)).toContain('one more');
  });

  test('KB-2 type into a list item (list-nested)', async ({ page }) => {
    await mount(page, underList([L('c1', 'Item'), P('c2', 'two')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c1');
      await page.keyboard.type('xyz');
    });

    expect(JSON.stringify(after.saved)).toContain('xyz');
  });

  test('KB-25 Enter in the middle of a Tab-nested ordered list item (list-nested, Chromium run)', async ({ page }) => {
    const O = (id: string, text: string): Saved => L(id, text, { style: 'ordered' }, 'l0');

    await mount(page, [
      L('l0', 'Parent', { style: 'ordered' }, undefined, ['l1', 'l2', 'l3']),
      O('l1', 'A'),
      O('l2', 'BC'),
      O('l3', 'D'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'l2', 1);
      await page.keyboard.press('Enter');
    });

    expect(JSON.stringify(after.saved)).toContain('"text":"C"');
  });

  test('KB-28 Enter on an empty Tab-nested list item outdents it (list-nested, Chromium run)', async ({ page }) => {
    await mount(page, [L('a', 'A', {}, undefined, ['b']), L('b', '', { depth: 1 }, 'a'), P('out', 'outside')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'b', 0);
      await page.keyboard.press('Enter');
    });

    expect(byId(after, 'b')?.parent).toBeUndefined();
  });

  test('KB-30 Cmd/Ctrl+Enter in a to-do toggles its checkbox (list-nested, Chromium run)', async ({ page }) => {
    await mount(page, underList([L('t1', 'Task', { style: 'checklist', checked: false }), P('c2', 'x')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 't1', 2);
      await page.keyboard.press('ControlOrMeta+Enter');
    });

    expect(byId(after, 't1')?.data.checked).toBe(true);
  });

  test('KB-55 Backspace with the whole list item text selected empties it (list-nested)', async ({ page }) => {
    await mount(page, underList([L('c1', 'Item text'), P('c2', 'x')]));
    const { after } = await expectExactUndoE2E(page, async () => {
      await caretIn(page, 'c1');
      await page.keyboard.press('Shift+Home');
      await page.keyboard.press('Backspace');
    });

    expect(JSON.stringify(byId(after, 'c1')?.data)).not.toContain('Item text');
  });
});
