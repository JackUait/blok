import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseBoardView } from '../../../../src/tools/database/database-board-view';
import { simulateKeydown } from '../../../helpers/simulate';
import type { SelectOption, DatabaseRow, DatabaseViewConfig } from '../../../../src/tools/database/types';
import type { I18n } from '../../../../types';
import { HINT_DELAY, destroy as destroyTooltip } from '../../../../src/components/utils/tooltip';
import { IconPlayerPlay20 } from '../../../../src/components/icons';
import { NO_VALUE_GROUP_KEY } from '../../../../src/tools/database/group-keys';

const makeOption = (overrides: Partial<SelectOption> = {}): SelectOption => ({
  id: 'opt-1', label: 'To Do', position: 'a0', ...overrides,
});
const makeRow = (overrides: Partial<DatabaseRow> = {}): DatabaseRow => ({
  id: 'row-1', position: 'a0', properties: { title: 'Fix bug' }, ...overrides,
});

const createMockI18n = (): I18n => ({
  t: vi.fn((key: string) => key),
  has: vi.fn(() => true),
  getEnglishTranslation: vi.fn(() => ''),
  getLocale: vi.fn(() => 'en'),
});

describe('DatabaseBoardView', () => {
  let i18n: I18n;

  beforeEach(() => {
    vi.clearAllMocks();
    i18n = createMockI18n();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('the sub-group band toggle (research/31 §3)', () => {
    const lanesView = (lanes: Array<{ key: string; label: string; collapsed?: boolean }>, onLaneToggle?: (key: string, collapsed: boolean) => void, readOnly = false): HTMLElement =>
      new DatabaseBoardView({
        readOnly, i18n, options: [makeOption()], getRows: () => [makeRow()], titlePropertyId: 'title',
        subGroups: lanes, ...(onLaneToggle !== undefined ? { onLaneToggle } : {}),
      }).createView();
    const laneOf = (board: HTMLElement, key: string): HTMLElement | null =>
      board.querySelector<HTMLElement>(`[data-blok-database-board-lane][data-sub-group="${key}"]`);
    const toggleOf = (board: HTMLElement, key: string): HTMLButtonElement | null =>
      laneOf(board, key)?.querySelector<HTMLButtonElement>('[data-blok-database-board-lane-toggle]') ?? null;

    it('puts an open toggle button before the band label', () => {
      const board = lanesView([{ key: 'l1', label: 'High' }]);
      const toggle = toggleOf(board, 'l1');

      expect(toggle?.tagName).toBe('BUTTON');
      expect(toggle?.getAttribute('aria-expanded')).toBe('true');
      expect(toggle?.getAttribute('aria-label')).toBe('tools.database.close');
      expect(toggle?.parentElement?.firstElementChild).toBe(toggle);
      expect(toggle?.querySelector('svg')).not.toBeNull();
    });

    it('a click collapses only that band and reports it', () => {
      const onLaneToggle = vi.fn();
      const board = lanesView([{ key: 'l1', label: 'High' }, { key: 'l2', label: 'Low' }], onLaneToggle);

      toggleOf(board, 'l1')?.click();

      expect(laneOf(board, 'l1')?.hasAttribute('data-collapsed')).toBe(true);
      expect(laneOf(board, 'l2')?.hasAttribute('data-collapsed')).toBe(false);
      expect(toggleOf(board, 'l1')?.getAttribute('aria-expanded')).toBe('false');
      expect(toggleOf(board, 'l1')?.getAttribute('aria-label')).toBe('tools.database.tableOpen');
      expect(onLaneToggle).toHaveBeenCalledWith('l1', true);

      toggleOf(board, 'l1')?.click();

      expect(laneOf(board, 'l1')?.hasAttribute('data-collapsed')).toBe(false);
      expect(toggleOf(board, 'l1')?.getAttribute('aria-label')).toBe('tools.database.close');
      expect(onLaneToggle).toHaveBeenLastCalledWith('l1', false);
    });

    // research/35 §11: no hint after 2.5 s or 4 s.
    it('the toggle shows no hint on hover', () => {
      destroyTooltip();
      vi.useFakeTimers();
      try {
        const board = lanesView([{ key: 'l1', label: 'High' }]);
        const toggle = toggleOf(board, 'l1');

        if (toggle === null) throw new Error('no lane toggle');
        document.body.appendChild(board);
        toggle.dispatchEvent(new MouseEvent('mouseenter'));
        vi.advanceTimersByTime(HINT_DELAY + 4000);

        expect(toggle.title).toBe('');
        expect(document.querySelector('[data-blok-testid="tooltip"][data-blok-shown="true"]')).toBeNull();
      } finally {
        vi.useRealTimers();
        document.body.innerHTML = '';
      }
    });

    it('draws a band the view saved collapsed as collapsed', () => {
      const board = lanesView([{ key: 'l1', label: 'High', collapsed: true }]);

      expect(laneOf(board, 'l1')?.hasAttribute('data-collapsed')).toBe(true);
      expect(toggleOf(board, 'l1')?.getAttribute('aria-expanded')).toBe('false');
      expect(toggleOf(board, 'l1')?.getAttribute('aria-label')).toBe('tools.database.tableOpen');
    });

    it('shows no card count in a band header, open or folded (research/31 §3)', () => {
      const board = lanesView([{ key: 'l1', label: 'High' }]);
      const header = laneOf(board, 'l1')?.querySelector<HTMLElement>('[data-blok-database-board-lane-header]');

      expect(header?.textContent?.trim()).toBe('High');
      toggleOf(board, 'l1')?.click();
      expect(header?.textContent?.trim()).toBe('High');
    });

    // notion-motion.md Round 29 §6: the band toggle holds the table group's filled caret.
    it('draws the filled caret in the toggle', () => {
      const caret = new DOMParser().parseFromString(IconPlayerPlay20, 'image/svg+xml').querySelector('path')?.getAttribute('d');

      expect(toggleOf(lanesView([{ key: 'l1', label: 'High' }]), 'l1')?.querySelector('path')?.getAttribute('d')).toBe(caret);
    });

    // Round 29 §6: "Show group options" ⋯ then "Add new page in group" +, after the label.
    it('puts ⋯ and + after the band label, naming the band', () => {
      const header = laneOf(lanesView([{ key: 'l1', label: 'High' }]), 'l1')?.querySelector('[data-blok-database-board-lane-header]');
      const label = header?.querySelector('[data-blok-database-board-lane-label]');
      const actions = header?.querySelector('[data-blok-database-board-lane-actions]');
      const menu = actions?.querySelector('button[data-blok-database-board-lane-menu]');
      const add = actions?.querySelector('button[data-blok-database-board-lane-add]');

      expect(label?.textContent).toBe('High');
      expect(label?.nextElementSibling).toBe(actions);
      expect(menu?.getAttribute('aria-label')).toBe('tools.database.groupMenuLabel');
      expect(menu?.getAttribute('aria-haspopup')).toBe('menu');
      expect(menu?.getAttribute('data-sub-group')).toBe('l1');
      expect(add?.getAttribute('aria-label')).toBe('tools.database.newPage');
      expect(add?.getAttribute('data-sub-group')).toBe('l1');
      expect(menu?.nextElementSibling).toBe(add);
    });

    // Round 29 §6 (r29-subgroup-body.raw): a band's first card sits 8 under the band header.
    it('starts a band column\'s cards 8px down', () => {
      const cards = laneOf(lanesView([{ key: 'l1', label: 'High' }]), 'l1')?.querySelector<HTMLElement>('[data-blok-database-cards]');

      expect(cards?.style.paddingTop).toBe('8px');
    });

    it('has no ⋯ or + in read-only mode', () => {
      const board = lanesView([{ key: 'l1', label: 'High' }], undefined, true);

      expect(board.querySelector('[data-blok-database-board-lane-actions]')).toBeNull();
    });

    it('still folds a band in read-only mode', () => {
      const board = lanesView([{ key: 'l1', label: 'High' }], undefined, true);

      toggleOf(board, 'l1')?.click();

      expect(laneOf(board, 'l1')?.hasAttribute('data-collapsed')).toBe(true);
    });
  });

  // notion-live-4/board-cards-top.png: a status pill always has its dot, also in a band header.
  it('a band of a status sub-group draws the status pill with its dot', () => {
    const status = { id: 's', name: 'Status', type: 'status' as const, position: 'a1',
      status: { groups: [{ id: 'todo', kind: 'todo' as const, name: 'To-do', color: 'gray', position: 'a0' }] },
      config: { options: [{ id: 'ns', label: 'Not started', position: 'a0', groupId: 'todo' }] } };
    const board = new DatabaseBoardView({
      readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title',
      schema: [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }, status],
      view: { id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: [], groupBy: 'x', subGroupBy: 's' },
      subGroups: [{ key: 'ns', label: 'Not started', option: status.config.options[0] }],
    }).createView();
    const pill = board.querySelector<HTMLElement>('[data-blok-database-board-lane-header] [data-blok-database-option-pill]');

    expect(pill?.getAttribute('data-status-group')).toBe('todo');
    expect(pill?.getAttribute('data-color')).toBe('gray');
  });

  // A locked database refuses the rename, so the pill must not offer one.
  it.each([[false, 0, 'button'], [true, -1, null]])('a band pill in a locked (%s) board has tabIndex %s and role %s', (structureLocked, tabIndex, role) => {
    const board = new DatabaseBoardView({
      readOnly: false, structureLocked, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title',
      subGroups: [{ key: 'red', label: 'Red', option: makeOption({ id: 'red', label: 'Red' }) }],
    }).createView();
    const label = board.querySelector<HTMLElement>('[data-blok-database-board-lane-label]');

    expect(label?.tabIndex).toBe(tabIndex);
    expect(label?.getAttribute('role')).toBe(role);
  });

  describe('a Status board\'s column header (findings-board B01)', () => {
    const statusView = (options: SelectOption[], extra: Partial<DatabaseViewConfig> = {}): HTMLElement => new DatabaseBoardView({
      readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title',
      schema: [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }, { id: 's', name: 'Status', type: 'status', position: 'a1' }],
      view: { id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: [], groupBy: 's', ...extra },
    }).createView();
    const pillOf = (board: HTMLElement, id: string): HTMLElement | null =>
      board.querySelector<HTMLElement>(`[data-option-id="${id}"] [data-blok-database-column-pill]`);

    it('draws the status pill with its dot', () => {
      const board = statusView([makeOption({ id: 'ip', label: 'In progress', color: 'blue' })]);
      const pill = pillOf(board, 'ip');
      const dot = pill?.querySelector<HTMLElement>('[data-blok-database-column-dot]');

      expect(pill?.hasAttribute('data-status')).toBe(true);
      expect(dot?.style.backgroundColor).toBe('var(--blok-blue-icon-accent)');
      expect(pill?.querySelector('[data-blok-database-column-title]')?.textContent).toBe('In progress');
    });

    it('draws a colourless status as the gray pill and dot, and leaves its column uncoloured', () => {
      const board = statusView([makeOption({ id: 'ns', label: 'Not started' })]);
      const pill = pillOf(board, 'ns');

      expect(pill?.style.backgroundColor).toBe('var(--blok-gray-fill-strong-overlay)');
      expect(pill?.querySelector<HTMLElement>('[data-blok-database-column-dot]')?.style.backgroundColor).toBe('var(--blok-gray-icon-accent)');
      expect(board.querySelector('[data-blok-database-column][data-option-id="ns"]')?.hasAttribute('data-color')).toBe(false);
    });

    // notion-motion.md Round 42 §1: with Color columns on, ⋯ and + take the group's colour on Status and Select boards;
    // a group with no colour gives 95,94,89. With it off, nothing is set and the CSS gives 161,158,153.
    it('paints the header ⋯ and + in the group colour while Color columns is on, on status and select boards', () => {
      const glyph = (board: HTMLElement, id: string): string | undefined =>
        board.querySelector<HTMLElement>(`[data-blok-database-column][data-option-id="${id}"]`)?.style.getPropertyValue('--_blok-group-glyph');
      const status = statusView([
        makeOption({ id: 'ip', label: 'In progress', color: 'blue' }),
        makeOption({ id: 'ns', label: 'Not started' }),
        makeOption({ id: NO_VALUE_GROUP_KEY, label: 'No Status' }),
      ]);
      const select = new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption({ id: 'y', color: 'yellow' })], getRows: () => [], titlePropertyId: 'title',
      }).createView();
      const off = statusView([makeOption({ id: 'ip', color: 'blue' })], { groupSettings: { colorColumns: false } });

      expect(glyph(status, 'ip')).toBe('var(--blok-blue-icon-accent)');
      expect(glyph(status, 'ns')).toBe('var(--blok-text-accent)');
      expect(glyph(status, NO_VALUE_GROUP_KEY)).toBe('var(--blok-text-accent)');
      expect(glyph(select, 'y')).toBe('var(--blok-yellow-icon-accent)');
      expect(glyph(off, 'ip')).toBe('');
      expect(status.querySelector('[data-blok-database-column-actions]')?.hasAttribute('data-status')).toBe(false);
    });

    // findings-board B04: nothing after the last column of a Status board.
    it('offers no add-group button', () => {
      expect(statusView([makeOption()]).querySelector('[data-blok-database-add-column]')).toBeNull();
    });

    // findings-board B25: the hidden column just goes; Settings › Group lists it.
    it('offers no hidden-groups button', () => {
      const board = new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title',
        schema: [{ id: 's', name: 'Status', type: 'status', position: 'a1' }],
        view: { id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: [], groupBy: 's' },
      }).createView();

      expect(board.querySelector('[data-blok-database-hidden-groups]')).toBeNull();
    });

    // findings-board B29: the model hands a colourless status option over as gray; its column stays uncoloured.
    it('leaves the column of a stored colourless status uncoloured, though the pill is gray', () => {
      const board = new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption({ id: 'ns', label: 'Not started', color: 'gray' })], getRows: () => [], titlePropertyId: 'title',
        schema: [{ id: 's', name: 'Status', type: 'status', position: 'a1', config: { options: [{ id: 'ns', label: 'Not started', position: 'a0', groupId: 'todo' }] } }],
        view: { id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: [], groupBy: 's' },
      }).createView();

      expect(board.querySelector('[data-blok-database-column][data-option-id="ns"]')?.hasAttribute('data-color')).toBe(false);
      expect(pillOf(board, 'ns')?.style.backgroundColor).toBe('var(--blok-gray-fill-strong-overlay)');
    });

    it('keeps the select pill for status groups and for select boards', () => {
      const byGroup = statusView([makeOption({ id: 'g', color: 'blue' })], { groupByStatus: 'group' });
      const select = new DatabaseBoardView({ readOnly: false, i18n, options: [makeOption({ id: 'o', color: 'blue' })], getRows: () => [], titlePropertyId: 'title' }).createView();

      expect(pillOf(byGroup, 'g')?.hasAttribute('data-status')).toBe(false);
      expect(pillOf(select, 'o')?.hasAttribute('data-status')).toBe(false);
    });
  });

  describe('the column header actions', () => {
    const header = (board: HTMLElement, optionId: string): HTMLElement | null =>
      board.querySelector<HTMLElement>(`[data-blok-database-column][data-option-id="${optionId}"] [data-blok-database-column-header]`);

    it('puts a "New page" and a "More group options" button at the end of each header', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title' });
      const head = header(view.createView(), 'opt-1');
      const newPage = head?.querySelector('[data-blok-database-column-new-page]');
      const menu = head?.querySelector('[data-blok-database-column-menu]');

      expect(newPage?.getAttribute('aria-label')).toBe('tools.database.newPage');
      expect(newPage?.getAttribute('data-option-id')).toBe('opt-1');
      expect(menu?.getAttribute('aria-label')).toBe('tools.database.groupMenuLabel');
      expect(menu?.getAttribute('data-option-id')).toBe('opt-1');
      expect(menu?.getAttribute('aria-haspopup')).toBe('menu');
    });

    // findings-board B07: Notion's order is "…" then "+".
    it('puts "More group options" before "New page"', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title' });
      const actions = header(view.createView(), 'opt-1')?.querySelector('[data-blok-database-column-actions]');

      expect([...(actions?.children ?? [])].map((el) => el.hasAttribute('data-blok-database-column-menu') ? 'menu' : 'new')).toEqual(['menu', 'new']);
    });

    it('has no header actions in read-only mode', () => {
      const view = new DatabaseBoardView({ readOnly: true, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title' });
      const head = header(view.createView(), 'opt-1');

      expect(head?.querySelector('[data-blok-database-column-new-page]')).toBeNull();
      expect(head?.querySelector('[data-blok-database-column-menu]')).toBeNull();
    });

    it('hides every count when the view hides aggregation', () => {
      const view = new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption()], getRows: () => [makeRow()], titlePropertyId: 'title', hideCounts: true,
      });

      expect(view.createView().querySelector('[data-blok-database-column-count]')?.hasAttribute('hidden')).toBe(true);
    });

    it('makes the count a menu button showing the board calculation', () => {
      const view = new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption()], getRows: () => [makeRow()], titlePropertyId: 'title',
        aggregate: (optionId) => `sum-${optionId}`,
      });
      const count = view.createView().querySelector('[data-blok-database-column-count]');

      expect(count?.textContent).toBe('sum-opt-1');
      expect(count?.tagName).toBe('BUTTON');
      expect(count?.getAttribute('aria-haspopup')).toBe('menu');
      expect(count?.getAttribute('data-option-id')).toBe('opt-1');
    });

    it('keeps the count plain text in read-only mode, where the calculation cannot change', () => {
      const view = new DatabaseBoardView({
        readOnly: true, i18n, options: [makeOption()], getRows: () => [makeRow()], titlePropertyId: 'title',
        aggregate: () => '15',
      });
      const count = view.createView().querySelector('[data-blok-database-column-count]');

      expect(count?.textContent).toBe('15');
      expect(count?.tagName).toBe('SPAN');
    });

    it('recomputes the calculation when a card is added', () => {
      const totals = { value: '1' };
      const view = new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption()], getRows: () => [makeRow()], titlePropertyId: 'title',
        aggregate: () => totals.value,
      });
      const board = view.createView();
      const cards = board.querySelector<HTMLElement>('[data-blok-database-cards]');

      totals.value = '8';
      if (cards !== null) view.appendRow(cards, makeRow({ id: 'row-2' }));

      expect(board.querySelector('[data-blok-database-column-count]')?.textContent).toBe('8');
    });

    // notion-motion.md Round 13: an empty group shows no percent at all.
    it('hides a count with no text, and shows it again once it has some', () => {
      const totals = { value: '' };
      const view = new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title',
        aggregate: () => totals.value,
      });
      const board = view.createView();
      const count = (): Element | null => board.querySelector('[data-blok-database-column-count]');

      expect(count()?.hasAttribute('hidden')).toBe(true);

      totals.value = '100%';
      const cards = board.querySelector<HTMLElement>('[data-blok-database-cards]');

      if (cards !== null) view.appendRow(cards, makeRow({ id: 'row-2' }));

      expect(count()?.hasAttribute('hidden')).toBe(false);
    });

    // notion-motion.md Round 24 §1 (r24-pinsec-1.raw, r24-pinsec-two.raw): "Pinned groups" sits under "+ New group",
    // one row per pinned group in the order given (group order), each with its pill, count and an Unpin button.
    it('lists pinned groups under the add-group button', () => {
      const board = new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title',
        pinnedGroups: [
          { option: makeOption({ id: 'red', label: 'Red', color: 'red' }), count: 1 },
          { option: makeOption({ id: 'pz', label: 'Pz' }), count: 0 },
        ],
      }).createView();
      const strip = board.querySelector('[data-blok-database-group-strip]');
      const lines = [...board.querySelectorAll<HTMLElement>('[data-blok-database-pinned-group]')];

      expect(strip?.firstElementChild?.hasAttribute('data-blok-database-add-column')).toBe(true);
      expect(strip?.querySelector('[data-blok-database-pinned-groups-header]')?.textContent?.trim()).toBe('tools.database.pinnedGroups');
      expect(lines.map((line) => [line.getAttribute('data-option-id'), line.querySelector('[data-blok-database-pinned-group-open]')?.textContent])).toEqual([
        ['red', 'Red1'],
        ['pz', 'Pz0'],
      ]);
      expect(lines[0].querySelector('[data-blok-database-pinned-group-unpin]')?.getAttribute('aria-label')).toBe('tools.database.groupUnpin');
    });

    // notion-motion.md Round 25 §2 (r25-pinsec-status.raw): a Status board has the same strip minus "+ New group",
    // so "Pinned groups" is its first item.
    it('lists pinned groups first on a Status board', () => {
      const board = new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption({ id: 'ip', label: 'In progress' })], getRows: () => [], titlePropertyId: 'title',
        schema: [{ id: 's', name: 'Status', type: 'status', position: 'a1' }],
        view: { id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: [], groupBy: 's' },
        pinnedGroups: [{ option: makeOption({ id: 'ip', label: 'In progress' }), count: 2 }],
      }).createView();
      const strip = board.querySelector('[data-blok-database-group-strip]');

      expect(strip?.firstElementChild?.hasAttribute('data-blok-database-pinned-groups')).toBe(true);
      expect(strip?.querySelector('[data-blok-database-add-column]')).toBeNull();
      expect(strip?.querySelector('[data-blok-database-pinned-group-unpin]')).not.toBeNull();
    });

    // notion-motion.md Round 25 §2 (r25-pinsec-locked.raw): a locked database keeps the strip and its Unpin buttons;
    // only "+ New group" goes. Round 26 §1 (r26-lock-strip.raw): Unpin keeps its pointer, hover and hint, and a click does nothing.
    it('keeps the pinned strip on a locked database and drops "+ New group"', () => {
      const locked = new DatabaseBoardView({
        readOnly: false, structureLocked: true, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title',
        pinnedGroups: [{ option: makeOption({ id: 'red', label: 'Red' }), count: 1 }],
      }).createView();
      const lockedNoPins = new DatabaseBoardView({
        readOnly: false, structureLocked: true, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title',
      }).createView();
      const strip = locked.querySelector('[data-blok-database-group-strip]');

      expect(locked.querySelector('[data-blok-database-add-column]')).toBeNull();
      expect(lockedNoPins.querySelector('[data-blok-database-add-column]')).toBeNull();
      expect(strip?.firstElementChild?.hasAttribute('data-blok-database-pinned-groups')).toBe(true);
      const unpin = strip?.querySelector<HTMLButtonElement>('[data-blok-database-pinned-group-unpin]');

      expect(unpin?.getAttribute('aria-disabled')).toBe('true');
      expect(unpin?.disabled).toBe(false);
    });

    // Round 26 §1 (r26-lock-strip.raw): the hint "Unpin group", locked or not, after Blok's hint delay.
    it.each([false, true])('hints "Unpin group" on hover (locked: %s)', (structureLocked) => {
      destroyTooltip();
      vi.useFakeTimers();
      try {
        const board = new DatabaseBoardView({
          readOnly: false, structureLocked, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title',
          pinnedGroups: [{ option: makeOption({ id: 'red', label: 'Red' }), count: 1 }],
        }).createView();
        const unpin = board.querySelector<HTMLElement>('[data-blok-database-pinned-group-unpin]');

        if (unpin === null) throw new Error('no unpin');
        document.body.appendChild(board);
        unpin.dispatchEvent(new MouseEvent('mouseenter'));
        vi.advanceTimersByTime(HINT_DELAY + 50);

        expect(document.querySelector('[data-blok-testid="tooltip"][data-blok-shown="true"]')?.textContent).toBe('tools.database.groupUnpin');
      } finally {
        vi.useRealTimers();
        destroyTooltip();
        document.body.innerHTML = '';
      }
    });

    it('draws no pinned strip without pins or in read-only', () => {
      const plain = new DatabaseBoardView({ readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title' }).createView();
      const readOnly = new DatabaseBoardView({
        readOnly: true, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title', pinnedGroups: [{ option: makeOption(), count: 0 }],
      }).createView();

      expect(plain.querySelector('[data-blok-database-group-strip]')).toBeNull();
      expect(readOnly.querySelector('[data-blok-database-pinned-groups]')).toBeNull();
    });

    // notion-motion.md Round 24 §1 (r24-pin-and-hidden.png): a Select board shows no trace of its hidden groups.
    // Settings › Group shows them again.
    it('offers no hidden-groups button on a Select board', () => {
      const view = new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title',
      });

      expect(view.createView().querySelector('[data-blok-database-hidden-groups]')).toBeNull();
    });
  });

  describe('createView', () => {
    it('renders wrapper with data-blok-tool="database" attribute', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      expect(board.getAttribute('data-blok-tool')).toBe('database');
    });

    it('renders one [data-blok-database-column] per column', () => {
      const options = [
        makeOption({ id: 'opt-1', position: 'a0' }),
        makeOption({ id: 'opt-2', label: 'In Progress', position: 'a1' }),
        makeOption({ id: 'opt-3', label: 'Done', position: 'a2' }),
      ];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const columnEls = board.querySelectorAll('[data-blok-database-column]');

      expect(columnEls).toHaveLength(3);
    });

    it('renders [data-blok-database-card] elements inside columns', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [
        makeRow({ id: 'row-1', position: 'a0' }),
        makeRow({ id: 'row-2', position: 'a1', properties: { title: 'Write tests' } }),
      ];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const cardEls = board.querySelectorAll('[data-blok-database-card]');

      expect(cardEls).toHaveLength(2);
    });

    it('renders [data-blok-database-add-card] button in each column when NOT read-only', () => {
      const options = [
        makeOption({ id: 'opt-1', position: 'a0' }),
        makeOption({ id: 'opt-2', label: 'Done', position: 'a1' }),
      ];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const addCardBtns = board.querySelectorAll('[data-blok-database-add-card]');

      expect(addCardBtns).toHaveLength(2);
    });

    it('hides add-card button in read-only mode', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: true, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const addCardBtns = board.querySelectorAll('[data-blok-database-add-card]');

      expect(addCardBtns).toHaveLength(0);
    });

    it('renders [data-blok-database-add-column] button when NOT read-only', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const addColBtn = board.querySelector('[data-blok-database-add-column]');

      expect(addColBtn).not.toBeNull();
    });

    it('hides add-column button in read-only mode', () => {
      const view = new DatabaseBoardView({ readOnly: true, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const addColBtn = board.querySelector('[data-blok-database-add-column]');

      expect(addColBtn).toBeNull();
    });

    it('sets data-option-id on each column element', () => {
      const options = [
        makeOption({ id: 'opt-alpha', position: 'a0' }),
        makeOption({ id: 'opt-beta', position: 'a1' }),
      ];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const columnEls = board.querySelectorAll('[data-blok-database-column]');

      expect(columnEls[0].getAttribute('data-option-id')).toBe('opt-alpha');
      expect(columnEls[1].getAttribute('data-option-id')).toBe('opt-beta');
    });

    it('sets data-row-id on each card element', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [
        makeRow({ id: 'row-x', position: 'a0' }),
        makeRow({ id: 'row-y', position: 'a1' }),
      ];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const cardEls = board.querySelectorAll('[data-blok-database-card]');

      expect(cardEls[0].getAttribute('data-row-id')).toBe('row-x');
      expect(cardEls[1].getAttribute('data-row-id')).toBe('row-y');
    });

    it('hands a colored column its Notion tint, card ring and accent through private custom properties', () => {
      const options = [makeOption({ id: 'opt-1', color: 'green' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const column = board.querySelector('[data-blok-database-column]') as HTMLElement;

      expect(column.style.getPropertyValue('--_blok-group-tint')).toBe('var(--blok-green-fill-page-overlay)');
      expect(column.style.getPropertyValue('--_blok-group-ring')).toBe('var(--blok-green-line-soft-overlay)');
      expect(column.style.getPropertyValue('--_blok-group-accent')).toBe('var(--blok-green-text)');
      expect(column.style.getPropertyValue('--_blok-group-card')).toBe('var(--blok-green-fill-raised)');
      // In light the card hovers to the column tint; in dark, the hover function on the card's own fill.
      expect(column.style.getPropertyValue('--_blok-group-card-hover-light')).toBe('var(--blok-green-fill-page-overlay)');
      expect(column.style.getPropertyValue('--_blok-group-card-hover-dark'))
        .toBe('hsl(from var(--blok-green-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 2.5) / alpha)');
      expect(column.style.getPropertyValue('--_blok-group-add-hover')).toBe('var(--blok-green-fill-hover-overlay)');
      expect(column.style.backgroundColor).toBe('');
    });

    // Notion's dark gray column draws its cards with the plain raised fill, 32 (38 hovered), not the gray one, 44.
    it('gives a gray column\'s cards the plain raised fill', () => {
      const options = [makeOption({ id: 'opt-1', color: 'gray' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const column = board.querySelector('[data-blok-database-column]') as HTMLElement;

      expect(column.style.getPropertyValue('--_blok-group-card')).toBe('var(--blok-fill-raised)');
      expect(column.style.getPropertyValue('--_blok-group-card-hover-dark'))
        .toBe('hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 2.5) / alpha)');
      expect(column.style.getPropertyValue('--_blok-group-tint')).toBe('var(--blok-gray-fill-page-overlay)');
    });

    it('leaves a colored column on the default tokens when the view turns "Color columns" off', () => {
      const options = [makeOption({ id: 'opt-1', color: 'green' })];
      const view = new DatabaseBoardView({
        readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title',
        view: { id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: [], groupBy: 'p', groupSettings: { colorColumns: false } },
      });
      const column = view.createView().querySelector('[data-blok-database-column]') as HTMLElement;

      expect(column.style.getPropertyValue('--_blok-group-tint')).toBe('');
      expect(column.style.getPropertyValue('--_blok-group-ring')).toBe('');
      expect(column.style.getPropertyValue('--_blok-group-accent')).toBe('');
      expect(column.style.getPropertyValue('--_blok-group-card')).toBe('');
      expect(column.style.getPropertyValue('--_blok-group-card-hover-light')).toBe('');
      expect(column.style.getPropertyValue('--_blok-group-card-hover-dark')).toBe('');
      expect(column.style.getPropertyValue('--_blok-group-add-hover')).toBe('');
      expect(column.hasAttribute('data-color')).toBe(false);
    });

    it('keeps sub-group lane columns untinted when "Color columns" is off', () => {
      const options = [makeOption({ id: 'opt-1', color: 'green' })];
      const view = new DatabaseBoardView({
        readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title',
        view: { id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: [], groupBy: 'p', groupSettings: { colorColumns: false } },
        subGroups: [{ key: 'l1', label: 'Lane' }],
      });
      const tinted = [...view.createView().querySelectorAll<HTMLElement>('[data-blok-database-column], [data-blok-database-board-column-head]')]
        .filter((el) => el.style.getPropertyValue('--_blok-group-tint') !== '');

      expect(tinted).toHaveLength(0);
    });

    it('leaves an uncolored column on the default tokens', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const column = board.querySelector('[data-blok-database-column]') as HTMLElement;

      expect(column.style.getPropertyValue('--_blok-group-tint')).toBe('');
      expect(column.style.backgroundColor).toBe('');
    });

    it('paints a colored header pill with the option pill colors', () => {
      const options = [makeOption({ id: 'opt-1', color: 'yellow' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const pill = view.createView().querySelector('[data-blok-database-column-pill]') as HTMLElement;

      expect(pill.style.backgroundColor).toBe('var(--blok-yellow-fill-strong-overlay)');
      expect(pill.style.color).toBe('var(--blok-yellow-text)');
    });

    it('makes each column 276px wide', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title' });
      const column = view.createView().querySelector('[data-blok-database-column]') as HTMLElement;

      expect(column.style.flex).toBe('0 0 276px');
      expect(column.style.minWidth).toBe('276px');
    });

    it('does not render action buttons in read-only mode', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: true, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      expect(board.querySelector('[data-blok-database-card-actions]')).toBeNull();
      expect(board.querySelector('[data-blok-database-delete-card]')).toBeNull();
      expect(board.querySelector('[data-blok-database-edit-card]')).toBeNull();
      expect(board.querySelector('[data-blok-database-card-menu]')).toBeNull();
    });

    it('renders card count badge in each column header', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [
        makeRow({ id: 'row-1', position: 'a0' }),
        makeRow({ id: 'row-2', position: 'a1', properties: { title: 'Write tests' } }),
      ];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const countEl = board.querySelector('[data-blok-database-column-count]');

      expect(countEl).not.toBeNull();
      expect(countEl?.textContent).toBe('2');
    });

    it('renders card count badge as 0 for empty columns', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const countEl = board.querySelector('[data-blok-database-column-count]');

      expect(countEl).not.toBeNull();
      expect(countEl?.textContent).toBe('0');
    });

    it('prefixes add-card button text with +', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const addCardBtn = board.querySelector('[data-blok-database-add-card]');
      const iconEl = addCardBtn?.querySelector('[data-blok-database-add-card-icon]');
      const labelEl = addCardBtn?.querySelector('span:last-child');

      expect(iconEl).not.toBeNull();
      expect(labelEl?.textContent).toBeTruthy();
    });

    it('the add-card button reads "New page", or the name it is given (research/27 shot 04: "+ New task")', () => {
      const labelOf = (board: HTMLElement): string | null | undefined =>
        board.querySelector('[data-blok-database-add-card] span:last-child')?.textContent;
      const options = [makeOption({ id: 'opt-1' })];

      expect(labelOf(new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title', addCardLabel: 'New task' }).createView())).toBe('New task');
      expect(labelOf(new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' }).createView())).toBe('tools.database.newPage');
    });

    it('marks the board with its card layout; List by default (research/30 §10f)', () => {
      const view = (cardLayout?: 'compact' | 'list'): HTMLElement => new DatabaseBoardView({
        readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title',
        view: { id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: [], ...(cardLayout === undefined ? {} : { cardLayout }) },
      }).createView();

      expect(view().querySelector('[data-blok-database-board]')?.getAttribute('data-card-layout')).toBe('list');
      expect(view('compact').querySelector('[data-blok-database-board]')?.getAttribute('data-card-layout')).toBe('compact');
    });

    // notion-motion.md Round 23 §5: a plus icon, not a typed "+", then the words.
    it('leads the add-column button with a plus icon instead of a typed +', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const addColBtn = board.querySelector('[data-blok-database-add-column]');

      expect(addColBtn?.firstElementChild?.matches('[data-blok-database-add-column-icon]')).toBe(true);
      expect(addColBtn?.querySelector('[data-blok-database-add-column-icon] svg')).not.toBeNull();
      expect(addColBtn?.textContent).not.toMatch(/\+/);
    });

    it('renders colored dot in column header when color is defined', () => {
      const options = [makeOption({ id: 'opt-1', color: 'blue' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const dot = board.querySelector('[data-blok-database-column-dot]') as HTMLElement;

      expect(dot).not.toBeNull();
      expect(dot.style.backgroundColor).toBe('var(--blok-blue-icon-accent)');
    });

    it('does not render dot when color is undefined', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const dot = board.querySelector('[data-blok-database-column-dot]');

      expect(dot).toBeNull();
    });

    it('renders column header pill element', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const pill = board.querySelector('[data-blok-database-column-pill]');

      expect(pill).not.toBeNull();
    });

    it('does not render empty placeholder', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const placeholder = board.querySelector('[data-blok-database-empty-placeholder]');

      expect(placeholder).toBeNull();
    });

    it('wraps columns inside a board area element ([data-blok-database-board])', () => {
      const options = [makeOption({ id: 'opt-1', position: 'a0' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const boardArea = board.querySelector('[data-blok-database-board]');

      expect(boardArea).not.toBeNull();

      const column = boardArea!.querySelector('[data-blok-database-column]');

      expect(column).not.toBeNull();
    });
  });

  describe('card action buttons', () => {
    it('renders [data-blok-database-card-actions] on each card when NOT read-only', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const actionGroups = board.querySelectorAll('[data-blok-database-card-actions]');
      expect(actionGroups).toHaveLength(1);
    });

    it('does not render [data-blok-database-card-actions] in read-only mode', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: true, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const actionGroups = board.querySelectorAll('[data-blok-database-card-actions]');
      expect(actionGroups).toHaveLength(0);
    });

    it('renders [data-blok-database-edit-card] button inside the action group', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const editBtn = board.querySelector('[data-blok-database-edit-card]');
      expect(editBtn).not.toBeNull();
      expect(editBtn?.closest('[data-blok-database-card-actions]')).not.toBeNull();
    });

    it('renders [data-blok-database-card-menu] button inside the action group', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const menuBtn = board.querySelector('[data-blok-database-card-menu]');
      expect(menuBtn).not.toBeNull();
      expect(menuBtn?.closest('[data-blok-database-card-actions]')).not.toBeNull();
    });

    it('does NOT render the old [data-blok-database-delete-card] button', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const deleteBtn = board.querySelector('[data-blok-database-delete-card]');
      expect(deleteBtn).toBeNull();
    });

    it('sets aria-label on edit button', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const editBtn = board.querySelector('[data-blok-database-edit-card]');
      expect(editBtn?.getAttribute('aria-label')).toBeTruthy();
    });

    it('sets aria-label on menu button', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const menuBtn = board.querySelector('[data-blok-database-card-menu]');
      expect(menuBtn?.getAttribute('aria-label')).toBeTruthy();
    });
  });

  describe('card inline title edit', () => {
    const createViewWithCard = (title = 'Fix bug'): { board: HTMLDivElement; cardEl: HTMLElement } => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();
      const cardEl = board.querySelector('[data-blok-database-card]') as HTMLElement;
      return { board, cardEl };
    };

    it('replaces title div with input when edit button is clicked', () => {
      const { cardEl } = createViewWithCard('Fix bug');
      const editBtn = cardEl.querySelector('[data-blok-database-edit-card]') as HTMLElement;

      editBtn.click();

      const input = cardEl.querySelector<HTMLInputElement>('[data-blok-database-card-title-input]');
      expect(input).not.toBeNull();
      expect(input?.value).toBe('Fix bug');
    });

    it('restores title div on Enter and calls onTitleEdit with new value', () => {
      const onTitleEdit = vi.fn();
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: 'Fix bug' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title', onTitleEdit });
      const board = view.createView();
      const cardEl = board.querySelector('[data-blok-database-card]') as HTMLElement;
      const editBtn = cardEl.querySelector('[data-blok-database-edit-card]') as HTMLElement;

      editBtn.click();

      const input = cardEl.querySelector<HTMLInputElement>('[data-blok-database-card-title-input]')!;
      input.value = 'New Title';
      simulateKeydown(input, 'Enter');

      const titleDiv = cardEl.querySelector('[data-blok-database-card-title]');
      expect(titleDiv).not.toBeNull();
      expect(cardEl.querySelector('[data-blok-database-card-title-input]')).toBeNull();
      expect(onTitleEdit).toHaveBeenCalledWith('row-1', 'New Title');
    });

    it('restores title div on blur and calls onTitleEdit with new value', () => {
      const onTitleEdit = vi.fn();
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: 'Fix bug' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title', onTitleEdit });
      const board = view.createView();
      const cardEl = board.querySelector('[data-blok-database-card]') as HTMLElement;
      const editBtn = cardEl.querySelector('[data-blok-database-edit-card]') as HTMLElement;

      editBtn.click();

      const input = cardEl.querySelector<HTMLInputElement>('[data-blok-database-card-title-input]')!;
      input.value = 'Blurred Title';
      input.dispatchEvent(new Event('blur', { bubbles: true }));

      expect(cardEl.querySelector('[data-blok-database-card-title]')).not.toBeNull();
      expect(onTitleEdit).toHaveBeenCalledWith('row-1', 'Blurred Title');
    });

    // research/35 §9: Escape in a card's inline rename saves the title.
    it('saves the typed title on Escape', () => {
      const onTitleEdit = vi.fn();
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: 'Fix bug' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title', onTitleEdit });
      const board = view.createView();
      const cardEl = board.querySelector('[data-blok-database-card]') as HTMLElement;
      const editBtn = cardEl.querySelector('[data-blok-database-edit-card]') as HTMLElement;

      editBtn.click();

      const input = cardEl.querySelector<HTMLInputElement>('[data-blok-database-card-title-input]')!;
      input.value = 'Changed';
      simulateKeydown(input, 'Escape');
      // The blur that follows the swap must not save a second time.
      input.dispatchEvent(new Event('blur', { bubbles: true }));

      const titleDiv = cardEl.querySelector('[data-blok-database-card-title]');
      expect(onTitleEdit).toHaveBeenCalledTimes(1);
      expect(onTitleEdit).toHaveBeenCalledWith('row-1', 'Changed');
      expect(titleDiv?.textContent).toBe('Changed');
    });

    it('starts an untitled card rename empty and keeps the card untitled on an empty commit', () => {
      const onTitleEdit = vi.fn();
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: '' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title', onTitleEdit });
      const board = view.createView();
      const cardEl = board.querySelector('[data-blok-database-card]') as HTMLElement;
      const editBtn = cardEl.querySelector('[data-blok-database-edit-card]') as HTMLElement;

      editBtn.click();

      const input = cardEl.querySelector<HTMLInputElement>('[data-blok-database-card-title-input]');

      expect(input?.value).toBe('');
      if (input === null) return;

      simulateKeydown(input, 'Enter');

      expect(onTitleEdit).not.toHaveBeenCalled();

      const titleDiv = cardEl.querySelector('[data-blok-database-card-title]');

      expect(titleDiv?.textContent).toBe('tools.page.untitled');
      expect(titleDiv?.hasAttribute('data-placeholder')).toBe(true);
      expect(cardEl.hasAttribute('data-empty')).toBe(true);
    });
  });

  describe('accessibility', () => {
    it('board element has role="region" and aria-label pointing at the localised key', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      expect(board.getAttribute('role')).toBe('region');
      expect(board.getAttribute('aria-label')).toBe('tools.database.kanbanBoard');
    });

    it('each column element has role="group"', () => {
      const options = [
        makeOption({ id: 'opt-1', position: 'a0' }),
        makeOption({ id: 'opt-2', label: 'In Progress', position: 'a1' }),
      ];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const columnEls = board.querySelectorAll('[data-blok-database-column]');

      expect(columnEls[0].getAttribute('role')).toBe('group');
      expect(columnEls[1].getAttribute('role')).toBe('group');
    });

    it('each column has aria-label set to the option label', () => {
      const options = [
        makeOption({ id: 'opt-1', label: 'To Do', position: 'a0' }),
        makeOption({ id: 'opt-2', label: 'In Progress', position: 'a1' }),
      ];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const columnEls = board.querySelectorAll('[data-blok-database-column]');

      expect(columnEls[0].getAttribute('aria-label')).toBe('To Do');
      expect(columnEls[1].getAttribute('aria-label')).toBe('In Progress');
    });

    it('cards container has role="list"', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const cardsContainer = board.querySelector('[data-blok-database-cards]');

      expect(cardsContainer?.getAttribute('role')).toBe('list');
    });

    it('each card element has role="listitem"', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [
        makeRow({ id: 'row-1', position: 'a0' }),
        makeRow({ id: 'row-2', position: 'a1', properties: { title: 'Write tests' } }),
      ];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const cardEls = board.querySelectorAll('[data-blok-database-card]');

      expect(cardEls[0].getAttribute('role')).toBe('listitem');
      expect(cardEls[1].getAttribute('role')).toBe('listitem');
    });

    it('edit card button has a descriptive aria-label', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const editBtn = board.querySelector('[data-blok-database-edit-card]');

      expect(editBtn?.getAttribute('aria-label')).toBe('tools.database.editCardTitle');
    });

    it('add-card button is named by its visible label, not an aria-label', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const addCardBtn = board.querySelector('[data-blok-database-add-card]');

      expect(addCardBtn?.hasAttribute('aria-label')).toBe(false);
      expect(addCardBtn?.textContent?.trim()).toBe('tools.database.newPage');
    });

    it('add-column button has an aria-label', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const addColBtn = board.querySelector('[data-blok-database-add-column]');

      // findings-board B32: Notion's label is "New group".
      expect(addColBtn?.getAttribute('aria-label')).toBe('tools.database.newGroup');
    });
  });

  describe('styling', () => {
    it('board area has flex-start alignment and gap between columns', () => {
      const options = [makeOption({ id: 'opt-1', position: 'a0' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const boardArea = board.querySelector('[data-blok-database-board]') as HTMLElement;

      expect(boardArea.style.alignItems).toBe('flex-start');
      expect(boardArea.style.gap).toBeTruthy();
    });

    it('board area has data-blok-database-board attribute for CSS alignment', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();
      const boardArea = board.querySelector('[data-blok-database-board]');

      expect(boardArea).not.toBeNull();
    });

    it('column element has flex column layout with minimum width', () => {
      const options = [makeOption({ id: 'opt-1', position: 'a0' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const column = board.querySelector('[data-blok-database-column]') as HTMLElement;

      expect(column.style.display).toBe('flex');
      expect(column.style.flexDirection).toBe('column');
      expect(column.style.minWidth).toBeTruthy();
      expect(column.style.flex).toBe('0 0 276px');
    });

    it('column header has flex layout with padding', () => {
      const options = [makeOption({ id: 'opt-1', position: 'a0' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const header = board.querySelector('[data-blok-database-column-header]') as HTMLElement;

      expect(header.style.display).toBe('flex');
      expect(header.style.alignItems).toBe('center');
      expect(header.style.padding).toBeTruthy();
    });

    it('column header has no top padding', () => {
      const options = [makeOption({ id: 'opt-1', position: 'a0' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const header = board.querySelector('[data-blok-database-column-header]') as HTMLElement;

      expect(header.style.paddingTop).toBe('0px');
      expect(header.style.paddingRight).toBe('0px');
    });

    it('cards container has flex column layout with gap', () => {
      const options = [makeOption({ id: 'opt-1', position: 'a0' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const container = board.querySelector('[data-blok-database-cards]') as HTMLElement;

      expect(container.style.display).toBe('flex');
      expect(container.style.flexDirection).toBe('column');
      // Spacing between cards is the card's own 8px bottom margin (database.css).
      expect(container.style.gap).toBe('');
    });

    it('card element has a pointer cursor', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const card = board.querySelector('[data-blok-database-card]') as HTMLElement;

      expect(card.style.cursor).toBe('pointer');
    });

    it('card element has position relative for action button positioning', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const card = board.querySelector('[data-blok-database-card]') as HTMLElement;

      expect(card.style.position).toBe('relative');
    });

    it('column title has no inline font-weight override (weight comes from CSS)', () => {
      const options = [makeOption({ id: 'opt-1', position: 'a0' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const title = board.querySelector('[data-blok-database-column-title]') as HTMLElement;

      expect(title.style.fontWeight).toBe('');
    });

    it('column header has gap between title and delete button', () => {
      const options = [makeOption({ id: 'opt-1', position: 'a0' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const header = board.querySelector('[data-blok-database-column-header]') as HTMLElement;

      expect(header.style.gap).toBeTruthy();
    });

    // notion-motion.md Round 32 §3 Board: the count sits 3px after the group pill.
    it('puts the count 3px after the group pill', () => {
      const options = [makeOption({ id: 'opt-1', position: 'a0' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();
      const header = board.querySelector('[data-blok-database-column-header]') as HTMLElement;

      expect(header.style.gap).toBe('3px');
    });

    it('leaves the board area\'s vertical padding to the stylesheet\'s gap tokens', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const boardArea = board.querySelector('[data-blok-database-board]') as HTMLElement;

      expect(boardArea.style.paddingTop).toBe('');
      expect(boardArea.style.paddingBottom).toBe('');
    });

    it('board area has updated gap of 12px', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const boardArea = board.querySelector('[data-blok-database-board]') as HTMLElement;

      expect(boardArea.style.gap).toBe('12px');
    });

    // findings-board B02: Notion's "+ New page" sits right under the header of an empty column.
    it('leaves no blank space in an empty column', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [makeOption()], getRows: () => [], titlePropertyId: 'title' });
      const container = view.createView().querySelector('[data-blok-database-cards]') as HTMLElement;

      expect(container.style.minHeight).toBe('');
    });

    // findings-board B12: the first card sits at the column top +43 (40px header + 3px).
    it('cards container has padding-top of 3px', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const container = board.querySelector('[data-blok-database-cards]') as HTMLElement;

      expect(container.style.paddingTop).toBe('3px');
    });

    it('column element has min-width of 276px', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const column = board.querySelector('[data-blok-database-column]') as HTMLElement;

      expect(column.style.minWidth).toBe('276px');
    });

    it('leaves the card padding to database.css', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const card = board.querySelector('[data-blok-database-card]') as HTMLElement;

      expect(card.style.padding).toBe('');
    });

    it('leaves the card and column header radius to database.css', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const card = board.querySelector('[data-blok-database-card]') as HTMLElement;
      const header = board.querySelector('[data-blok-database-column-header]') as HTMLElement;

      expect(card.style.borderRadius).toBe('');
      expect(header.style.borderRadius).toBe('');
    });

    it('leaves card background and shadow to database.css, so a column can recolor the ring', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const card = view.createView().querySelector('[data-blok-database-card]') as HTMLElement;

      expect(card.style.backgroundColor).toBe('');
      expect(card.style.boxShadow).toBe('');
    });

    it('leaves the add-card ring to database.css', () => {
      const options = [makeOption({ id: 'opt-1', color: 'blue' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const addCardBtn = view.createView().querySelector('[data-blok-database-add-card]') as HTMLElement;

      expect(addCardBtn.style.borderColor).toBe('');
    });

    it('add-card button has no inline border color when column has no color', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const addCardBtn = board.querySelector('[data-blok-database-add-card]') as HTMLElement;

      expect(addCardBtn.style.borderColor).toBe('');
    });

    // notion-motion.md Round 16 §3: "+ New group" is 108 wide, as wide as its label, not a column.
    it('add-column button keeps to its label instead of a column width', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      const addColBtn = board.querySelector('[data-blok-database-add-column]') as HTMLElement;

      expect(addColBtn.style.minWidth).toBe('');
      expect(addColBtn.style.flex).toBe('');
    });
  });

  describe('DOM update helpers', () => {
    it('appendRow adds a card element to a cards container', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const container = document.createElement('div');
      const row = makeRow({ id: 'row-new', properties: { title: 'New card' } });

      view.appendRow(container, row);

      const cardEl = container.querySelector('[data-blok-database-card]');

      expect(cardEl).not.toBeNull();
      expect(cardEl?.getAttribute('data-row-id')).toBe('row-new');
    });

    it('removeRow removes a card element by data-row-id', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-rm' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      expect(board.querySelector('[data-row-id="row-rm"]')).not.toBeNull();

      view.removeRow(board, 'row-rm');

      expect(board.querySelector('[data-row-id="row-rm"]')).toBeNull();
    });

    it('appendGroup inserts a column before the add-column button', () => {
      const view = new DatabaseBoardView({ readOnly: false, i18n, options: [], getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();
      const newOption = makeOption({ id: 'opt-new', label: 'New Column' });

      view.appendGroup(board, newOption);

      const columnEls = board.querySelectorAll('[data-blok-database-column]');

      expect(columnEls).toHaveLength(1);
      expect(columnEls[0].getAttribute('data-option-id')).toBe('opt-new');

      // Column should be before the add-column button
      const addColBtn = board.querySelector('[data-blok-database-add-column]');

      expect(addColBtn).not.toBeNull();
      expect(columnEls[0].compareDocumentPosition(addColBtn!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('updateRowTitle updates the title text of a card by data-row-id', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: 'Original' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      view.updateRowTitle(board, 'row-1', 'Updated title');

      const titleEl = board.querySelector('[data-row-id="row-1"] [data-blok-database-card-title]');

      expect(titleEl?.textContent).toBe('Updated title');
    });

    it('updateRowTitle falls back to the "New page" placeholder when the title is empty', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: 'Has title' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      view.updateRowTitle(board, 'row-1', '');

      const titleEl = board.querySelector('[data-row-id="row-1"] [data-blok-database-card-title]');

      expect(titleEl?.textContent).toBe('tools.page.untitled');
    });

    it('createView renders an untitled card as "New page"', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: '' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const titleEl = board.querySelector('[data-row-id="row-1"] [data-blok-database-card-title]');

      expect(titleEl?.textContent).toBe('tools.page.untitled');
    });

    it('createView sets data-placeholder on card title when title is empty', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: '' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const titleEl = board.querySelector('[data-row-id="row-1"] [data-blok-database-card-title]');

      expect(titleEl?.hasAttribute('data-placeholder')).toBe(true);
    });

    it('createView does not set data-placeholder when card has a title', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: 'My Card' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      const titleEl = board.querySelector('[data-row-id="row-1"] [data-blok-database-card-title]');

      expect(titleEl?.hasAttribute('data-placeholder')).toBe(false);
    });

    it('updateRowTitle adds data-placeholder when title is cleared', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: 'Has title' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      view.updateRowTitle(board, 'row-1', '');

      const titleEl = board.querySelector('[data-row-id="row-1"] [data-blok-database-card-title]');

      expect(titleEl?.hasAttribute('data-placeholder')).toBe(true);
    });

    it('updateRowTitle removes data-placeholder when title is set', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: '' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      view.updateRowTitle(board, 'row-1', 'Now titled');

      const titleEl = board.querySelector('[data-row-id="row-1"] [data-blok-database-card-title]');

      expect(titleEl?.hasAttribute('data-placeholder')).toBe(false);
    });

    it('updateRowTitle does nothing when card id is not found', () => {
      const options = [makeOption({ id: 'opt-1' })];
      const rows = [makeRow({ id: 'row-1', properties: { title: 'Original' } })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => rows, titlePropertyId: 'title' });
      const board = view.createView();

      view.updateRowTitle(board, 'nonexistent', 'New');

      const titleEl = board.querySelector('[data-row-id="row-1"] [data-blok-database-card-title]');

      expect(titleEl?.textContent).toBe('Original');
    });

    it('removeGroup removes a column element by data-option-id', () => {
      const options = [makeOption({ id: 'opt-del', position: 'a0' })];
      const view = new DatabaseBoardView({ readOnly: false, i18n, options, getRows: () => [], titlePropertyId: 'title' });
      const board = view.createView();

      expect(board.querySelector('[data-option-id="opt-del"]')).not.toBeNull();

      view.removeGroup(board, 'opt-del');

      expect(board.querySelector('[data-option-id="opt-del"]')).toBeNull();
    });
  });
});
