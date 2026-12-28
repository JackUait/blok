import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData } from '../../../../src/tools/database/types';
import { buildDatabase, destroyBuiltDatabases, makeDoc, rowSeed } from './structure-harness';

vi.mock('../../../../src/blok', () => ({
  Blok: class MockBlok {
    readonly isReady = Promise.resolve();

    save(): Promise<{ blocks: never[] }> {
      return Promise.resolve({ blocks: [] });
    }

    destroy(): void {}
  },
}));

const data = (type: 'table' | 'board'): DatabaseData => ({
  schema: [
    { id: 'title', name: 'Name', type: 'title', position: 'a0', databaseLocked: true },
    {
      id: 'stage', name: 'Stage', type: 'select', position: 'a1',
      config: { options: [{ id: 'o-todo', label: 'Todo', position: 'a0' }, { id: 'o-done', label: 'Done', position: 'a1' }] },
    },
  ],
  views: [{
    id: 'v', name: 'View', type, position: 'a0', sorts: [], filters: [], visibleProperties: [],
    ...(type === 'board' ? { groupBy: 'stage' } : {}),
  }],
  activeViewId: 'v',
});

const pointer = (type: string, target: EventTarget, x: number, y: number): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
};

// r14 db-locked-database-drags: under Lock database Notion's table and board column header
// press-drag starts a block lasso that selects the database, and the table shows no resize strips.
describe('column headers of a locked database', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    destroyBuiltDatabases();
    vi.restoreAllMocks();
  });

  const build = (type: 'table' | 'board'): { el: HTMLElement; select: ReturnType<typeof vi.fn> } => {
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('r1', 'db', { properties: { title: 'One', stage: 'o-todo' }, position: 'a0' }),
    ]);
    const select = vi.fn();

    Object.assign(doc.blocks.get('db')?.block ?? {}, { select });
    const { el } = buildDatabase(doc, 'db', data(type));

    return { el, select };
  };

  const drag = (header: Element | null): void => {
    if (header === null) throw new Error('no header');
    pointer('pointerdown', header, 100, 10);
    pointer('pointermove', document, 200, 10);
    pointer('pointerup', document, 200, 10);
  };

  it('a table header drag selects the database and moves no column', () => {
    const { el, select } = build('table');

    expect(el.querySelectorAll('[data-blok-database-table-resize]')).toHaveLength(0);
    drag(el.querySelector('[data-blok-database-table-column-header][data-property-id="stage"]'));

    expect(select).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-blok-database-table-column-ghost]')).toBeNull();
  });

  // r19: Notion draws the lasso band from the press to the pointer until the release.
  it.each(['table', 'board'] as const)('a %s header drag draws the band until the release', (type) => {
    const { el } = build(type);
    const header = el.querySelector(type === 'table'
      ? '[data-blok-database-table-column-header][data-property-id="stage"]'
      : '[data-option-id="o-todo"] [data-blok-database-column-header]');
    const band = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-database-table-lasso]');

    if (header === null) throw new Error('no header');
    pointer('pointerdown', header, 200, 10);
    pointer('pointermove', document, 203, 10);
    expect(band()).toBeNull();
    pointer('pointermove', document, 120, 14);
    pointer('pointermove', document, 100, 20);
    expect([band()?.style.left, band()?.style.top, band()?.style.width, band()?.style.height]).toEqual(['100px', '10px', '100px', '10px']);
    pointer('pointerup', document, 100, 20);
    expect(band()).toBeNull();
  });

  it.each(['table', 'board'] as const)('a finger that scrolls from a %s header draws no band and selects nothing', (type) => {
    const { el, select } = build(type);
    const header = el.querySelector(type === 'table'
      ? '[data-blok-database-table-column-header][data-property-id="stage"]'
      : '[data-option-id="o-todo"] [data-blok-database-column-header]');

    header?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 200, clientY: 10, button: 0, pointerType: 'touch' }));
    pointer('pointermove', document, 200, 60);

    expect(header).not.toBeNull();
    expect(document.querySelector('[data-blok-database-table-lasso]')).toBeNull();
    expect(select).not.toHaveBeenCalled();
  });

  it('a board column header drag selects the database', () => {
    const { el, select } = build('board');

    drag(el.querySelector('[data-option-id="o-todo"] [data-blok-database-column-header]'));

    expect(select).toHaveBeenCalledTimes(1);
  });

  it('a table header drag released on the same header opens no column menu', () => {
    const { el } = build('table');
    const header = el.querySelector('[data-blok-database-table-column-header][data-property-id="stage"]');

    if (header === null) throw new Error('no header');
    pointer('pointerdown', header, 100, 10);
    pointer('pointermove', document, 150, 10);
    pointer('pointerup', header, 150, 10);
    header.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 150, clientY: 10 }));

    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('a table header click without a drag still opens its column menu', () => {
    const { el } = build('table');
    const header = el.querySelector('[data-blok-database-table-column-header][data-property-id="stage"]');

    if (header === null) throw new Error('no header');
    pointer('pointerdown', header, 100, 10);
    pointer('pointerup', header, 100, 10);
    header.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 100, clientY: 10 }));

    expect(document.querySelector('[role="menu"]')).not.toBeNull();
  });
});
