/**
 * Speed law: an action on one block costs the same in a long document, and an
 * action on every block costs no more per block than in a short one.
 *
 * It counts how often Blok's code runs, not milliseconds, so a busy machine
 * cannot fail it. On a failure, look for a walk over every block or a DOM write
 * to every block. See .claude/rules/speed.md.
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import type { Blok, OutputBlockData } from '@/types';
import { MODIFIER_KEY } from '../../../../src/components/constants';
import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';
import { countWork } from '../helpers/work-count';

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

const SHORT = 400;
const LONG = 1200;
/**
 * Code runs a one-block action may add for each further block. Room for a few
 * plain loops, with some for background work that lands in the measurement; a
 * DOM write to every block costs more than this.
 */
const PER_BLOCK = 40;
/**
 * The document triples, so work that keeps pace triples too and a square is
 * nine times as much. Room for the few cheap squares left, such as every toggle
 * hearing of every change.
 */
const WHOLE = 6.5;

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

const open = async (page: Page, documentBlocks: OutputBlockData[]): Promise<void> => {
  const turnedOff = await withoutDevChecks(page);

  await page.goto(TEST_PAGE_URL);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async (blocks) => {
    // A variable keeps TypeScript from resolving the built file.
    const toolsUrl = '/dist/tools.mjs';
    const { Paragraph, Header, List, Quote, Toggle, Table } = await import(toolsUrl) as Record<string, unknown>;
    const holder = document.createElement('div');

    holder.id = 'speed';
    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({
      holder,
      tools: { paragraph: Paragraph, header: Header, list: List, quote: Quote, toggle: Toggle, table: Table } as never,
      data: { blocks },
    });
    await window.blokInstance.isReady;
  }, documentBlocks);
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

interface Scenario {
  name: string;
  /** The document at a size; a mix of blocks when left out. */
  document?: (size: number) => OutputBlockData[];
  before: (page: Page) => Promise<void>;
  act: (page: Page) => Promise<void>;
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

/** Presses at `from` and drags down 180px in a few moves: work per move is what grows with the document. */
const dragDown = async (page: Page, from: { x: number; y: number }, steps = [1, 2, 3, 4, 5, 6]): Promise<void> => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const step of steps) {
    await page.mouse.move(from.x + step * 5, from.y + step * 30);
  }
  await page.mouse.up();
};
const nothing = (): Promise<void> => Promise.resolve();

const ONE_BLOCK: Scenario[] = [
  { name: 'typing a letter', before: inTarget, act: (page) => press(page, 'a') },
  { name: 'Enter', before: inTarget, act: (page) => press(page, 'Enter') },
  { name: 'Tab', before: (page) => caretIn(page, 'b12'), act: (page) => press(page, 'Tab') },
  { name: 'moving the caret down', before: inTarget, act: (page) => press(page, 'ArrowDown') },
  { name: 'clicking another block', before: inTarget, act: (page) => caretIn(page, 'b13') },
  { name: 'selecting the block', before: inTarget, act: (page) => press(page, 'Escape') },
  { name: 'extending the selection', before: inSelection, act: (page) => press(page, 'Shift+ArrowDown') },
  { name: 'deleting the selection', before: inSelection, act: (page) => press(page, 'Backspace') },
  { name: 'duplicating the block', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+d`) },
  { name: 'moving the block down', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+Shift+ArrowDown`) },
  { name: 'turning it into a heading', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+Alt+1`) },
  { name: 'opening the block menu', before: inTarget, act: (page) => press(page, `${MODIFIER_KEY}+/`) },
  {
    name: 'folding a toggle',
    before: nothing,
    act: (page) => page.locator('[data-blok-id="b8"]').getByRole('button').first().click(),
  },
  {
    name: 'selecting text over blocks with the mouse',
    before: inTarget,
    act: async (page) => {
      const box = await boxOf(page.locator('[data-blok-id="b1"]').getByText('Line').first());

      await dragDown(page, { x: box.x + 5, y: box.y + box.height / 2 });
    },
  },
  {
    name: 'drawing a selection box',
    before: nothing,
    act: async (page) => {
      const box = await boxOf(page.locator('[data-blok-id="b1"]'));

      // Each move measures every block once, so two moves are enough to tell that from more.
      await dragDown(page, { x: Math.max(1, box.x - 60), y: box.y + 2 }, [3, 6]);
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
    act: async (page) => {
      const box = await boxOf(page.getByTestId('settings-toggler'));

      await dragDown(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    },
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

const ONE_CELL: Scenario[] = [
  { name: 'typing in a table cell', document: tableOf, before: (page) => caretIn(page, 'r2c1'), act: (page) => press(page, 'a') },
  { name: 'Tab to the next cell', document: tableOf, before: (page) => caretIn(page, 'r2c1'), act: (page) => press(page, 'Tab') },
  {
    name: 'selecting table cells',
    document: tableOf,
    before: nothing,
    act: async (page) => {
      const box = await boxOf(page.locator('[data-blok-id="r2c1"]'));

      await dragDown(page, { x: box.x + 5, y: box.y + box.height / 2 });
    },
  },
  {
    name: 'undo of aligning a table cell',
    document: tableOf,
    before: async (page) => {
      await caretIn(page, 'r2c1');
      await page.evaluate(async () => {
        const table = (await window.blokInstance?.save())?.blocks.find(({ id }) => id === 'table');
        const content = structuredClone((table?.data as { content: Record<string, unknown>[][] }).content);

        content[2][1].placement = 'middle-center';
        await window.blokInstance?.blocks.update('table', { content });
      });
    },
    act: (page) => press(page, `${MODIFIER_KEY}+z`),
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
  await expect(page.getByText('Line')).toHaveCount(0);
  await settle(page);
};

const EVERY_BLOCK: Scenario[] = [
  {
    name: 'pasting a table as a new block',
    document: (size) => [{ id: 'start', type: 'paragraph', data: { text: 'Line' } }, ...tableOf(size)],
    before: (page) => caretIn(page, 'start'),
    act: pasteTableOfThatSize,
  },
  { name: 'pasting over every cell of a table', document: tableOf, before: (page) => caretIn(page, 'r0c0'), act: pasteTableOfThatSize },
  { name: 'undo of pasting over every cell', document: tableOf, before: withPastedCells, act: (page) => press(page, `${MODIFIER_KEY}+z`) },
  {
    name: 'redo of pasting over every cell',
    document: tableOf,
    before: async (page) => {
      await withPastedCells(page);
      await press(page, `${MODIFIER_KEY}+z`);
    },
    act: (page) => press(page, `${MODIFIER_KEY}+Shift+z`),
  },
  { name: 'selecting everything', before: inTarget, act: selectAll },
  { name: 'indenting everything', before: selectAll, act: (page) => press(page, 'Tab') },
  { name: 'duplicating everything', before: selectAll, act: (page) => press(page, `${MODIFIER_KEY}+d`) },
  { name: 'deleting everything', before: selectAll, act: (page) => press(page, 'Backspace') },
  {
    name: 'undo of deleting everything',
    before: async (page) => {
      await selectAll(page);
      await press(page, 'Backspace');
    },
    act: (page) => press(page, `${MODIFIER_KEY}+z`),
  },
  {
    name: 'saving',
    before: nothing,
    act: (page) => page.evaluate(async () => {
      await window.blokInstance?.save();
    }),
  },
];

/** A page of its own per count: on a reused page Chrome misses loops it compiled before. */
const workAt = async (browser: Browser, size: number, { document = documentOf, before, act }: Scenario): Promise<number> => {
  const context = await browser.newContext();
  const page = await context.newPage();

  await open(page, document(size));
  await before(page);
  await settle(page);

  const work = await countWork(page, async () => {
    await act(page);
    await settle(page);
  });

  await context.close();

  return work;
};

/**
 * How the work grows with the document. Work left over from opening the page can
 * land in a count and only ever adds to it, so a count over the limit is taken
 * again and the lowest one stands.
 */
const lowestGrowth = async (
  browser: Browser,
  scenario: Scenario,
  growth: (short: number, long: number) => number,
  limit: number
): Promise<number> => {
  const short = await workAt(browser, SHORT, scenario);
  const attempt = async (triesLeft: number): Promise<number> => {
    const measured = growth(short, await workAt(browser, LONG, scenario));

    return measured < limit || triesLeft === 0 ? measured : Math.min(measured, await attempt(triesLeft - 1));
  };

  expect(short).toBeGreaterThan(0);

  return attempt(2);
};

test.describe('a heavy document stays fast', () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const scenario of [...ONE_BLOCK, ...ONE_CELL]) {
    test(`${scenario.name} costs the same in a long document`, async ({ browser }) => {
      const perBlock = (short: number, long: number): number => (long - short) / (LONG - SHORT);

      expect(await lowestGrowth(browser, scenario, perBlock, PER_BLOCK)).toBeLessThan(PER_BLOCK);
    });
  }

  for (const scenario of EVERY_BLOCK) {
    test(`${scenario.name} grows no faster than the document`, async ({ browser }) => {
      const times = (short: number, long: number): number => long / short;

      expect(await lowestGrowth(browser, scenario, times, WHOLE)).toBeLessThan(WHOLE);
    });
  }
});
