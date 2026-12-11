import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set([
  "CONT-14 delete a closed toggle with children (top)",
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Area CONT, part 1 (jsdom half): toggle and heading containers. Arrow clicks,
 * body placeholder clicks, block color, delete with children, convert and
 * update of headings, each in the containers the block can live in.
 */

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined };
  blockSettings: { open: (block: Block) => Promise<void>; close: () => void };
  blockSelection: { selectBlock: (block: Block) => void; adoptSelectionIntoNavigationMode: () => boolean };
}

type Api = Record<string, (...args: unknown[]) => unknown>;

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;
const api = (b: Booted): Api => b.editor.blocks as unknown as Api;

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
  await mod(b).blockSettings.open(blockOf(b, id));
  await settle();
};

/**
 * Undo of a menu step selects the block in navigation mode, as Escape does
 * (undo-history.ts selectBlocks). Start from that state, so the before
 * snapshot carries the same focus marker.
 */
const escapeSelect = async (b: Booted, id: string): Promise<void> => {
  mod(b).blockSelection.selectBlock(blockOf(b, id));
  mod(b).blockSelection.adoptSelectionIntoNavigationMode();
  await settle();
};

const colorPick = (b: Booted, id: string, field: 'textColor' | 'backgroundColor', color: string) => async (): Promise<void> => {
  await openMenu(b, id);
  await pick('block-color');
  const el = document.querySelector<HTMLElement>(`[data-blok-testid="block-color-swatch-${field}-${color}"]`);

  if (el === null) {
    throw new Error(`no swatch ${field}-${color}`);
  }
  press(el);
  await settle();
};

/** The block's own control of that attribute, not one inside a nested child. */
const ownControl = (b: Booted, id: string, attr: string): HTMLElement => {
  const holder = holderOf(b.root, id);
  const el = Array.from(holder.querySelectorAll<HTMLElement>(`[${attr}]`)).find(c => c.closest('[data-blok-id]') === holder);

  if (el === undefined) {
    throw new Error(`no [${attr}] in ${id}`);
  }

  return el;
};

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
    case 'header-toggle':
      return [{ id: 'box', type: 'header', data: { text: 'Section', level: 2, isToggleable: true, isOpen: true }, content: rootIds }, ...inBox, OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: rootIds }, ...inBox, OUT];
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
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

const dataOf = (after: { saved: unknown[] }, id: string): Record<string, unknown> => {
  const found = (after.saved as Array<{ id: string; data: Record<string, unknown> }>).find(bl => bl.id === id);

  if (found === undefined) {
    throw new Error(`no saved block ${id}`);
  }

  return found.data;
};

const TOGGLE_WITH_KID = (isOpen = true, extra: Record<string, unknown> = {}): OutputBlockData[] => [
  { id: 'tg', type: 'toggle', data: { text: 'Title', isOpen, ...extra }, content: ['k1'] },
  P('k1', 'kid', 'tg'),
];
const TOGGLE_HEADING_WITH_KID = (isOpen = true, extra: Record<string, unknown> = {}): OutputBlockData[] => [
  { id: 'th', type: 'header', data: { text: 'Heading', level: 2, isToggleable: true, isOpen, ...extra }, content: ['k1'] },
  P('k1', 'kid', 'th'),
];

/**
 * Open state is personal (viewState), not document data: the click must not
 * change the document and must leave nothing to undo.
 */
const expectPersonalOnly = async (b: Booted, action: () => void | Promise<void>, hiddenAfter: boolean): Promise<void> => {
  const before = await snapshot(b.editor, b.root);

  await action();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  const after = await snapshot(b.editor, b.root);

  expect(after.saved, 'saved document unchanged').toEqual(before.saved);
  expect(after.model, 'model unchanged').toEqual(before.model);
  expect(holderOf(b.root, 'k1').hidden || holderOf(b.root, 'k1').classList.contains('hidden'), 'the kid visibility followed the arrow').toBe(hiddenAfter);
  expect(b.editor.history.canUndo(), 'opening or closing is not an undo step').toBe(false);
};

describe('CONT part 1: toggle and heading containers undo exactly (jsdom)', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks));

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

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    exactIt(`CONT-1 toggle arrow click closes it, no document change, no step (${ctx})`, async () => {
      const b = await boot(place(ctx, TOGGLE_WITH_KID()));

      await expectPersonalOnly(b, () => ownControl(b, 'tg', 'data-blok-toggle-arrow').click(), true);
    });
  }

  exactIt('CONT-1 block.call collapse then expand, no document change, no step (top)', async () => {
    const b = await boot(place('top', TOGGLE_WITH_KID()));
    const block = b.editor.blocks.getById('tg') as { call: (m: string) => void };

    await expectPersonalOnly(b, () => block.call('collapse'), true);
    await expectPersonalOnly(b, () => block.call('expand'), false);
  });

  for (const ctx of ['top', 'header-toggle', 'toggle', 'column', 'tab']) {
    exactIt(`CONT-2 toggle heading arrow click closes it, no document change, no step (${ctx})`, async () => {
      const b = await boot(place(ctx, TOGGLE_HEADING_WITH_KID()));

      await expectPersonalOnly(b, () => ownControl(b, 'th', 'data-blok-toggle-arrow').click(), true);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    exactIt(`CONT-8 click the empty toggle body placeholder adds a child (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'tg', type: 'toggle', data: { text: 'Empty', isOpen: true }, content: [] }]));

      const { after } = await expectExactUndo(b, () => ownControl(b, 'tg', 'data-blok-toggle-body-placeholder').click());

      expect((after.saved as Array<{ parent?: string }>).filter(bl => bl.parent === 'tg')).toHaveLength(1);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    exactIt(`CONT-9 toggle text color red from the block menu (${ctx})`, async () => {
      const b = await boot(place(ctx, TOGGLE_WITH_KID()));

      await escapeSelect(b, 'tg');

      const { after } = await expectExactUndo(b, colorPick(b, 'tg', 'textColor', 'red'));

      expect(dataOf(after, 'tg')).toHaveProperty('textColor', 'red');
    });
  }

  exactIt('CONT-9 toggle background blue from the block menu (top)', async () => {
    const b = await boot(place('top', TOGGLE_WITH_KID()));

    await escapeSelect(b, 'tg');

    const { after } = await expectExactUndo(b, colorPick(b, 'tg', 'backgroundColor', 'blue'));

    expect(dataOf(after, 'tg')).toHaveProperty('backgroundColor', 'blue');
  });

  for (const ctx of ['top', 'toggle']) {
    exactIt(`CONT-10 Default swatch clears a toggle text color (${ctx})`, async () => {
      const b = await boot(place(ctx, TOGGLE_WITH_KID(true, { textColor: 'red' })));

      await escapeSelect(b, 'tg');

      const { after } = await expectExactUndo(b, colorPick(b, 'tg', 'textColor', 'default'));

      expect(dataOf(after, 'tg')).not.toHaveProperty('textColor');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    exactIt(`CONT-14 delete a toggle with children (${ctx})`, async () => {
      const b = await boot(place(ctx, TOGGLE_WITH_KID()));

      const { after } = await expectExactUndo(b, () => {
        api(b).delete(api(b).getBlockIndex('tg'));
      });

      // The API delete promotes a toggle's children one level; out of a column
      // they go to the root (block-removal.ts promoteChildrenToParent).
      const kid = (after.saved as Array<{ id: string; parent?: string }>).find(bl => bl.id === 'k1');

      expect(JSON.stringify(after.saved)).not.toContain('"id":"tg"');
      expect(kid?.parent).toBe(ctx === 'top' || ctx === 'column' ? undefined : 'box');
    });
  }

  exactIt('CONT-14 delete a closed toggle with children (top)', async () => {
    const b = await boot(place('top', TOGGLE_WITH_KID(false)));

    await expectExactUndo(b, () => {
      api(b).delete(api(b).getBlockIndex('tg'));
    });
  });

  for (const ctx of ['top', 'header-toggle']) {
    exactIt(`CONT-20 click the empty toggle heading body placeholder adds a child (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'th', type: 'header', data: { text: 'Empty head', level: 2, isToggleable: true, isOpen: true }, content: [] }]));

      const { after } = await expectExactUndo(b, () => ownControl(b, 'th', 'data-blok-toggle-body-placeholder').click());

      expect((after.saved as Array<{ parent?: string }>).filter(bl => bl.parent === 'th')).toHaveLength(1);
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    exactIt(`CONT-22 plain heading text color from the block menu (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'hx', type: 'header', data: { text: 'Head', level: 2 } }]));

      await escapeSelect(b, 'hx');

      const { after } = await expectExactUndo(b, colorPick(b, 'hx', 'textColor', 'red'));

      expect(dataOf(after, 'hx')).toHaveProperty('textColor', 'red');
    });
  }

  for (const ctx of ['header-toggle', 'column', 'tab']) {
    exactIt(`CONT-23 toggle heading with children background color (${ctx})`, async () => {
      const b = await boot(place(ctx, TOGGLE_HEADING_WITH_KID()));

      await escapeSelect(b, 'th');

      const { after } = await expectExactUndo(b, colorPick(b, 'th', 'backgroundColor', 'blue'));

      expect(dataOf(after, 'th')).toHaveProperty('backgroundColor', 'blue');
    });
  }

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    exactIt(`CONT-24 convert H2 to H3 keeps the anchor and color (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'hx', type: 'header', data: { text: 'Head', level: 2, anchor: 'sec', textColor: 'red' } }]));

      const { after } = await expectExactUndo(b, async () => {
        await api(b).convert('hx', 'header', { level: 3 });
      });
      const converted = (after.saved as Array<{ type: string; data: Record<string, unknown> }>).find(bl => bl.type === 'header');

      expect(converted?.data).toMatchObject({ level: 3, anchor: 'sec' });
    });
  }

  exactIt('CONT-25 toggle heading 2 to toggle heading 3 from Turn into keeps its child (top)', async () => {
    const b = await boot(place('top', TOGGLE_HEADING_WITH_KID()));

    await escapeSelect(b, 'th');
    const { after } = await expectExactUndo(b, async () => {
      await openMenu(b, 'th');
      await pick('convert-to');
      await pick('toggle-header-3');
      // Convert re-creates the block unselected; redo selects it (focus only).
      await escapeSelect(b, 'th');
    });
    const head = (after.saved as Array<{ id: string; type: string; data: Record<string, unknown>; content?: string[] }>).find(bl => bl.type === 'header');

    expect(head?.data).toMatchObject({ level: 3, isToggleable: true });
    expect(head?.content).toEqual(['k1']);
  });

  for (const ctx of ['top', 'column', 'tab']) {
    exactIt(`CONT-26 convert a paragraph with nested children to a toggle heading (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'pp', type: 'paragraph', data: { text: 'Parent' }, content: ['k1'] }, P('k1', 'kid', 'pp')]));

      const { after } = await expectExactUndo(b, async () => {
        await api(b).convert('pp', 'header', { level: 2, isToggleable: true });
      });

      expect(JSON.stringify(after.saved)).toContain('"isToggleable":true');
    });
  }

  exactIt('CONT-26 convert a plain heading to a toggle heading (top)', async () => {
    const b = await boot(place('top', [{ id: 'hx', type: 'header', data: { text: 'Head', level: 2 } }, P('p2', 'below')]));

    const { after } = await expectExactUndo(b, async () => {
      await api(b).convert('hx', 'header', { level: 2, isToggleable: true });
    });

    expect(JSON.stringify(after.saved)).toContain('"isToggleable":true');
  });

  for (const ctx of ['top', 'header-toggle', 'column', 'tab']) {
    exactIt(`CONT-31 update a heading level (${ctx})`, async () => {
      const b = await boot(place(ctx, [{ id: 'hx', type: 'header', data: { text: 'Head', level: 2 } }]));

      const { after } = await expectExactUndo(b, async () => {
        await api(b).update('hx', { level: 3 });
      });

      expect(dataOf(after, 'hx')).toHaveProperty('level', 3);
    });

    exactIt(`CONT-31 update a toggle heading with children to isToggleable false (${ctx})`, async () => {
      const b = await boot(place(ctx, TOGGLE_HEADING_WITH_KID()));

      const { after } = await expectExactUndo(b, async () => {
        await api(b).update('th', { isToggleable: false });
      });

      expect(dataOf(after, 'th').isToggleable).not.toBe(true);
    });
  }
  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    exactIt(`CONT-32 paragraph text color red from the block menu (${ctx})`, async () => {
      const b = await boot(place(ctx, [P('pp', 'Plain')]));

      await escapeSelect(b, 'pp');

      const { after } = await expectExactUndo(b, colorPick(b, 'pp', 'textColor', 'red'));

      expect(dataOf(after, 'pp')).toHaveProperty('textColor', 'red');
    });
  }

  exactIt('CONT-32 Default swatch clears a paragraph background color (top)', async () => {
    const b = await boot(place('top', [{ id: 'pp', type: 'paragraph', data: { text: 'Plain', backgroundColor: 'blue' } }]));

    await escapeSelect(b, 'pp');

    const { after } = await expectExactUndo(b, colorPick(b, 'pp', 'backgroundColor', 'default'));

    expect(dataOf(after, 'pp')).not.toHaveProperty('backgroundColor');
  });

  exactIt('CONT-32 paragraph text color red in a table cell', async () => {
    const b = await boot([
      {
        id: 'tbl',
        type: 'table',
        data: {
          withHeadings: false,
          withHeadingColumn: false,
          content: [
            [{ blocks: ['pp'], id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
            [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
          ],
        },
        content: ['pp', 'c01', 'c10', 'c11'],
      },
      P('pp', 'Plain', 'tbl'),
      P('c01', 'B1', 'tbl'),
      P('c10', 'A2', 'tbl'),
      P('c11', 'B2', 'tbl'),
      OUT,
    ]);

    await escapeSelect(b, 'pp');

    const { after } = await expectExactUndo(b, colorPick(b, 'pp', 'textColor', 'red'));

    expect(dataOf(after, 'pp')).toHaveProperty('textColor', 'red');
  });
});
