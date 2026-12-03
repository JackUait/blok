import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData, DatabaseViewConfig } from '../../../../src/tools/database/types';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';
import { buildDatabase, makeDoc, rowSeed } from './structure-harness';

vi.mock('../../../../src/blok', () => ({
  Blok: class MockBlok {
    readonly isReady = Promise.resolve();

    save(): Promise<{ blocks: never[] }> {
      return Promise.resolve({ blocks: [] });
    }

    destroy(): void {}
  },
}));

const data = (view: Partial<DatabaseViewConfig>): DatabaseData => ({
  schema: [
    { id: 'title', name: 'Name', type: 'title', position: 'a0' },
    { id: 'sel', name: 'Select', type: 'select', position: 'a1', config: { options: [{ id: 'red', label: 'Red', color: 'yellow', position: 'a0' }] } },
    { id: 'due', name: 'Due', type: 'date', position: 'a2' },
  ],
  views: [{ id: 'v', name: 'View', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['title', 'sel', 'due'], ...view }],
  activeViewId: 'v',
});

/** A database in `locale`. The menus measure wide, so a content-sized menu would not keep its table width. */
const build = (view: Partial<DatabaseViewConfig>, locale: string): HTMLElement => {
  const doc = makeDoc([
    { id: 'db', name: 'database', parentId: null, data: {} },
    rowSeed('r1', 'db', { properties: { title: 'Alpha', sel: 'red', due: '2026-12-09' }, position: 'a0' }),
  ]);

  Object.assign(doc.api.i18n, { getLocale: () => locale });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ width: 600, height: 20 }));

  return buildDatabase(doc, 'db', data(view)).el;
};

const openWidth = (): string | undefined =>
  [...document.querySelectorAll<HTMLElement>('[data-blok-popover][data-blok-popover-opened]')].at(-1)?.style.getPropertyValue('--width');

describe('group popover widths', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it.each(['en', 'hy'])('a table group ⋯ menu opens at its table width in %s', (locale) => {
    const el = build({ groupBy: 'sel' }, locale);

    el.querySelector<HTMLElement>('[data-group-key="red"] [data-blok-database-table-group-header] [data-blok-database-table-group-menu]')?.click();

    expect(openWidth()).toBe(menuWidthPx('db-table-group-menu', locale));
  });

  it.each(['en', 'hy'])('a board group ⋯ menu opens at its table width in %s', (locale) => {
    const el = build({ type: 'board', groupBy: 'sel' }, locale);

    el.querySelector<HTMLElement>('[data-blok-database-column][data-option-id="red"] [data-blok-database-column-menu]')?.click();

    expect(openWidth()).toBe(menuWidthPx('database-group-menu', locale));
  });

  it('the timeline zoom menu opens at its table width', () => {
    const el = build({ type: 'timeline', timelineBy: 'due' }, 'en');

    el.querySelector<HTMLElement>('[data-blok-database-timeline-zoom]')?.click();

    expect(openWidth()).toBe(menuWidthPx('db-timeline-zoom', 'en'));
  });
});
