import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseBoardView } from '../../../../src/tools/database/database-board-view';
import { DatabaseListView } from '../../../../src/tools/database/database-list-view';
import type { DatabaseRow, PropertyDefinition, SelectOption } from '../../../../src/tools/database/types';
import type { I18n } from '../../../../types';

/** research/35:237-238: a drag box picks board cards and list rows, not the database block. */

type Band = { left: number; top: number; right: number; bottom: number };

const i18n: I18n = {
  t: (key: string) => key,
  has: () => true,
  getEnglishTranslation: () => '',
  getLocale: () => 'en',
};

const schema: PropertyDefinition[] = [
  { id: 'title', name: 'Title', type: 'title', position: 'a0' },
  { id: 's', name: 'Status', type: 'select', position: 'a1' },
];
const row = (id: string): DatabaseRow => ({ id, position: id, properties: { title: id } });
const options: SelectOption[] = [{ id: 'o1', label: 'One', position: 'a0' }, { id: 'o2', label: 'Two', position: 'a1' }];

const rect = (el: Element, left: number, top: number, width: number, height: number): void => {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}),
  });
};

const lasso = (owner: Element | null, band: Band | null): CustomEvent => {
  const event = new CustomEvent('blok-lasso', { cancelable: true, detail: { rect: band } });

  owner?.dispatchEvent(event);

  return event;
};

const pointer = (type: string, target: EventTarget, x: number, y: number): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
};

const item = (root: HTMLElement, rowId: string): HTMLElement => {
  const el = root.querySelector<HTMLElement>(`[data-row-id="${rowId}"]:is([data-blok-database-card], [data-blok-database-list-row])`);

  if (el === null) throw new Error(`no item ${rowId}`);

  return el;
};

describe('board and list take a lasso', () => {
  let root: HTMLElement | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    root?.remove();
    root = null;
    vi.restoreAllMocks();
  });

  describe('list', () => {
    const mount = (lassoRows?: (ids: string[]) => void, grouped = false): HTMLElement => {
      const view = new DatabaseListView({
        readOnly: lassoRows === undefined, i18n, rows: [row('r1'), row('r2'), row('r3')], titlePropertyId: 'title', schema, visiblePropertyIds: [],
        ...(grouped ? { options, getRows: (id: string) => (id === 'o1' ? [row('r1'), row('r2')] : [row('r3')]), collapsedGroupIds: new Set(['o2']) } : {}),
        ...(lassoRows !== undefined ? { lassoRows } : {}),
      });

      root = view.createView();
      document.body.appendChild(root);

      return root;
    };

    it('a margin lasso picks every row it touches and keeps the database block unselected', () => {
      const lassoRows = vi.fn();
      const list = mount(lassoRows);

      ['r1', 'r2', 'r3'].forEach((id, i) => rect(item(list, id), 0, i * 30, 700, 26));
      const event = lasso(list, { left: 600, top: 10, right: 760, bottom: 40 });

      expect(lassoRows).toHaveBeenLastCalledWith(['r1', 'r2']);
      expect(event.defaultPrevented).toBe(true);
    });

    it('skips rows of a collapsed group', () => {
      const lassoRows = vi.fn();
      const list = mount(lassoRows, true);

      ['r1', 'r2', 'r3'].forEach((id, i) => rect(item(list, id), 0, i * 30, 700, 26));
      lasso(list, { left: 0, top: 0, right: 760, bottom: 200 });

      expect(lassoRows).toHaveBeenLastCalledWith(['r1', 'r2']);
    });

    it('drops its picks when the band leaves for other blocks', () => {
      const lassoRows = vi.fn();

      lasso(mount(lassoRows), null);

      expect(lassoRows).toHaveBeenLastCalledWith([]);
    });

    // r14 db-list-box-select-gesture: Notion's cursor over the rows mid-lasso is default, not pointer.
    it('marks the list while a lasso reaches it, and clears the mark on release', () => {
      const list = mount(vi.fn());

      lasso(list, { left: 600, top: 10, right: 760, bottom: 40 });
      expect(list.hasAttribute('data-lassoing')).toBe(true);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      expect(list.hasAttribute('data-lassoing')).toBe(false);
    });

    // r19 db-list-box-select-gesture: after the release Notion's row under the still pointer has no + ⋮⋮ or pencil.
    it('rests on release until the pointer moves', () => {
      const list = mount(vi.fn());

      lasso(list, { left: 600, top: 10, right: 760, bottom: 40 });
      expect(list.hasAttribute('data-resting')).toBe(false);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      expect(list.hasAttribute('data-resting')).toBe(true);
      document.dispatchEvent(new Event('pointermove'));
      expect(list.hasAttribute('data-resting')).toBe(false);
    });

    // Core's own mouseup handler sends the band once more; a mark left behind hides every row's controls.
    it('clears the mark after the band core sends on the release itself', () => {
      const list = mount(vi.fn());
      const band = { left: 600, top: 10, right: 760, bottom: 40 };
      const late = (): void => {
        lasso(list, band);
      };

      document.addEventListener('mouseup', late);
      lasso(list, band);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      document.removeEventListener('mouseup', late);

      expect(list.hasAttribute('data-lassoing')).toBe(false);
      expect(list.hasAttribute('data-resting')).toBe(true);
      document.dispatchEvent(new Event('pointermove'));
      expect(list.hasAttribute('data-resting')).toBe(false);
    });

    it('clears the lasso mark when the band leaves for other blocks', () => {
      const list = mount(vi.fn());

      lasso(list, { left: 600, top: 10, right: 760, bottom: 40 });
      lasso(list, null);
      expect(list.hasAttribute('data-lassoing')).toBe(false);
    });

    it('leaves the band to core when read-only', () => {
      const list = mount();

      expect(list.hasAttribute('data-blok-selection-owner')).toBe(false);
      expect(lasso(list, { left: 0, top: 0, right: 500, bottom: 500 }).defaultPrevented).toBe(false);
    });
  });

  describe('board', () => {
    const mount = (lassoRows?: (ids: string[]) => void): HTMLElement => {
      const view = new DatabaseBoardView({
        readOnly: lassoRows === undefined, i18n, options, titlePropertyId: 'title', schema,
        getRows: (id) => (id === 'o1' ? [row('r1'), row('r2')] : [row('r3')]),
        ...(lassoRows !== undefined ? { lassoRows } : {}),
      });

      root = view.createView();
      document.body.appendChild(root);
      // r1 above r2 in the first column, r3 in the second.
      rect(item(root, 'r1'), 0, 40, 260, 90);
      rect(item(root, 'r2'), 0, 140, 260, 90);
      rect(item(root, 'r3'), 280, 40, 260, 90);

      return root;
    };
    const area = (board: HTMLElement): HTMLElement => {
      const el = board.querySelector<HTMLElement>('[data-blok-database-board]');

      if (el === null) throw new Error('no board area');

      return el;
    };
    const column = (board: HTMLElement): HTMLElement => {
      const el = board.querySelector<HTMLElement>('[data-blok-database-column]');

      if (el === null) throw new Error('no column');

      return el;
    };
    const box = (board: HTMLElement): HTMLElement | null => board.querySelector('[data-blok-database-board-lasso]');

    it('a margin lasso picks every card it touches and keeps the database block unselected', () => {
      const lassoRows = vi.fn();
      const board = mount(lassoRows);
      const event = lasso(area(board), { left: -40, top: 100, right: 300, bottom: 160 });

      expect(lassoRows).toHaveBeenLastCalledWith(['r1', 'r2', 'r3']);
      expect(event.defaultPrevented).toBe(true);
    });

    it('a drag box from empty board space picks every card it touches, then goes away', () => {
      const lassoRows = vi.fn();
      const board = mount(lassoRows);

      pointer('pointerdown', column(board), 270, 300);
      pointer('pointermove', document, 250, 200);
      expect(box(board)).not.toBeNull();
      pointer('pointermove', document, 200, 180);
      pointer('pointerup', document, 200, 180);

      expect(lassoRows).toHaveBeenLastCalledWith(['r2']);
      expect(box(board)).toBeNull();
    });

    it('a drag box over a long column measures a few cards per move', () => {
      const lassoRows = vi.fn();
      const rows = Array.from({ length: 1000 }, (_, at) => row(`c${at}`));
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: options.slice(0, 1), titlePropertyId: 'title', schema, getRows: () => rows, lassoRows });

      root = view.createView();
      document.body.appendChild(root);
      const reads = { cards: 0 };

      root.querySelectorAll('[data-blok-database-card]').forEach((card, at) => {
        vi.spyOn(card, 'getBoundingClientRect').mockImplementation(() => {
          reads.cards++;

          return new DOMRect(0, at * 50, 260, 42);
        });
      });
      lasso(area(root), { left: 10, right: 60, top: 30_010, bottom: 30_140 });

      expect(lassoRows).toHaveBeenLastCalledWith(['c600', 'c601', 'c602']);
      expect(reads.cards).toBeLessThan(20);
    });

    // research/live-db-views-1.md, db-board-box-select-gesture: no card hover pill or hint shows under Notion's box.
    it('marks the board while a drag box runs, so cards take no hover, and clears it after', () => {
      const board = mount(vi.fn());

      pointer('pointerdown', column(board), 270, 300);
      pointer('pointermove', document, 250, 200);
      expect(board.hasAttribute('data-blok-database-boxing')).toBe(true);
      pointer('pointerup', document, 250, 200);
      // The cards take the pointer again at once: a press right after the box must reach a card
      // (dnd lab db-board-multi-card-drag drags a just-boxed card).
      expect(board.hasAttribute('data-blok-database-boxing')).toBe(false);
    });

    // dnd lab db-board-box-select-gesture: after the box Notion shows no pill or band under the still pointer.
    it('rests the board after a drag box until the pointer moves', () => {
      const board = mount(vi.fn());
      const area = board.querySelector('[data-blok-database-board]');

      pointer('pointerdown', column(board), 270, 300);
      pointer('pointermove', document, 250, 200);
      pointer('pointerup', document, 250, 200);
      expect(area?.hasAttribute('data-resting')).toBe(true);
      pointer('pointermove', document, 251, 200);
      expect(area?.hasAttribute('data-resting')).toBe(false);
    });

    it('clears the mark at once when a press drew no box', () => {
      const board = mount(vi.fn());

      pointer('pointerdown', column(board), 270, 300);
      pointer('pointerup', document, 270, 300);
      expect(board.hasAttribute('data-blok-database-boxing')).toBe(false);
    });

    // dnd lab db-board-box-select-gesture: Notion's box shows on the first pixel of the drag.
    it('draws the drag box after a 1px move', () => {
      const board = mount(vi.fn());

      pointer('pointerdown', column(board), 270, 300);
      pointer('pointermove', document, 270, 299);
      const lasso = board.querySelector<HTMLElement>('[data-blok-database-board-lasso]');

      // Notion's box is never smaller than 2x2.
      expect([lasso?.style.width, lasso?.style.height]).toEqual(['2px', '2px']);
      pointer('pointerup', document, 270, 299);
    });

    // The same box from the page margin: core runs it and hands the band over.
    it('marks the board while a margin lasso runs, and clears it on release or when the band leaves', () => {
      const board = mount(vi.fn());

      lasso(area(board), { left: 250, top: 100, right: 300, bottom: 160 });
      expect(board.hasAttribute('data-blok-database-boxing')).toBe(true);
      lasso(area(board), null);
      expect(board.hasAttribute('data-blok-database-boxing')).toBe(false);
      lasso(area(board), { left: 250, top: 100, right: 300, bottom: 160 });
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      expect(board.hasAttribute('data-blok-database-boxing')).toBe(false);
    });

    // Core's own mouseup handler sends the band once more; a mark left behind hides every card's pill.
    it('clears the mark after the band core sends on the release itself, and rests until the pointer moves', () => {
      const board = mount(vi.fn());
      const band = { left: 250, top: 100, right: 300, bottom: 160 };
      const late = (): void => {
        lasso(area(board), band);
      };

      document.addEventListener('mouseup', late);
      lasso(area(board), band);
      pointer('pointerup', document, 300, 160);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      document.removeEventListener('mouseup', late);

      expect(board.hasAttribute('data-blok-database-boxing')).toBe(false);
      expect(area(board).hasAttribute('data-resting')).toBe(true);
      pointer('pointermove', document, 301, 160);
      expect(area(board).hasAttribute('data-resting')).toBe(false);
    });

    it('a drag box stops the text selection the drag would start', () => {
      const board = mount(vi.fn());

      pointer('pointerdown', column(board), 270, 300);
      const selectStart = new Event('selectstart', { bubbles: true, cancelable: true });

      column(board).dispatchEvent(selectStart);
      pointer('pointerup', document, 270, 300);

      expect(selectStart.defaultPrevented).toBe(true);
    });

    it('a press on a card or a press without a drag picks nothing', () => {
      const lassoRows = vi.fn();
      const board = mount(lassoRows);

      pointer('pointerdown', item(board, 'r1'), 10, 50);
      pointer('pointermove', document, 300, 300);
      pointer('pointerup', document, 300, 300);
      pointer('pointerdown', column(board), 270, 300);
      pointer('pointerup', document, 271, 300);

      expect(lassoRows).not.toHaveBeenCalled();
      expect(box(board)).toBeNull();
    });

    it('leaves the band to core when read-only', () => {
      const board = mount();

      expect(board.querySelector('[data-blok-selection-owner]')).toBeNull();
      expect(lasso(area(board), { left: 0, top: 0, right: 500, bottom: 500 }).defaultPrevented).toBe(false);
    });
  });
});
