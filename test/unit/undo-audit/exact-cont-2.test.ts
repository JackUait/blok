import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Callout } from '../../../src/tools';
import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * Area CONT, part 2 (jsdom half): quote size, list data writes and callout
 * color, emoji, insert and convert, in the containers each can live in.
 */

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined; currentBlock: Block | undefined };
  blockSettings: { open: (block: Block) => Promise<void>; close: () => void };
  blockSelection: { selectBlock: (block: Block) => void; adoptSelectionIntoNavigationMode: () => boolean };
}

type Api = Record<string, (...args: unknown[]) => unknown>;

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;
const api = (b: Booted): Api => b.editor.blocks as unknown as Api;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> => await api(b)[method](...args);

const blockOf = (b: Booted, id: string): Block => {
  const found = mod(b).blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

/** A real press: the gesture starts on pointerdown, and mousedown clears the block selection. */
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

const openMenu = async (b: Booted, id: string): Promise<void> => {
  mod(b).blockManager.currentBlock = blockOf(b, id);
  await mod(b).blockSettings.open(blockOf(b, id));
  await settle();
};

/** Undo of a menu step selects the block in navigation mode; start from that state too. */
const escapeSelect = async (b: Booted, id: string): Promise<void> => {
  mod(b).blockSelection.selectBlock(blockOf(b, id));
  mod(b).blockSelection.adoptSelectionIntoNavigationMode();
  await settle();
};

/** The block's own control matching `selector`, not one inside a nested child. */
const ownControl = (b: Booted, id: string, selector: string): HTMLElement => {
  const holder = holderOf(b.root, id);
  const el = Array.from(holder.querySelectorAll<HTMLElement>(selector)).find(c => c.closest('[data-blok-id]') === holder);

  if (el === undefined) {
    throw new Error(`no ${selector} in ${id}`);
  }

  return el;
};

const L = (id: string, text: string, extra: Record<string, unknown> = {}, parent?: string): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...extra }, ...(parent === undefined ? {} : { parent }) });

const OUT = P('out', 'outside');

/** Puts `blocks` (roots get the parent) inside the container `ctx`, with a root block `out` after. */
const place = (ctx: string, blocks: OutputBlockData[]): OutputBlockData[] => {
  const rootIds = blocks.filter(bl => bl.parent === undefined).map(bl => bl.id as string);
  const inBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'box' } : bl));

  switch (ctx) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: rootIds }, ...inBox, OUT];
    case 'list-nested':
      return [{ id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: rootIds }, ...inBox, OUT];
    // As Blok itself saves a nested list item: with its depth written out.
    case 'list-nested-saved':
      return [
        { id: 'box', type: 'list', data: { text: 'Item', style: 'unordered' }, content: rootIds },
        ...inBox.map(bl => (bl.type === 'list' && bl.parent === 'box' && bl.data.depth === undefined ? { ...bl, data: { ...bl.data, depth: 1 } } : bl)),
        OUT,
      ];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: rootIds },
        ...inBox,
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: rootIds },
        ...inBox,
        { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        OUT,
      ];
    case 'table-cell': {
      const tableInBox = blocks.map(bl => (bl.parent === undefined ? { ...bl, parent: 'tbl' } : bl));
      const others = [P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl')];
      const content = [
        [{ blocks: rootIds, id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ];

      return [
        P('before', 'before'),
        {
          id: 'tbl',
          type: 'table',
          data: { withHeadings: false, withHeadingColumn: false, content },
          content: [...rootIds, ...others.map(o => o.id as string)],
        },
        ...tableInBox,
        ...others,
        OUT,
      ];
    }
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

/** The container id children land in, null at the root. */
const parentIn = (ctx: string): string | null => (ctx === 'top' ? null : 'box');

const dataOf = (after: { saved: unknown[] }, id: string): Record<string, unknown> => {
  const found = (after.saved as Array<{ id: string; data: Record<string, unknown> }>).find(bl => bl.id === id);

  if (found === undefined) {
    throw new Error(`no saved block ${id}`);
  }

  return found.data;
};

const savedOf = (after: { saved: unknown[] }): Array<{ id: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] }> =>
  after.saved as Array<{ id: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] }>;

const FIVE = ['top', 'toggle', 'callout', 'column', 'tab'];

const CALLOUT = (emoji = '💡'): OutputBlockData[] => [
  { id: 'co', type: 'callout', data: { emoji, textColor: null, backgroundColor: null }, content: ['ck'] },
  P('ck', 'body', 'co'),
];

const emojiConfig = (emoji: string): Record<string, unknown> => ({
  tools: { ...ALL_TOOLS, callout: { class: Callout, config: { emojiPicker: (cb: (e: string) => void) => cb(emoji) } } },
});

describe('undo exactness: CONT part 2 (jsdom)', () => {
  let booted: Booted | null = null;
  const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');

  const boot = async (blocks: OutputBlockData[], config: Record<string, unknown> = {}): Promise<Booted> => {
    booted = await bootExact(blocks, config);

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    // jsdom has none; a press on a menu row reaches the rectangle selection.
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    window.localStorage.clear();
    Reflect.deleteProperty(document, 'elementFromPoint');
    if (originalMatchMedia === undefined) {
      Reflect.deleteProperty(window, 'matchMedia');
    } else {
      Object.defineProperty(window, 'matchMedia', originalMatchMedia);
    }
    vi.restoreAllMocks();
  });

  /**
   * jsdom never fires animationend, so the emoji swap's ghost of the old emoji
   * would stay in the button forever. Reduced motion skips the swap animation.
   */
  const reduceMotion = (): void => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
  };

  for (const ctx of FIVE) {
    it(`CONT-35 quote size Default to Large from the block menu [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'q', type: 'quote', data: { text: 'Said', size: 'default' } }]));

      await escapeSelect(b, 'q');
      const { after } = await expectExactUndo(b, async () => {
        await openMenu(b, 'q');
        await pick('quote-size');
        await pick('quote-size-large');
      });

      expect(dataOf(after, 'q').size).toBe('large');
    });
  }

  it('CONT-35 quote size Large to Default from the block menu [top]', async () => {
    const b = await boot(place('top', [{ id: 'q', type: 'quote', data: { text: 'Said', size: 'large' } }]));

    await escapeSelect(b, 'q');
    const { after } = await expectExactUndo(b, async () => {
      await openMenu(b, 'q');
      await pick('quote-size');
      await pick('quote-size-default');
    });

    expect(dataOf(after, 'q').size).toBe('default');
  });

  for (const ctx of ['top', 'column']) {
    it(`CONT-39 api blocks.update quote size large [${ctx}]`, async () => {
      const b = await boot(place(ctx, [{ id: 'q', type: 'quote', data: { text: 'Said', size: 'default' } }]));
      const { after } = await expectExactUndo(b, () => call(b, 'update', 'q', { size: 'large' }));

      expect(dataOf(after, 'q').size).toBe('large');
    });
  }

  for (const ctx of ['top', 'list-nested', 'list-nested-saved', 'toggle', 'callout', 'column', 'tab', 'table-cell']) {
    it(`CONT-40 click a checklist checkbox [${ctx}]`, async () => {
      const b = await boot(place(ctx, [L('l', 'Task', { style: 'checklist' })]));
      const { after } = await expectExactUndo(b, () => {
        const box = ownControl(b, 'l', 'input[type="checkbox"]');

        box.click();
      });

      expect(dataOf(after, 'l').checked).toBe(true);
    });
  }

  for (const ctx of ['top', 'list-nested', 'list-nested-saved', 'column']) {
    it(`CONT-55 convert bulleted depth item to numbered [${ctx}]`, async () => {
      const depth = ctx === 'top' ? { depth: 1 } : {};
      const b = await boot(place(ctx, [L('l0', 'zero'), L('l', 'one', depth)]));
      const { after } = await expectExactUndo(b, () => call(b, 'convert', 'l', 'list', { style: 'ordered' }));

      expect(dataOf(after, 'l').style).toBe('ordered');
    });
  }

  it('CONT-55 convert checked to-do to numbered keeps depth [top]', async () => {
    const b = await boot(place('top', [L('l0', 'zero'), L('l', 'one', { style: 'checklist', checked: true, depth: 1 })]));
    const { after } = await expectExactUndo(b, () => call(b, 'convert', 'l', 'list', { style: 'ordered' }));

    expect(dataOf(after, 'l').style).toBe('ordered');
  });

  it('CONT-55 convert numbered to to-do [top]', async () => {
    const b = await boot(place('top', [L('l0', 'zero', { style: 'ordered' }), L('l', 'one', { style: 'ordered', depth: 1 })]));
    const { after } = await expectExactUndo(b, () => call(b, 'convert', 'l', 'list', { style: 'checklist' }));

    expect(dataOf(after, 'l').style).toBe('checklist');
  });

  const UPDATES: Array<{ name: string; first: Record<string, unknown>; change: Record<string, unknown>; key: string; want: unknown }> = [
    { name: 'start 5', first: { style: 'ordered' }, change: { start: 5 }, key: 'start', want: 5 },
    { name: 'checked true', first: { style: 'checklist' }, change: { checked: true }, key: 'checked', want: true },
    { name: 'depth 2', first: {}, change: { depth: 2 }, key: 'depth', want: 2 },
    { name: 'style ordered', first: {}, change: { style: 'ordered' }, key: 'style', want: 'ordered' },
  ];

  for (const ctx of ['top', 'list-nested', 'list-nested-saved']) {
    for (const u of UPDATES) {
      it(`CONT-56 api blocks.update list ${u.name} [${ctx}]`, async () => {
        const b = await boot(place(ctx, [L('l0', 'zero', u.first), L('l', 'one', u.first)]));
        const { after } = await expectExactUndo(b, () => call(b, 'update', 'l', u.change));

        // A structurally nested item takes its depth from the tree (list/index.ts reconcileDepthFromStructure).
        const want = u.key === 'depth' && ctx !== 'top' ? 1 : u.want;

        expect(dataOf(after, 'l')[u.key]).toEqual(want);
      });
    }
  }

  for (const ctx of FIVE) {
    it(`CONT-59 callout background color from the block menu [${ctx}]`, async () => {
      const b = await boot(place(ctx, CALLOUT()));

      await escapeSelect(b, 'co');
      const { after } = await expectExactUndo(b, async () => {
        await openMenu(b, 'co');
        await pick('callout-color');
        const swatch = document.querySelector<HTMLElement>('[data-blok-testid="callout-color-swatch-background-color-red"]');

        if (swatch === null) {
          throw new Error('no red background swatch');
        }
        press(swatch);
        await settle();
      });

      expect(dataOf(after, 'co').backgroundColor).toBe('red');
    });
  }

  it('CONT-59 callout text color from the block menu [top]', async () => {
    const b = await boot(place('top', CALLOUT()));

    await escapeSelect(b, 'co');
    const { after } = await expectExactUndo(b, async () => {
      await openMenu(b, 'co');
      await pick('callout-color');
      const swatch = document.querySelector<HTMLElement>('[data-blok-testid="callout-color-swatch-color-red"]');

      if (swatch === null) {
        throw new Error('no red text swatch');
      }
      press(swatch);
      await settle();
    });

    expect(dataOf(after, 'co').textColor).toBe('red');
  });

  for (const ctx of FIVE) {
    it(`CONT-60 callout emoji pick from the emoji button [${ctx}]`, async () => {
      reduceMotion();
      const b = await boot(place(ctx, CALLOUT()), emojiConfig('🔥'));
      const { after } = await expectExactUndo(b, () => {
        press(ownControl(b, 'co', '[data-blok-testid="callout-emoji-btn"]'));
      });

      expect(dataOf(after, 'co').emoji).toBe('🔥');
    });
  }

  for (const ctx of ['top', 'column']) {
    it(`CONT-61 callout emoji removed [${ctx}]`, async () => {
      reduceMotion();
      const b = await boot(place(ctx, CALLOUT()), emojiConfig(''));
      const { after } = await expectExactUndo(b, () => {
        press(ownControl(b, 'co', '[data-blok-testid="callout-emoji-btn"]'));
      });

      expect(dataOf(after, 'co').emoji).toBe('');
    });
  }

  for (const ctx of ['top', 'column', 'tab']) {
    it(`CONT-63 api insertAt callout seeds its body in one step [${ctx}]`, async () => {
      const b = await boot(place(ctx, [P('p', 'para')]));
      const { after } = await expectExactUndo(b, () =>
        call(b, 'insertAt', 'callout', {}, { parentId: parentIn(ctx), position: { after: 'p' }, id: 'nc' }));
      const kids = savedOf(after).filter(bl => bl.parent === 'nc');

      expect(kids).toHaveLength(1);
    });
  }

  it('CONT-63 api insert callout seeds its body in one step [top]', async () => {
    const b = await boot(place('top', [P('p', 'para')]));
    const { after } = await expectExactUndo(b, () => call(b, 'insert', 'callout'));
    const callout = savedOf(after).find(bl => bl.type === 'callout');

    expect(callout?.content).toHaveLength(1);
  });

  it('CONT-64 loading a bodyless callout seeds a body and adds no undo step [top]', async () => {
    const b = await boot(place('top', [{ id: 'c', type: 'callout', data: { emoji: '💡' } }]));

    await settle();
    const saved = savedOf({ saved: (await b.editor.save()).blocks });

    expect(b.editor.history.canUndo()).toBe(false);
    expect(saved.filter(bl => bl.parent === 'c')).toHaveLength(1);
  });

  for (const ctx of ['top', 'toggle', 'column', 'tab']) {
    it(`CONT-65 convert paragraph into callout seeds the text child [${ctx}]`, async () => {
      const b = await boot(place(ctx, [P('p', 'Hello')]));
      const { after } = await expectExactUndo(b, () => call(b, 'convert', 'p', 'callout'));
      const callout = savedOf(after).find(bl => bl.type === 'callout');
      const kids = savedOf(after).filter(bl => bl.parent === callout?.id);

      expect(JSON.stringify(kids.map(k => k.data.text))).toContain('Hello');
    });
  }

  for (const ctx of ['top', 'column', 'tab']) {
    for (const target of ['paragraph', 'toggle']) {
      it(`CONT-66 convert callout with two children into ${target} [${ctx}]`, async () => {
        const b = await boot(place(ctx, [
          { id: 'co', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null }, content: ['k1', 'k2'] },
          P('k1', 'first', 'co'),
          P('k2', 'second', 'co'),
        ]));
        const { after } = await expectExactUndo(b, () => call(b, 'convert', 'co', target));

        expect(savedOf(after).some(bl => bl.type === target && JSON.stringify(bl.data.text).includes('first'))).toBe(true);
      });
    }
  }
});
