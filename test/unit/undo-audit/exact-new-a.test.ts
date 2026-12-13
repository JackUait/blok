import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Features that landed after the scenario map (2026-12-10), menu and API half:
 * - 125eccbe: deleting a toggle heading takes its children; a plain heading lifts them.
 * - 0b64d11e: deleting a toggle or a callout takes its children, in every container.
 * - 610540d2: a toggle heading turned into a toggle list keeps its children.
 * - fb39ab36: a collapsed toggle heading opens when its level changes.
 * Key and mouse gestures are in exact-new-a.spec.ts.
 */

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined; currentBlock: Block | undefined };
  blockSettings: { open: (block: Block) => Promise<void>; close: () => void };
  blockSelection: { selectBlock: (block: Block) => void; adoptSelectionIntoNavigationMode: () => boolean };
}

interface AgentTurn {
  execute: (batch: { commands: Array<{ name: string; args: Record<string, unknown> }> }) => Promise<{ ok: boolean }>;
  end: () => void;
}

type Api = Record<string, (...args: unknown[]) => unknown>;
type Saved = Array<{ id: string; type: string; parent?: string; content?: string[]; data: Record<string, unknown> }>;

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;
const api = (b: Booted): Api => b.editor.blocks as unknown as Api;
const savedOf = (snap: { saved: unknown }): Saved => snap.saved as Saved;
const idsOf = (snap: { saved: unknown }): string[] => savedOf(snap).map(bl => bl.id);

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

/** As the ⋮⋮ toggler does (settings-toggler.ts): menu rows act on the current block. */
const menu = (b: Booted, id: string, rows: string[]) => async (): Promise<void> => {
  mod(b).blockManager.currentBlock = blockOf(b, id);
  await mod(b).blockSettings.open(blockOf(b, id));
  await settle();
  for (const row of rows) {
    await pick(row);
  }
};

/**
 * Undo of a menu step selects the block in navigation mode, as Escape does.
 * Start from that state, so the before snapshot carries the same focus marker.
 */
const escapeSelect = async (b: Booted, id: string): Promise<void> => {
  mod(b).blockSelection.selectBlock(blockOf(b, id));
  mod(b).blockSelection.adoptSelectionIntoNavigationMode();
  await settle();
};

const agentDelete = (b: Booted, id: string) => async (): Promise<void> => {
  const turn = (b.editor as unknown as { agent: { begin: (o: { agent: { id: string; name: string } }) => AgentTurn } })
    .agent.begin({ agent: { id: 'bot', name: 'Bot' } });
  const result = await turn.execute({ commands: [{ name: 'block.delete', args: { id } }] });

  turn.end();
  expect(result.ok, `agent refused: ${JSON.stringify(result)}`).toBe(true);
};

const apiDelete = (b: Booted, id: string) => async (): Promise<void> => {
  await api(b).delete(api(b).getBlockIndex(id));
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
    case 'cell':
      // Every block of the cell's subtree is a child of the table: a cell is not a block.
      return [
        P('a', 'above'),
        {
          id: 'box',
          type: 'table',
          data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: rootIds }, { blocks: ['z'] }]] },
          content: [...rootIds, 'z'],
        },
        ...inBox,
        P('z', 'other cell', 'box'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${ctx}`);
  }
};

const TOGGLE_HEADING = (isOpen: boolean): OutputBlockData[] => [
  { id: 'th', type: 'header', data: { text: 'Heading', level: 2, isToggleable: true, ...(isOpen ? { isOpen: true } : {}) }, content: ['k1', 'k2'] },
  P('k1', 'kid one', 'th'),
  P('k2', 'kid two', 'th'),
];
const PLAIN_HEADING: OutputBlockData[] = [
  { id: 'th', type: 'header', data: { text: 'Heading', level: 2 }, content: ['k1', 'k2'] },
  P('k1', 'kid one', 'th'),
  P('k2', 'kid two', 'th'),
];
const TOGGLE = (isOpen: boolean): OutputBlockData[] => [
  { id: 'tg', type: 'toggle', data: { text: 'Title', ...(isOpen ? { isOpen: true } : {}) }, content: ['k1', 'k2'] },
  P('k1', 'kid one', 'tg'),
  P('k2', 'kid two', 'tg'),
];
const CALLOUT: OutputBlockData[] = [
  { id: 'co', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['k1', 'k2'] },
  P('k1', 'kid one', 'co'),
  P('k2', 'kid two', 'co'),
];

// A header cannot live in a table cell (table-restrictions.ts DEFAULT_RESTRICTED_TOOLS).
const HEADING_CTX = ['top', 'toggle', 'callout', 'column', 'tab'];
const ALL_CTX = [...HEADING_CTX, 'cell'];

describe('new features after the scenario map, part A (jsdom)', { timeout: 30_000 }, () => {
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
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('125eccbe: deleting a toggle heading takes its children', () => {
    for (const ctx of HEADING_CTX) {
      for (const open of [true, false]) {
        const state = open ? 'open' : 'collapsed';

        exactIt(`NA-1 block menu Delete on a ${state} toggle heading with children (${ctx})`, async () => {
          const b = await boot(place(ctx, TOGGLE_HEADING(open)));
          const { after } = await expectExactUndo(b, menu(b, 'th', ['delete']));

          expect(idsOf(after)).not.toContain('th');
          expect(idsOf(after)).not.toContain('k1');
          expect(idsOf(after)).not.toContain('k2');
        });

        exactIt(`NA-2 blocks.delete on a ${state} toggle heading with children (${ctx})`, async () => {
          const b = await boot(place(ctx, TOGGLE_HEADING(open)));
          const { after } = await expectExactUndo(b, apiDelete(b, 'th'));

          expect(idsOf(after).filter(id => ['th', 'k1', 'k2'].includes(id))).toEqual([]);
        });
      }
    }

    for (const ctx of ['top', 'callout', 'column']) {
      exactIt(`NA-3 agent block.delete on a toggle heading with children (${ctx})`, async () => {
        const b = await boot(place(ctx, TOGGLE_HEADING(true)));
        const { after } = await expectExactUndo(b, agentDelete(b, 'th'));

        expect(idsOf(after).filter(id => ['th', 'k1', 'k2'].includes(id))).toEqual([]);
      });
    }

    for (const ctx of ['top', 'callout']) {
      exactIt(`NA-4 block menu Delete on a plain heading lifts its children (${ctx})`, async () => {
        const b = await boot(place(ctx, PLAIN_HEADING));
        const { after } = await expectExactUndo(b, menu(b, 'th', ['delete']));
        const parent = ctx === 'callout' ? 'box' : undefined;

        expect(idsOf(after)).not.toContain('th');
        expect(savedOf(after).filter(bl => bl.id === 'k1' || bl.id === 'k2').map(bl => bl.parent)).toEqual([parent, parent]);
      });
    }

    // USER 2026-12-14: in a column a plain heading takes its children.
    const WITH_LINE_ABOVE = place('column', [P('a', 'line above'), ...PLAIN_HEADING]);
    const deletes: Array<[string, (b: Booted, id: string) => () => Promise<void>]> = [
      ['block menu Delete', (b, id) => menu(b, id, ['delete'])],
      ['blocks.delete', apiDelete],
      ['agent block.delete', agentDelete],
    ];

    for (const [how, run] of deletes) {
      exactIt(`NA-4 ${how} on a plain heading takes its children; the column keeps its other line (column)`, async () => {
        const b = await boot(WITH_LINE_ABOVE);
        const { after } = await expectExactUndo(b, run(b, 'th'));

        expect(idsOf(after).filter(id => ['th', 'k1', 'k2'].includes(id))).toEqual([]);
        expect(savedOf(after).find(bl => bl.id === 'box')).toMatchObject({ type: 'column', parent: 'row', content: ['a'] });
        expect(savedOf(after).find(bl => bl.id === 'row')?.content).toEqual(['box', 'col2']);
      });

      // As for a toggle heading (NA-1): the emptied column goes, then the one-column list unwraps.
      exactIt(`NA-4 ${how} on a plain heading alone in a column removes the column (column)`, async () => {
        const b = await boot(place('column', PLAIN_HEADING));
        const { after } = await expectExactUndo(b, run(b, 'th'));

        expect(savedOf(after).map(bl => [bl.id, bl.type, bl.parent ?? null])).toEqual([
          ['x', 'paragraph', null],
          ['out', 'paragraph', null],
        ]);
      });
    }
  });

  describe('0b64d11e: deleting a toggle or a callout takes its children', () => {
    for (const ctx of ALL_CTX) {
      for (const open of [true, false]) {
        const state = open ? 'open' : 'collapsed';

        exactIt(`NA-5 block menu Delete on a ${state} toggle with children (${ctx})`, async () => {
          const b = await boot(place(ctx, TOGGLE(open)));
          const { after } = await expectExactUndo(b, menu(b, 'tg', ['delete']));

          expect(idsOf(after).filter(id => ['tg', 'k1', 'k2'].includes(id))).toEqual([]);
        });
      }

      exactIt(`NA-6 block menu Delete on a callout with children (${ctx})`, async () => {
        const b = await boot(place(ctx, CALLOUT));
        const { after } = await expectExactUndo(b, menu(b, 'co', ['delete']));

        expect(idsOf(after).filter(id => ['co', 'k1', 'k2'].includes(id))).toEqual([]);
      });
    }

    // Top to tab are in exact-cont-1 (CONT-14) and exact-cont-3 (CONT-69).
    exactIt('NA-7 blocks.delete on a toggle with children (cell)', async () => {
      const b = await boot(place('cell', TOGGLE(true)));
      const { after } = await expectExactUndo(b, apiDelete(b, 'tg'));

      expect(idsOf(after).filter(id => ['tg', 'k1', 'k2'].includes(id))).toEqual([]);
    });

    exactIt('NA-7 blocks.delete on a callout with children (cell)', async () => {
      const b = await boot(place('cell', CALLOUT));
      const { after } = await expectExactUndo(b, apiDelete(b, 'co'));

      expect(idsOf(after).filter(id => ['co', 'k1', 'k2'].includes(id))).toEqual([]);
    });

    exactIt('NA-7 agent block.delete on a callout with children (column)', async () => {
      const b = await boot(place('column', CALLOUT));
      const { after } = await expectExactUndo(b, agentDelete(b, 'co'));

      expect(idsOf(after).filter(id => ['co', 'k1', 'k2'].includes(id))).toEqual([]);
    });
  });

  describe('610540d2 and fb39ab36: Turn into on a toggle heading', () => {
    for (const ctx of HEADING_CTX) {
      for (const open of [true, false]) {
        const state = open ? 'open' : 'collapsed';

        exactIt(`NA-8 Turn into Toggle list keeps a ${state} toggle heading's children (${ctx})`, async () => {
          const b = await boot(place(ctx, TOGGLE_HEADING(open)));

          await escapeSelect(b, 'th');
          const { after } = await expectExactUndo(b, async () => {
            await menu(b, 'th', ['convert-to', 'toggle'])();
            // Convert re-creates the block unselected; redo selects it (focus only).
            await escapeSelect(b, 'th');
          }, { keepsOpen: ['th'] });
          const made = savedOf(after).find(bl => bl.type === 'toggle' && bl.parent === (ctx === 'top' ? undefined : 'box'));

          expect(made?.content).toEqual(['k1', 'k2']);
        });

        exactIt(`NA-9 Turn into Toggle heading 3 on a ${state} toggle heading (${ctx})`, async () => {
          const b = await boot(place(ctx, TOGGLE_HEADING(open)));

          await escapeSelect(b, 'th');
          const { after } = await expectExactUndo(b, async () => {
            await menu(b, 'th', ['convert-to', 'toggle-header-3'])();
            await escapeSelect(b, 'th');
          }, { keepsOpen: ['th'] });
          const head = savedOf(after).find(bl => bl.type === 'header');

          expect(head?.data).toMatchObject({ level: 3, isToggleable: true });
          expect(head?.content).toEqual(['k1', 'k2']);
        });
      }
    }

    for (const ctx of ['top', 'callout']) {
      exactIt(`NA-11 Turn into Text releases an open toggle heading's children (${ctx})`, async () => {
        const b = await boot(place(ctx, TOGGLE_HEADING(true)));

        await escapeSelect(b, 'th');
        const { after } = await expectExactUndo(b, async () => {
          await menu(b, 'th', ['convert-to', 'paragraph'])();
          await escapeSelect(b, 'th');
        });

        expect(savedOf(after).find(bl => bl.id === 'th')?.type).toBe('paragraph');
      });

      exactIt(`NA-10 Turn into Text releases a toggle heading's children (${ctx})`, async () => {
        const b = await boot(place(ctx, TOGGLE_HEADING(false)));

        await escapeSelect(b, 'th');
        const { after } = await expectExactUndo(b, async () => {
          await menu(b, 'th', ['convert-to', 'paragraph'])();
          await escapeSelect(b, 'th');
        }, { keepsOpen: ['th'] });
        const parent = ctx === 'top' ? undefined : 'box';

        expect(savedOf(after).filter(bl => bl.id === 'k1' || bl.id === 'k2').map(bl => bl.parent)).toEqual([parent, parent]);
      });
    }
  });
});
