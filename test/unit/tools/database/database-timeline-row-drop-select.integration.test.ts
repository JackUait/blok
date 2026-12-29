import { afterEach, describe, expect, it } from 'vitest';

import type { PropertyDefinition } from '../../../../src/tools/database/types';
import { buildTool, fakeRow, makeDoc, tableData } from './tier3-harness';

/** research/verify/db2.json, db-timeline-row-reorder: Notion leaves a reordered row selected, title and bar. */

const SCHEMA: PropertyDefinition[] = [
  { id: 'title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'due', name: 'Due', type: 'date', position: 'a1' },
];

type Built = ReturnType<typeof buildTool>;
const built: Built[] = [];

describe('timeline row drop', () => {
  afterEach(() => {
    built.splice(0).forEach(({ tool }) => tool.destroy());
  });

  it('leaves the moved row selected', () => {
    const result = buildTool(makeDoc([
      fakeRow('a', 'db', { title: 'A', due: '2026-10-20' }, 'a0'),
      fakeRow('b', 'db', { title: 'B', due: '2026-10-21' }, 'a1'),
    ]), {}, tableData(SCHEMA, { type: 'timeline', timelineBy: 'due', showTimelineTable: true }));

    built.push(result);
    const handlers = (result.tool as unknown as { view: { options: { handlers: { moveRow: (r: unknown) => void } } } }).view.options.handlers;

    handlers.moveRow({ rowId: 'a', afterRowId: 'b', beforeRowId: null, groupKey: '', fromGroupKey: '' });

    expect(result.el.querySelector('[data-blok-database-timeline-row][data-row-id="a"]')?.hasAttribute('data-blok-database-row-selected')).toBe(true);
    expect(result.el.querySelector('[data-blok-database-timeline-row][data-row-id="b"]')?.hasAttribute('data-blok-database-row-selected')).toBe(false);
  });

  // shots/notion db-gallery-timeline-reorder-sorted-refused.timeline.f3: the row is picked behind the sorting question.
  it('leaves the row selected while the drop in a sorted timeline waits on the question', () => {
    const result = buildTool(makeDoc([
      fakeRow('a', 'db', { title: 'A', due: '2026-10-20' }, 'a0'),
      fakeRow('b', 'db', { title: 'B', due: '2026-10-21' }, 'a1'),
    ]), {}, tableData(SCHEMA, { type: 'timeline', timelineBy: 'due', showTimelineTable: true, sorts: [{ propertyId: 'title', direction: 'asc' }] }));

    built.push(result);
    const handlers = (result.tool as unknown as { view: { options: { handlers: { moveRow: (r: unknown) => void } } } }).view.options.handlers;

    handlers.moveRow({ rowId: 'a', afterRowId: 'b', beforeRowId: null, groupKey: '', fromGroupKey: '' });

    expect(document.querySelector('[data-blok-database-confirm]')).not.toBeNull();
    expect(result.el.querySelector('[data-blok-database-timeline-row][data-row-id="a"]')?.hasAttribute('data-blok-database-row-selected')).toBe(true);
  });
});
