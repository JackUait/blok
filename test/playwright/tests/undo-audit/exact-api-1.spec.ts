import { expect, test } from '../helpers/shared-page';
import { expectExactUndoE2E, mountExact } from '../helpers/undo-exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
test.beforeEach(({}, testInfo) => {
  testInfo.fixme(OPEN_DEFECTS.has(testInfo.title), 'open undo defect');
});

/** Chromium repros of the reds in test/unit/undo-audit/exact-api-1.test.ts. */

const P = (id: string, text: string, parent?: string): Record<string, unknown> =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

type Api = Record<string, (...args: unknown[]) => unknown>;

const DATABASE = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: [
        { id: 'prop-title', name: 'Title', type: 'title', position: 'a0' },
        {
          id: 'prop-status',
          name: 'Status',
          type: 'select',
          position: 'a1',
          config: {
            options: [
              { id: 'opt-todo', label: 'Todo', color: 'gray', position: 'a0' },
              { id: 'opt-done', label: 'Done', color: 'green', position: 'a1' },
            ],
          },
        },
      ],
      views: [
        { id: 'view-1', name: 'Board', type: 'board', position: 'a0', groupBy: 'prop-status', sorts: [], filters: [], visibleProperties: ['prop-title'] },
      ],
      activeViewId: 'view-1',
      title: 'Tasks',
    },
    content: ['row-1', 'row-2'],
  },
  { id: 'row-1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'prop-title': 'Card one', 'prop-status': 'opt-todo' } }, content: ['body1'] },
  P('body1', 'row body', 'row-1'),
  { id: 'row-2', type: 'database-row', parent: 'db-1', data: { position: 'a1', properties: { 'prop-title': 'Card two', 'prop-status': 'opt-done' } } },
  P('out', 'outside'),
];

test.describe('API part 1: undo restores the exact document (Chromium)', () => {
  test('API-5 insertAt at the root end with select:true (top)', async ({ page }) => {
    await mountExact(page, [P('c1', 'first'), P('c2', 'second'), P('out', 'outside')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(() => {
        (window.blokInstance?.blocks as unknown as Api).insertAt('paragraph', { text: 'new' }, { position: 'end', id: 'n1', select: true });
      });
    }, { via: 'api' });

    expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'n1' })]));
  });

  test('API-14 derived update joins the step that wrote a text source key (top)', async ({ page }) => {
    await mountExact(page, [P('c1', 'first'), P('c2', 'second'), P('out', 'outside')] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(async () => {
        const blocks = window.blokInstance?.blocks as unknown as Api;

        await blocks.update('c1', { text: 'src' });
        blocks.transactWithoutCapture(() => {
          void blocks.update('c2', { text: 'derived' });
        }, { derivedFrom: 'c1', from: ['text'] });
      });
    }, { via: 'api' });

    expect(JSON.stringify(after.saved)).toContain('derived');
  });

  test('API-23 moveTo a nested list item out to the root (list-nested)', async ({ page }) => {
    await mountExact(page, [
      { id: 'l1', type: 'list', data: { text: 'Level one', style: 'unordered' }, content: ['l2'] },
      { id: 'l2', type: 'list', data: { text: 'Level two', style: 'unordered', depth: 1 }, parent: 'l1' },
      P('out', 'outside'),
    ] as never);
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(() => {
        (window.blokInstance?.blocks as unknown as Api).moveTo('l2', { parentId: null, position: 'end' });
      });
    }, { via: 'api' });

    expect(after.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'l2', parent: null })]));
  });

  test('API-32 insertInsideParent into a database row page (database-row-page)', async ({ page }) => {
    await mountExact(page, DATABASE as never);
    // Redo opens the row page; Notion keeps row pages out of undo (notion-run case 9).
    const { after } = await expectExactUndoE2E(page, async () => {
      await page.evaluate(() => {
        const blocks = window.blokInstance?.blocks as unknown as Api;
        const at = (blocks.getBlockIndex('body1') as number) + 1;

        blocks.insertInsideParent('row-1', at, { text: 'np' }, undefined, { id: 'n1' });
      });
    }, { via: 'api', dataOnly: true });

    expect(after.model).toEqual(expect.objectContaining({
      blocks: expect.arrayContaining([expect.objectContaining({ id: 'n1' })]),
    }));
  });
});
