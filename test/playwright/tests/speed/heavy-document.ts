/**
 * Speed law: an action on one block costs the same in a long document, and an
 * action on every block costs no more per block than in a short one.
 *
 * It counts how often Blok's code runs, not milliseconds, so a busy machine
 * cannot fail it. On a failure, look for a walk over every block or a DOM write
 * to every block. See .claude/rules/speed.md.
 *
 * The scenarios and the laws are here. The heavy-*.spec.ts files beside this one
 * run them, in parts that fit a CI shard. A new row in a list runs by itself; a
 * new list needs a spec. A test is named in the spec: CI books its time there.
 */
import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';
import { MODIFIER_KEY } from '../../../../src/components/constants';
import { TEST_PAGE_URL } from '../helpers/ensure-build';
import { layoutsOf } from '../helpers/layout-count';
import { forcedStyles } from '../helpers/style-trace';
import { barTool, PHONE } from '../helpers/touch';
import { countSearched, countWork, EXACT_COUNTS, rangesOf } from '../helpers/work-count';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const SHORT = 400;
const LONG = 1200;
/**
 * Code runs a one-block action may add for each further block. Room for a few
 * plain loops: the highest now are deleting a selection (70) and dragging (51 to
 * 61). Saving a whole table for one cell cost 173.
 */
const PER_BLOCK = 80;
/**
 * The document triples, so work that keeps pace triples too and a square is
 * nine times as much. Room for the few cheap squares left, such as every toggle
 * hearing of every change.
 */
const WHOLE = 6.5;
/**
 * Opening and pasting are so much work that a square in one function hides in the
 * total, so each function is held to its own growth. Functions that run less than
 * RARE times in the short document are too few to tell.
 */
const EACH_PLACE = 4.5;
const RARE = 800;
/**
 * For keys a person holds down: no pass over the blocks for the caret, and none
 * for every tool that waits for a new block.
 */
const PER_BLOCK_ON_HELD_KEY = 4;
/**
 * Layouts and ranges a longer document may add to one action on all its text.
 * Neither is in the count of code runs. One per block is 800 here, and both make
 * the browser look at the whole page again.
 */
const MORE_BROWSER_WORK = 20;

/** Code runs per block when the toolbar opens over all text: listing the blocks, and no more. */
const TOOLBAR = 15;

const TARGET = 'b11';

const documentOf = (size: number): OutputBlockData[] => Array.from({ length: Math.ceil(size / 12) }, (_, group) => {
  const id = (at: number): string => `b${group * 10 + at}`;
  const text = `Line <b>bold</b> <a href="https://example.com/">link</a> ${group}`;

  return [
    { id: id(0), type: 'header', data: { text: `Part ${group}`, level: 2 } },
    ...[1, 2, 3, 4].map((at) => ({ id: id(at), type: 'paragraph', data: { text } })),
    { id: id(5), type: 'list', data: { text, style: 'ordered' } },
    { id: id(6), type: 'list', data: { text, style: 'unordered' } },
    { id: id(7), type: 'quote', data: { text } },
    { id: id(8), type: 'toggle', data: { text, isOpen: true }, content: [`${id(8)}c1`, `${id(8)}c2`] },
    { id: `${id(8)}c1`, type: 'paragraph', data: { text }, parent: id(8) },
    { id: `${id(8)}c2`, type: 'paragraph', data: { text }, parent: id(8) },
    { id: id(9), type: 'paragraph', data: { text } },
  ];
}).flat();

const tableOf = (cells: number): OutputBlockData[] => {
  const cellId = (row: number, column: number): string => `r${row}c${column}`;
  const rows = Array.from({ length: cells / 10 }, (_, row) => Array.from({ length: 10 }, (_cell, column) => cellId(row, column)));

  return [
    { id: 'table', type: 'table', data: { withHeadings: false, content: rows.map((row) => row.map((id) => ({ blocks: [id] }))) }, content: rows.flat() },
    ...rows.flat().map((id) => ({ id, type: 'paragraph', data: { text: 'Line' }, parent: 'table' })),
  ];
};

const tableAfter = (blocks: number): OutputBlockData[] => [
  ...Array.from({ length: blocks }, (_, at) => ({ id: `p${at}`, type: 'paragraph', data: { text: 'Before' } })),
  ...tableOf(100),
];

const toggleOf = (children: number): OutputBlockData[] => {
  const ids = Array.from({ length: children }, (_, at) => `c${at}`);

  return [
    { id: 'toggle', type: 'toggle', data: { text: 'Line', isOpen: true }, content: ids },
    ...ids.map((id) => ({ id, type: 'paragraph', data: { text: 'Line' }, parent: 'toggle' })),
  ];
};

/** A database with one empty page, then the usual blocks. */
const pageAndDocumentOf = (size: number): OutputBlockData[] => [
  {
    id: 'database', type: 'database', content: ['page'],
    data: {
      title: 'Tasks', schema: [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }], activeViewId: 'view',
      views: [{ id: 'view', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }],
    },
  },
  { id: 'page', type: 'database-row', data: { title: 'Page', properties: { title: 'Page' }, position: 'a0' }, parent: 'database' },
  ...documentOf(size),
];

/** Each callout gets its first line while the page opens. */
const calloutsOf = (size: number): OutputBlockData[] => Array.from({ length: size / 2 }, (_, at) => (
  { id: `c${at}`, type: 'callout', data: {} }
));

const settle = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 300)));
}));

const CHECKS_ON = '{return`test`}';
const CHECKS_OFF = '{return`production`}';

/**
 * A test build checks the whole tree after every change; a published build does
 * not. Turns that off in the served files, so only shipped work is counted.
 * CI serves a published build, which has it off already.
 */
const withoutDevChecks = async (page: Page): Promise<() => boolean> => {
  const found = { any: false };

  await page.route('**/dist/**/*.mjs*', async (route) => {
    const response = await route.fetch();
    const code = await response.text();

    found.any ||= code.includes(CHECKS_ON) || code.includes(CHECKS_OFF);
    await route.fulfill({ response, body: code.replace(CHECKS_ON, CHECKS_OFF) });
  });

  return () => found.any;
};

/** Puts an editor with these blocks on the page, in place of the one there. */
const mount = async (page: Page, documentBlocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(async (blocks) => {
    window.blokInstance?.destroy();
    document.getElementById('speed')?.remove();

    // A variable keeps TypeScript from resolving the built file.
    const toolsUrl = '/dist/tools.mjs';
    const { Paragraph, Header, List, Quote, Toggle, Table, Callout, Code, Database, DatabaseRow, ClearFormat } = await import(toolsUrl) as Record<string, unknown>;
    const holder = document.createElement('div');

    holder.id = 'speed';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({
      holder,
      tools: { paragraph: Paragraph, header: Header, list: List, quote: Quote, toggle: Toggle, table: Table, callout: Callout, code: Code, database: Database, 'database-row': DatabaseRow, clearFormat: ClearFormat } as never,
      data: { blocks },
    });
    await window.blokInstance.isReady;
  }, documentBlocks);
};

const open = async (page: Page, documentBlocks: OutputBlockData[]): Promise<void> => {
  const turnedOff = await withoutDevChecks(page);

  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await mount(page, documentBlocks);
  expect(turnedOff(), 'the build no longer has the switch of the development checks (resolveRuntimeEnv)').toBe(true);
  await settle(page);
};

const caretIn = async (page: Page, id: string): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"]`).getByText('Line').first().click();
};

const press = async (page: Page, ...keys: string[]): Promise<void> => {
  for (const key of keys) {
    await page.keyboard.press(key);
  }
};

const selectAll = async (page: Page): Promise<void> => {
  await caretIn(page, TARGET);
  await press(page, `${MODIFIER_KEY}+a`, `${MODIFIER_KEY}+a`, `${MODIFIER_KEY}+a`);
};

/** Selects every block below the database, as a person does: the last one with Shift held. */
const selectBelowDatabase = async (page: Page): Promise<void> => {
  await caretIn(page, 'b1');
  await press(page, 'Escape');
  const last = page.locator('[data-blok-id^="b"]').last();

  await last.scrollIntoViewIfNeeded();
  await last.click({ modifiers: ['Shift'], position: { x: 40, y: 10 } });
};
const openMoveTo = async (page: Page): Promise<void> => {
  await press(page, `${MODIFIER_KEY}+Shift+p`);
  await expect(page.getByTestId('page-picker-option').first()).toBeVisible();
};
const moveIntoPage = async (page: Page): Promise<void> => {
  await selectBelowDatabase(page);
  await openMoveTo(page);
  await press(page, 'Enter');
  await expect.poll(() => page.evaluate(() => window.blokInstance?.blocks.getById('b1')?.parentId)).toBe('page');
};

interface Scenario {
  name: string;
  /** The document at a size; a mix of blocks when left out. */
  document?: (size: number) => OutputBlockData[];
  before: (page: Page) => Promise<void>;
  /** `size` is for a scenario that brings its own document. */
  act: (page: Page, size: number) => Promise<void>;
  /** Fails when the action did nothing, or was not done when the count ended: it must not wait. */
  check?: (page: Page, size: number) => Promise<void>;
  /** Code runs it may add for each further block; PER_BLOCK when left out. */
  perBlock?: number;
  /** Only for a row that leaves the page as it was: it checks its own result. Every other row must change the page (see {@link acting}). */
  checksItself?: boolean;
  /** On a phone held by a finger, where the bar over the keyboard follows the caret. */
  onPhone?: boolean;
  /** Style passes a script may ask for, 0 when left out. One after the last change costs nothing: the paint reuses it. */
  forced?: number;
}

const inTarget = (page: Page): Promise<void> => caretIn(page, TARGET);
const inSelection = async (page: Page): Promise<void> => {
  await caretIn(page, TARGET);
  await press(page, 'Escape', 'Shift+ArrowDown');
};
const boxOf = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await locator.boundingBox();

  if (box === null) {
    throw new Error('nothing to drag');
  }

  return box;
};

const nothing = (): Promise<void> => Promise.resolve();
/** Presses at `from` and drags down 180px in a few moves: work per move is what grows with the document. */
const dragDown = async (page: Page, from: { x: number; y: number }, steps = [1, 2, 3, 4, 5, 6], beforeDrop = nothing): Promise<void> => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const step of steps) {
    await page.mouse.move(from.x + step * 5, from.y + step * 30);
  }
  await beforeDrop();
  await page.mouse.up();
};
/** Presses at `from` and holds the pointer at the bottom edge, so the page scrolls under the gesture. */
const dragAtEdge = async (page: Page, from: { x: number; y: number }): Promise<void> => {
  const bottom = await page.evaluate(() => window.innerHeight - 4);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 5, from.y + 30);
  await page.mouse.move(from.x + 10, bottom - 1);
  await page.mouse.move(from.x + 15, bottom);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await page.mouse.up();
};
/** Beside the first paragraph, where a press starts a selection box. A press outside the page body starts none. */
const gutter = async (page: Page): Promise<{ x: number; y: number }> => {
  const box = await boxOf(page.locator('[data-blok-id="b1"]'));

  return { x: Math.max(12, box.x - 60), y: box.y + 2 };
};
const selectedCount = (page: Page): Promise<number> => page.locator('[data-blok-selected="true"]').count();
/** Leaves room beside the editor on the page. */
const narrowEditor = (page: Page): Promise<void> => page.evaluate(() => {
  Object.assign(document.getElementById('speed')?.style ?? {}, { width: '600px', margin: '0 auto' });
});
/** Draws a selection box that stays beside the editor for many moves, then crosses it. */
const boxFromOutside = async (page: Page): Promise<void> => {
  const box = await boxOf(page.locator('[data-blok-id="b1"]'));
  const moves = Array.from({ length: 24 }, (_, at) => at + 1);

  await page.mouse.move(20, box.y + 2);
  await page.mouse.down();
  for (const move of moves) {
    await page.mouse.move(20 + move * 4, box.y + move * 8);
    // The box follows at most once per 10ms.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 15)));
  }
  await page.mouse.move(box.x + 60, box.y + 200);
  await expect.poll(() => selectedCount(page)).toBeGreaterThan(2);
  await page.mouse.up();
};
/** The middle of the drag handle. */
const grip = async (page: Page): Promise<{ x: number; y: number }> => {
  const box = await boxOf(page.getByTestId('settings-toggler'));

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/** With every block in hand there is no other place for them, so the drop changes nothing: the drag itself is checked. */
const dragSelected = async (page: Page): Promise<void> => {
  await dragDown(page, await grip(page), undefined, async () => {
    await expect(page.getByTestId('drag-preview')).toBeVisible();
  });
};
/** A list row with the whole document above it. */
const lastListRow = (page: Page): Locator => page.locator('[data-blok-id$="6"]').last();
/** Moves a file over the lower half of that row, where it can go beside the row or into it. */
const dragFileOver = async (page: Page): Promise<void> => {
  await lastListRow(page).evaluate((row) => {
    const box = row.getBoundingClientRect();
    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(new File([''], 'picture.png', { type: 'image/png' }));
    [1, 2, 3, 4, 5, 6].forEach((step) => row.dispatchEvent(new DragEvent('dragover', {
      bubbles: true, cancelable: true, dataTransfer, clientX: box.x + step * 40, clientY: box.bottom - 6,
    })));
  });
};
const dragOverText = async (page: Page): Promise<void> => {
  const box = await boxOf(page.locator('[data-blok-id="b1"]').getByText('Line').first());

  await dragDown(page, { x: box.x + 5, y: box.y + box.height / 2 });
};

type Turn = [type: string, data?: Record<string, unknown>];

/** Turns one block into each kind in turn, as a host does. A click in the menu does more: see {@link clickTurnInto}. */
const turn = async (page: Page, id: string, ...kinds: Turn[]): Promise<void> => {
  for (const [type, data] of kinds) {
    await page.evaluate(async ([target, tool, overrides]) => {
      await window.blokInstance?.blocks.convert(target, tool, overrides);
    }, [id, type, data] as const);
    await expect(page.locator(`[data-blok-id="${id}"]`)).toHaveAttribute('data-blok-component', type);
  }
};

const TOGGLE_HEADING: Turn = ['header', { level: 2, isToggleable: true }];
/** Above every other heading, so all that follows goes in. */
const TOP_TOGGLE_HEADING: Turn = ['header', { level: 1, isToggleable: true }];

/** Windows and Linux have another chord, and Blok ignores the Mac one there: a row that pressed it measured nothing. */
const TURN_CHORD = process.platform === 'darwin' ? 'Meta+Alt' : 'Control+Shift';

/** Turns the selected blocks by key, and waits until `id` has turned. */
const pressTurn = async (page: Page, digit: number, id: string, type: string): Promise<void> => {
  await press(page, `${TURN_CHORD}+Digit${digit}`);
  await expect(page.locator(`[data-blok-id="${id}"]`)).toHaveAttribute('data-blok-component', type);
};

const saveAll = async (page: Page): Promise<void> => {
  const saved = await page.evaluate(async () => (await window.blokInstance?.save())?.blocks.length ?? 0);

  expect(saved).toBeGreaterThanOrEqual(SHORT);
};

const openTurnInto = async (page: Page, id: string): Promise<void> => {
  await page.locator(`[data-blok-id="${id}"]`).getByText(/^(Line|Part) /).first().click();
  await press(page, `${MODIFIER_KEY}+/`);
  // While the menu still moves, Playwright scrolls the page on a retry: the menu leaves the pointer, and the submenu closes.
  await settle(page);
  await page.locator('[data-blok-item-name="convert-to"]').click();
  await expect(page.locator('[data-blok-convert-item="true"]').first()).toBeVisible();
};

/** Clicks a kind in the open "Turn into" menu. */
const clickTurnInto = async (page: Page, id: string, item: string, type: string): Promise<void> => {
  await page.locator(`[data-blok-convert-item="true"][data-blok-item-name="${item}"]`).click();
  await expect(page.locator(`[data-blok-id="${id}"]`)).toHaveAttribute('data-blok-component', type);
};

/** Makes a new line and types a Markdown start in it. */
const typeStart = async (page: Page, start: string): Promise<void> => {
  await caretIn(page, TARGET);
  await press(page, 'End', 'Enter');
  await page.keyboard.type(`${start} `);
};

/** The caret in the last toggle's first line: a search for a line above it finds none in the whole document. */
const inLastToggle = async (page: Page): Promise<void> => {
  const line = page.locator('[data-blok-id$="c1"]').last();
  const toggle = page.locator('[data-blok-id]').filter({ has: line }).last();

  await toggle.getByRole('button').first().tap();
  await line.getByText('Line').first().tap();
  await expect(page.locator('[data-blok-mobile-bar]')).toBeVisible();
};

/** The caret in a block of the long toggle, by touch. */
const tapInLongToggle = async (page: Page, id: string): Promise<void> => {
  const toggle = page.locator('[data-blok-id="toggle"]');

  await toggle.getByRole('button').first().tap();
  await expect(page.locator('[data-blok-id="c0"]')).toBeVisible();
  await page.locator(`[data-blok-id="${id}"]`).getByText('Line').first().tap();
  await expect(page.locator('[data-blok-mobile-bar]')).toBeVisible();
};

/** Code and styles of these load on demand, so the first opening does more than the next. */
interface OnDemand extends Pick<Scenario, 'document' | 'onPhone' | 'before'> {
  name: string;
  open: (page: Page) => Promise<void>;
  shown: (page: Page) => Locator;
  close: (page: Page) => Promise<void>;
}

const ON_DEMAND: OnDemand[] = [
  {
    name: 'the emoji picker',
    document: (size) => [{ id: 'callout', type: 'callout', data: {} }, ...documentOf(size)],
    before: inTarget,
    open: (page) => page.getByTestId('callout-emoji-btn').click(),
    shown: (page) => page.locator('[data-emoji-picker-body] [data-emoji-native]').first(),
    close: (page) => press(page, 'Escape'),
  },
  {
    name: 'the link picker',
    before: async (page) => {
      await inTarget(page);
      await press(page, 'Home', 'Shift+ArrowRight', 'Shift+ArrowRight');
    },
    open: (page) => press(page, `${MODIFIER_KEY}+k`),
    shown: (page) => page.getByTestId('inline-tool-input'),
    close: (page) => press(page, 'Escape'),
  },
  {
    name: 'a phone sheet',
    onPhone: true,
    before: inLastToggle,
    open: (page) => barTool(page, 'More options').tap(),
    shown: (page) => page.locator('[data-blok-popover-sheet] [data-blok-popover-item]').first(),
    close: (page) => page.touchscreen.tap(195, 60),
  },
];

const openOnDemand = async (page: Page, { open: show, shown }: OnDemand): Promise<void> => {
  await show(page);
  await expect(shown(page)).toBeVisible();
};

const ONE_BLOCK: Scenario[] = [
  ...ON_DEMAND.flatMap((menu): Scenario[] => [
    { ...menu, name: `opening ${menu.name} for the first time`, act: (page) => openOnDemand(page, menu) },
    {
      ...menu,
      name: `opening ${menu.name} again`,
      before: async (page) => {
        await menu.before(page);
        await openOnDemand(page, menu);
        await menu.close(page);
        await expect(menu.shown(page)).toBeHidden();
      },
      act: (page) => openOnDemand(page, menu),
    },
  ]),
  { name: 'typing a letter', before: inTarget, act: (page) => press(page, 'a'), perBlock: PER_BLOCK_ON_HELD_KEY },
  { name: 'deleting a letter', before: inTarget, act: (page) => press(page, 'Backspace'), perBlock: PER_BLOCK_ON_HELD_KEY },
  { name: 'moving the caret by a letter', before: inTarget, act: (page) => press(page, 'ArrowLeft'), perBlock: PER_BLOCK_ON_HELD_KEY },
  { name: 'moving the caret by a letter under the phone bar', onPhone: true, before: inLastToggle, act: (page) => press(page, 'ArrowLeft'), perBlock: PER_BLOCK_ON_HELD_KEY },
  ...([['title', 'toggle'], ['first line', 'c0']] as const).map(([part, id]): Scenario => ({
    name: `moving the caret in the ${part} of a long toggle under the phone bar`,
    document: toggleOf, onPhone: true, before: (page) => tapInLongToggle(page, id), act: (page) => press(page, 'ArrowLeft'), perBlock: PER_BLOCK_ON_HELD_KEY,
  })),
  { name: 'Enter', before: inTarget, act: (page) => press(page, 'Enter') },
  { name: 'Tab', before: (page) => caretIn(page, 'b12'), act: (page) => press(page, 'Tab') },
  { name: 'moving the caret down', before: inTarget, act: (page) => press(page, 'ArrowDown') },
  { name: 'clicking another block', before: inTarget, act: (page) => caretIn(page, 'b13') },
  { name: 'selecting the block', before: inTarget, act: (page) => press(page, 'Escape') },
  { name: 'extending the selection', before: inSelection, act: (page) => press(page, 'Shift+ArrowDown') },
  { name: 'deleting the selection', before: inSelection, act: (page) => press(page, 'Backspace') },
  { name: 'duplicating the block', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+d`) },
  { name: 'moving the block down', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+Shift+ArrowDown`) },
  { name: 'turning it into a heading', before: inTarget, act: (page) => pressTurn(page, 1, TARGET, 'header') },
  { name: 'turning it into a toggle heading', before: inTarget, act: (page) => turn(page, TARGET, TOGGLE_HEADING) },
  { name: 'turning a toggle heading back', before: (page) => turn(page, TARGET, TOGGLE_HEADING), act: (page) => turn(page, TARGET, ['header', { level: 2 }]) },
  { name: 'turning it into a list', before: inTarget, act: (page) => turn(page, TARGET, ['list', { style: 'ordered' }], ['list', { style: 'unordered' }]) },
  { name: 'turning it into a toggle and back', before: inTarget, act: (page) => turn(page, TARGET, ['toggle'], ['paragraph']) },
  { name: 'turning it into a quote and a callout', before: inTarget, act: (page) => turn(page, TARGET, ['quote'], ['callout']) },
  { name: 'turning it into code and back', before: inTarget, act: (page) => turn(page, TARGET, ['code'], ['paragraph']) },
  { name: 'turning it into code by key', before: inTarget, act: (page) => pressTurn(page, 8, TARGET, 'code') },
  {
    name: 'turning a heading into a toggle heading in the menu',
    before: (page) => openTurnInto(page, 'b10'),
    act: async (page) => {
      await clickTurnInto(page, 'b10', 'toggle-header-2', 'header');
      await expect.poll(() => page.evaluate(() => window.blokInstance?.blocks.getChildren('b10').length)).toBe(9);
    },
  },
  ...([['toggle', 'toggle'], ['callout', 'callout'], ['bulleted-list', 'list'], ['header-1', 'header']] as const).map(([item, type]): Scenario => ({
    name: `turning it into ${item} in the menu`,
    before: (page) => openTurnInto(page, TARGET),
    act: (page) => clickTurnInto(page, TARGET, item, type),
  })),
  { name: 'typing the start of a heading', before: nothing, act: (page) => typeStart(page, '#') },
  { name: 'typing the start of a numbered list', before: nothing, act: (page) => typeStart(page, '1.') },
  { name: 'typing the start of a toggle', before: nothing, act: (page) => typeStart(page, '>') },
  { name: 'opening the block menu', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+/`) },
  {
    name: 'folding a toggle',
    before: nothing,
    act: (page) => page.locator('[data-blok-id="b8"]').getByRole('button').first().click(),
  },
  { name: 'selecting text over blocks with the mouse', before: inTarget, act: dragOverText },
  { name: 'copying text selected over blocks', before: dragOverText, act: (page) => press(page, `${MODIFIER_KEY}+c`) },
  { name: 'cutting text selected over blocks', before: dragOverText, act: (page) => press(page, `${MODIFIER_KEY}+x`) },
  { name: 'making text selected over blocks bold', before: dragOverText, act: (page) => press(page, `${MODIFIER_KEY}+b`) },
  {
    name: 'drawing a selection box',
    before: nothing,
    act: async (page) => {
      await dragDown(page, await gutter(page));
      expect(await selectedCount(page)).toBeGreaterThan(2);
    },
  },
  { name: 'drawing a selection box from outside the editor', before: narrowEditor, act: boxFromOutside },
  {
    name: 'drawing a selection box while the page scrolls',
    before: nothing,
    act: async (page) => {
      await dragAtEdge(page, await gutter(page));
      expect(await selectedCount(page)).toBeGreaterThan(10);
    },
  },
  {
    name: 'moving the mouse beside the text',
    before: inTarget,
    act: async (page) => {
      const box = await boxOf(page.locator('[data-blok-id="b1"]').getByText('Line').first());

      for (const step of [1, 2, 3, 4, 5, 6]) {
        await page.mouse.move(Math.max(1, box.x - 30), box.y + step * 30);
        // Hover listens at most once per 20ms.
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 40)));
      }
    },
  },
  {
    name: 'dragging a block',
    before: (page) => page.locator('[data-blok-id="b1"]').getByText('Line').first().hover(),
    act: async (page) => dragDown(page, await grip(page)),
  },
  {
    name: 'dragging a block while the page scrolls',
    before: (page) => page.locator('[data-blok-id="b1"]').getByText('Line').first().hover(),
    act: async (page) => dragAtEdge(page, await grip(page)),
  },
  {
    name: 'dragging a file from outside over a list row',
    before: (page) => lastListRow(page).scrollIntoViewIfNeeded(),
    act: dragFileOver,
    check: (page) => expect(lastListRow(page)).toHaveAttribute('data-drop-indicator', 'bottom'),
    checksItself: true,
    perBlock: PER_BLOCK_ON_HELD_KEY,
  },
  {
    name: 'undo of a letter',
    before: async (page) => {
      await caretIn(page, TARGET);
      await press(page, 'a');
    },
    act: (page) => press(page, `${MODIFIER_KEY}+z`),
  },
];

/** The text of each saved paragraph. */
const savedLines = (page: Page): Promise<string[]> => page.evaluate(async () => {
  const saved = await window.blokInstance?.save();

  return (saved?.blocks ?? [])
    .filter(({ type }) => type === 'paragraph')
    .map(({ data }) => (data as { text: Array<{ text: string }> }).text.map(({ text }) => text).join(''));
});
const savedTexts = async (page: Page): Promise<string[]> => [...new Set(await savedLines(page))];
/** Every cell of the table holds this text in the saved data. */
const everyCellHolds = (text: string) => async (page: Page, size: number): Promise<void> => {
  expect(await savedLines(page)).toEqual(Array.from({ length: size }, () => text));
};
const selectedCells = (page: Page): Promise<number> => page.locator('[data-blok-table-cell-selected]').count();

const ONE_CELL: Scenario[] = [
  {
    name: 'typing in a table cell',
    document: tableOf,
    before: (page) => caretIn(page, 'r2c1'),
    act: (page) => press(page, 'a'),
    check: async (page) => {
      expect((await savedLines(page)).filter((line) => line !== 'Line').map((line) => line.replace('a', ''))).toEqual(['Line']);
    },
  },
  {
    name: 'Tab to the next cell',
    document: tableOf,
    before: (page) => caretIn(page, 'r2c1'),
    act: (page) => press(page, 'Tab'),
    check: async (page) => {
      expect(await page.evaluate(() => document.activeElement?.closest('[data-blok-id]')?.getAttribute('data-blok-id'))).toBe('r2c2');
    },
  },
  {
    name: 'selecting table cells',
    document: tableOf,
    before: nothing,
    act: async (page) => {
      const box = await boxOf(page.locator('[data-blok-id="r2c1"]'));

      await dragDown(page, { x: box.x + 5, y: box.y + box.height / 2 });
    },
    check: async (page) => {
      expect(await selectedCells(page)).toBeGreaterThan(2);
    },
  },
  {
    name: 'clearing a table that stands after the other blocks',
    document: tableAfter,
    before: (page) => selectEveryCell(page),
    act: (page) => press(page, 'Backspace'),
    check: async (page, size) => {
      expect(await savedLines(page)).toEqual([...Array.from({ length: size }, () => 'Before'), ...Array.from({ length: 100 }, () => '')]);
    },
  },
];

/** Pastes a table with as many cells as the one on the page: over it from its first cell, or as a new one. */
const pasteTableOfThatSize = (page: Page): Promise<void> => page.evaluate(() => {
  const rows = Array.from(document.querySelectorAll('[data-blok-table-row]'), (row) => row.querySelectorAll('[data-blok-table-cell]').length);
  const clipboardData = new DataTransfer();

  clipboardData.setData('text/html', `<table>${rows.map((cells) => `<tr>${'<td>New</td>'.repeat(cells)}</tr>`).join('')}</table>`);
  document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
});
const withPastedCells = async (page: Page): Promise<void> => {
  await caretIn(page, 'r0c0');
  await pasteTableOfThatSize(page);
  await expect.poll(() => savedTexts(page)).toEqual(['New']);
  await settle(page);
};

/** Escape selects the cell, Shift and an arrow adds more. A second Escape would select the row, and Backspace keeps a table's last row. */
const selectEveryCell = async (page: Page): Promise<void> => {
  const rows = await page.locator('[data-blok-table-row]').count();

  await caretIn(page, 'r0c0');
  await press(page, 'Escape', ...Array.from({ length: rows - 1 }, () => 'Shift+ArrowDown'), ...Array.from({ length: 9 }, () => 'Shift+ArrowRight'));
  await expect(page.locator('[data-blok-table-cell-selected]')).toHaveCount(rows * 10);
};
const selectTable = async (page: Page): Promise<void> => {
  await caretIn(page, 'r0c0');
  await expect(async () => {
    await press(page, 'Escape');
    await expect(page.locator('[data-blok-id="table"][data-blok-selected="true"]')).toBeVisible({ timeout: 300 });
  }).toPass();
};
const clearEveryCell = async (page: Page): Promise<void> => {
  await press(page, 'Backspace');
  await expect.poll(() => savedTexts(page)).toEqual(['']);
};


/** Selects the text from the first block with some to the last one. */
const selectAllText = async (page: Page): Promise<void> => {
  await caretIn(page, TARGET);
  await page.evaluate(() => {
    const hosts = [...document.querySelectorAll('#speed [contenteditable="true"]')].filter((host) => host.textContent !== '');
    const range = document.createRange();

    range.setStart(hosts[0], 0);
    range.setEnd(hosts[hosts.length - 1], hosts[hosts.length - 1].childNodes.length);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
  });
  await expect(page.getByTestId('inline-toolbar').locator('[data-blok-item-name="bold"]')).toBeVisible();
};
/** Waits until the start of every text is in a tag, or no text holds that tag. */
const expectTag = async (page: Page, tag: string, held: boolean): Promise<void> => {
  await expect.poll(() => page.evaluate(([name, wanted]) => {
    const hosts = [...document.querySelectorAll('#speed [contenteditable="true"]')].filter((host) => host.textContent !== '');
    const startsIn = (host: Element): boolean => document
      .createTreeWalker(host, NodeFilter.SHOW_TEXT, (node) => node.nodeValue === '' ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT)
      .nextNode()?.parentElement?.closest(name) != null;

    return hosts.length > 0 && (wanted ? hosts.every(startsIn) : hosts.every((host) => host.querySelector(name) === null));
  }, [tag, held] as const)).toBe(true);
};
const pressForTag = async (page: Page, key: string, tag: string, held = true): Promise<void> => {
  await press(page, key);
  await expectTag(page, tag, held);
};

const ALL_TEXT: Scenario[] = [
  { name: 'selecting all text', before: inTarget, act: selectAllText },
  { name: 'making all text bold', before: selectAllText, act: (page) => pressForTag(page, `${MODIFIER_KEY}+b`, 'strong') },
  { name: 'making all text italic', before: selectAllText, act: (page) => pressForTag(page, `${MODIFIER_KEY}+i`, 'i') },
  { name: 'coloring all text', before: selectAllText, act: (page) => pressForTag(page, `${MODIFIER_KEY}+Shift+h`, 'mark') },
  { name: 'making all text inline code', before: selectAllText, act: (page) => pressForTag(page, `${MODIFIER_KEY}+e`, 'code') },
  {
    name: 'clearing the formatting of all text',
    before: selectAllText,
    act: async (page) => {
      await page.getByTestId('inline-toolbar').locator('[data-blok-item-name="clearFormat"]').click();
      await expectTag(page, 'strong, b', false);
    },
  },
  {
    name: 'linking all text',
    // Not in the count: the picker's own highlight still measures every line of text when it opens.
    before: async (page) => {
      await selectAllText(page);
      await press(page, `${MODIFIER_KEY}+k`);
      await page.getByTestId('inline-tool-input').fill('https://example.com');
    },
    act: async (page) => {
      await page.getByTestId('inline-tool-input').press('Enter');
      await expectTag(page, 'a', true);
    },
  },
  {
    name: 'undo of making all text italic',
    before: async (page) => {
      await selectAllText(page);
      await pressForTag(page, `${MODIFIER_KEY}+i`, 'i');
    },
    act: (page) => pressForTag(page, `${MODIFIER_KEY}+z`, 'i', false),
  },
  {
    name: 'redo of making all text italic',
    before: async (page) => {
      await selectAllText(page);
      await pressForTag(page, `${MODIFIER_KEY}+i`, 'i');
      await pressForTag(page, `${MODIFIER_KEY}+z`, 'i', false);
    },
    act: (page) => pressForTag(page, `${MODIFIER_KEY}+Shift+z`, 'i'),
  },
  { name: 'copying all text', before: selectAllText, act: (page) => press(page, `${MODIFIER_KEY}+c`) },
];

const EVERY_BLOCK: Scenario[] = [
  ...ALL_TEXT,
  { name: 'selecting everything', before: inTarget, act: selectAll },
  { name: 'indenting everything', before: selectAll, act: (page) => press(page, 'Tab') },
  { name: 'duplicating everything', before: selectAll, act: (page) => press(page, `${MODIFIER_KEY}+d`) },
  {
    name: 'dragging everything',
    before: async (page) => {
      await selectAll(page);
      await page.locator('[data-blok-id="b1"]').getByText('Line').first().hover();
    },
    checksItself: true,
    act: dragSelected,
  },
  { name: 'deleting everything', before: selectAll, act: (page) => press(page, 'Backspace') },
  {
    name: 'undo of deleting everything',
    before: async (page) => {
      await selectAll(page);
      await press(page, 'Backspace');
    },
    act: (page) => press(page, `${MODIFIER_KEY}+z`),
  },
  { name: 'putting everything into a toggle heading', before: inTarget, act: (page) => turn(page, 'b0', TOP_TOGGLE_HEADING) },
  {
    name: 'undo of putting everything into a toggle heading',
    before: (page) => turn(page, 'b0', TOP_TOGGLE_HEADING),
    act: (page) => press(page, `${MODIFIER_KEY}+z`),
  },
  { name: 'taking everything out of a toggle heading', before: (page) => turn(page, 'b0', TOP_TOGGLE_HEADING), act: (page) => turn(page, 'b0', ['paragraph']) },
  { name: 'turning everything into headings', before: selectAll, act: (page) => pressTurn(page, 3, TARGET, 'header') },
  { name: 'opening Move to for everything', document: pageAndDocumentOf, before: selectBelowDatabase, act: openMoveTo },
  {
    name: 'moving everything into a page',
    document: pageAndDocumentOf,
    before: async (page) => {
      await selectBelowDatabase(page);
      await openMoveTo(page);
    },
    act: (page) => press(page, 'Enter'),
  },
  {
    name: 'undo of moving everything into a page',
    document: pageAndDocumentOf,
    before: moveIntoPage,
    act: (page) => press(page, `${MODIFIER_KEY}+z`),
  },
  {
    name: 'redo of moving everything into a page',
    document: pageAndDocumentOf,
    before: async (page) => {
      await moveIntoPage(page);
      await press(page, `${MODIFIER_KEY}+z`);
    },
    act: (page) => press(page, `${MODIFIER_KEY}+Shift+z`),
  },
  {
    name: 'duplicating a table',
    document: tableOf,
    before: selectTable,
    act: (page) => press(page, `${MODIFIER_KEY}+d`),
    check: (page, size) => everyCellHolds('Line')(page, size * 2),
  },
  { name: 'clearing every cell of a table', document: tableOf, before: selectEveryCell, act: (page) => press(page, 'Backspace'), check: everyCellHolds('') },
  {
    name: 'undo of clearing every cell',
    document: tableOf,
    before: async (page) => {
      await selectEveryCell(page);
      await clearEveryCell(page);
    },
    act: (page) => press(page, `${MODIFIER_KEY}+z`),
    check: everyCellHolds('Line'),
  },
  {
    name: 'saving',
    before: nothing,
    checksItself: true,
    act: saveAll,
  },
];

const OPENING = Object.entries({
  'a page': documentOf,
  'a big table': tableOf,
  'a toggle with many children': toggleOf,
  'a page of callouts': calloutsOf,
}).map(([name, document]): Scenario => ({
  name: `opening ${name}`,
  document: () => [{ id: 'first', type: 'paragraph', data: { text: 'Line' } }],
  before: nothing,
  act: (page, size) => mount(page, document(size)),
  check: async (page, size) => {
    expect(await page.evaluate(() => window.blokInstance?.blocks.getBlocksCount())).toBeGreaterThanOrEqual(document(size).length);
  },
}));

/** Work so big that a square in one function hides in the total. */
const EACH_PART: Scenario[] = [
  ...OPENING,
  {
    name: 'pasting a table as a new block',
    document: (size) => [{ id: 'start', type: 'paragraph', data: { text: 'Line' } }, ...tableOf(size)],
    before: (page) => caretIn(page, 'start'),
    act: pasteTableOfThatSize,
    check: async (page, size) => {
      expect((await savedLines(page)).filter((line) => line === 'New')).toHaveLength(size);
    },
  },
  { name: 'pasting over every cell of a table', document: tableOf, before: (page) => caretIn(page, 'r0c0'), act: pasteTableOfThatSize, check: everyCellHolds('New') },
  { name: 'undo of pasting over every cell', document: tableOf, before: withPastedCells, act: (page) => press(page, `${MODIFIER_KEY}+z`), check: everyCellHolds('Line') },
  {
    name: 'redo of pasting over every cell',
    document: tableOf,
    before: async (page) => {
      await withPastedCells(page);
      await press(page, `${MODIFIER_KEY}+z`);
      await expect.poll(() => savedTexts(page)).toEqual(['Line']);
    },
    act: (page) => press(page, `${MODIFIER_KEY}+Shift+z`),
    check: everyCellHolds('New'),
  },
];

/**
 * Whether the page differs from the last call: its blocks, what is open over
 * them, the caret, the scroll place, or a copy that Blok made. Left out is what
 * changes for a key that Blok ignores: the block toolbar, the focus mark and the
 * screen reader message, which a timer clears.
 */
const hasChanged = (page: Page): Promise<boolean> => page.evaluate(() => {
  const store = window as Window & { speedLaw?: { state: string; copies: number } };

  if (store.speedLaw === undefined) {
    const law = { state: '', copies: 0 };

    store.speedLaw = law;
    ['copy', 'cut'].forEach((name) => window.addEventListener(name, (event) => {
      law.copies += event.defaultPrevented ? 1 : 0;
    }));
  }
  const selection = document.getSelection();
  const caret = [selection?.anchorNode, selection?.focusNode].map((node) =>
    [(node instanceof Element ? node : node?.parentElement)?.closest('[data-blok-id]')?.getAttribute('data-blok-id'), node?.textContent].join());
  const body = document.body.cloneNode(true) as HTMLElement;

  body.querySelectorAll('[data-blok-toolbar], [data-blok-announcer]').forEach((element) => element.remove());
  body.querySelectorAll('[data-blok-focus-mark]').forEach((element) => element.removeAttribute('data-blok-focus-mark'));
  const state = [body.innerHTML, ...caret, selection?.anchorOffset, selection?.focusOffset, window.scrollY, store.speedLaw.copies].join('\n');
  const changed = state !== store.speedLaw.state;

  store.speedLaw.state = state;

  return changed;
});

/** Runs the scenario's action inside `measure`, and fails when it did nothing: such a row is green for no reason. */
const acting = async <Result>(
  page: Page,
  { act, name, checksItself }: Scenario,
  size: number,
  measure: (action: () => Promise<void>) => Promise<Result>
): Promise<Result> => {
  await hasChanged(page);
  const result = await measure(async () => {
    await act(page, size);
    await settle(page);
  });

  expect(checksItself === true || await hasChanged(page), `"${name}" changed nothing on the page`).toBe(true);

  return result;
};

/** A page of its own per count: on a reused page Chrome misses loops it compiled before. */
const workAt = async (browser: Browser, size: number, scenario: Scenario, count = countWork): Promise<Map<string, number>> => {
  const { document = documentOf, before, check, onPhone = false } = scenario;
  const context = await browser.newContext(onPhone ? PHONE : {});
  const page = await context.newPage();

  if (onPhone) {
    await page.addInitScript(() => window.addEventListener('DOMContentLoaded', () => {
      const viewport = window.document.createElement('meta');

      viewport.name = 'viewport';
      viewport.content = 'width=device-width, initial-scale=1';
      window.document.head.append(viewport);
    }));
  }

  await open(page, document(size));
  await before(page);
  await settle(page);

  const work = await acting(page, scenario, size, (action) => count(page, action));

  await check?.(page, size);
  await context.close();

  return work;
};

/** Layouts and ranges for the same action, which code runs do not show. */
const browserWorkAt = async (browser: Browser, size: number, { document = documentOf, before, act }: Scenario): Promise<{ layouts: number; ranges: number }> => {
  const page = await browser.newPage();
  const work = { layouts: NaN, ranges: NaN };

  await open(page, document(size));
  await before(page);
  await settle(page);
  work.ranges = await rangesOf(page, async () => {
    work.layouts = await layoutsOf(page, async () => {
      await act(page, size);
      await settle(page);
    });
  });
  await page.close();

  return work;
};

type Growth = (short: Map<string, number>, long: Map<string, number>) => number;

/** The place whose work grows most. */
const steepest: Growth = (short, long) => Math.max(...[...long].map(([place, count]) => count / Math.max(short.get(place) ?? 0, RARE)));

const total = (work: Map<string, number>): number => [...work.values()].reduce((sum, count) => sum + count, 0);

/**
 * How the work grows with the document. A few handlers run once per frame or per
 * 20ms, so a slow machine can count more of them: a count over the limit is taken
 * again and the lowest one stands.
 */
const lowestGrowth = async (
  browser: Browser,
  scenario: Scenario,
  growth: Growth,
  limit: number,
  count = countWork
): Promise<number> => {
  const short = await workAt(browser, SHORT, scenario, count);
  const attempt = async (triesLeft: number): Promise<number> => {
    const measured = growth(short, await workAt(browser, LONG, scenario, count));

    return measured < limit || triesLeft === 0 ? measured : Math.min(measured, await attempt(triesLeft - 1));
  };

  expect(total(short)).toBeGreaterThan(0);

  return attempt(2);
};

/**
 * One step that changes every block. What it reads from the page (the caret, the
 * scroll place, the toolbar's place) must be read before the first change or in
 * the frame: a read between styles the whole page, and the paint styles it again.
 * Undo of deleting everything is not here: the focus is in a block that goes
 * away, and Chrome styles the page to move it.
 */
const MANY_AT_ONCE: Scenario[] = [
  { name: 'undo of moving everything into a page', document: pageAndDocumentOf, before: moveIntoPage, act: (page) => press(page, `${MODIFIER_KEY}+z`), forced: 1 },
  {
    name: 'redo of moving everything into a page',
    document: pageAndDocumentOf,
    before: async (page) => {
      await moveIntoPage(page);
      await press(page, `${MODIFIER_KEY}+z`);
    },
    act: (page) => press(page, `${MODIFIER_KEY}+Shift+z`),
  },
  {
    name: 'undo of duplicating everything',
    before: async (page) => {
      await selectAll(page);
      await press(page, `${MODIFIER_KEY}+d`);
    },
    act: (page) => press(page, `${MODIFIER_KEY}+z`),
  },
  {
    name: 'redo of duplicating everything',
    before: async (page) => {
      await selectAll(page);
      await press(page, `${MODIFIER_KEY}+d`, `${MODIFIER_KEY}+z`);
    },
    act: (page) => press(page, `${MODIFIER_KEY}+Shift+z`),
    forced: 1,
  },
  { name: 'duplicating everything at once', before: selectAll, act: (page) => press(page, `${MODIFIER_KEY}+d`), forced: 1 },
  {
    name: 'pasting as many blocks as there are',
    before: (page) => caretIn(page, 'b1'),
    act: (page, size) => page.evaluate((lines) => {
      const clipboardData = new DataTransfer();

      clipboardData.setData('text/html', '<p>New</p>'.repeat(lines));
      document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, size),
    // The caret goes into the last pasted block.
    forced: 1,
  },
];

type WithBrowser = (fixtures: { browser: Browser }) => Promise<void>;

/** Two halves of a list too long for one spec file. */
export const halvesOf = (scenarios: Scenario[]): [Scenario[], Scenario[]] => {
  const middle = Math.ceil(scenarios.length / 2);

  return [scenarios.slice(0, middle), scenarios.slice(middle)];
};

export const costsTheSame = (scenario: Scenario): WithBrowser => async ({ browser }) => {
  const perBlock: Growth = (short, long) => (total(long) - total(short)) / (LONG - SHORT);
  const limit = scenario.perBlock ?? PER_BLOCK;

  expect(await lowestGrowth(browser, scenario, perBlock, limit)).toBeLessThan(limit);
};

export const growsNoFaster = (scenario: Scenario): WithBrowser => async ({ browser }) => {
  const times: Growth = (short, long) => total(long) / total(short);

  expect(await lowestGrowth(browser, scenario, times, WHOLE)).toBeLessThan(WHOLE);
};

export const stylesOnlyForThePaint = (scenario: Scenario) => async ({ page }: { page: Page }): Promise<void> => {
  await open(page, (scenario.document ?? documentOf)(LONG));
  await scenario.before(page);
  await settle(page);

  const forced = await acting(page, scenario, LONG, (action) => forcedStyles(page, LONG, action));

  expect(forced.slice(scenario.forced ?? 0), forced.join('\n')).toEqual([]);
};

export const laysOutNoMoreOften = (scenario: Scenario): WithBrowser => async ({ browser }) => {
  const short = await browserWorkAt(browser, SHORT, scenario);
  const long = await browserWorkAt(browser, LONG, scenario);

  expect(long.layouts - short.layouts).toBeLessThan(MORE_BROWSER_WORK);
  expect(long.ranges - short.ranges).toBeLessThan(MORE_BROWSER_WORK);
};

// The browser needs time of its own to paint such a selection, so the toolbar may not ask every block.
export const opensTheToolbar: WithBrowser = async ({ browser }) => {
  const perBlock: Growth = (short, long) => (total(long) - total(short)) / (LONG - SHORT);

  expect(await lowestGrowth(browser, { name: 'selecting all text', before: inTarget, act: selectAllText }, perBlock, TOOLBAR)).toBeLessThan(TOOLBAR);
};

export const noPartGrowsFaster = (scenario: Scenario): WithBrowser => async ({ browser }) => {
  expect(await lowestGrowth(browser, scenario, steepest, EACH_PLACE)).toBeLessThan(EACH_PLACE);
};

// A listener of every added, removed or moved block may look at that block, not at all that came with it.
export const noLookupReadsMore = (scenario: Scenario): WithBrowser => async ({ browser }) => {
  expect(await lowestGrowth(browser, scenario, steepest, EACH_PLACE, countSearched)).toBeLessThan(EACH_PLACE);
};

// At the end, so a new row at the head of a list merges by itself.
export { ALL_TEXT, EACH_PART, EVERY_BLOCK, EXACT_COUNTS, MANY_AT_ONCE, ONE_BLOCK, ONE_CELL };
