import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from './helpers/exactness';

/**
 * Area UI, part 3: block menu Turn into on blocks that carry children
 * (UI-89, UI-90). The rest of part 3 needs a browser: exact-ui-3.spec.ts.
 */

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined; currentBlock: Block | undefined };
  blockSettings: { open: (block: Block) => Promise<void>; close: () => void };
}

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;

const blockOf = (b: Booted, id: string): Block => {
  const found = mod(b).blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

/** A real press: the gesture starts on pointerdown. */
const press = (el: HTMLElement): void => {
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };

  el.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mousedown', init));
  el.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  el.click();
};

/** Clicks the newest row of that name, so a submenu row wins over a same-named parent. */
const pick = async (name: string): Promise<void> => {
  const row = Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-item-name="${name}"]`)).at(-1);

  if (row === undefined) {
    const shown = Array.from(document.querySelectorAll('[data-blok-item-name]')).map(el => el.getAttribute('data-blok-item-name'));

    throw new Error(`no menu row "${name}"; shown: ${shown.join(',')}`);
  }
  press(row);
  await settle();
};

const turnInto = (b: Booted, id: string, target: string) => async (): Promise<void> => {
  mod(b).blockManager.currentBlock = blockOf(b, id);
  await mod(b).blockSettings.open(blockOf(b, id));
  await settle();
  await pick('convert-to');
  await pick(target);
};

const OUT = P('out', 'outside');
const LI = (id: string, text: string, depth: number, parent?: string, content?: string[]): OutputBlockData => ({
  id,
  type: 'list',
  data: { text, style: 'unordered', ...(depth > 0 ? { depth } : {}) },
  ...(parent === undefined ? {} : { parent }),
  ...(content === undefined ? {} : { content }),
});

const UI89: Record<string, OutputBlockData[]> = {
  top: [LI('x', 'Parent item', 0, undefined, ['x2']), LI('x2', 'Nested item', 1, 'x'), OUT],
  'list-nested': [
    LI('box', 'Outer item', 0, undefined, ['x']),
    LI('x', 'Parent item', 1, 'box', ['x2']),
    LI('x2', 'Nested item', 2, 'x'),
    OUT,
  ],
};

const kids = (parent: string): OutputBlockData[] => [P('k1', 'kid one', parent), P('k2', 'kid two', parent)];

const UI90: Record<string, OutputBlockData[]> = {
  top: [{ id: 'x', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['k1', 'k2'] }, ...kids('x'), OUT],
  'header-toggle': [
    { id: 'x', type: 'header', data: { text: 'Section', level: 2, isToggleable: true, isOpen: true }, content: ['k1', 'k2'] },
    ...kids('x'),
    OUT,
  ],
  column: [
    { id: 'row', type: 'column_list', data: {}, content: ['col', 'col2'] },
    { id: 'col', type: 'column', data: {}, parent: 'row', content: ['x'] },
    { id: 'x', type: 'toggle', data: { text: 'Toggle', isOpen: true }, parent: 'col', content: ['k1', 'k2'] },
    ...kids('x'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['r'] },
    P('r', 'right', 'col2'),
    OUT,
  ],
};

describe('UI part 3: Turn into on a block with children undoes exactly', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks));
    // Diagnosis only: hides the keyboard-navigation highlight to see what else differs.
    if (process.env.UI3_STRIP_NAV === '1') {
      new MutationObserver(records => records.forEach(r => (r.target as HTMLElement).removeAttribute('data-blok-navigation-focused')))
        .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-blok-navigation-focused'] });
    }

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no layout; pointer handlers ask what is under the press.
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  });

  afterEach(async () => {
    if (booted !== undefined) {
      mod(booted).blockSettings.close();
    }
    await booted?.destroy();
    booted = undefined;
    document.body.innerHTML = '';
    Reflect.deleteProperty(document, 'elementFromPoint');
    vi.restoreAllMocks();
  });

  for (const c of Object.keys(UI89)) {
    it(`UI-89 list item with a nested follower to paragraph (${c})`, async () => {
      const b = await boot(UI89[c]);
      const { after } = await expectExactUndo(b, turnInto(b, 'x', 'paragraph'));
      const saved = after.saved as Array<{ id: string; type: string; data: { text?: unknown } }>;

      expect(saved.find(bl => bl.id === 'x')?.type).toBe('paragraph');

      expect(saved.some(bl => bl.type === 'paragraph' && JSON.stringify(bl.data.text).includes('Parent item'))).toBe(true);
    });
  }

  for (const c of Object.keys(UI90)) {
    it(`UI-90 toggle with children to paragraph (${c})`, async () => {
      const b = await boot(UI90[c]);
      const { after } = await expectExactUndo(b, turnInto(b, 'x', 'paragraph'));
      const saved = after.saved as Array<{ id: string; type: string; data: { text?: unknown } }>;

      expect(saved.find(bl => bl.id === 'x')?.type).toBe('paragraph');
      const title = c === 'header-toggle' ? 'Section' : 'Toggle';

      expect(saved.some(bl => bl.type === 'paragraph' && JSON.stringify(bl.data.text).includes(title))).toBe(true);
    });
  }
});
