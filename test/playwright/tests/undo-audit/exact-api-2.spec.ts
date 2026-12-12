import type { Page } from '@playwright/test';

import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact, pause, snapshotExact, type ExactSnapshot } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "API-41 renderFromHTML is one undo step back to the old document (Chromium)",
  "API-53 an untitled page: undo walks past a host title back to no title (Chromium)",
  "API-60 agent block.delete of the shown tab: undo shows it again (Chromium)",
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/**
 * API part 2 in Chromium: the database draft walk (API-45), and browser
 * repros of every jsdom red in test/unit/undo-audit/exact-api-2.test.ts.
 */

type Block = Record<string, unknown>;

const P = (id: string, text: string, parent?: string): Block =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const TOP: Block[] = [P('c1', 'first'), P('c2', 'second'), P('out', 'outside')];
const TOGGLE: Block[] = [
  { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2'] },
  P('c1', 'first', 'box'), P('c2', 'second', 'box'), P('out', 'outside'),
];
const CALLOUT: Block[] = [
  { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'c2'] },
  P('c1', 'first', 'box'), P('c2', 'second', 'box'), P('out', 'outside'),
];

const mount = (page: Page, blocks: Block[]): Promise<void> => mountExact(page, blocks as never);

/** Mounts with a data-holding block tune `mark`; a class cannot cross page.evaluate. */
const mountWithTune = async (page: Page, blocks: Block[]): Promise<void> => {
  await mount(page, [P('tmp', 'tmp')]);
  await page.evaluate(async (list) => {
    await window.blokInstance?.destroy?.();
    document.getElementById('blok')?.remove();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);

    class MarkTune {
      public static isTune = true;
      private readonly data: { on: boolean };

      constructor({ data }: { data?: { on: boolean } }) {
        this.data = data ?? { on: false };
      }

      public render(): HTMLElement {
        return document.createElement('div');
      }

      public save(): { on: boolean } {
        return this.data;
      }
    }
    const blok = new window.Blok({ holder: 'blok', tools: { mark: { class: MarkTune } }, tunes: ['mark'], data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, blocks);
  await pause(page);
};

const history = (page: Page, kind: 'undo' | 'redo'): Promise<void> => page.evaluate(async (k) => {
  window.blokInstance?.history[k]();
  await new Promise(r => setTimeout(r, 300));
}, kind);

const canUndo = (page: Page): Promise<boolean | undefined> => page.evaluate(() => window.blokInstance?.history.canUndo());

const savedTextOf = (page: Page, id: string): Promise<string> => page.evaluate(async (blockId) => {
  const saved = await window.blokInstance?.save();
  const text: unknown = saved?.blocks.find(block => block.id === blockId)?.data.text;

  return Array.isArray(text) ? text.map(seg => String((seg as { text?: string }).text ?? '')).join('') : String(text);
}, id);

const agentRun = (page: Page, commands: unknown[]): Promise<boolean> => page.evaluate(async (list) => {
  const agent = (window.blokInstance as unknown as {
    agent: { begin: (o: unknown) => { execute: (b: unknown) => Promise<{ ok: boolean }>; end: () => void } };
  }).agent;
  const turn = agent.begin({ agent: { id: 'bot', name: 'Bot' } });
  const result = await turn.execute({ commands: list });

  turn.end();

  return result.ok;
}, commands);

const expectSame = (actual: ExactSnapshot, expected: ExactSnapshot, when: string): void => {
  expect(actual.saved, `${when}: saved`).toEqual(expected.saved);
  expect(actual.model, `${when}: model`).toEqual(expected.model);
  expect(actual.dom, `${when}: dom`).toEqual(expected.dom);
};

const DB: Block[] = [
  {
    id: 'db1',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [
        { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
        { id: 'p-notes', name: 'Notes', type: 'text', position: 'a1' },
      ],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['p-notes'] }],
      activeViewId: 'v1',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db1', data: { position: 'a0', properties: { 'p-title': 'Alpha', 'p-notes': 'old' } } },
  { id: 'r2', type: 'database-row', parent: 'db1', data: { position: 'a1', properties: { 'p-title': 'Beta', 'p-notes': 'beta note' } } },
];

test.describe('API part 2: undo exactness in Chromium', () => {
  test('API-45 history.undo() with an open database cell draft commits it as a step, then undoes it exactly', async ({ page }) => {
    await mount(page, DB);
    const before = await snapshotExact(page);
    const cell = page.locator('[data-blok-database-table-row][data-row-id="r2"] [role="gridcell"][data-property-id="p-notes"]');
    const field = page.locator('[data-blok-database-cell-editor] [data-blok-database-cell-input]');

    await cell.click();
    await expect(field).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' DRAFT');
    await expect(field).toHaveValue('beta note DRAFT');

    await history(page, 'undo');
    await pause(page);
    await expect(field).toHaveCount(0);
    expectSame(await snapshotExact(page), before, 'undo');
    expect(await canUndo(page), 'a phantom step remains').toBe(false);

    await history(page, 'redo');
    await pause(page);
    const after = await snapshotExact(page);

    expect(JSON.stringify(after.saved)).toContain('beta note DRAFT');
    await history(page, 'undo');
    await pause(page);
    expectSame(await snapshotExact(page), before, 'undo after redo');
    await history(page, 'redo');
    await pause(page);
    expectSame(await snapshotExact(page), after, 'redo again');
  });

  test('API-37 clear right after an update undoes only the clear (Chromium)', async ({ page }) => {
    await mount(page, TOP);
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.update('c1', { text: 'edited' });
      // A new task: writes in one task are one step by design.
      await new Promise(r => setTimeout(r, 0));
      await window.blokInstance?.blocks.clear();
    });
    await pause(page);
    await history(page, 'undo');

    expect(await savedTextOf(page, 'c1'), 'one undo also reverted the update before the clear').toBe('edited');
  });

  test('API-41 renderFromHTML is one undo step back to the old document (Chromium)', async ({ page }) => {
    await mount(page, TOP);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        await window.blokInstance?.blocks.renderFromHTML('<h2>T</h2><p>x</p>');
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).toContain('header');
  });

  test('API-53 an untitled page: undo walks past a host title back to no title (Chromium)', async ({ page }) => {
    await mountExact(page, TOP as never, { pageTitle: true });
    const s0 = await snapshotExact(page);

    await page.evaluate(async () => {
      const title = (window.blokInstance as unknown as { title: { set: (t: string, o?: { record?: boolean }) => void } }).title;
      const task = (): Promise<void> => new Promise(r => setTimeout(r, 0));

      title.set('A');
      await task();
      title.set('Host', { record: false });
      await task();
      title.set('C');
      await task();
    });
    await pause(page);
    await history(page, 'undo');
    await history(page, 'undo');

    const back = await snapshotExact(page);

    expect(back.model, 'two undos: model').toEqual(s0.model);
    expectSame(back, s0, 'two undos');
  });

  test('API-57 marks.apply right after an update undoes only the mark (Chromium)', async ({ page }) => {
    await mount(page, TOP);
    await page.evaluate(async () => {
      await window.blokInstance?.blocks.update('c2', { text: 'changed' });
      await new Promise(r => setTimeout(r, 0));
      const editable = document.querySelector('[data-blok-id="c1"] [contenteditable="true"]');
      const range = document.createRange();

      range.setStart(editable?.firstChild ?? document.body, 0);
      range.setEnd(editable?.firstChild ?? document.body, 3);
      (window.blokInstance as unknown as { marks: { apply: (s: { tag: string }, st: undefined, r: Range) => void } }).marks.apply({ tag: 'b' }, undefined, range);
    });
    await pause(page);
    await history(page, 'undo');

    expect(await savedTextOf(page, 'c2'), 'one undo also reverted the update before the mark').toBe('changed');
  });

  for (const [name, blocks] of [['toggle', TOGGLE], ['callout', CALLOUT]] as const) {
    test(`API-60 agent block.delete of a ${name} takes its children; one undo brings them back (Chromium)`, async ({ page }) => {
      await mount(page, blocks);
      const { after } = await expectExactUndoE2E(page, async () => {
        expect(await agentRun(page, [{ name: 'block.delete', args: { id: 'box' } }])).toBe(true);
      }, { via: 'api' });

      expect(after.saved).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: 'c1' })]));
    });
  }

  test('API-59 agent block.insert with tunes into a column keeps the tunes through redo (Chromium)', async ({ page }) => {
    await mountWithTune(page, [
      { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
      { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1'] },
      P('c1', 'first', 'box'),
      { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
      P('x', 'right', 'col2'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      expect(await agentRun(page, [{
        name: 'block.insert',
        args: { id: 'n1', type: 'paragraph', parentId: 'box', position: 'end', data: { text: 'agent' }, tunes: { mark: { on: true } } },
      }])).toBe(true);
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).toContain('"on":true');
  });

  test('API-60 agent block.delete of the shown tab: undo shows it again (Chromium)', async ({ page }) => {
    await mount(page, [
      { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
      { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['c1', 'c2'] },
      P('c1', 'first', 'box'), P('c2', 'second', 'box'),
      { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
      P('y', 'beta body', 'tab2'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      expect(await agentRun(page, [{ name: 'block.delete', args: { id: 'box' } }])).toBe(true);
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).not.toContain('Alpha');
  });

  test('API-62 agent block.update with null keys: undo restores them (Chromium)', async ({ page }) => {
    await mount(page, [{ id: 'c1', type: 'callout', data: { emoji: '💡', textColor: 'red', backgroundColor: null } }, P('c2', 'x')]);
    const { after } = await expectExactUndoE2E(page, async () => {
      expect(await agentRun(page, [{ name: 'block.update', args: { id: 'c1', data: { emoji: null, textColor: null } } }])).toBe(true);
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).not.toContain('red');
  });

  test('API-63 agent text.insert on a nested list item loaded without depth (Chromium)', async ({ page }) => {
    await mount(page, [
      { id: 'l0', type: 'list', data: { text: 'parent', style: 'unordered' }, content: ['c1'] },
      { id: 'c1', type: 'list', parent: 'l0', data: { text: 'first', style: 'unordered' } },
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndoE2E(page, async () => {
      expect(await agentRun(page, [{ name: 'text.insert', args: { id: 'c1', at: 0, text: 'pre ' } }])).toBe(true);
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).toContain('pre first');
  });
});
