import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData } from '../../../../src/tools/database/types';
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

const data = (): DatabaseData => ({
  schema: [
    { id: 'title', name: 'Name', type: 'title', position: 'a0' },
    { id: 'sel', name: 'Stage', type: 'select', position: 'a1', config: { options: [
      { id: 'idea', label: 'Idea', color: 'gray', position: 'a0' },
      { id: 'done', label: 'Done', color: 'purple', position: 'a1' },
    ] } },
  ],
  views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['title', 'sel'], groupBy: 'sel' }],
  activeViewId: 'v',
});

const seed = (): ReturnType<typeof makeDoc> => makeDoc([
  { id: 'db', name: 'database', parentId: null, data: {} },
  rowSeed('r1', 'db', { properties: { title: 'Alpha', sel: 'idea' }, position: 'a0' }),
  rowSeed('r2', 'db', { properties: { title: 'Beta', sel: 'idea' }, position: 'a1' }),
  rowSeed('r3', 'db', { properties: { title: 'Gamma', sel: 'done' }, position: 'a2' }),
]);

/** Rows stacked 40px apart from y 100, 600 wide. */
const placeRows = (el: HTMLElement): void => {
  [...el.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')].forEach((row, index) => {
    const top = 100 + index * 40;

    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: top, width: 600, height: 40 }));
  });
};

const press = (target: Element, x: number, y: number, pointerType = 'mouse'): PointerEvent => {
  const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: x, clientY: y, pointerType });

  target.dispatchEvent(event);

  return event;
};

const move = (x: number, y: number): void => {
  document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, buttons: 1, clientX: x, clientY: y }));
};

const selectedRows = (el: HTMLElement): string[] =>
  [...el.querySelectorAll('[data-blok-database-table-row][aria-selected="true"]')].map((row) => row.getAttribute('data-row-id') ?? '');

// r6-notion-b item 15: a group header does not drag. A press on it and a move start the row lasso.
describe('table group header press', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('a press on the header label and a move draw a lasso that selects the rows it crosses', () => {
    const { el } = buildDatabase(seed(), 'db', data());

    placeRows(el);
    const label = el.querySelector('[data-group-key="idea"] [data-blok-database-table-group-label]');

    if (label === null) throw new Error('no group label');
    press(label, 300, 90);
    move(300, 125);

    expect(selectedRows(el)).toEqual(['r1']);
    const band = document.querySelector<HTMLElement>('[data-blok-database-table-lasso]');

    expect(band).not.toBeNull();
    expect(band?.style.top).toBe('90px');
    expect(band?.style.height).toBe('35px');

    move(300, 185);
    expect(selectedRows(el)).toEqual(['r1', 'r2', 'r3']);

    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 300, clientY: 185 }));
    expect(document.querySelector('[data-blok-database-table-lasso]')).toBeNull();
    // The selection stays until Escape, as in Notion.
    expect(selectedRows(el)).toEqual(['r1', 'r2', 'r3']);
  });

  // r19 (live-r6-containers.md): Notion starts the row lasso from the strip past the last column too.
  it('a press on the strip past the last column and a move pick the rows, and the release click keeps them', () => {
    const { el } = buildDatabase(seed(), 'db', data());

    placeRows(el);
    const strip = el.querySelector('[data-row-id="r1"] [data-blok-database-table-filler]');

    if (strip === null) throw new Error('no strip');
    press(strip, 590, 110);
    move(500, 150);
    expect(selectedRows(el)).toEqual(['r1', 'r2']);
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 500, clientY: 150 }));
    strip.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(selectedRows(el)).toEqual(['r1', 'r2']);
  });

  it.each([
    ['the strip past the last column', '[data-row-id="r1"] [data-blok-database-table-filler]'],
    ['a group header', '[data-group-key="idea"] [data-blok-database-table-group-label]'],
  ])('a finger that scrolls from %s picks no rows', (_name, selector) => {
    const { el } = buildDatabase(seed(), 'db', data());

    placeRows(el);
    const target = el.querySelector(selector);

    if (target === null) throw new Error('no target');
    press(target, 590, 110, 'touch');
    move(590, 185);

    expect(document.querySelector('[data-blok-database-table-lasso]')).toBeNull();
    expect(selectedRows(el)).toEqual([]);
  });

  it('starts no text selection: selectstart is cancelled while the lasso runs', () => {
    const { el } = buildDatabase(seed(), 'db', data());
    const header = el.querySelector('[data-group-key="idea"] [data-blok-database-table-group-header]');

    if (header === null) throw new Error('no group header');
    press(header, 300, 90);
    const start = new Event('selectstart', { bubbles: true, cancelable: true });

    header.dispatchEvent(start);
    expect(start.defaultPrevented).toBe(true);
  });

  it('a press on a header button (collapse, ⋯, +) starts no lasso', () => {
    const { el } = buildDatabase(seed(), 'db', data());

    placeRows(el);
    const toggle = el.querySelector('[data-group-key="idea"] [data-blok-database-table-group-toggle]');

    if (toggle === null) throw new Error('no toggle');
    press(toggle, 300, 90);
    move(300, 185);

    expect(document.querySelector('[data-blok-database-table-lasso]')).toBeNull();
    expect(selectedRows(el)).toEqual([]);
  });
});
