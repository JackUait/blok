import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import type { Block } from '../../../src/components/block';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * Undo exactness: redo must bring back a data key an update added at its
 * default value (checked: true over a missing key, depth: 0, isToggleable: false).
 */

type Fn = (...a: unknown[]) => unknown;
type AnyRecord = Record<string, unknown>;

const bm = (b: Booted): { currentBlock: Block | undefined; getBlockById: (id: string) => Block | undefined } =>
  (b.editor.module as unknown as AnyRecord).blockManager as never;
const api = (b: Booted): Record<string, Fn> => b.editor.blocks as unknown as Record<string, Fn>;

const blockOf = (b: Booted, id: string): Block => {
  const found = bm(b).getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

const holderAnywhere = (b: Booted, id: string): HTMLElement => {
  const inRoot = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  return inRoot ?? holderOf(document.body, id);
};

/** The block's own first editable (code uses plaintext-only), not one of a nested child. */
const editableOf = (b: Booted, id: string): HTMLElement => {
  const holder = holderAnywhere(b, id);
  const own = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable]:not([contenteditable="false"])'))
    .find(el => el.closest('[data-blok-id]') === holder);

  if (own === undefined) {
    throw new Error(`no editable in ${id}`);
  }

  return own;
};

/** Collapsed caret at `offset` characters into `el`, or at its end. */
const placeCaret = (el: HTMLElement, offset: number | 'end'): void => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    texts.push(node as Text);
  }
  const range = document.createRange();
  const total = texts.reduce((sum, t) => sum + t.length, 0);
  const target = offset === 'end' ? total : offset;

  if (texts.length === 0) {
    range.setStart(el, 0);
  } else {
    let left = target;
    const hit = texts.find(t => {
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
};

const KEY_CODES: Record<string, number> = { Enter: 13, Backspace: 8, Delete: 46 };

/** A key the way a user presses it with the caret in block `id`. */
const press = async (b: Booted, id: string, offset: number | 'end', key: string, init: KeyboardEventInit = {}): Promise<void> => {
  const el = editableOf(b, id);

  bm(b).currentBlock = blockOf(b, id);
  el.focus();
  placeCaret(el, offset);
  el.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: KEY_CODES[key], bubbles: true, cancelable: true, ...init }));
  // Tool key handlers are async (toggle, list, convert, merge).
  await settle();
  await settle();
};

const withParent = (blocks: OutputBlockData[], parent: string): OutputBlockData[] =>
  blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));
const topIds = (blocks: OutputBlockData[]): string[] => blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');

const CONTAINERS: Record<string, (kids: OutputBlockData[]) => OutputBlockData[]> = {
  top: kids => [...kids, P('out', 'outside')],
  toggle: kids => [
    { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
};

type SavedBlock = { id: string; type: string; parent?: string; data: AnyRecord };
const saved = (blocks: unknown[]): SavedBlock[] => blocks as SavedBlock[];
const byId = (blocks: unknown[], id: string): SavedBlock | undefined => saved(blocks).find(x => x.id === id);

const L = (id: string, text: string, extra: AnyRecord = {}, parent?: string): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra }, ...(parent === undefined ? {} : { parent }) });
const TODO = (id: string, text: string, checked = false, parent?: string): OutputBlockData =>
  L(id, text, { style: 'checklist', checked }, parent);

const isMac = (): boolean => /Mac/i.test(navigator.platform) || /Mac/i.test(navigator.userAgent);
const MOD: KeyboardEventInit = isMac() ? { metaKey: true } : { ctrlKey: true };
const callout = (id: string, content: string[]): OutputBlockData =>
  ({ id, type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content });
const headerToggle = (id: string, content: string[]): OutputBlockData =>
  ({ id, type: 'header', data: { text: `H ${id}`, level: 2, isToggleable: true, isOpen: true }, content });

describe('undo exactness: redo keeps keys added at their default value', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks));

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('KB-29 Enter on an empty flat-depth list item outdents it with its descendants (top)', async () => {
    const b = await boot([L('a', 'A'), L('b', '', { depth: 1 }), L('c', 'C', { depth: 2 }), P('out', 'outside')]);
    const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Enter'));

    expect(byId(after.saved, 'b')?.data.depth ?? 0).toBe(0);
  });

  for (const ctx of ['top', 'toggle']) {
    it(`KB-30 Cmd/Ctrl+Enter in a to-do toggles its checkbox (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([TODO('t1', 'Task'), P('c2', 'x')]));
      const { after } = await expectExactUndo(b, () => press(b, 't1', 2, 'Enter', MOD));

      expect(byId(after.saved, 't1')?.data.checked).toBe(true);
    });
  }

  // The smallest form of the KB-29/30/54 redo red: no keyboard, one API update.
  it('KB-30 control: blocks.update that adds a key at its default value undoes and redoes exactly (top)', async () => {
    const b = await boot([TODO('t1', 'Task'), P('out', 'outside')]);
    const { after } = await expectExactUndo(b, async () => {
      await api(b).update('t1', { text: 'Task', style: 'checklist', checked: true, depth: 0 });
    });

    expect(byId(after.saved, 't1')?.data.checked).toBe(true);
  });


  it('KB-54 Backspace at a flat-depth list item start decrements depth with descendants (top)', async () => {
    const b = await boot([L('a', 'A'), L('b', 'B', { depth: 1 }), L('c', 'C', { depth: 2 }), P('out', 'outside')]);
    const { after } = await expectExactUndo(b, () => press(b, 'b', 0, 'Backspace'));

    expect(byId(after.saved, 'b')?.data.depth ?? 0).toBe(0);
  });

  describe('CORE-52 toggle heading to plain heading releases children', () => {
    const cases: Array<[string, OutputBlockData[]]> = [
      ['top', [headerToggle('h', ['k1', 'k2']), P('k1', 'one', 'h'), P('k2', 'two', 'h'), P('out', 'out')]],
      ['inside a callout', [callout('o', ['h']), { ...headerToggle('h', ['k1', 'k2']), parent: 'o' }, P('k1', 'one', 'h'), P('k2', 'two', 'h'), P('out', 'out')]],
    ];

    for (const [name, blocks] of cases) {
      it(`CORE-52 children become siblings: ${name}`, async () => {
        const b = await boot(blocks);

        const { after } = await expectExactUndo(b, async () => {
          await api(b).convert('h', 'header', { isToggleable: false });
        });

        expect((after.saved as Array<{ id: string; parent?: string }>).find(x => x.id === 'k1')?.parent).not.toBe('h');
      });
    }
  });
});
