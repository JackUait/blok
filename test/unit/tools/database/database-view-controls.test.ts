import { beforeAll, describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DatabaseViewControls } from '../../../../src/tools/database/database-view-controls';
import type { ViewControlsHost } from '../../../../src/tools/database/database-view-controls';
import { operatorPick } from '../../../../src/tools/database/database-filter-chip';
import type { DatabaseViewConfig, FilterRule, PropertyDefinition } from '../../../../src/tools/database/types';
import { HINT_DELAY, destroy as destroyTooltip } from '../../../../src/components/utils/tooltip';
import { hover, shownHint } from './hint-harness';
import { PopoverDesktop } from '../../../../src/components/utils/popover/popover-desktop';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';
import { PAGE_LIST_ROLLUP } from '../../../../src/shared/database/value-helpers';
import { IconLockOpen20, IconPencilLine20, IconSigma20 } from '../../../../src/components/icons';
import { loadCellEditors } from './cells/helpers';

beforeAll(loadCellEditors);

const schema: PropertyDefinition[] = [
  { id: 'title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'num', name: 'Amount', type: 'number', position: 'a1' },
  { id: 'act', name: 'Act', type: 'button', position: 'a2' },
];

const q = (id: string): HTMLElement | null => document.querySelector(`[data-blok-testid="${id}"]`);

/** Text as a reader sees it: icon markup leaves whitespace nodes. */
const text = (el: Element | null | undefined): string | undefined => el?.textContent?.replace(/\s+/g, ' ').trim();

/** The next control a reader sees: hidden ones (the lock on an unlocked database) are skipped. */
const nextShown = (el: Element | null | undefined): Element | null => {
  let next = el?.nextElementSibling ?? null;

  while (next instanceof HTMLElement && next.hidden) next = next.nextElementSibling;

  return next;
};

const click = (id: string): void => {
  const el = q(id);

  if (el === null) throw new Error(`no ${id}`);
  el.click();
};

/** A mouse click: unlike Enter or Space on a focused button, its `detail` counts the presses. */
const pointerClick = (id: string): void => {
  const el = q(id);

  if (el === null) throw new Error(`no ${id}`);
  el.focus();
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
};

const setup = (options: {
  readOnly?: boolean;
  locked?: boolean;
  schema?: () => PropertyDefinition[];
  levers?: Partial<ViewControlsHost>;
} = {}): {
  controls: DatabaseViewControls;
  host: ViewControlsHost;
  saved: { view: DatabaseViewConfig };
} => {
  const saved = { view: { id: 'v1', name: 'T', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] } as DatabaseViewConfig };
  const storage = new Map<string, unknown>();
  const host: ViewControlsHost = {
    i18n: { t: (key: string) => key },
    fallback: { get: (key) => storage.get(key), set: (key, value) => { storage.set(key, value); } },
    savedView: () => saved.view,
    schema: options.schema ?? (() => schema),
    locked: () => options.locked === true,
    readOnly: () => options.readOnly === true,
    rowsReadOnly: () => options.readOnly === true,
    viewCount: () => 1,
    layouts: ['table', 'board', 'list'],
    updateView: vi.fn((changes: Partial<DatabaseViewConfig>) => {
      saved.view = { ...saved.view, ...changes };
    }),
    setLayout: vi.fn(),
    setLocked: vi.fn(),
    duplicateView: vi.fn(),
    deleteView: vi.fn(),
    copyViewLink: vi.fn(),
    groups: () => [],
    rerender: vi.fn(),
    ...options.levers,
  };
  const controls = new DatabaseViewControls(host);

  document.body.append(controls.toolbar, controls.filterBar);

  return { controls, host, saved };
};

describe('DatabaseViewControls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  // notion-motion.md Round 22 §3: a Number formula's new colour rule starts on "=". The host knows it is a formula.
  it('starts a Number formula\'s colour rule on "="', () => {
    const { saved } = setup({
      schema: () => [...schema, { id: 'fn', name: 'Double', type: 'number', position: 'a3' }],
      levers: { storedType: (id) => (id === 'fn' ? 'formula' : undefined) },
    });

    click('database-toolbar-settings');
    click('database-settings-color');
    click('database-color-add');
    click('database-pick-property-fn');

    expect(saved.view.colorRules?.[0]).toMatchObject({ propertyId: 'fn', operator: 'equals' });
  });

  // notion-motion.md Round 86 §1 #7 (r86-n-tip-sort.raw): the Sort hint sits above the button, its bottom 6 over the button's top.
  it('shows a toolbar icon button\'s hint above it, 6 clear, after the hover delay', () => {
    destroyTooltip();
    vi.useFakeTimers();
    try {
      setup();
      hover(q('database-toolbar-sort'));
      vi.advanceTimersByTime(HINT_DELAY - 1);
      expect(shownHint()).toBeNull();
      vi.advanceTimersByTime(1);
      expect(shownHint()?.placement).toBe('top');
      expect(document.querySelector<HTMLElement>('[data-blok-testid="tooltip"]')?.style.top).toBe('294px');
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws Filter, Sort, search and settings as named icon buttons, as Notion does (research/07:53)', () => {
    setup();

    for (const id of ['database-toolbar-filter', 'database-toolbar-sort', 'database-toolbar-search', 'database-toolbar-settings']) {
      const el = q(id);

      expect(el?.hasAttribute('data-blok-database-toolbar-icon')).toBe(true);
      expect(el?.textContent?.trim()).toBe('');
      expect(el?.querySelector('svg')).not.toBeNull();
    }
    expect(q('database-toolbar-filter')?.getAttribute('aria-label')).toBe('tools.database.settingsFilter');
    expect(q('database-toolbar-sort')?.getAttribute('aria-label')).toBe('tools.database.settingsSort');
  });

  it('marks the Search button so the stylesheet can size its glyph', () => {
    setup();

    expect(q('database-toolbar-search')?.hasAttribute('data-blok-database-toolbar-search')).toBe(true);
  });

  // The fold probes write on it on every resize; they are not edits.
  it('draws the toolbar as mutation-free, so its own writes are not block changes', () => {
    const { controls } = setup();

    expect(controls.toolbar.getAttribute('data-blok-mutation-free')).toBe('true');
  });

  it('marks Filter, Sort, Automations, AI Autofill and search as the group a narrow bar hides together (notion-spec-2 §26.1)', () => {
    setup({ levers: {
      automations: { read: () => undefined, schema: () => schema, views: () => [], writable: () => true, write: () => true },
      autofill: { properties: () => schema, writable: () => true, open: vi.fn() },
    } });
    const foldable = [...document.querySelectorAll<HTMLElement>('[data-blok-database-toolbar-foldable]')]
      .map((el) => el.getAttribute('data-blok-testid'));

    expect(foldable).toEqual([
      'database-toolbar-filter', 'database-toolbar-sort', 'database-toolbar-automations', 'database-toolbar-autofill', 'database-toolbar-search',
    ]);
    expect(q('database-toolbar-settings')?.hasAttribute('data-blok-database-toolbar-foldable')).toBe(false);
  });

  describe('"No date (N)" for a calendar or timeline (findings C03/C04)', () => {
    it('shows the view\'s count left of Filter and opens the view\'s popover from itself', () => {
      const open = vi.fn();
      const control = { count: 2, label: 'No date (2)', icon: '<svg></svg>', open };

      setup({ levers: { noDate: () => control } });
      const button = q('database-toolbar-no-date');

      expect(button?.hidden).toBe(false);
      expect(text(button)).toBe('No date (2)');
      expect(nextShown(button)).toBe(q('database-toolbar-filter'));
      button?.click();
      expect(open).toHaveBeenCalledWith(button);
    });

    it('is hidden when the view gives no control', () => {
      setup({ levers: { noDate: () => undefined } });

      expect(q('database-toolbar-no-date')?.hidden).toBe(true);
    });
  });

  describe('⚡ Automations and ✦ AI Autofill (research/21:49 order)', () => {
    const levers = (writable = true): Partial<ViewControlsHost> => ({
      automations: { read: () => undefined, schema: () => schema, views: () => [], writable: () => writable, write: () => true },
      autofill: { properties: () => schema, writable: () => writable, open: vi.fn() },
    });
    const order = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-blok-database-view-toolbar] > button:not([hidden])')]
      .map((el) => el.getAttribute('data-blok-testid') ?? '');

    it('sit between Sort and search, in Notion\'s order', () => {
      setup({ levers: levers() });

      // » is there for the pointer only (database.css).
      expect(order()).toEqual([
        'database-toolbar-minimize', 'database-toolbar-filter', 'database-toolbar-sort', 'database-toolbar-automations', 'database-toolbar-autofill',
        'database-toolbar-search', 'database-toolbar-settings',
      ]);
      expect(q('database-toolbar-automations')?.getAttribute('aria-label')).toBe('tools.database.automationTitle');
      expect(q('database-toolbar-autofill')?.getAttribute('aria-label')).toBe('tools.database.aiAutofill');
    });

    it('⚡ opens the automations list and ✦ the AI Autofill list', () => {
      setup({ levers: levers() });
      click('database-toolbar-automations');
      expect(q('database-automation-new')).not.toBeNull();

      click('database-toolbar-autofill');
      expect(q('database-autofill-new')).not.toBeNull();
    });

    it('are absent without the host lever', () => {
      setup();

      expect(q('database-toolbar-automations')?.hidden ?? true).toBe(true);
      expect(q('database-toolbar-autofill')?.hidden ?? true).toBe(true);
    });

    it('are disabled while the database cannot be written', () => {
      setup({ levers: levers(false) });

      expect(q('database-toolbar-automations')).toHaveProperty('disabled', true);
      expect(q('database-toolbar-autofill')).toHaveProperty('disabled', true);
    });
  });

  // feel/findings-table T06 (01-notion-empty-db.png): a title-only database shows only Settings and New.
  it('shows only settings until the database has a second property', () => {
    const props: PropertyDefinition[] = [schema[0]];
    const { controls } = setup({
      schema: () => props,
      levers: { automations: { read: () => undefined, schema: () => props, views: () => [], writable: () => true, write: () => true } },
    });
    const shown = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-blok-database-view-toolbar] > button:not([hidden])')]
      .map((el) => el.getAttribute('data-blok-testid') ?? '');

    expect(shown()).toEqual(['database-toolbar-settings']);

    props.push(schema[1]);
    controls.refresh();

    expect(shown()).toEqual([
      'database-toolbar-minimize', 'database-toolbar-filter', 'database-toolbar-sort', 'database-toolbar-automations', 'database-toolbar-search', 'database-toolbar-settings',
    ]);
  });

  // highlight-lab select-collection_view: Notion's Name-only database with one row shows every icon.
  it('shows the icons on a title-only database once it has a row', () => {
    let rows = false;
    const props: PropertyDefinition[] = [schema[0]];
    const { controls } = setup({
      schema: () => props,
      levers: { hasRows: () => rows, automations: { read: () => undefined, schema: () => props, views: () => [], writable: () => true, write: () => true } },
    });
    const shown = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-blok-database-view-toolbar] > button:not([hidden])')]
      .map((el) => el.getAttribute('data-blok-testid') ?? '');

    expect(shown()).toEqual(['database-toolbar-settings']);

    rows = true;
    controls.refresh();

    expect(shown()).toEqual(['database-toolbar-filter', 'database-toolbar-sort', 'database-toolbar-automations', 'database-toolbar-search', 'database-toolbar-settings']);
  });

  // notion-motion.md Round 52 §2: Notion's Map toolbar has no Sort.
  it('hides Sort on a map view only', () => {
    const { controls, saved } = setup();

    saved.view = { ...saved.view, type: 'map' };
    controls.refresh();
    expect(q('database-toolbar-sort')?.hidden).toBe(true);
    expect(q('database-toolbar-filter')?.hidden).toBe(false);

    saved.view = { ...saved.view, type: 'list' };
    controls.refresh();
    expect(q('database-toolbar-sort')?.hidden).toBe(false);
  });

  // research/23 §2e: the column header's Group follows the same rule as the settings picker.
  it('turns Hide empty groups on when a column header groups by a number', () => {
    const { controls, host } = setup();

    controls.groupBy('num');

    expect(host.updateView).toHaveBeenCalledWith({ groupBy: 'num', groupSettings: { hideEmptyGroups: true } });
  });

  // notion-motion.md Round 41 Part A: the filter picker draws Formula as Σ. The host reads a formula as its result type.
  describe('a formula read as its text result', () => {
    const withFormula = (): ReturnType<typeof setup> => setup({
      schema: () => [...schema, { id: 'fo', name: 'Formula', type: 'text', position: 'a3' }],
      levers: { storedType: (id) => (id === 'fo' ? 'formula' : undefined) },
    });
    const glyph = (row: Element | null | undefined): string | undefined => row?.querySelector('svg path')?.getAttribute('d') ?? undefined;
    const sigma = /d="([^"]+)"/.exec(IconSigma20)?.[1];

    it('draws Σ in the Filter picker', () => {
      withFormula();
      click('database-toolbar-filter');

      expect(glyph(q('database-pick-property-fo'))).toBe(sigma);
    });

    // notion-motion.md Round 41, Round 42 §3: both pickers take the strong ink; the list says which picker it is.
    it('names the Filter picker list "filter" and the Sort picker list "sort"', () => {
      setup();
      click('database-toolbar-filter');
      expect(q('database-filter-picker')?.querySelector('[data-blok-database-picker-list]')?.getAttribute('data-blok-database-picker-list')).toBe('filter');
      document.body.innerHTML = '';
      setup();
      click('database-toolbar-sort');
      expect(q('database-sort-picker')?.querySelector('[data-blok-database-picker-list]')?.getAttribute('data-blok-database-picker-list')).toBe('sort');
    });

    // notion-motion.md Round 42 §3: the first row is filled on open. Like the group ⋯ menu, the fill then
    // follows the pointer, so only one row is filled at a time.
    it('fills the Sort picker\'s first row on open, and the fill follows the pointer', () => {
      setup();
      click('database-toolbar-sort');
      const rows = (): Element[] => [...(q('database-sort-picker')?.querySelectorAll('[data-blok-database-picker-list] [data-blok-database-panel-row]') ?? [])];
      const filled = (): number[] => rows().flatMap((row, index) => row.hasAttribute('data-active') ? [index] : []);

      expect(filled()).toEqual([0]);
      rows()[1].dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      expect(filled()).toEqual([1]);
    });

    // Keyboard-only focus law: a mouse open fills no row; the arrows still start at the ends.
    describe('after a mouse open', () => {
      const rows = (): Element[] => [...(q('database-sort-picker')?.querySelectorAll('[data-blok-database-picker-list] [data-blok-database-panel-row]') ?? [])];
      const filled = (): number[] => rows().flatMap((row, index) => row.hasAttribute('data-active') ? [index] : []);
      const key = (k: string): void => {
        q('database-sort-picker-search')?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      };

      beforeEach(() => {
        setup();
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        click('database-toolbar-sort');
      });

      afterEach(() => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Shift' }));
      });

      it('the Sort picker fills no row, and Enter picks nothing', () => {
        expect(filled()).toEqual([]);
        key('Enter');
        expect(q('database-sort-picker')).not.toBeNull();
      });

      it('ArrowDown fills the first row', () => {
        key('ArrowDown');
        expect(filled()).toEqual([0]);
      });

      it('ArrowUp fills the last row', () => {
        key('ArrowUp');
        expect(filled()).toEqual([rows().length - 1]);
      });
    });

    it('draws Σ in the Sort picker', () => {
      withFormula();
      click('database-toolbar-sort');

      expect(glyph(q('database-pick-property-fo'))).toBe(sigma);
    });

    it('draws Σ on the Property visibility page', () => {
      withFormula();
      click('database-toolbar-settings');
      click('database-settings-properties');

      expect(glyph(q('database-property-visible-fo')?.closest('[data-blok-database-property-visibility-row]'))).toBe(sigma);
    });
  });

  it('never offers a button property in "+ Filter"', () => {
    setup();
    click('database-toolbar-filter');

    expect(q('database-pick-property-num')).not.toBeNull();
    expect(q('database-pick-property-act')).toBeNull();
  });

  it.each(['en', 'ka'])('opens "+ Filter" at its menu width table width in %s', (locale) => {
    setup({ levers: { i18n: { t: (key: string) => key, getLocale: () => locale } } });
    click('database-toolbar-filter');

    expect(q('database-filter-picker')?.style.width).toBe(menuWidthPx('db-filter-picker', locale));
  });

  // research/21 §1c (feel/findings-table T27): 290 wide, search on top, first option highlighted on open.
  it('opens "+ Filter" as Notion\'s property list: 290 wide, a focused search, the first option highlighted', () => {
    setup();
    click('database-toolbar-filter');
    const picker = q('database-filter-picker');
    const search = q('database-filter-picker-search');

    expect(picker?.style.width).toBe('290px');
    expect(search).not.toBeNull();
    expect(picker?.querySelector('[data-blok-database-panel-input]')).toBe(search);
    expect(search).toHaveFocus();
    expect(q('database-pick-property-title')?.hasAttribute('data-active')).toBe(true);
    expect(q('database-pick-property-num')?.hasAttribute('data-active')).toBe(false);
  });

  // notion-motion.md Round 5 (filter-field.png), side-by-side-v1 (sort-open.png).
  it('names the Filter picker search "Filter by…"', () => {
    setup();
    click('database-toolbar-filter');

    expect((q('database-filter-picker-search') as HTMLInputElement).placeholder).toBe('tools.database.filterByPlaceholder');
    expect(q('database-filter-picker-search')?.getAttribute('aria-label')).toBe('tools.database.filterByPlaceholder');
  });

  // notion-motion.md Round 10: the Sort and Filter pickers share one measured layout (database.css "picker" page).
  it('marks the Sort and Filter pickers as the picker page', () => {
    setup();
    click('database-toolbar-filter');
    expect(q('database-filter-picker')?.getAttribute('data-blok-database-panel-page')).toBe('picker');
    document.body.innerHTML = '';
    setup();
    click('database-toolbar-sort');
    expect(q('database-sort-picker')?.getAttribute('data-blok-database-panel-page')).toBe('picker');
  });

  it('names the Sort picker search "Sort by…"', () => {
    setup();
    click('database-toolbar-sort');

    expect((q('database-sort-picker-search') as HTMLInputElement).placeholder).toBe('tools.database.sortByPlaceholder');
  });

  // notion-motion.md Round 5: the Filter list's last row is "Add advanced filter", pinned under the scrolling list.
  it('ends "+ Filter" with "Add advanced filter" under the property list, and it opens the advanced filter', () => {
    const { controls, saved } = setup();

    click('database-toolbar-filter');
    const picker = q('database-filter-picker');
    const list = picker?.querySelector('[data-blok-database-picker-list]');
    const footer = q('database-filter-picker-advanced');

    expect(footer).not.toBeNull();
    expect(text(footer)).toBe('tools.database.filterAddAdvanced');
    expect(list?.contains(footer)).toBe(false);
    expect(picker?.lastElementChild).toBe(footer);
    expect(list?.contains(q('database-pick-property-num'))).toBe(true);

    click('database-filter-picker-advanced');

    expect(q('database-filter-picker')).toBeNull();
    expect(q('database-advanced-filter')).not.toBeNull();
    expect(document.querySelector('[data-blok-testid="database-advanced-filter"] [data-blok-testid^="database-filter-add-rule-"]')).not.toBeNull();
    // notion-motion.md Round 18 §2 (r18-adv-open.raw): it starts with one rule, "Where Name Contains".
    expect(controls.effective(saved.view).filterTree?.filterRules).toEqual([expect.objectContaining({ propertyId: 'title', operator: 'contains', value: '' })]);
  });

  // notion-motion.md Round 18 §2 (r18-adv-open.raw, r18-adv-bar.raw): the "1 rule" chip shows at once, and the popover opens under it.
  it('shows the advanced chip at once and opens the advanced filter under it', () => {
    const { controls } = setup();

    click('database-toolbar-filter');
    click('database-filter-picker-advanced');

    expect(controls.filterBar.hidden).toBe(false);
    expect(q('database-advanced-pill')?.hasAttribute('data-popover-open')).toBe(true);
    expect(q('database-filter-bar-add')?.hasAttribute('data-popover-open')).toBe(false);
  });

  // notion-motion.md Round 83 §5 (r83-n-af-group.raw): a pick in "+ Add filter rule ⌄" keeps the panel open.
  it.each([
    ['database-filter-add-rule', 2],
    ['database-filter-add-group', 2],
  ])('keeps the advanced filter open after %s from the toolbar route', (pick, rules) => {
    const { controls, saved } = setup();

    click('database-toolbar-filter');
    click('database-filter-picker-advanced');
    const rootId = String(controls.effective(saved.view).filterTree?.id);

    click(`database-filter-add-rule-${rootId}`);
    click(pick);

    expect(q('database-advanced-filter')).not.toBeNull();
    expect(controls.effective(saved.view).filterTree?.filterRules).toHaveLength(rules);
    expect(q(`database-filter-add-rule-${rootId}`)).toHaveFocus();
  });

  // notion-motion.md Round 18 §2 (r18-adv-open.raw, -prop.raw, -op.raw): each rule is edited inline, its pickers are flyouts.
  describe('advanced filter rules edited inline', () => {
    const openAdvanced = (): { controls: DatabaseViewControls; saved: { view: DatabaseViewConfig }; ruleId: () => string; rule: () => Record<string, unknown> | undefined } => {
      const { controls, saved } = setup();

      click('database-toolbar-filter');
      click('database-filter-picker-advanced');
      const rule = (): Record<string, unknown> | undefined => controls.effective(saved.view).filterTree?.filterRules[0] as Record<string, unknown> | undefined;

      return { controls, saved, rule, ruleId: () => String(rule()?.id) };
    };
    const panelDepthIsOne = (): boolean => document.querySelector('[data-blok-testid="database-advanced-filter"] [data-blok-testid="database-panel-back"]') === null;

    it('draws the rule as property, operator, value and ⋯ controls, in a popover sized to them', () => {
      const { ruleId } = openAdvanced();
      const id = ruleId();

      expect(text(q(`database-filter-rule-property-${id}`))).toBe('Name');
      expect(text(q(`database-filter-rule-operator-${id}`))).toBe('tools.database.filterOperator.contains');
      expect(q(`database-filter-rule-value-${id}`)).toBeInstanceOf(HTMLInputElement);
      expect(q(`database-filter-rule-more-${id}`)).not.toBeNull();
      expect(q('database-advanced-filter')?.style.width).not.toBe('290px');
    });

    it('opens the property list as a 280-wide flyout, and a pick resets the operator', () => {
      const { ruleId, rule } = openAdvanced();
      const id = ruleId();

      click(`database-filter-rule-property-${id}`);

      expect(panelDepthIsOne()).toBe(true);
      expect(q('database-filter-rule-property-picker')?.style.width).toBe('280px');
      click('database-pick-property-num');

      expect(rule()).toEqual(expect.objectContaining({ id, propertyId: 'num', operator: 'equals', value: null }));
      expect(q('database-filter-rule-property-picker')).toBeNull();
      expect(text(q(`database-filter-rule-property-${id}`))).toBe('Amount');
    });

    it('opens the operator list as a 190-wide flyout under its button', () => {
      const { ruleId, rule } = openAdvanced();
      const id = ruleId();

      click(`database-filter-rule-operator-${id}`);

      expect(panelDepthIsOne()).toBe(true);
      expect(q('database-filter-operator-picker')?.style.width).toBe('190px');
      click('database-filter-op-does_not_contain');

      expect(rule()).toEqual(expect.objectContaining({ id, operator: 'does_not_contain' }));
    });

    it('keeps typing in the value field across the redraw each keystroke causes', () => {
      const { ruleId, rule } = openAdvanced();
      const id = ruleId();
      const type = (value: string): void => {
        const input = q(`database-filter-rule-value-${id}`) as HTMLInputElement;

        input.focus();
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };

      type('a');
      type('ab');

      expect(rule()).toEqual(expect.objectContaining({ value: 'ab' }));
      expect(q(`database-filter-rule-value-${id}`)).toHaveFocus();
    });

    // notion-motion.md Round 18 §2 (r18-adv-addrule.raw), Round 19 §1 (r19-adv-two.raw, r19-adv-group.raw).
    it('"+ Add filter rule ⌄" opens a menu; "Add filter rule" adds a Name rule at once, with no picker', () => {
      const { controls, saved } = openAdvanced();
      const tree = (): DatabaseViewConfig['filterTree'] => controls.effective(saved.view).filterTree;

      click(`database-filter-add-rule-${tree()?.id ?? ''}`);
      const menu = q('database-filter-add-menu');

      expect(menu?.style.width).toBe('206.9px');
      expect(text(q('database-filter-add-rule'))).toBe('tools.database.filterAddRule');
      expect(text(q('database-filter-add-group')?.querySelector('[data-blok-database-panel-label]'))).toBe('tools.database.filterAddGroup');
      expect(text(q('database-filter-add-group')?.querySelector('[data-blok-database-panel-description]'))).toBe('tools.database.filterAddGroupDescription');
      click('database-filter-add-rule');

      expect(q('database-filter-add-menu')).toBeNull();
      expect(q('database-filter-rule-property-picker')).toBeNull();
      expect(panelDepthIsOne()).toBe(true);
      expect(tree()?.filterRules).toEqual([
        expect.objectContaining({ propertyId: 'title', operator: 'contains' }),
        expect.objectContaining({ propertyId: 'title', operator: 'contains', value: '' }),
      ]);
    });

    // notion-motion.md Round 83 §5 (r83-n-af-one.raw): after "Add advanced filter" focus stays on the toolbar Filter button.
    it('leaves focus on the toolbar Filter button when the advanced filter opens from it', () => {
      openAdvanced();

      expect(q('database-advanced-filter')).not.toBeNull();
      expect(q('database-toolbar-filter')).toHaveFocus();
    });

    // notion-motion.md Round 65 §2 (r65-n-advfilter.raw): "Al", then Add filter rule, gives rules ["Al", "Al"].
    it('"Add filter rule" copies the value of the rule above', () => {
      const { controls, saved, ruleId } = openAdvanced();
      const tree = (): DatabaseViewConfig['filterTree'] => controls.effective(saved.view).filterTree;
      const input = q(`database-filter-rule-value-${ruleId()}`);

      if (!(input instanceof HTMLInputElement)) throw new Error('no value field');
      input.value = 'Al';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      click(`database-filter-add-rule-${tree()?.id ?? ''}`);
      click('database-filter-add-rule');

      expect(tree()?.filterRules[1]).toEqual(expect.objectContaining({ propertyId: 'title', operator: 'contains', value: 'Al' }));
    });

    // notion-motion.md Round 86 §1 #2 (r86-n-advrule-copy.raw): "Name Starts with zzq" is copied whole, by a new rule and by a new group's rule.
    it('a new rule and a new group\'s rule copy the operator and value of the rule above, not only on the default operator', () => {
      const { controls, saved, ruleId } = openAdvanced();
      const tree = (): DatabaseViewConfig['filterTree'] => controls.effective(saved.view).filterTree;
      const id = ruleId();

      click(`database-filter-rule-operator-${id}`);
      click('database-filter-op-starts_with');
      const input = q(`database-filter-rule-value-${id}`);

      if (!(input instanceof HTMLInputElement)) throw new Error('no value field');
      input.value = 'zzq';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      click(`database-filter-add-rule-${tree()?.id ?? ''}`);
      click('database-filter-add-rule');
      click(`database-filter-add-rule-${tree()?.id ?? ''}`);
      click('database-filter-add-group');

      const copy = { propertyId: 'title', operator: 'starts_with', value: 'zzq' };

      expect(tree()?.filterRules[1]).toEqual(expect.objectContaining(copy));
      expect(tree()?.filterRules[2]).toEqual(expect.objectContaining({ filterRules: [expect.objectContaining(copy)] }));
    });

    it('"Add filter group" adds a group that holds one Name rule', () => {
      const { controls, saved } = openAdvanced();
      const tree = (): DatabaseViewConfig['filterTree'] => controls.effective(saved.view).filterTree;

      click(`database-filter-add-rule-${tree()?.id ?? ''}`);
      click('database-filter-add-group');

      expect(tree()?.filterRules[1]).toEqual(expect.objectContaining({
        filterRules: [expect.objectContaining({ propertyId: 'title', operator: 'contains', value: '' })],
      }));
    });

    // notion-motion.md Round 20 §2 (r20-g-two.raw, r20-g-grp-parts.raw): a new rule takes the property in use.
    it('seeds a new rule and a new group with the property of the rule above, not always Name', () => {
      const { controls, saved, ruleId } = openAdvanced();
      const tree = (): DatabaseViewConfig['filterTree'] => controls.effective(saved.view).filterTree;

      click(`database-filter-rule-property-${ruleId()}`);
      click('database-pick-property-num');
      click(`database-filter-add-rule-${tree()?.id ?? ''}`);
      click('database-filter-add-rule');
      expect(tree()?.filterRules[1]).toEqual(expect.objectContaining({ propertyId: 'num', operator: 'equals', value: null }));

      click(`database-filter-add-rule-${tree()?.id ?? ''}`);
      click('database-filter-add-group');
      expect(tree()?.filterRules[2]).toEqual(expect.objectContaining({
        filterRules: [expect.objectContaining({ propertyId: 'num', operator: 'equals', value: null })],
      }));
    });

    // notion-motion.md Round 20 §5 (r20-g-inner2-parts.raw, r20-g-lvl3add-parts.raw): the opposite of the parent's And/Or.
    it('gives a new group the opposite And/Or of its parent', () => {
      const { controls, saved } = openAdvanced();
      const tree = (): DatabaseViewConfig['filterTree'] => controls.effective(saved.view).filterTree;
      const rootId = tree()?.id ?? '';

      click(`database-filter-add-rule-${rootId}`);
      click('database-filter-add-rule');
      click(`database-filter-conjunction-${rootId}`);
      click('database-filter-conjunction-or');
      click(`database-filter-add-rule-${rootId}`);
      click('database-filter-add-group');
      const middle = tree()?.filterRules[2];

      expect(middle).toEqual(expect.objectContaining({ conjunction: 'and' }));
      click(`database-filter-add-rule-${middle?.id ?? ''}`);
      click('database-filter-add-group');
      const inner = (tree()?.filterRules[2] as { filterRules: unknown[] } | undefined)?.filterRules[1];

      expect(inner).toEqual(expect.objectContaining({ conjunction: 'or' }));
    });

    // notion-motion.md Round 20 §2 (r20-g-lvl3.png): the deepest group cannot add a group, so its button has no ⌄ and adds a rule at once.
    it('gives a third-level group a plain "+ Add filter rule" that adds a rule at once', () => {
      const { controls, saved } = openAdvanced();
      const tree = (): DatabaseViewConfig['filterTree'] => controls.effective(saved.view).filterTree;

      click(`database-filter-add-rule-${tree()?.id ?? ''}`);
      click('database-filter-add-group');
      const middleId = tree()?.filterRules[1]?.id ?? '';

      click(`database-filter-add-rule-${middleId}`);
      click('database-filter-add-group');
      const deepest = (): { id: string; filterRules: unknown[] } | undefined =>
        (tree()?.filterRules[1] as { filterRules: Array<{ id: string; filterRules: unknown[] }> } | undefined)?.filterRules[1];
      const add = q(`database-filter-add-rule-${deepest()?.id ?? ''}`);

      expect(add?.querySelector('[data-blok-database-chip-chevron]')).toBeNull();
      expect(q(`database-filter-add-rule-${middleId}`)?.querySelector('[data-blok-database-chip-chevron]')).not.toBeNull();
      add?.click();

      expect(q('database-filter-add-menu')).toBeNull();
      expect(deepest()?.filterRules).toHaveLength(2);
    });

    const rowsOf = (menu: string): Array<[string | undefined, boolean]> => [...(q(menu)?.querySelectorAll('[data-blok-database-panel-row]') ?? [])]
      .map((row) => [text(row.querySelector('[data-blok-database-panel-label]')), row.hasAttribute('data-danger')]);

    // notion-motion.md Round 19 §1 (r19-adv-rulemore.raw): 150.8 wide under the ⋯; Remove (red), Duplicate, Turn into group.
    it('opens the rule ⋯ as Remove, Duplicate and Turn into group', () => {
      const { ruleId } = openAdvanced();

      click(`database-filter-rule-more-${ruleId()}`);

      expect(panelDepthIsOne()).toBe(true);
      expect(q('database-filter-rule-more-menu')?.style.width).toBe('150.8px');
      expect(rowsOf('database-filter-rule-more-menu')).toEqual([
        ['tools.database.filterRemove', true],
        ['tools.database.filterDuplicate', false],
        ['tools.database.filterTurnIntoGroup', false],
      ]);
    });

    it('removes, duplicates and groups the rule from its ⋯', () => {
      const { ruleId, controls, saved } = openAdvanced();
      const id = ruleId();
      const rules = (): NonNullable<DatabaseViewConfig['filterTree']>['filterRules'] => controls.effective(saved.view).filterTree?.filterRules ?? [];

      click(`database-filter-rule-more-${id}`);
      click('database-filter-duplicate');
      expect(rules()).toHaveLength(2);
      expect(rules()[1]).toEqual(expect.objectContaining({ propertyId: 'title', operator: 'contains' }));
      expect(rules()[1].id).not.toBe(id);

      click(`database-filter-rule-more-${id}`);
      click('database-filter-turn-into-group');
      expect(rules()[0]).toEqual(expect.objectContaining({ filterRules: [expect.objectContaining({ id })] }));

      click(`database-filter-rule-more-${id}`);
      click('database-filter-remove');
      expect(rules()[0]).toEqual(expect.objectContaining({ filterRules: [] }));
    });

    // notion-motion.md Round 19 §1 (r19-adv-andor.raw): "And ⌄" opens a 190.2-wide flyout, two rows with hints.
    it('opens And/Or as a flyout under its button, the current one checked', () => {
      const { controls, saved } = openAdvanced();
      const tree = (): DatabaseViewConfig['filterTree'] => controls.effective(saved.view).filterTree;
      const rootId = tree()?.id ?? '';

      click(`database-filter-add-rule-${rootId}`);
      click('database-filter-add-rule');
      expect(q(`database-filter-conjunction-${rootId}`)?.querySelector('[data-blok-database-chip-chevron]')).not.toBeNull();
      click(`database-filter-conjunction-${rootId}`);

      expect(panelDepthIsOne()).toBe(true);
      expect(q('database-filter-conjunction-picker')?.style.width).toBe('190.2px');
      const rows = [...(q('database-filter-conjunction-picker')?.querySelectorAll('[data-blok-database-panel-row]') ?? [])];

      expect(rows.map((row) => [
        text(row.querySelector('[data-blok-database-panel-label]')),
        text(row.querySelector('[data-blok-database-panel-description]')),
        row.getAttribute('aria-checked'),
      ])).toEqual([
        ['tools.database.filterAnd', 'tools.database.filterAndDescription', 'true'],
        ['tools.database.filterOr', 'tools.database.filterOrDescription', 'false'],
      ]);
      click('database-filter-conjunction-or');

      expect(tree()?.conjunction).toBe('or');
      expect(q('database-filter-conjunction-picker')).toBeNull();
      expect(text(q(`database-filter-conjunction-${rootId}`))).toBe('tools.database.filterOr');
    });

    // notion-motion.md Round 19 §1 (r19-adv-group.raw, r19-adv-group2.raw): "And", then the box in the property column, then its ⋯.
    it('lays a group out as its And, its box and its ⋯, and a new group reads "Or"', () => {
      const { controls, saved } = openAdvanced();
      const tree = (): DatabaseViewConfig['filterTree'] => controls.effective(saved.view).filterTree;

      click(`database-filter-add-rule-${tree()?.id ?? ''}`);
      click('database-filter-add-group');
      const group = tree()?.filterRules[1];
      const groupId = group?.id ?? '';
      const box = q(`database-filter-group-${groupId}`);
      const line = box?.parentElement;

      expect(group).toEqual(expect.objectContaining({ conjunction: 'or' }));
      expect(line?.hasAttribute('data-blok-database-filter-group-line')).toBe(true);
      // The And/Or sits in its column's cell (notion-motion.md Round 25 §3).
      expect([...(line?.children ?? [])].map((el) => el.getAttribute('data-blok-testid') ?? el.firstElementChild?.getAttribute('data-blok-testid') ?? el.textContent?.trim())).toEqual([
        `database-filter-conjunction-${tree()?.id ?? ''}`,
        `database-filter-group-${groupId}`,
        `database-filter-group-more-${groupId}`,
      ]);
      expect(box?.querySelector('[data-blok-testid^="database-filter-delete-group-"]')).toBeNull();

      click(`database-filter-add-rule-${groupId}`);
      click('database-filter-add-rule');
      expect(text(box?.ownerDocument.querySelector(`[data-blok-testid="database-filter-conjunction-${groupId}"]`))).toBe('tools.database.filterOr');
    });

    // notion-motion.md Round 19 §1 (r19-adv-groupmore.raw): 232.4 wide; Remove, Duplicate, Turn into filter, Wrap in group.
    it('gives a group its own ⋯: Remove, Duplicate, Turn into filter and Wrap in group', () => {
      const { controls, saved } = setup();
      const inner = { id: 'a', propertyId: 'num', operator: 'is_empty', value: null } as const;
      const rules = (): NonNullable<DatabaseViewConfig['filterTree']>['filterRules'] => controls.effective(saved.view).filterTree?.filterRules ?? [];

      saved.view = { ...saved.view, filterTree: { id: 'root', conjunction: 'and', filterRules: [{ id: 'g', conjunction: 'or', filterRules: [inner] }] } };
      controls.refresh();
      click('database-advanced-pill');
      click('database-filter-group-more-g');

      expect(q('database-filter-group-more-menu')?.style.width).toBe('232.4px');
      expect(rowsOf('database-filter-group-more-menu')).toEqual([
        ['tools.database.filterRemove', true],
        ['tools.database.filterDuplicate', false],
        ['tools.database.filterTurnIntoFilter', false],
        ['tools.database.filterWrapInGroup', false],
      ]);
      expect(text(q('database-filter-wrap-in-group')?.querySelector('[data-blok-database-panel-description]'))).toBe('tools.database.filterWrapInGroupDescription');

      click('database-filter-wrap-in-group');
      expect(rules()[0]).toEqual(expect.objectContaining({ filterRules: [expect.objectContaining({ id: 'g' })] }));

      click('database-filter-group-more-g');
      click('database-filter-turn-into-filter');
      expect(rules()[0]).toEqual(expect.objectContaining({ filterRules: [inner] }));
    });
  });

  // notion-motion.md Round 18 §2 (r18-adv-bar.raw): the advanced chip goes first, before the simple chips.
  it('puts the advanced filter chip before the simple filter chips', () => {
    const { controls, saved } = setup();

    saved.view = {
      ...saved.view,
      filters: [{ id: 'f1', propertyId: 'title', operator: 'contains', value: 'a' }],
      filterTree: { id: 'root', conjunction: 'and', filterRules: [{ id: 'a', propertyId: 'num', operator: 'is_empty', value: null }] },
    };
    controls.refresh();
    const order = [...document.querySelectorAll('[data-blok-database-filter-pills] > [data-blok-database-filter-pill]')].map((el) => el.getAttribute('data-blok-testid'));

    expect(order).toEqual(['database-advanced-pill', 'database-filter-pill-f1']);
  });

  // notion-motion.md Round 19 §1 (r19-adv-group2-bar.raw): rule, rule, group(rule, rule) reads "3 rules".
  it('counts the advanced chip by its top-level items', () => {
    const { controls, saved } = setup({ levers: { i18n: { t: (key: string, vars?: Record<string, string | number>) => `${key} ${String(vars?.count ?? '')}` } } });
    const rule = (id: string): FilterRule => ({ id, propertyId: 'num', operator: 'is_empty', value: null });

    saved.view = {
      ...saved.view,
      filterTree: { id: 'root', conjunction: 'and', filterRules: [rule('a'), rule('b'), { id: 'g', conjunction: 'or', filterRules: [rule('c'), rule('d')] }] },
    };
    controls.refresh();

    expect(q('database-advanced-pill')?.getAttribute('aria-label')).toBe('tools.database.filterRuleCount 3');
  });

  // notion-motion.md Round 19 §1 (r19-adv-chipclick.raw): the "N rules" chip opens the advanced popover under it.
  it('opens the advanced filter under its chip, not view settings', () => {
    const { controls, saved } = setup();

    saved.view = { ...saved.view, filterTree: { id: 'root', conjunction: 'and', filterRules: [{ id: 'a', propertyId: 'num', operator: 'is_empty', value: null }] } };
    controls.refresh();
    click('database-advanced-pill');

    expect(q('database-view-settings')).toBeNull();
    expect(q('database-advanced-filter')).not.toBeNull();
    expect(q('database-advanced-pill')?.hasAttribute('data-popover-open')).toBe(true);
  });

  // notion-motion.md Round 19 §1 (r19-adv-cb*.raw): Checkbox's value is a 220-wide menu of Unchecked and Checked.
  it('picks an advanced Checkbox value from a menu that closes on the pick', () => {
    const { controls, saved } = setup({ schema: () => [...schema, { id: 'done', name: 'Done', type: 'checkbox', position: 'a3' }] });

    saved.view = { ...saved.view, filterTree: { id: 'root', conjunction: 'and', filterRules: [{ id: 'r', propertyId: 'done', operator: 'equals', value: null }] } };
    controls.refresh();
    click('database-advanced-pill');
    click('database-filter-rule-value-r');

    expect(q('database-filter-value-picker')?.style.width).toBe('220px');
    expect(q('database-advanced-filter')?.querySelector('[data-blok-testid="database-panel-back"]')).toBeNull();
    click('database-filter-checkbox-true');

    expect(controls.effective(saved.view).filterTree?.filterRules[0]).toEqual(expect.objectContaining({ value: true }));
    expect(q('database-filter-value-picker')).toBeNull();
    expect(text(q('database-filter-rule-value-r'))).not.toBe('tools.database.filterValue');
  });

  // notion-motion.md Round 20 §2 (r20-adv-*-parts.raw): an empty advanced value names what to pick, in secondary ink.
  it.each([
    ['select', 'equals', 'tools.database.filterSelectOption'],
    ['multiSelect', 'contains', 'tools.database.filterSelectOption'],
    ['status', 'equals', 'tools.database.filterSelectOption'],
    ['checkbox', 'equals', 'tools.database.filterSelectValue'],
    ['person', 'contains', 'tools.database.filterSelectPeople'],
    ['createdBy', 'contains', 'tools.database.filterSelectPeople'],
    ['lastEditedBy', 'contains', 'tools.database.filterSelectPeople'],
    ['relation', 'contains', 'tools.database.filterSelectPage'],
    ['date', 'equals', 'tools.database.filterSelectDate'],
  ] as const)('shows an empty advanced %s value as its placeholder', (type, operator, key) => {
    const options = [{ id: 'o', label: 'O', position: 'a0' }];
    const { controls, saved } = setup({
      schema: () => [...schema, { id: 'p', name: 'P', type, position: 'a3', config: { options } }],
      levers: { relatedRows: () => [{ id: 'x', title: 'X' }] },
    });

    saved.view = { ...saved.view, filterTree: { id: 'root', conjunction: 'and', filterRules: [{ id: 'r', propertyId: 'p', operator, value: null }] } };
    controls.refresh();
    click('database-advanced-pill');

    expect(text(q('database-filter-rule-value-r'))).toBe(key);
    expect(q('database-filter-rule-value-r')?.hasAttribute('data-blok-database-filter-placeholder')).toBe(true);
  });

  // notion-motion.md Round 20 §2 (r20-adv-typed-parts.raw): the advanced button prints the long day; the chip keeps "Mar 5, 2025".
  it('prints an advanced date value as the long day, March 5, 2025', () => {
    const { controls, saved } = setup({ schema: () => [...schema, { id: 'due', name: 'Due', type: 'date', position: 'a3' }] });

    saved.view = { ...saved.view, filterTree: { id: 'root', conjunction: 'and', filterRules: [{ id: 'r', propertyId: 'due', operator: 'equals', value: '2025-03-05' }] } };
    controls.refresh();
    click('database-advanced-pill');

    expect(text(q('database-filter-rule-value-r'))).toBe(new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(2025, 2, 5)));
    expect(text(q('database-filter-rule-value-r'))).toContain('2025');
  });

  it('drops the placeholder mark once the advanced value is set', () => {
    const { controls, saved } = setup({ schema: () => [...schema, { id: 'done', name: 'Done', type: 'checkbox', position: 'a3' }] });

    saved.view = { ...saved.view, filterTree: { id: 'root', conjunction: 'and', filterRules: [{ id: 'r', propertyId: 'done', operator: 'equals', value: true }] } };
    controls.refresh();
    click('database-advanced-pill');

    expect(q('database-filter-rule-value-r')?.hasAttribute('data-blok-database-filter-placeholder')).toBe(false);
  });

  it('gives "+ Sort" no advanced footer', () => {
    setup();
    click('database-toolbar-sort');

    expect(q('database-sort-picker')).not.toBeNull();
    expect(q('database-filter-picker-advanced')).toBeNull();
    expect(q('database-sort-picker')?.querySelector('[data-blok-database-picker-list]')).not.toBeNull();
  });

  it('filters "+ Filter" as you type, moves the highlight with the arrows and picks it with Enter', () => {
    setup();
    click('database-toolbar-filter');
    const search = q('database-filter-picker-search') as HTMLInputElement;
    const key = (k: string): void => {
      search.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    };

    key('ArrowDown');
    expect(q('database-pick-property-num')?.hasAttribute('data-active')).toBe(true);
    search.value = 'amo';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(q('database-pick-property-title')).toBeNull();
    expect(q('database-pick-property-num')?.hasAttribute('data-active')).toBe(true);
    key('Enter');

    expect(q('database-filter-picker')).toBeNull();
    expect(q('database-filter-popover')).not.toBeNull();
  });

  // Notion (dnd lab, db-filter-bar-pill-reorder): a filter pill drags sideways; the others slide, and the drop is personal.
  it('reorders filter pills by dragging one sideways', () => {
    const { controls, saved } = setup();

    saved.view = { ...saved.view, filters: [{ id: 'f1', propertyId: 'title', operator: 'contains', value: 'a' }, { id: 'f2', propertyId: 'num', operator: 'greater_than', value: 5 }] };
    controls.refresh();
    const pill = (id: string): HTMLElement => {
      const el = q(`database-filter-pill-${id}`);

      if (el === null) throw new Error(`no pill ${id}`);

      return el;
    };

    vi.spyOn(pill('f1'), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 156, 28));
    vi.spyOn(pill('f2'), 'getBoundingClientRect').mockReturnValue(new DOMRect(162, 0, 156, 28));
    pill('f1').dispatchEvent(new PointerEvent('pointerdown', { clientX: 78, clientY: 14, button: 0, bubbles: true, cancelable: true }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 84, clientY: 14 }));
    expect(pill('f1').style.transform).toBe('');
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 170, clientY: 14 }));
    expect(pill('f1').style.transform).toBe('translateX(92px)');
    expect(pill('f2').style.transform).toBe('translateX(-162px)');
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 170, clientY: 14 }));

    expect(controls.effective(saved.view).filters.map((f) => f.id)).toEqual(['f2', 'f1']);
    expect(saved.view.filters.map((f) => f.id)).toEqual(['f1', 'f2']);
  });

  it('keeps a filter personal until Save for everyone', () => {
    const { controls, host, saved } = setup();
    const anchor = document.createElement('button');

    document.body.appendChild(anchor);
    controls.filterBy('num', anchor);

    expect(saved.view.filters).toEqual([]);
    expect(controls.effective(saved.view).filters).toHaveLength(1);
    expect(host.rerender).toHaveBeenCalled();
    expect(q('database-view-save')).not.toBeNull();
    expect(q('database-view-reset')).not.toBeNull();

    click('database-view-save');

    expect(host.updateView).toHaveBeenCalledWith({ filters: [expect.objectContaining({ propertyId: 'num' })] });
    expect(controls.hasPersonalEdits('v1')).toBe(false);
    expect(q('database-view-save')).toBeNull();
  });

  // research/11 §4 (35-filter-saved.png): on a row page, Save for everyone asks first.
  describe('Save for everyone on a row page', () => {
    const rowPage = (): ReturnType<typeof setup> => setup({ levers: {
      i18n: { t: (key: string, vars?: Record<string, string | number>) => (vars?.name === undefined ? key : `${key} ${String(vars.name)}`) },
      rowPageDatabaseName: () => 'Measure DB 3',
    } });
    const dialog = (): HTMLElement | null => document.querySelector('[data-blok-database-confirm-dialog]');
    const action = (name: string): HTMLElement | null => dialog()?.querySelector(`[data-blok-database-confirm-action="${name}"]`) ?? null;

    afterEach(() => {
      document.querySelectorAll('[data-blok-database-confirm]').forEach((el) => el.remove());
    });

    it('closes the question, and saves nothing, when the controls are destroyed', async () => {
      const { controls, host } = rowPage();

      controls.filterBy('num', document.body);
      click('database-view-save');
      expect(dialog()).not.toBeNull();
      controls.destroy();

      await vi.waitFor(() => expect(dialog()).toBeNull());
      expect(host.updateView).not.toHaveBeenCalled();
    });

    it('asks "Updating layout for all pages…" before it saves, and saves on "Save for all pages"', async () => {
      const { controls, host } = rowPage();

      controls.filterBy('num', document.body);
      click('database-view-save');

      expect(host.updateView).not.toHaveBeenCalled();
      expect(dialog()?.querySelector('[data-blok-database-confirm-title]')?.textContent).toBe('tools.database.saveForAllTitle');
      const description = dialog()?.querySelector('[data-blok-database-confirm-description]');

      expect(description?.textContent).toBe('tools.database.saveForAllDescription Measure DB 3');
      expect(description?.querySelector('strong')?.textContent).toBe('Measure DB 3');
      expect(action('confirm')?.textContent).toBe('tools.database.saveForAllConfirm');
      expect(action('confirm')?.hasAttribute('data-primary')).toBe(true);
      expect(action('cancel')?.textContent).toBe('tools.database.layoutCancel');
      expect(action('cancel')?.hasAttribute('data-quiet')).toBe(false);
      expect(action('confirm')).toHaveFocus();

      action('confirm')?.click();
      await vi.waitFor(() => expect(host.updateView).toHaveBeenCalledWith({ filters: [expect.objectContaining({ propertyId: 'num' })] }));
      expect(controls.hasPersonalEdits('v1')).toBe(false);
    });

    it('keeps the draft on Cancel', async () => {
      const { controls, host } = rowPage();

      controls.filterBy('num', document.body);
      click('database-view-save');
      action('cancel')?.click();
      await vi.waitFor(() => expect(dialog()).toBeNull());

      expect(host.updateView).not.toHaveBeenCalled();
      expect(controls.hasPersonalEdits('v1')).toBe(true);
    });
  });

  it('standalone Save for everyone keeps authorized combined personal filters and sorts', () => {
    const { controls, host, saved } = setup();
    const anchor = document.createElement('button');

    document.body.appendChild(anchor);
    controls.filterBy('num', anchor);
    controls.sortBy('num', anchor);
    click('database-header-sort-desc');
    const personal = structuredClone(controls.effective(saved.view));

    if (personal.filters.length !== 1 || personal.sorts.length !== 1) {
      throw new Error('standalone save fixture did not create both personal edits');
    }
    click('database-view-save');

    expect(saved.view.filters).toEqual(personal.filters);
    expect(saved.view.sorts).toEqual(personal.sorts);
    expect(host.updateView).toHaveBeenCalledWith({ filters: personal.filters, sorts: personal.sorts });
    expect(controls.hasPersonalEdits('v1')).toBe(false);
    expect(q('database-view-save')).toBeNull();
  });

  it('discards personal edits on Reset', () => {
    const { controls, saved } = setup();

    controls.sortBy('num', document.body);
    click('database-header-sort-desc');

    expect(controls.effective(saved.view).sorts).toEqual([expect.objectContaining({ propertyId: 'num', direction: 'desc' })]);
    expect(text(q('database-sort-pill'))).toBe('Amount');
    // notion-motion.md Round 25 §3: one sort shows Notion's 8×14 arrow.
    expect(q('database-sort-pill')?.hasAttribute('data-blok-database-sort-arrow')).toBe(true);

    click('database-view-reset');

    expect(controls.effective(saved.view).sorts).toEqual([]);
    expect(q('database-sort-pill')).toBeNull();
  });

  it('replaces the sorts with the one picked from a column header', () => {
    const { controls, saved } = setup();

    saved.view = { ...saved.view, sorts: [{ id: 'a', propertyId: 'title', direction: 'asc' }] };
    controls.sortBy('num', document.body);
    click('database-header-sort-asc');

    expect(controls.effective(saved.view).sorts).toEqual([expect.objectContaining({ propertyId: 'num', direction: 'asc' })]);
  });

  // notion-motion.md Round 41 Part B: Notion shows 🔍 on a 0-row board with Name + Status.
  it('shows search on a database with no rows: only a property besides the title gates it', () => {
    const { controls } = setup();

    expect(q('database-toolbar-search')?.hidden).toBe(false);
    click('database-toolbar-search');
    const input = q('database-search-input') as HTMLInputElement;

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(q('database-toolbar-search')?.hidden).toBe(false);
    controls.destroy();
  });

  // notion-motion.md Round 99 §1 #8 (r99-n-search-open.raw): with search open beside the tabs, Notion folds the tabs.
  describe('search open in the view bar', () => {
    const inViewBar = (controls: DatabaseViewControls): { viewBar: HTMLElement; pill: HTMLElement } => {
      const viewBar = document.createElement('div');
      const tabBar = document.createElement('div');
      const pill = document.createElement('div');

      viewBar.setAttribute('data-blok-database-view-bar', '');
      tabBar.setAttribute('data-blok-database-tab-bar', '');
      pill.setAttribute('data-blok-database-tab-compact', '');
      pill.tabIndex = 0;
      tabBar.append(pill);
      viewBar.append(tabBar, controls.toolbar);
      document.body.prepend(viewBar);

      return { viewBar, pill };
    };
    const openFullPage = (): (() => void) => () => undefined;

    it('marks the toolbar while the search is open, so the tabs fold, and clears it on close', () => {
      const { controls } = setup({ levers: { openFullPage } });

      inViewBar(controls);
      click('database-toolbar-search');

      expect(controls.toolbar.hasAttribute('data-blok-database-searching')).toBe(true);
      q('database-search-input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(controls.toolbar.hasAttribute('data-blok-database-searching')).toBe(false);
      controls.destroy();
    });

    // notion-motion.md Round 100 §1 #8 (r100-n-search-fold-motion.raw): the tabs swap ~170ms in, near the end of the field's grow.
    it('marks the toolbar 170ms after the field starts to grow', () => {
      vi.useFakeTimers();
      try {
        const { controls } = setup({ levers: { openFullPage } });

        inViewBar(controls);
        click('database-toolbar-search');
        const input = q('database-search-input') as HTMLInputElement;

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        input.style.transitionDuration = '0.2s';
        click('database-toolbar-search');

        expect(controls.toolbar.hasAttribute('data-blok-database-searching')).toBe(false);
        vi.advanceTimersByTime(169);
        expect(controls.toolbar.hasAttribute('data-blok-database-searching')).toBe(false);
        vi.advanceTimersByTime(1);
        expect(controls.toolbar.hasAttribute('data-blok-database-searching')).toBe(true);
        controls.destroy();
      } finally {
        vi.useRealTimers();
      }
    });

    it('drops a pending mark when the search closes first', () => {
      vi.useFakeTimers();
      try {
        const { controls } = setup({ levers: { openFullPage } });

        inViewBar(controls);
        click('database-toolbar-search');
        const input = q('database-search-input') as HTMLInputElement;

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        input.style.transitionDuration = '0.2s';
        click('database-toolbar-search');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        vi.advanceTimersByTime(300);

        expect(controls.toolbar.hasAttribute('data-blok-database-searching')).toBe(false);
        controls.destroy();
      } finally {
        vi.useRealTimers();
      }
    });

    // notion-motion.md Round 100 §1 #2 (r100-n-search-open-rest.raw): ⤢ stays at rest with search open; R99 missed it (an A, not a button).
    it('keeps ⤢ while the search is open', () => {
      const { controls } = setup({ levers: { openFullPage } });

      inViewBar(controls);
      click('database-toolbar-search');
      const input = q('database-search-input') as HTMLInputElement;

      input.value = 'a';
      input.dispatchEvent(new Event('input'));
      controls.refresh();

      expect(q('database-toolbar-full-page')?.hidden).toBe(false);
      controls.destroy();
    });

    // notion-motion.md Round 100 §1 #10 (r100-n-empty-search-tab.raw): Tab from the search lands on ⤢.
    it('puts ⤢ next after the search field', () => {
      const { controls } = setup({ levers: { openFullPage } });

      inViewBar(controls);
      click('database-toolbar-search');
      const input = q('database-search-input') as HTMLInputElement;
      const focusable = Array.from(controls.toolbar.querySelectorAll<HTMLElement>('button, input, a[tabindex="0"]'))
        .filter((el) => !el.hidden && !(el instanceof HTMLButtonElement && el.disabled));
      const next = focusable[focusable.indexOf(input) + 1];

      expect(next).toBe(q('database-toolbar-full-page'));
      controls.destroy();
    });

    // One view puts the toolbar in the title row: Notion's ⤢ there with search open is unread.
    it('keeps ⤢ in a title row', () => {
      const { controls } = setup({ levers: { openFullPage } });

      click('database-toolbar-search');

      expect(q('database-toolbar-full-page')?.hidden).toBe(false);
      controls.destroy();
    });

    // notion-motion.md Round 100 §1 #5 (r100-n-fold-pill-open.raw): a press on the pill closes an empty search and the tabs unfold.
    it('closes an empty search that hands the focus to the folded pill', () => {
      const { controls } = setup({ levers: { openFullPage } });
      const { pill } = inViewBar(controls);

      click('database-toolbar-search');
      pill.focus();

      expect(q('database-search-input')).toBeNull();
      expect(controls.toolbar.hasAttribute('data-blok-database-searching')).toBe(false);
      controls.destroy();
    });

    it('keeps a search with a query open when the folded pill takes the focus', () => {
      const { controls } = setup({ levers: { openFullPage } });
      const { pill } = inViewBar(controls);

      click('database-toolbar-search');
      const input = q('database-search-input') as HTMLInputElement;

      input.value = 'o';
      input.dispatchEvent(new Event('input'));
      pill.focus();

      expect(input.isConnected).toBe(true);
      expect(controls.toolbar.hasAttribute('data-blok-database-searching')).toBe(true);
      controls.destroy();
    });
  });

  // notion-motion.md:826: a brand-new title-only database shows no 🔍.
  it('keeps search back on a title-only database', () => {
    setup({ schema: () => schema.slice(0, 1) });

    expect(q('database-toolbar-search')?.hidden).toBe(true);
  });

  it('redraws as the person types', () => {
    const { controls, host } = setup();

    expect(q('database-toolbar-search')?.hidden).toBe(false);
    click('database-toolbar-search');
    const input = q('database-search-input') as HTMLInputElement;

    expect(input).toHaveFocus();
    input.value = 'abc';
    input.dispatchEvent(new Event('input'));

    expect(controls.search).toBe('abc');
    expect(host.rerender).toHaveBeenCalled();
  });

  it('hides every control in read-only mode', () => {
    const { controls } = setup({ readOnly: true });

    expect(controls.toolbar.hidden).toBe(true);
    expect(controls.filterBar.hidden).toBe(true);
  });

  it('offers no Save for everyone while locked, and shows the lock', () => {
    const { controls } = setup({ locked: true });

    controls.sortBy('num', document.body);
    click('database-header-sort-asc');

    expect(q('database-view-save')).toBeNull();
    expect(q('database-view-reset')).not.toBeNull();
    expect(q('database-toolbar-locked')?.hidden).toBe(false);
  });

  // notion-motion.md Round 68 §1: Notion's "Locked" is a text button with a menu: Unlock for me, Unlock for everyone.
  describe('Locked button', () => {
    const lockLevers = (state: { forMe: boolean }, canUnlock = true): Partial<ViewControlsHost> => ({
      lock: {
        unlockedForMe: () => state.forMe,
        setUnlockedForMe: vi.fn(),
        canUnlock: () => canUnlock,
      },
    });
    const item = (name: string): HTMLElement | null => document.querySelector(`[data-blok-popover-opened] [data-blok-item-name="${name}"]`);

    it('is a button reading "Locked" that opens Unlock for me and Unlock for everyone, the first row filled', () => {
      setup({ locked: true, levers: lockLevers({ forMe: false }) });
      const lock = q('database-toolbar-locked');

      expect(lock?.tagName).toBe('BUTTON');
      expect(text(lock)).toBe('tools.database.lockedButton');
      expect(lock?.querySelector('svg')).not.toBeNull();
      click('database-toolbar-locked');

      expect(text(item('database-unlock-for-me'))).toBe('tools.database.unlockForMe');
      expect(text(item('database-unlock-for-everyone'))).toBe('tools.database.unlockForEveryone');
      expect(item('database-unlock-for-me')?.getAttribute('data-blok-focused')).toBe('true');
      expect(lock?.hasAttribute('data-popover-open')).toBe(true);
    });

    it.each(['en', 'ru'])('opens the menu at the table width in %s', (locale) => {
      setup({ locked: true, levers: { ...lockLevers({ forMe: false }), i18n: { t: (key: string) => key, getLocale: () => locale } } });
      click('database-toolbar-locked');

      expect(item('database-unlock-for-me')?.closest<HTMLElement>('[data-blok-popover]')?.style.getPropertyValue('--width')).toBe(menuWidthPx('database-lock-menu', locale));
    });

    // notion-motion.md Round 69 §1: Notion's "Unlock for me" has a pencil, "Unlock for everyone" the open lock.
    it('draws a pencil on Unlock for me and the open lock on Unlock for everyone, in a menu of its own look', () => {
      setup({ locked: true, levers: lockLevers({ forMe: false }) });
      click('database-toolbar-locked');

      const drawing = (svg: string | undefined): string | undefined => svg === undefined ? undefined : new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('svg')?.innerHTML.replace(/\s+/g, ' ');
      const iconOf = (name: string): string | undefined => drawing(item(name)?.querySelector('svg')?.outerHTML);

      expect(iconOf('database-unlock-for-me')).toBe(drawing(IconPencilLine20));
      expect(iconOf('database-unlock-for-everyone')).toBe(drawing(IconLockOpen20));
      expect(item('database-unlock-for-me')?.closest('[data-blok-popover]')?.getAttribute('data-blok-popover-custom-class')).toContain('blok-database-lock-menu');
    });

    // notion-motion.md Round 70 §2: Notion moves focus into the menu (role=menu), the first row filled.
    it('puts focus in the menu on open, and the arrows still move the fill', () => {
      setup({ locked: true, levers: lockLevers({ forMe: false }) });
      click('database-toolbar-locked');

      const menu = item('database-unlock-for-me')?.closest('[role="menu"]');

      expect(menu).toHaveFocus();
      expect(item('database-unlock-for-me')?.getAttribute('data-blok-focused')).toBe('true');
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      expect(item('database-unlock-for-everyone')?.getAttribute('data-blok-focused')).toBe('true');
    });

    it('closes its menu on a second click', () => {
      setup({ locked: true, levers: lockLevers({ forMe: false }) });
      click('database-toolbar-locked');
      click('database-toolbar-locked');

      expect(document.querySelector('[data-blok-popover-opened]')).toBeNull();
      expect(q('database-toolbar-locked')?.hasAttribute('data-popover-open')).toBe(false);
    });

    it('unlocks for this viewer only from Unlock for me, and for everyone from Unlock for everyone', () => {
      const levers = lockLevers({ forMe: false });
      const { host } = setup({ locked: true, levers });

      click('database-toolbar-locked');
      item('database-unlock-for-me')?.click();
      expect(levers.lock?.setUnlockedForMe).toHaveBeenCalledWith(true);
      expect(host.setLocked).not.toHaveBeenCalled();

      click('database-toolbar-locked');
      item('database-unlock-for-everyone')?.click();
      expect(host.setLocked).toHaveBeenCalledWith(false);
    });

    it('reads "Re-lock" once unlocked for this viewer, and one click locks again with no menu', () => {
      const levers = lockLevers({ forMe: true });

      setup({ locked: false, levers });
      const lock = q('database-toolbar-locked');

      expect(lock?.hidden).toBe(false);
      expect(text(lock)).toBe('tools.database.relockButton');
      // r68-n-unlockforme.raw: Minimize, Re-lock, Filter.
      expect(nextShown(lock)).toBe(q('database-toolbar-filter'));
      expect(lock?.hasAttribute('data-blok-database-relock')).toBe(true);
      click('database-toolbar-locked');

      expect(levers.lock?.setUnlockedForMe).toHaveBeenCalledWith(false);
      expect(document.querySelector('[data-blok-popover-opened]')).toBeNull();
    });

    it('is hidden on an unlocked database', () => {
      setup({ locked: false, levers: lockLevers({ forMe: false }) });

      expect(q('database-toolbar-locked')?.hidden).toBe(true);
    });

    it('opens nothing when no unlock is allowed, as under a host\'s structure denial', () => {
      setup({ locked: true, levers: lockLevers({ forMe: false }, false) });
      click('database-toolbar-locked');

      expect(document.querySelector('[data-blok-popover-opened]')).toBeNull();
    });

    // Notion's hint names who locked it; Blok keeps no lock owner, so it names no one.
    it('hints why it is locked and how to unlock, on hover after the delay', () => {
      destroyTooltip();
      vi.useFakeTimers();
      try {
        setup({ locked: true, levers: lockLevers({ forMe: false }) });
        hover(q('database-toolbar-locked'));
        vi.advanceTimersByTime(HINT_DELAY - 1);
        expect(shownHint()).toBeNull();
        vi.advanceTimersByTime(1);
        expect(shownHint()?.text).toBe('tools.database.lockedHinttools.database.lockedHintAction');
        expect(shownHint()?.placement).toBe('top');
      } finally {
        vi.useRealTimers();
      }
    });

    it('hints only that it is locked when no unlock is allowed', () => {
      destroyTooltip();
      vi.useFakeTimers();
      try {
        setup({ locked: true, levers: lockLevers({ forMe: false }, false) });
        hover(q('database-toolbar-locked'));
        vi.advanceTimersByTime(HINT_DELAY);
        expect(shownHint()?.text).toBe('tools.database.lockedLabel');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('opens the filter of an old id-less pill, not a "deleted property" one', () => {
    const { controls, saved } = setup();

    saved.view = { ...saved.view, filters: [{ propertyId: 'num', operator: 'greater_than', value: 5 }] };
    controls.refresh();
    document.querySelector<HTMLElement>('[data-blok-database-filter-pill][data-filter-id]')?.click();

    expect((q('database-filter-value') as HTMLInputElement | null)?.value).toBe('5');
  });

  // notion-motion.md Round 88 §1 #3 (r88-n-setnum-kids.raw), Round 89 §1 #7 (r89-n-chipid.raw): Number and ID rule
  // popups are 75 tall, so database.css marks their value field. Text's is 71.
  it.each([
    ['num', 'number', true],
    ['uid', 'uniqueId', true],
    ['txt', 'text', false],
  ] as const)('marks the %s rule value field as a Number one: %s', (id, type, marked) => {
    const env = setup({ schema: () => [...schema, { id: 'uid', name: 'ID', type: 'uniqueId', position: 'a3' }, { id: 'txt', name: 'Text', type: 'text', position: 'a4' }] });

    env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: id, operator: type === 'text' ? 'contains' : 'equals', value: null }] };
    env.controls.refresh();
    click('database-filter-pill-f1');

    expect(q('database-filter-value')?.hasAttribute('data-blok-database-filter-number-value')).toBe(marked);
  });

  it('marks an active filter pill only once it has a value', () => {
    const { controls } = setup();

    controls.filterBy('num', document.body);
    const pill = document.querySelector('[data-blok-database-filter-pill][data-filter-id]');

    expect(pill?.hasAttribute('data-active')).toBe(false);
    const input = q('database-filter-value') as HTMLInputElement;

    input.value = '5';
    input.dispatchEvent(new Event('input'));

    expect(document.querySelector('[data-blok-database-filter-pill][data-filter-id]')?.hasAttribute('data-active')).toBe(true);
  });
  describe('chip bar (Notion: glyph, name 500, value 400, chevron, divider after the sort chip)', () => {
    const select: PropertyDefinition = {
      id: 'sel',
      name: 'Select',
      type: 'select',
      position: 'a3',
      config: { options: [{ id: 'red', label: 'Red', color: 'red', position: 'a0' }] },
    };

    it('splits a filter chip into a type glyph, the name, the value and a down chevron', () => {
      const { controls, saved } = setup({ schema: () => [...schema, select] });

      saved.view = { ...saved.view, filters: [{ id: 'f1', propertyId: 'sel', operator: 'equals', value: ['red'] }] };
      controls.refresh();
      const chip = q('database-filter-pill-f1');

      expect(chip?.querySelector('[data-blok-database-chip-glyph] svg')).not.toBeNull();
      // notion-motion.md Round 19 §2 (r19-sel-red-bar.raw): only the name is 500, so the colon sits outside its span.
      expect(chip?.querySelector('[data-blok-database-chip-name]')?.textContent).toBe('Select');
      expect(chip?.querySelector('[data-blok-database-chip-value]')?.textContent).toBe('Red');
      expect(chip?.querySelector('[data-blok-database-chip-text]')?.textContent).toBe('Select: Red');
      expect(chip?.querySelector('[data-blok-database-chip-chevron] svg')).not.toBeNull();
      expect(text(chip)).toBe('Select: Red');
      expect(chip?.getAttribute('aria-label')).toBe('Select: Red');
    });

    it('writes the operator after the name, as Notion\'s "Name: Contains a" and "Number = 5" (Round 18 §2)', () => {
      const { controls, saved } = setup();

      saved.view = { ...saved.view, filters: [{ id: 'f1', propertyId: 'num', operator: 'equals', value: 5 }] };
      controls.refresh();
      const chip = q('database-filter-pill-f1');

      expect(chip?.querySelector('[data-blok-database-chip-name]')?.textContent).toBe('Amount');
      expect(chip?.querySelector('[data-blok-database-chip-value]')?.textContent).toBe('tools.database.filterOperator.numberEquals 5');
    });

    it('shows only the name, without a colon, while the filter has no value', () => {
      const { controls, saved } = setup({ schema: () => [...schema, select] });

      saved.view = { ...saved.view, filters: [{ id: 'f1', propertyId: 'sel', operator: 'equals', value: [] }] };
      controls.refresh();
      const chip = q('database-filter-pill-f1');

      expect(chip?.querySelector('[data-blok-database-chip-name]')?.textContent).toBe('Select');
      expect(chip?.querySelector('[data-blok-database-chip-value]')).toBeNull();
    });

    it('puts the sort chip first, with an arrow glyph that points its way, then a divider', () => {
      const { controls, saved } = setup({ schema: () => [...schema, select] });

      saved.view = {
        ...saved.view,
        sorts: [{ id: 's1', propertyId: 'num', direction: 'desc' }],
        filters: [{ id: 'f1', propertyId: 'sel', operator: 'equals', value: ['red'] }],
      };
      controls.refresh();
      const row = document.querySelector('[data-blok-database-filter-pills]');
      const kids = [...(row?.children ?? [])];
      const sort = q('database-sort-pill');

      expect(kids[0]).toBe(sort);
      expect(kids[1]?.hasAttribute('data-blok-database-chip-divider')).toBe(true);
      expect(kids[2]).toBe(q('database-filter-pill-f1'));
      expect(sort?.getAttribute('data-direction')).toBe('desc');
      expect(sort?.querySelector('[data-blok-database-chip-glyph] svg')).not.toBeNull();
      expect(sort?.querySelector('[data-blok-database-chip-chevron] svg')).not.toBeNull();
      expect(text(sort)).toBe('Amount');
    });
  });
  describe('the bar keeps its elements when the view is drawn again', () => {
    const select: PropertyDefinition = {
      id: 'sel',
      name: 'Select',
      type: 'select',
      position: 'a3',
      config: { options: [{ id: 'red', label: 'Red', color: 'red', position: 'a0' }, { id: 'blue', label: 'Blue', color: 'blue', position: 'a1' }] },
    };
    const parts = ['database-sort-pill', 'database-advanced-pill', 'database-filter-pill-f1', 'database-filter-bar-add', 'database-view-reset', 'database-view-save'];
    const rule: FilterRule = { id: 'r1', propertyId: 'num', operator: 'equals', value: 1 };
    const drawn = (): ReturnType<typeof setup> & { fields: PropertyDefinition[] } => {
      const fields = [...schema, select];
      const env = setup({ schema: () => fields });

      env.saved.view = {
        ...env.saved.view,
        sorts: [{ id: 's1', propertyId: 'num', direction: 'desc' }],
        filterTree: { id: 't', conjunction: 'and', filterRules: [rule] },
      };
      env.controls.filterBy('sel', document.body);
      const added = document.querySelector('[data-filter-id]')?.getAttribute('data-filter-id') ?? '';

      env.controls.refresh();
      parts[2] = `database-filter-pill-${added}`;

      return { ...env, fields };
    };
    const popover = (): HTMLElement | null => q('database-filter-popover');

    it('each chip and button stays the same element, with its focus', () => {
      const { controls } = drawn();

      for (const id of parts) {
        const before = q(id);

        before?.focus();
        controls.refresh();
        expect(before, id).not.toBeNull();
        expect(q(id), id).toBe(before);
        expect(before, id).toHaveFocus();
      }
    });

    it('a kept chip shows the new name, value and direction', () => {
      const { controls, saved, fields } = drawn();
      const filter = q(parts[2]);
      const sort = q('database-sort-pill');

      click('database-filter-option-red');
      fields[fields.length - 1] = { ...select, name: 'Colour' };
      saved.view = { ...saved.view, sorts: [{ id: 's1', propertyId: 'num', direction: 'asc' }] };
      controls.refresh();

      expect(q(parts[2])).toBe(filter);
      expect(text(filter)).toBe('Colour: Red');
      expect(filter?.getAttribute('aria-label')).toBe('Colour: Red');
      expect(filter?.hasAttribute('data-active')).toBe(true);
      expect(q('database-sort-pill')).toBe(sort);
      expect(sort?.getAttribute('data-direction')).toBe('asc');
      click('database-filter-option-red');
      expect(filter?.hasAttribute('data-active')).toBe(false);
    });

    it('an open chip still looks open, and its popover hangs from it', () => {
      const { controls } = drawn();
      const chip = q(parts[2]);

      controls.refresh();
      click('database-filter-option-blue');

      expect(popover()).not.toBeNull();
      expect(chip?.isConnected).toBe(true);
      expect(chip?.hasAttribute('data-popover-open')).toBe(true);
    });

    it('its popover stays open when something scrolls after the view was drawn again', async () => {
      vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rectOf(this: HTMLElement): DOMRect {
        return this.isConnected ? new DOMRect(100, 100, 100, 28) : new DOMRect();
      });
      const { controls } = drawn();

      controls.refresh();
      controls.filterBar.dispatchEvent(new Event('scroll'));
      // The position tracker answers a scroll in the next frame.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

      // A closing popover stays in the document while it fades.
      expect(popover()?.closest('[data-blok-popover-opened="true"]') ?? null).not.toBeNull();
    });

    it('chips follow a new order and go with their filter', () => {
      const { controls, saved } = setup({ schema: () => [...schema, select] });
      const filters = [
        { id: 'a', propertyId: 'num', operator: 'equals', value: 1 },
        { id: 'b', propertyId: 'sel', operator: 'equals', value: ['red'] },
        { id: 'c', propertyId: 'title', operator: 'contains', value: 'x' },
      ];
      const ids = (): (string | null)[] => [...document.querySelectorAll('[data-filter-id]')].map((el) => el.getAttribute('data-filter-id'));

      saved.view = { ...saved.view, filters };
      controls.refresh();
      const last = q('database-filter-pill-c');

      saved.view = { ...saved.view, filters: [filters[2], filters[0]] };
      controls.refresh();

      expect(ids()).toEqual(['c', 'a']);
      expect(q('database-filter-pill-c')).toBe(last);
      expect(q('database-filter-pill-c')?.parentElement?.lastElementChild).toBe(q('database-filter-bar-add'));
    });

    it('a chip that was drawn while locked can be dragged once the lock is off', () => {
      const options = { locked: true, schema: () => [...schema, select] };
      const { controls, saved } = setup(options);

      saved.view = { ...saved.view, filters: [{ id: 'a', propertyId: 'num', operator: 'equals', value: 1 }, { id: 'b', propertyId: 'sel', operator: 'equals', value: ['red'] }] };
      controls.refresh();
      const chip = q('database-filter-pill-a');
      const drag = (): boolean => {
        chip?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 5, clientY: 5 }));
        document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 60, clientY: 5 }));
        const moves = chip?.hasAttribute('data-dragging') === true;

        document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 60, clientY: 5 }));

        return moves;
      };

      expect(drag()).toBe(false);
      options.locked = false;
      controls.refresh();
      expect(q('database-filter-pill-a')).toBe(chip);
      expect(drag()).toBe(true);
    });

    it('the options of an open filter stay the same elements until something in them changes', () => {
      const { controls, fields } = drawn();
      const option = q('database-filter-option-blue');

      controls.refresh();
      expect(q('database-filter-option-blue')).toBe(option);

      fields[fields.length - 1] = { ...select, config: { options: [{ id: 'blue', label: 'Navy', color: 'blue', position: 'a1' }] } };
      controls.refresh();
      expect(text(q('database-filter-option-blue'))).toBe('Navy');
      click('database-filter-option-blue');
      expect(q('database-filter-option-blue')?.getAttribute('aria-checked')).toBe('true');
    });
  });
  describe('an open date or relation filter keeps its elements when the view is drawn again', () => {
    const when: PropertyDefinition = { id: 'when', name: 'When', type: 'date', position: 'a3' };
    const link: PropertyDefinition = { id: 'link', name: 'Link', type: 'relation', position: 'a3', relation: { targetDatabaseId: 'other' } };
    const day = (iso: string): HTMLElement | null => document.querySelector(`[data-blok-testid="database-filter-popover"] [data-blok-database-date-day="${iso}"]`);
    const month = (): string | undefined => text(document.querySelector('[data-blok-testid="database-filter-popover"] [data-blok-database-date-month]'));
    const field = (): HTMLInputElement => q('database-filter-value') as HTMLInputElement;
    const enter = (): void => {
      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    };
    const open = (property: PropertyDefinition, value: DatabaseViewConfig['filters'][number]['value'], levers: Partial<ViewControlsHost> = {}, operator = 'equals'): ReturnType<typeof setup> & { value: () => unknown } => {
      const env = setup({ schema: () => [...schema, property], levers });

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: property.id, operator, value }] };
      env.controls.refresh();
      click('database-filter-pill-f1');

      return { ...env, value: () => env.controls.effective(env.saved.view).filters[0].value };
    };
    /** A browser sends the click only to an element that took both the press and the release. */
    const pressAcross = (find: () => HTMLElement | null, redraw: () => void): void => {
      const down = find();

      down?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      redraw();
      const up = find();

      up?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      if (down !== null && down === up) down.click();
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 10, 13, 10, 0));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('a press on a day across a redraw is one pick', () => {
      const { controls, value } = open(when, null);

      pressAcross(() => day('2026-11-20'), () => controls.refresh());

      expect(value()).toBe('2026-11-20');
    });

    it('a press on a related row across a redraw is one pick', () => {
      const { controls, value } = open(link, [], { relatedRows: () => [{ id: 'x', title: 'Oak' }, { id: 'y', title: 'Elm' }] });

      pressAcross(() => q('database-filter-related-y'), () => controls.refresh());

      expect(value()).toEqual(['y']);
    });

    it('the shown month, the typed day and the focus in its field survive', () => {
      const { controls } = open(when, null);

      document.querySelector<HTMLElement>('[data-blok-database-date-next]')?.click();
      field().focus();
      field().value = 'march 5';
      controls.refresh();

      expect(month()).toBe('Dec 2026');
      expect(field().value).toBe('march 5');
      expect(field()).toHaveFocus();
    });

    it('the focus on a day of another month survives', () => {
      const { controls } = open(when, null);

      document.querySelector<HTMLElement>('[data-blok-database-date-next]')?.click();
      const target = day('2026-12-10');

      target?.focus();
      controls.refresh();

      expect(day('2026-12-10')).toBe(target);
      expect(target).toHaveFocus();
    });

    it('a half-typed "Is between" day survives', () => {
      const { controls } = open(when, '', {}, 'is_between');
      const start = q('database-filter-between-start') as HTMLInputElement;

      start.value = '2026-11';
      start.dispatchEvent(new Event('input', { bubbles: true }));
      start.focus();
      controls.refresh();

      expect((q('database-filter-between-start') as HTMLInputElement).value).toBe('2026-11');
      expect(q('database-filter-between-start')).toHaveFocus();
    });

    it('a new related title, a new value and a new day are drawn', () => {
      const rows = [{ id: 'x', title: 'Oak' }];
      const related = open(link, [], { relatedRows: () => rows });

      rows[0] = { id: 'x', title: 'Ash' };
      related.controls.refresh();
      expect(text(q('database-filter-related-x'))).toBe('Ash');
      related.controls.destroy();
      document.body.innerHTML = '';

      const dated = open(when, null);

      dated.saved.view = { ...dated.saved.view, filters: [{ id: 'f1', propertyId: 'when', operator: 'equals', value: '2025-03-05' }] };
      dated.controls.refresh();
      expect(month()).toBe('Mar 2025');
      expect(field().value).toBe('March 5, 2025');
      dated.saved.view = { ...dated.saved.view, filters: [{ id: 'f1', propertyId: 'when', operator: 'equals', value: null }] };
      dated.controls.refresh();
      vi.setSystemTime(new Date(2026, 10, 14, 0, 1));
      dated.controls.refresh();
      expect(day('2026-11-14')?.hasAttribute('data-today')).toBe(true);
      expect(day('2026-11-13')?.hasAttribute('data-today')).toBe(false);
    });

    it('the day that is already set, typed or picked again, puts its name back in the field', () => {
      open(when, '2026-11-20');

      field().value = '11/20/26';
      enter();
      expect(field().value).toBe('November 20, 2026');

      field().value = 'no day';
      enter();
      expect(field().getAttribute('aria-invalid')).toBe('true');
      day('2026-11-20')?.click();
      expect(field().value).toBe('November 20, 2026');
      expect(field().hasAttribute('aria-invalid')).toBe(false);
    });
  });
  describe('chip popover (Notion: header with "…", token field, pill options)', () => {
    const select: PropertyDefinition = {
      id: 'sel',
      name: 'Select',
      type: 'select',
      position: 'a3',
      config: { options: [{ id: 'red', label: 'Red', color: 'red', position: 'a0' }, { id: 'blue', label: 'Blue', color: 'blue', position: 'a1' }] },
    };

    const open = (): ReturnType<typeof setup> => {
      const env = setup({ schema: () => [...schema, select] });

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'sel', operator: 'equals', value: ['red'] }] };
      env.controls.refresh();
      click('database-filter-pill-f1');

      return env;
    };

    it.each(['en', 'ka'])('opens a value-field filter, its ⋯ and its operator list at their menu width table widths in %s', (locale) => {
      const env = setup({ levers: { i18n: { t: (key: string) => key, getLocale: () => locale } } });

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f2', propertyId: 'title', operator: 'contains', value: '' }] };
      env.controls.refresh();
      click('database-filter-pill-f2');
      expect(q('database-filter-popover')?.style.width).toBe(menuWidthPx('db-filter-rule', locale));
      click('database-filter-more');
      expect(q('database-filter-more-menu')?.style.width).toBe(menuWidthPx('db-filter-more-flyout', locale));
      click('database-filter-more');
      click('database-filter-operator');
      expect(q('database-filter-operator-picker')?.style.width).toBe(menuWidthPx('db-filter-operator-flyout', locale));
    });

    // research/08:232 and shots-08/67-filter-number.png: a value-field filter popover is 220 wide. The option
    // token field's width was never measured, so it keeps 260.
    it('opens a value-field filter 220 wide', () => {
      const env = setup();

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f2', propertyId: 'title', operator: 'contains', value: '' }] };
      env.controls.refresh();
      click('database-filter-pill-f2');

      expect(q('database-filter-popover')?.style.width).toBe('220px');
    });

    // notion-motion.md Round 19 §2 (r19-cb-new.raw, r19-cb-checked.raw): the Checkbox popover is 220 wide (220×95, 220×132).
    it('opens a Checkbox filter 220 wide', () => {
      const env = setup({ schema: () => [...schema, { id: 'done', name: 'Done', type: 'checkbox', position: 'a3' }] });

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f3', propertyId: 'done', operator: 'equals', value: true }] };
      env.controls.refresh();
      click('database-filter-pill-f3');

      expect(q('database-filter-popover')?.style.width).toBe('220px');
    });

    // notion-motion.md Round 20 §1 (r20-st.raw, r20-st-rows.raw, r20-st.png): Status lists group rows, each before its
    // options, then "Clear selection". No search field; the operator button takes focus.
    describe('Status', () => {
      const status: PropertyDefinition = { id: 'st', name: 'Status', type: 'status', position: 'a3', config: { options: [
        { id: 's1', label: 'Not started', position: 'a0', groupId: 'todo' },
        { id: 's3', label: 'Done', position: 'a0', groupId: 'complete' },
        { id: 's4', label: 'Archived', position: 'a1', groupId: 'complete' },
      ] } };
      const openStatus = (value: string[] = []): ReturnType<typeof setup> => {
        const env = setup({ schema: () => [...schema, status] });

        env.saved.view = { ...env.saved.view, filters: [{ id: 'fs', propertyId: 'st', operator: 'equals', value }] };
        env.controls.refresh();
        click('database-filter-pill-fs');

        return env;
      };
      const valueOf = (env: ReturnType<typeof setup>): unknown => env.controls.effective(env.saved.view).filters[0]?.value;

      it('lists each group before its options, then Clear selection, with no search', () => {
        openStatus();
        const rows = [...(q('database-filter-popover')?.querySelectorAll('[data-blok-database-panel-row]') ?? [])]
          .map((row) => row.getAttribute('data-blok-testid'));

        expect(q('database-filter-popover')?.style.width).toBe('260px');
        expect(q('database-filter-option-search')).toBeNull();
        expect(rows).toEqual([
          'database-filter-status-group-todo', 'database-filter-option-s1',
          'database-filter-status-group-inProgress',
          'database-filter-status-group-complete', 'database-filter-option-s3', 'database-filter-option-s4',
          'database-filter-clear-selection',
        ]);
        expect(text(q('database-filter-status-group-complete'))).toBe('Complete');
        expect(q('database-filter-status-group-complete')?.getAttribute('data-color')).toBe('green');
        expect(q('database-filter-option-s3')?.hasAttribute('data-blok-database-filter-status-option')).toBe(true);
        expect(text(q('database-filter-clear-selection'))).toBe('tools.database.filterClearSelection');
        expect(q('database-filter-operator')).toHaveFocus();
      });

      it('ticks every option of a group from its row, and unticks them when all are ticked', () => {
        const env = openStatus(['s1']);

        click('database-filter-status-group-complete');
        expect(valueOf(env)).toEqual(['s1', 's3', 's4']);
        expect(q('database-filter-status-group-complete')?.getAttribute('aria-checked')).toBe('true');
        click('database-filter-status-group-complete');
        expect(valueOf(env)).toEqual(['s1']);
      });

      it('shows a tick box before each group and option, filled when chosen, as a select filter does', () => {
        openStatus(['s3']);
        const box = (id: string): string | null | undefined =>
          q(id)?.querySelector(':scope > [data-blok-database-checkbox]:first-child')?.getAttribute('data-state');

        expect(box('database-filter-status-group-complete')).toBe('unchecked');
        expect(box('database-filter-option-s3')).toBe('checked');
        expect(box('database-filter-option-s4')).toBe('unchecked');
        expect(q('database-filter-popover')?.querySelector('[data-blok-database-panel-check]')).toBeNull();
        click('database-filter-option-s4');
        expect(box('database-filter-status-group-complete')).toBe('checked');
      });

      it('clears every pick from Clear selection', () => {
        const env = openStatus(['s1', 's3']);

        click('database-filter-clear-selection');
        expect(valueOf(env)).toEqual([]);
      });
    });

    it('heads the popover with "Name operator" and a "…" button, 260 wide', () => {
      open();
      const popover = q('database-filter-popover');

      expect(popover?.style.width).toBe('260px');
      expect(text(q('database-filter-operator'))).toBe('Select tools.database.filteroperator.is');
      expect(q('database-filter-more')?.getAttribute('aria-label')).toBe('tools.database.tableMoreActions');
    });

    it('shows the chosen option as a coloured token with a remove ×, and lists options as coloured pills', () => {
      const { controls, saved } = open();
      const token = document.querySelector('[data-blok-database-chip-tokens] [data-blok-database-select-chip="red"]');

      expect(token?.getAttribute('data-color')).toBe('red');
      expect(document.querySelector('[data-blok-testid="database-filter-option-blue"] [data-blok-database-option-pill][data-color="blue"]')).not.toBeNull();
      expect(q('database-filter-option-red')?.getAttribute('aria-checked')).toBe('true');

      click('database-filter-token-remove-red');

      expect(controls.effective(saved.view).filters[0]?.value).toEqual([]);
    });

    // notion-motion.md Round 32 §3 Filter chip (r32-b-filterchip.raw): the field says "Select one or more options…",
    // and each option has a 14px checkbox before its pill. The box carries the tick, so the row has no trailing ✓.
    it('puts a checkbox before each option pill and a placeholder in the token field', () => {
      open();
      const red = q('database-filter-option-red');
      const blue = q('database-filter-option-blue');
      const box = (row: HTMLElement | null): Element | null | undefined => row?.firstElementChild;

      expect(box(red)?.hasAttribute('data-blok-database-checkbox')).toBe(true);
      expect(box(red)?.getAttribute('data-state')).toBe('checked');
      expect(box(red)?.getAttribute('aria-hidden')).toBe('true');
      expect(box(blue)?.getAttribute('data-state')).toBe('unchecked');
      expect(red?.querySelector('[data-blok-database-panel-check]')).toBeNull();
      expect(red?.getAttribute('aria-checked')).toBe('true');
    });

    // notion-motion.md Round 33 §2 Select filter (r33-filter-*.raw): the placeholder is cleared once a token is chosen.
    it('shows the placeholder only while no option is chosen', () => {
      open();
      const search = (): HTMLInputElement => q('database-filter-option-search') as HTMLInputElement;

      expect(search().placeholder).toBe('');
      click('database-filter-token-remove-red');
      expect(search().placeholder).toBe('tools.database.filterOptionsPlaceholder');
    });

    it('narrows the options as the person types in the token field', () => {
      open();
      const search = q('database-filter-option-search') as HTMLInputElement;

      search.value = 'blu';
      search.dispatchEvent(new Event('input'));

      expect(q('database-filter-option-red')).toBeNull();
      expect(q('database-filter-option-blue')).not.toBeNull();
    });

    it('deletes the filter from the "…" menu', () => {
      const { controls, saved } = open();

      click('database-filter-more');
      click('database-filter-delete');

      expect(controls.effective(saved.view).filters).toEqual([]);
    });
  });
  // notion-motion.md Round 13 (r13-filter-ops-id.raw): ID lists =, ≠, >, <, ≥, ≤, Is empty, Is not empty.
  it('lists Is empty and Is not empty on an ID filter, and hides the value field for them', () => {
    const env = setup({ schema: () => [...schema, { id: 'uid', name: 'ID', type: 'uniqueId', position: 'a3' }] });

    env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'uid', operator: 'equals', value: null }] };
    env.controls.refresh();
    click('database-filter-pill-f1');
    click('database-filter-operator');
    const ops = [...document.querySelectorAll('[data-blok-testid^="database-filter-op-"]')].map((el) => el.getAttribute('data-blok-testid')?.replace('database-filter-op-', ''));

    expect(ops).toEqual(['equals', 'does_not_equal', 'greater_than', 'less_than', 'greater_than_or_equal_to', 'less_than_or_equal_to', 'is_empty', 'is_not_empty']);

    click('database-filter-op-is_empty');

    expect(env.controls.effective(env.saved.view).filters[0]).toMatchObject({ operator: 'is_empty', value: null });
    expect(q('database-filter-value')).toBeNull();
  });

  // notion-motion.md Round 18 §2 (r18-filter-op-open.raw): the operator list is a 190-wide flyout under its button; the popover stays.
  describe('filter operator flyout', () => {
    const open = (): ReturnType<typeof setup> => {
      const env = setup();

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'title', operator: 'contains', value: 'a' }] };
      env.controls.refresh();
      click('database-filter-pill-f1');
      click('database-filter-operator');

      return env;
    };

    it('opens beside the rule popover, 190 wide, in the flyout layout, the current operator checked', () => {
      open();
      const flyout = q('database-filter-operator-picker');

      expect(flyout?.style.width).toBe('190px');
      expect(flyout?.getAttribute('data-blok-database-panel-page')).toBe('sort-flyout');
      expect(q('database-filter-popover')?.contains(flyout)).toBe(false);
      expect(q('database-filter-popover')?.querySelector('[data-blok-testid="database-filter-operator"]')).not.toBeNull();
      expect(q('database-filter-op-contains')?.getAttribute('aria-checked')).toBe('true');
    });

    it('a pick writes the operator, closes the flyout and relabels the open popover', () => {
      const { controls, saved } = open();

      click('database-filter-op-starts_with');

      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'starts_with', value: 'a' });
      expect(q('database-filter-operator-picker')).toBeNull();
      expect(q('database-filter-popover')?.isConnected).toBe(true);
      expect(text(q('database-filter-operator'))).toBe('Name tools.database.filteroperator.startswith');
    });

    it('Escape closes only the flyout', () => {
      open();
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(q('database-filter-operator-picker')).toBeNull();
      expect(q('database-filter-popover')).not.toBeNull();
      expect(q('database-filter-operator')).toHaveFocus();
    });
  });

  // notion-motion.md Round 18 §2 (r18-filter-more.raw): the rule ⋯ is a 240-wide flyout beside its button.
  describe('filter rule ⋯ flyout', () => {
    const open = (): ReturnType<typeof setup> => {
      const env = setup();

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'title', operator: 'contains', value: 'a' }] };
      env.controls.refresh();
      click('database-filter-pill-f1');
      click('database-filter-more');

      return env;
    };

    it('opens beside the rule popover, 240 wide, with Delete filter and Add to advanced filter', () => {
      open();
      const flyout = q('database-filter-more-menu');

      expect(flyout?.style.width).toBe('240px');
      expect(q('database-filter-popover')?.contains(flyout)).toBe(false);
      expect(q('database-filter-popover')?.querySelector('[data-blok-testid="database-filter-operator"]')).not.toBeNull();
      expect(flyout?.querySelector('[data-blok-testid="database-filter-delete"]')).not.toBeNull();
      expect(flyout?.querySelector('[data-blok-testid="database-filter-to-advanced"]')).not.toBeNull();
    });

    it('Delete filter removes the rule and closes the flyout and the popover', () => {
      const { controls, saved } = open();

      click('database-filter-delete');

      expect(controls.effective(saved.view).filters).toEqual([]);
      expect(q('database-filter-more-menu')).toBeNull();
      expect(q('database-filter-popover')).toBeNull();
    });

    // notion-motion.md Round 86 §1 #12: the advanced filter panel stays open at the chip.
    it('Add to advanced filter moves the rule and opens the advanced filter at its chip', () => {
      const { controls, saved } = open();

      click('database-filter-to-advanced');

      expect(controls.effective(saved.view).filterTree?.filterRules[0]).toEqual(expect.objectContaining({ propertyId: 'title', operator: 'contains', value: 'a' }));
      expect(q('database-filter-popover')).toBeNull();
      expect(q('database-advanced-filter')).not.toBeNull();
      expect(q('database-advanced-pill')?.hasAttribute('data-popover-open')).toBe(true);
    });

    it('Escape closes only the flyout', () => {
      open();
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(q('database-filter-more-menu')).toBeNull();
      expect(q('database-filter-popover')).not.toBeNull();
    });

    // notion-motion.md Round 87 §1 #12 (r87-n-chip-addadv.raw, a pointer click): focus goes to the page body.
    it('a pointer pick of Add to advanced filter leaves focus on the body, the panel open, Escape closing it', () => {
      open();
      q('database-filter-to-advanced')?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

      expect(document.body).toHaveFocus();
      expect(q('database-advanced-filter')).not.toBeNull();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(q('database-advanced-filter')).toBeNull();
    });

    // A keyboard pick keeps focus in the panel it opens (user-approved: keyboard focus moves into popovers).
    it('a keyboard pick of Add to advanced filter keeps focus in the advanced filter', () => {
      open();
      q('database-filter-to-advanced')?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));

      expect(q('database-advanced-filter')?.contains(document.activeElement)).toBe(true);
    });

    const openAt = (more: DOMRect): HTMLElement | null => {
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1512);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(717);
      vi.spyOn(PopoverDesktop.prototype, 'size', 'get').mockReturnValue({ width: 240, height: 65 });
      const env = setup();

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'title', operator: 'contains', value: 'a' }] };
      env.controls.refresh();
      click('database-filter-pill-f1');
      const button = q('database-filter-more');

      if (button === null) throw new Error('no ⋯');
      button.getBoundingClientRect = () => more;
      button.click();

      return q('database-filter-more-menu')?.closest<HTMLElement>('[data-blok-popover]') ?? null;
    };

    // notion-motion.md Round 87 §1 #8 (r87 notes): with no room on the right, Notion's 240x65 menu sits at 1192,388,
    // its right edge 2 left of the ⋯ at 1434, its top on the ⋯ top.
    it('opens left of the ⋯ when its right has no room', () => {
      const box = openAt(new DOMRect(1434, 388, 24, 24));

      expect(parseFloat(box?.style.left ?? '')).toBeCloseTo(1192);
      expect(parseFloat(box?.style.top ?? '')).toBeCloseTo(388);
    });

    it('opens right of the ⋯ when its right has room', () => {
      const box = openAt(new DOMRect(793, 358, 24, 24));

      expect(parseFloat(box?.style.left ?? '')).toBeCloseTo(819);
      expect(parseFloat(box?.style.top ?? '')).toBeCloseTo(358);
    });
  });

  // notion-motion.md Round 13 (r13-filter-ops-rollup.png, -rollup.raw, -rollup-op.raw): "Rollup any ⌄ contains ⌄",
  // the first menu Any / None / Every, the second the URL list, and a text field.
  describe('rollup of the Name chip', () => {
    const names = Object.assign(
      { id: 'names', name: 'Names', type: 'relation', position: 'a3', rollup: { relationPropertyId: 'rel', targetPropertyId: 'title', function: 'show_original' } } as PropertyDefinition,
      { [PAGE_LIST_ROLLUP]: true }
    );

    const open = (filter: { operator: string; value: unknown }): ReturnType<typeof setup> => {
      const env = setup({ schema: () => [...schema, names] });

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'names', ...filter } as DatabaseViewConfig['filters'][number]] };
      env.controls.refresh();
      click('database-filter-pill-f1');

      return env;
    };

    it('heads the popover "Names any ⌄ contains ⌄", 220 wide, with the text field focused', () => {
      open({ operator: 'any:contains', value: '' });

      expect(q('database-filter-popover')?.style.width).toBe('220px');
      expect(text(q('database-filter-quantifier'))).toBe('tools.database.filteroperator.any');
      expect(text(q('database-filter-operator'))).toBe('tools.database.filteroperator.contains');
      expect(text(q('database-filter-quantifier')?.parentElement)).toBe('Names tools.database.filteroperator.any tools.database.filteroperator.contains');
      expect(q('database-filter-value')).toHaveFocus();
    });

    it('picks None from Any / None / Every and keeps the text operator', () => {
      const { controls, saved } = open({ operator: 'any:contains', value: 'x' });

      click('database-filter-quantifier');
      const rows = [...document.querySelectorAll('[data-blok-testid^="database-filter-quantifier-"]')].map((el) => el.getAttribute('data-blok-testid'));

      expect(rows).toEqual(['database-filter-quantifier-any', 'database-filter-quantifier-none', 'database-filter-quantifier-every']);
      expect(q('database-filter-quantifier-any')?.getAttribute('aria-checked')).toBe('true');

      click('database-filter-quantifier-none');

      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'none:contains', value: 'x' });
    });

    it('lists the text operators second and keeps the quantifier', () => {
      const { controls, saved } = open({ operator: 'every:contains', value: 'x' });

      click('database-filter-operator');
      const ops = [...document.querySelectorAll('[data-blok-testid^="database-filter-op-"]')].map((el) => el.getAttribute('data-blok-testid')?.replace('database-filter-op-', ''));

      expect(ops).toEqual(['equals', 'does_not_equal', 'contains', 'does_not_contain', 'starts_with', 'ends_with', 'is_empty', 'is_not_empty']);
      expect(q('database-filter-op-contains')?.getAttribute('aria-checked')).toBe('true');

      click('database-filter-op-starts_with');

      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'every:starts_with', value: 'x' });
    });

    // Saved before the text quantifiers: a bare "any" with related row ids keeps the row picker and its pill text.
    it('keeps an older "any" + row ids filter on the related-row picker', () => {
      const env = setup({ schema: () => [...schema, names], levers: { relatedRows: () => [{ id: 'r1', title: 'Beta' }] } });

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'names', operator: 'any', value: ['r1'] }] };
      env.controls.refresh();

      expect(text(q('database-filter-pill-f1'))).toBe('Names: Beta');
      expect(q('database-filter-pill-f1')?.hasAttribute('data-active')).toBe(true);

      click('database-filter-pill-f1');

      expect(q('database-filter-quantifier')).toBeNull();
      expect(q('database-filter-value')).toBeNull();
      expect(q('database-filter-related-r1')?.getAttribute('aria-checked')).toBe('true');

      click('database-filter-operator');
      const ops = [...document.querySelectorAll('[data-blok-testid^="database-filter-op-"]')].map((el) => el.getAttribute('data-blok-testid')?.replace('database-filter-op-', ''));

      expect(ops).toEqual(['any', 'none', 'every', 'is_empty', 'is_not_empty']);
    });

    it('writes the typed text', () => {
      const { controls, saved } = open({ operator: 'any:contains', value: '' });
      const input = q('database-filter-value') as HTMLInputElement;

      input.value = 'des';
      input.dispatchEvent(new Event('input'));

      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'any:contains', value: 'des' });
    });
  });

  describe('date chip (Notion: operator list and relative-date editor)', () => {
    const date: PropertyDefinition = { id: 'due', name: 'Due', type: 'date', position: 'a3' };

    const open = (filter: { operator: string; value: unknown }): ReturnType<typeof setup> => {
      const env = setup({ schema: () => [...schema, date] });

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'due', ...filter } as DatabaseViewConfig['filters'][number]] };
      env.controls.refresh();
      click('database-filter-pill-f1');

      return env;
    };

    const pick = (id: string, value: string): void => {
      const select = q(id) as HTMLSelectElement;

      select.value = value;
      select.dispatchEvent(new Event('change'));
    };

    // notion-motion.md Round 19 §2 (r19-date-is-before-bar.raw): "Date: Before Nov 10", in the editor's language.
    it('prints a dated chip as a short date in the editor\'s language', () => {
      const env = setup({ schema: () => [...schema, date], levers: { i18n: { t: (key: string, vars?: Record<string, string | number>) => (vars === undefined ? key : `${key}(${String(vars.value)})`), getLocale: () => 'de' } } });

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'due', operator: 'before', value: '2026-11-10' }] };
      env.controls.refresh();
      const day = new Intl.DateTimeFormat('de', { month: 'short', day: 'numeric' }).format(new Date(2026, 10, 10));

      expect(q('database-filter-pill-f1')?.getAttribute('aria-label')).toBe(`Due: tools.database.filterPillBefore(${day})`);
    });

    // notion-motion.md Round 19 §2 (r19-date-is.raw): after a relative rule, "is" leaves the day empty and the chip goes gray.
    it('switches a relative date filter to "is" with no day', () => {
      const { controls, saved } = open({ operator: 'relative_to_today', value: 'this:1:week' });

      click('database-filter-operator');
      click('database-filter-op-equals');

      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'equals', value: null });
      expect(q('database-filter-pill-f1')?.hasAttribute('data-active')).toBe(false);
    });

    // notion-motion.md Round 19 §1 (r19-adv-date-is.raw): an advanced Date "is" rule starts on Today.
    it('keeps Today when a rule editor switches a span to "is"', () => {
      expect(operatorPick(date, 'equals', { operator: 'relative_to_today', value: 'this:1:week' })).toEqual({ operator: 'equals', value: 'today' });
    });

    // notion-motion.md Round 13 (r13-filter-date.png, r13-filter-ops-date.raw): "Start date ⌄ is relative to today ⌄",
    // the first button choosing Start date / End date.
    it('heads a date filter with the Start date / End date chooser in place of the name', () => {
      const { controls, saved } = open({ operator: 'this_week', value: null });

      expect(text(q('database-filter-side'))).toBe('tools.database.dateStart');
      expect(text(q('database-filter-operator'))).toBe('tools.database.filteroperator.isrelativetotoday');
      expect(text(q('database-filter-side')?.parentElement)).toBe('tools.database.dateStart tools.database.filteroperator.isrelativetotoday');

      click('database-filter-side');
      const rows = [...document.querySelectorAll('[data-blok-testid="database-filter-side-picker"] [data-blok-testid^="database-filter-side-"]')].map((el) => el.getAttribute('data-blok-testid'));

      expect(rows).toEqual(['database-filter-side-start', 'database-filter-side-end']);
      expect(text(q('database-filter-side-end'))).toBe('tools.database.dateEnd');
      expect(q('database-filter-side-start')?.getAttribute('aria-checked')).toBe('true');

      click('database-filter-side-end');

      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'end:this_week', value: null });
      expect(text(q('database-filter-side'))).toBe('tools.database.dateEnd');
    });

    // notion-motion.md Round 22 §2 (r22-sd-simple-rows.raw): a 190-wide flyout under the button, not a new page.
    // Blok keeps its ✓ on the current side.
    it('opens Start date / End date as a flyout over the popover, and gives the focus back to its button', () => {
      open({ operator: 'equals', value: null });

      click('database-filter-side');

      expect(q('database-filter-side-picker')?.style.width).toBe('190px');
      expect(q('database-filter-popover')?.contains(q('database-filter-side-picker'))).toBe(false);
      expect(q('database-filter-value')).not.toBeNull();
      expect(q('database-panel-back')).toBeNull();

      click('database-filter-side-end');

      expect(q('database-filter-side-picker')).toBeNull();
      expect(q('database-filter-side')).toHaveFocus();
    });

    it('keeps End date through the relative editor and an operator pick, and goes back to Start date', () => {
      const { controls, saved } = open({ operator: 'end:this_week', value: null });

      pick('database-filter-unit', 'month');
      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'end:relative_to_today', value: 'this:1:month' });

      click('database-filter-operator');
      expect(q('database-filter-op-relative_to_today')?.getAttribute('aria-checked')).toBe('true');
      click('database-filter-op-before');
      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'end:before' });

      click('database-filter-side');
      click('database-filter-side-start');
      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'before' });
    });

    it('has no Start date / End date chooser on Created time', () => {
      const env = setup({ schema: () => [...schema, { id: 'ct', name: 'Created', type: 'createdTime', position: 'a3' }] });

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'ct', operator: 'equals', value: null }] };
      env.controls.refresh();
      click('database-filter-pill-f1');

      expect(q('database-filter-side')).toBeNull();
      expect(text(q('database-filter-operator'))).toBe('Created tools.database.filteroperator.is');
    });

    it('edits "This week" with This / unit selects, a calendar and the moving-date note', () => {
      const { controls, saved, host } = open({ operator: 'this_week', value: null });

      expect((q('database-filter-direction') as HTMLSelectElement).value).toBe('this');
      expect((q('database-filter-unit') as HTMLSelectElement).value).toBe('week');
      // notion-motion.md Round 13: Past / Next / This, then day / week / month / year.
      expect([...(q('database-filter-direction') as HTMLSelectElement).options].map((o) => o.value)).toEqual(['past', 'next', 'this']);
      expect([...(q('database-filter-unit') as HTMLSelectElement).options].map((o) => o.value)).toEqual(['day', 'week', 'month', 'year']);
      expect(q('database-filter-count')).toBeNull();
      expect(document.querySelectorAll('[data-blok-database-chip-day][data-in-window]')).toHaveLength(7);
      expect(text(document.querySelector('[data-blok-database-chip-note]'))).toBe('tools.database.filterUpdatesWithDate');
      expect(host.updateView).not.toHaveBeenCalled();

      pick('database-filter-unit', 'month');

      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'relative_to_today', value: 'this:1:month' });
    });

    // notion-motion.md Round 20 §3 (r20-ct.raw, r20-ct-rel.raw, r20-ct-wk.raw, r20-ct-custom.raw, r20-ct-2025.raw):
    // one "Select or type a date…" field with a presets ⌄, and the month calendar under it.
    describe('"is" day field and calendar', () => {
      const popover = (): HTMLElement => {
        const el = q('database-filter-popover');

        if (el === null) throw new Error('no popover');

        return el;
      };
      const field = (): HTMLInputElement => q('database-filter-value') as HTMLInputElement;
      const day = (iso: string): HTMLElement | null => popover().querySelector(`[data-blok-database-date-day="${iso}"]`);
      const enter = (el: Element): void => {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      };

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 10, 13, 10, 0));
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      // notion-motion.md Round 23 §1 (r23-flipH-*.raw): the popover is never taller than half the window.
      it('caps the popover at half the window', () => {
        open({ operator: 'equals', value: null });

        expect(popover().style.maxHeight).toBe('50vh');
      });

      it('opens on an empty, focused field with a presets ⌄, then this month\'s calendar with no Today button', () => {
        open({ operator: 'equals', value: null });

        expect(field().placeholder).toBe('tools.database.filterDatePlaceholder');
        expect(field().value).toBe('');
        expect(field()).toHaveFocus();
        expect(q('database-filter-date-presets')?.getAttribute('aria-label')).toBe('tools.database.filterDatePresets');
        expect(q('database-filter-date-clear')).toBeNull();
        expect(q('database-filter-date-today')).toBeNull();
        expect(text(popover().querySelector('[data-blok-database-date-month]'))).toBe('Nov 2026');
        expect(popover().querySelector('[data-blok-database-date-today]')).toBeNull();
        expect(day('2026-11-13')?.hasAttribute('data-today')).toBe(true);
        expect(popover().querySelector('[data-blok-database-date-day][aria-selected="true"]')).toBeNull();
        expect(document.querySelector('[data-blok-database-chip-note]')).toBeNull();
      });

      it('lists the presets then Custom date under the field, 240 wide, with the ✓ on Custom date while empty', () => {
        open({ operator: 'equals', value: null });

        click('database-filter-date-presets');
        const rows = [...(q('database-filter-date-menu')?.querySelectorAll('[data-blok-testid^="database-filter-date-"]') ?? [])].map((el) => el.getAttribute('data-blok-testid'));

        expect(rows).toEqual([
          'database-filter-date-today', 'database-filter-date-tomorrow', 'database-filter-date-yesterday', 'database-filter-date-one_week_ago',
          'database-filter-date-one_week_from_now', 'database-filter-date-one_month_ago', 'database-filter-date-one_month_from_now', 'database-filter-date-custom',
        ]);
        expect(q('database-filter-date-menu')?.style.width).toBe('240px');
        expect(text(q('database-filter-date-custom'))).toBe('tools.database.filterDateCustom');
        expect(q('database-filter-date-custom')?.getAttribute('aria-checked')).toBe('true');
        expect(q('database-filter-date-today')?.getAttribute('aria-checked')).toBe('false');
      });

      it('writes a preset\'s name into the field, marks its day and notes that it follows the date', () => {
        const { controls, saved } = open({ operator: 'equals', value: null });

        click('database-filter-date-presets');
        click('database-filter-date-one_week_ago');

        expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'equals', value: 'one_week_ago' });
        expect(q('database-filter-date-menu')).toBeNull();
        expect(field().value).toBe('tools.database.filterDateOneWeekAgo');
        expect(day('2026-11-06')?.getAttribute('aria-selected')).toBe('true');
        expect(day('2026-11-13')?.hasAttribute('data-today')).toBe(true);
        expect(text(document.querySelector('[data-blok-database-chip-note]'))).toBe('tools.database.filterUpdatesWithDate');
        expect(q('database-filter-date-clear')).not.toBeNull();

        click('database-filter-date-presets');
        expect(q('database-filter-date-one_week_ago')?.getAttribute('aria-checked')).toBe('true');
        expect(q('database-filter-date-custom')?.getAttribute('aria-checked')).toBe('false');
      });

      it('clears a preset from Custom date and focuses the empty field', () => {
        const { controls, saved } = open({ operator: 'equals', value: 'one_week_ago' });

        click('database-filter-date-presets');
        click('database-filter-date-custom');

        expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'equals', value: null });
        expect(field()).toHaveFocus();
        expect(field().value).toBe('');
        expect(document.querySelector('[data-blok-database-chip-note]')).toBeNull();
      });

      it('commits a typed date on Enter, not while typing, and turns the calendar to its month', () => {
        const { controls, saved } = open({ operator: 'equals', value: null });

        field().value = 'March 5, 2025';
        field().dispatchEvent(new Event('input', { bubbles: true }));
        expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: null });

        enter(field());

        expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'equals', value: '2025-03-05' });
        expect(field().value).toBe('March 5, 2025');
        expect(text(popover().querySelector('[data-blok-database-date-month]'))).toBe('Mar 2025');
        expect(day('2025-03-05')?.getAttribute('aria-selected')).toBe('true');
        expect(document.querySelector('[data-blok-database-chip-note]')).toBeNull();
      });

      // notion-motion.md Round 23 §1 (r23-y*-ds.raw): a day with no year stays this year up to 30 days back, else next year.
      it.each([
        ['march 5', '2027-03-05'],
        ['November 20', '2026-11-20'],
        ['Nov 13', '2026-11-13'],
        ['Nov 12', '2026-11-12'],
        ['Oct 14', '2026-10-14'],
        ['Oct 13', '2027-10-13'],
        ['Dec 25', '2026-12-25'],
        ['3/5/25', '2025-03-05'],
      ])('reads "%s" as %s', (typed, iso) => {
        const { controls, saved } = open({ operator: 'equals', value: null });

        field().value = typed;
        enter(field());

        expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: iso });
      });

      // notion-motion.md Round 22 §1: Tab and a click inside the popover commit typed text, as Enter does.
      describe('commits typed text without Enter', () => {
        const settle = (): Promise<void> => new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
        const type = (text: string): void => {
          field().value = text;
          field().dispatchEvent(new Event('input', { bubbles: true }));
        };
        /** A pointer press on `el`: down, the field's blur, up, then the click, as a browser orders them. */
        const press = (el: Element): void => {
          el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          field().blur();
          el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
          (el as HTMLElement).click();
        };

        it('on Tab, and hands the focus to the new ⊗ (r22-d-t1-tab-ds.raw)', async () => {
          const { controls, saved } = open({ operator: 'equals', value: null });

          type('3/5/25');
          q('database-filter-date-presets')?.focus();
          await settle();

          expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: '2025-03-05' });
          expect(field().value).toBe('March 5, 2025');
          expect(q('database-filter-date-clear')).toHaveFocus();
        });

        it('on a click inside the popover (r22-d-t2-clickin-ds.raw)', async () => {
          const { controls, saved } = open({ operator: 'equals', value: null });

          type('2025-03-05');
          press(popover().querySelector('[data-blok-database-date-month]') as Element);
          await settle();

          expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: '2025-03-05' });
        });

        it('lets a clicked day win over the typed text', async () => {
          const { controls, saved } = open({ operator: 'equals', value: null });

          type('2025-03-05');
          press(day('2026-11-20') as Element);
          await settle();

          expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: '2026-11-20' });
        });

        it('commits before the ⌄ opens its menu, with the ✓ on Custom date', async () => {
          const { controls, saved } = open({ operator: 'equals', value: null });

          type('3/5/25');
          press(q('database-filter-date-presets') as Element);
          await settle();

          expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: '2025-03-05' });
          expect(q('database-filter-date-custom')?.getAttribute('aria-checked')).toBe('true');
        });

        // notion-motion.md Round 23 §1 (r23-o1-*-ds.raw, r23-o2-*-ds.raw): a click outside commits a day and drops other text.
        it('on a click outside the popover', async () => {
          const { controls, saved } = open({ operator: 'equals', value: null });

          type('3/5/25');
          document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          await settle();

          expect(q('database-filter-popover')).toBeNull();
          expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: '2025-03-05' });
        });

        it('keeps the old day when a click outside finds no date', async () => {
          const { controls, saved } = open({ operator: 'equals', value: '2025-03-05' });

          type('March 5, 2025zzz');
          document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          await settle();

          expect(q('database-filter-popover')).toBeNull();
          expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: '2025-03-05' });
          expect(document.querySelector('[data-blok-database-chip-date-error]')).toBeNull();
        });

        it('throws the text away on Escape (r22-d-t3-esc-ds.raw)', async () => {
          const { controls } = open({ operator: 'equals', value: null });

          const input = field();

          type('march 5');
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
          expect(q('database-filter-popover')).toBeNull();
          // A browser blurs the field as the popover closes; jsdom does not.
          input.dispatchEvent(new FocusEvent('blur'));
          await settle();

          expect(controls.hasPersonalEdits('v1')).toBe(false);
        });
      });

      it('keeps a preset when Enter finds its own name in the field', () => {
        const { controls, saved } = open({ operator: 'before', value: 'one_week_ago' });

        enter(field());

        expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'before', value: 'one_week_ago' });
        expect(field().hasAttribute('aria-invalid')).toBe(false);
      });

      it('marks text that is no date and writes nothing', () => {
        const { controls, saved } = open({ operator: 'equals', value: null });

        field().value = 'soon';
        enter(field());

        expect(field().getAttribute('aria-invalid')).toBe('true');
        expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: null });
      });

      // notion-motion.md Round 22 §1 (r22-d-t5-*-ds.raw, r22-d-t5-tip.raw): "Invalid date" shows outside the popover,
      // left of the field, and the text stays.
      describe('"Invalid date"', () => {
        const message = (): HTMLElement | null => document.querySelector('[data-blok-database-chip-date-error]');

        it('shows on a failed Enter, outside the popover, and names the field\'s error', () => {
          open({ operator: 'equals', value: null });

          field().value = 'zzz';
          enter(field());

          expect(message()?.textContent).toBe('tools.database.filterInvalidDate');
          expect(message()?.getAttribute('role')).toBe('alert');
          expect(popover().contains(message())).toBe(false);
          expect(field().getAttribute('aria-describedby')).toBe(message()?.id);
          expect(field().value).toBe('zzz');
        });

        it('shows on a failed Tab, and goes once the text changes', async () => {
          open({ operator: 'equals', value: null });

          field().value = 'zzz';
          field().blur();
          await new Promise((resolve) => {
            setTimeout(resolve, 0);
          });
          expect(message()).not.toBeNull();

          field().value = 'zz';
          field().dispatchEvent(new Event('input', { bubbles: true }));

          expect(message()).toBeNull();
          expect(field().hasAttribute('aria-describedby')).toBe(false);
        });

        it('goes when the popover closes', () => {
          open({ operator: 'equals', value: null });

          field().value = 'zzz';
          enter(field());
          field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

          expect(q('database-filter-popover')).toBeNull();
          expect(message()).toBeNull();
        });

        // notion-motion.md Round 23 §1 (r23-tip-360.raw, r23-tip-320.raw): with no room on the left it goes under the
        // field box, centred on it, its top 4 above the box's bottom.
        it.each([
          [100, 'left'],
          [60, 'below'],
        ])('with the field box at x %s, sits %s of it', (left, side) => {
          open({ operator: 'equals', value: null });
          const box = popover().querySelector('[data-blok-database-chip-date-field]') as HTMLElement;

          vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, 101.5, 236, 28));
          vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            return this === box ? new DOMRect(left, 101.5, 236, 28) : new DOMRect(0, 0, 80.7, 26.8);
          });
          field().value = 'zzz';
          enter(field());

          const tip = message();

          // The CSSOM rounds a length to six significant digits.
          expect(parseFloat(tip?.style.left ?? '')).toBeCloseTo(side === 'left' ? left - 80.7 : left + 118 - 80.7 / 2, 3);
          expect(parseFloat(tip?.style.top ?? '')).toBeCloseTo(side === 'left' ? 101.5 + (28 - 26.8) / 2 : 101.5 + 28 - 4, 3);
        });

        it('does not show while typing', () => {
          open({ operator: 'equals', value: null });

          field().value = 'qq';
          field().dispatchEvent(new Event('input', { bubbles: true }));

          expect(message()).toBeNull();
        });
      });

      it('picks a clicked day, and steps months without writing', () => {
        const { controls, saved } = open({ operator: 'on_or_after', value: null });

        popover().querySelector<HTMLButtonElement>('[data-blok-database-date-next]')?.click();
        expect(text(popover().querySelector('[data-blok-database-date-month]'))).toBe('Dec 2026');
        expect(controls.hasPersonalEdits('v1')).toBe(false);

        day('2026-12-24')?.click();

        expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'on_or_after', value: '2026-12-24' });
        expect(field().value).toBe('December 24, 2026');
        expect(text(popover().querySelector('[data-blok-database-date-month]'))).toBe('Dec 2026');
      });

      it('keeps the focus on a day picked with Enter after the page redraws', () => {
        const { controls, saved } = open({ operator: 'equals', value: '2026-11-20' });

        day('2026-11-20')?.focus();
        day('2026-11-20')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        expect(day('2026-11-21')).toHaveFocus();
        day('2026-11-21')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        expect(day('2026-11-28')).toHaveFocus();
        day('2026-11-28')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
        expect(day('2026-11-21')).toHaveFocus();

        enter(day('2026-11-21') as HTMLElement);

        expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: '2026-11-21' });
        expect(day('2026-11-21')).toHaveFocus();
      });

      it('clears the value from ⊗ and focuses the field', () => {
        const { controls, saved } = open({ operator: 'equals', value: '2025-03-05' });

        expect(field().value).toBe('March 5, 2025');
        expect(q('database-filter-date-clear')?.getAttribute('aria-label')).toBe('tools.database.dateClear');

        click('database-filter-date-clear');

        expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: null });
        expect(field()).toHaveFocus();
      });

      // Round 20 §3: after "is on or after" was picked, focus went to the date input, not the operator button.
      it('focuses the date field after an operator pick that shows it', () => {
        open({ operator: 'relative_to_today', value: 'this:1:week' });

        click('database-filter-operator');
        click('database-filter-op-on_or_after');

        expect(field()).toHaveFocus();
      });

      // notion-motion.md Round 22 §1 (r22-d-t1-custom-ds.raw): Custom date clears a typed day too; the focus goes to the ⌄.
      it('clears a typed day when Custom date is picked and focuses the ⌄', () => {
        const { controls, saved } = open({ operator: 'equals', value: '2025-03-05' });

        click('database-filter-date-presets');
        click('database-filter-date-custom');

        expect(controls.effective(saved.view).filters[0]).toMatchObject({ value: null });
        expect(field().value).toBe('');
        expect(text(popover().querySelector('[data-blok-database-date-month]'))).toBe('Nov 2026');
        expect(q('database-filter-date-presets')).toHaveFocus();
      });

      it('writes nothing and marks nothing on Enter in an empty field', () => {
        const { controls } = open({ operator: 'equals', value: null });

        enter(field());

        expect(field().hasAttribute('aria-invalid')).toBe(false);
        expect(controls.hasPersonalEdits('v1')).toBe(false);
      });

      it('gives the focus back to the ⌄ when Escape closes its menu', () => {
        open({ operator: 'equals', value: null });

        click('database-filter-date-presets');
        q('database-filter-date-today')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

        expect(q('database-filter-date-menu')).toBeNull();
        expect(q('database-filter-popover')).not.toBeNull();
        expect(q('database-filter-date-presets')).toHaveFocus();
      });
    });

    it('opens an old "past month" filter as Past 1 month and writes nothing until a change', () => {
      const { controls, saved } = open({ operator: 'past_month', value: null });

      expect((q('database-filter-direction') as HTMLSelectElement).value).toBe('past');
      expect((q('database-filter-count') as HTMLInputElement).value).toBe('1');
      expect((q('database-filter-unit') as HTMLSelectElement).value).toBe('month');
      expect(controls.hasPersonalEdits('v1')).toBe(false);
      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'past_month' });
    });

    it('opens an old "is not" filter with its name and value, and lists Notion\'s operators', () => {
      const { controls } = open({ operator: 'does_not_equal', value: 'today' });

      expect(text(q('database-filter-operator'))).toBe('tools.database.filteroperator.isnot');
      expect((q('database-filter-value') as HTMLInputElement).value).toBe('tools.database.filterDateToday');
      expect(controls.hasPersonalEdits('v1')).toBe(false);

      click('database-filter-operator');
      const ops = [...document.querySelectorAll('[data-blok-testid^="database-filter-op-"]')].map((el) => el.getAttribute('data-blok-testid'));

      expect(ops).toEqual([
        'database-filter-op-equals', 'database-filter-op-before', 'database-filter-op-after', 'database-filter-op-on_or_before',
        'database-filter-op-on_or_after', 'database-filter-op-is_between', 'database-filter-op-relative_to_today',
        'database-filter-op-is_empty', 'database-filter-op-is_not_empty',
      ]);
    });

    it('starts "Is between" empty when switched from a single day, so no half-read value filters rows', () => {
      const { controls, saved } = open({ operator: 'equals', value: 'today' });

      click('database-filter-operator');
      click('database-filter-op-is_between');

      expect(controls.effective(saved.view).filters[0]).toMatchObject({ operator: 'is_between', value: null });
    });

    it('saves "Is between" as a date range once both days are whole', () => {
      const { controls, saved } = open({ operator: 'is_between', value: null });
      const start = q('database-filter-between-start') as HTMLInputElement;

      start.value = '2026-10-01';
      start.dispatchEvent(new Event('input'));
      expect(controls.effective(saved.view).filters[0]?.value).toBeNull();

      const end = q('database-filter-between-end') as HTMLInputElement;

      end.value = '2026-10-07';
      end.dispatchEvent(new Event('input'));
      expect(controls.effective(saved.view).filters[0]?.value).toBe('2026-10-01/2026-10-07');
    });
  });
  describe('sort panel (Notion: under the chip, sized to content, chevrons down, no title)', () => {
    const withSort = (): ReturnType<typeof setup> => {
      const env = setup();

      env.saved.view = { ...env.saved.view, sorts: [{ id: 's1', propertyId: 'num', direction: 'asc' }] };
      env.controls.refresh();

      return env;
    };

    // A drag is a personal sort edit like any other (D4): the shown order changes, and Save for everyone writes it.
    it('keeps a dragged sort order as a personal edit, and Save for everyone saves it', () => {
      const env = setup();

      env.saved.view = { ...env.saved.view, sorts: [{ id: 's1', propertyId: 'num', direction: 'asc' }, { id: 's2', propertyId: 'title', direction: 'asc' }] };
      env.controls.refresh();
      click('database-sort-pill');
      const rows = [...document.querySelectorAll<HTMLElement>('[data-blok-testid="database-sorts-list"] [data-blok-database-panel-list-item]')];

      rows.forEach((row, index) => vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100 + index * 40, 290, 32)));
      q('database-sorts-list-handle-s1')?.dispatchEvent(new PointerEvent('pointerdown', { clientY: 116, button: 0, bubbles: true, cancelable: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientY: 170, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointerup', { clientY: 170, bubbles: true }));

      expect(env.controls.effective(env.saved.view).sorts.map((s) => s.id)).toEqual(['s2', 's1']);
      expect(env.saved.view.sorts.map((s) => s.id)).toEqual(['s1', 's2']);
      click('database-view-save');
      expect(env.saved.view.sorts.map((s) => s.id)).toEqual(['s2', 's1']);
    });

    it('opens under the sort chip with no title, sized to its content', () => {
      withSort();
      click('database-sort-pill');
      const panel = q('database-sort-panel');

      expect(panel).not.toBeNull();
      expect(panel?.querySelector('[data-blok-database-panel-header]')).toBeNull();
      expect(panel?.style.width).toBe('max-content');
      expect(q('database-sort-property-s1')?.querySelector('[data-blok-database-chip-chevron] svg')).not.toBeNull();
      expect(q('database-sort-property-s1')?.querySelector('[data-blok-database-panel-chevron]')).toBeNull();
      expect(q('database-sort-direction-s1')?.querySelector('[data-blok-database-chip-chevron] svg')).not.toBeNull();
      expect(q('database-sort-pill')?.hasAttribute('data-popover-open')).toBe(true);
    });

    it('picks the direction from a list, as Notion\'s dropdown does', () => {
      const { controls, saved } = withSort();

      click('database-sort-pill');
      click('database-sort-direction-s1');
      click('database-sort-direction-desc');

      expect(controls.effective(saved.view).sorts[0]).toMatchObject({ propertyId: 'num', direction: 'desc' });
    });

    it.each(['en', 'bg'])('sizes the sort pickers from the menu width table in %s', (locale) => {
      const env = setup({ levers: { i18n: { t: (key: string) => key, getLocale: () => locale } } });

      click('database-toolbar-sort');
      expect(q('database-sort-picker')?.style.width).toBe(menuWidthPx('db-sort-picker', locale));
      env.saved.view = { ...env.saved.view, sorts: [{ id: 's1', propertyId: 'num', direction: 'asc' }] };
      env.controls.refresh();
      click('database-sort-pill');
      click('database-sort-direction-s1');
      expect(q('database-sort-direction-picker')?.style.width).toBe(menuWidthPx('db-sort-direction-flyout', locale));
    });

    // notion-motion.md Round 17 §5: the rule's pickers are flyouts under their button; the rule panel stays.
    it('opens the direction list as a 180-wide flyout over the rule panel, the current direction checked', () => {
      withSort();
      click('database-sort-pill');
      click('database-sort-direction-s1');
      const flyout = q('database-sort-direction-picker');

      expect(flyout?.style.width).toBe('180px');
      expect(flyout?.getAttribute('data-blok-database-panel-page')).toBe('sort-flyout');
      expect(q('database-sort-panel')?.contains(flyout)).toBe(false);
      expect(q('database-sort-panel')?.querySelector('[data-blok-testid="database-sort-row-s1"]')).not.toBeNull();
      expect(q('database-sort-direction-asc')?.getAttribute('aria-checked')).toBe('true');
      expect(q('database-sort-direction-desc')?.getAttribute('aria-checked')).toBe('false');
    });

    it('closes the direction flyout on a pick and keeps the rule panel', () => {
      withSort();
      click('database-sort-pill');
      click('database-sort-direction-s1');
      click('database-sort-direction-desc');

      expect(q('database-sort-direction-picker')).toBeNull();
      expect(q('database-sort-panel')?.isConnected).toBe(true);
    });

    it('opens the property list as a flyout at its table width over the rule panel, and a pick changes the rule', () => {
      const { controls, saved } = withSort();

      click('database-sort-pill');
      click('database-sort-property-s1');
      const flyout = q('database-sort-property-picker');

      expect(flyout?.style.width).toBe(menuWidthPx('db-sort-property-flyout', 'en'));
      expect(q('database-sort-panel')?.contains(flyout)).toBe(false);
      expect(q('database-sort-panel')?.querySelector('[data-blok-testid="database-sort-row-s1"]')).not.toBeNull();

      click('database-pick-property-title');

      expect(controls.effective(saved.view).sorts[0]).toMatchObject({ propertyId: 'title' });
      expect(q('database-sort-property-picker')).toBeNull();
      expect(q('database-sort-panel')?.isConnected).toBe(true);
    });

    it('Escape closes only the direction flyout and puts focus back on its button', () => {
      withSort();
      click('database-sort-pill');
      click('database-sort-direction-s1');
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(q('database-sort-direction-picker')).toBeNull();
      expect(q('database-sort-panel')).not.toBeNull();
      expect(q('database-sort-direction-s1')).toHaveFocus();
    });

    it('puts focus back on the rule\'s button after a pick, with the new label', () => {
      withSort();
      click('database-sort-pill');
      click('database-sort-direction-s1');
      click('database-sort-direction-desc');

      expect(q('database-sort-direction-s1')).toHaveFocus();
      expect(text(q('database-sort-direction-s1'))).toContain('tools.database.sortHighLow');
    });

    it('closes a rule flyout when the sort panel closes another way', () => {
      const { controls } = withSort();

      click('database-sort-pill');
      click('database-sort-direction-s1');
      controls.destroy();

      expect(q('database-sort-direction-picker')).toBeNull();
    });

    // notion-motion.md Round 17 §5: "Add sort" goes away once every property is sorted.
    it('hides "Add sort" when every sortable property is sorted', () => {
      const env = setup();

      env.saved.view = { ...env.saved.view, sorts: [{ id: 's1', propertyId: 'num', direction: 'asc' }, { id: 's2', propertyId: 'title', direction: 'asc' }] };
      env.controls.refresh();
      click('database-sort-pill');

      expect(q('database-sort-panel')).not.toBeNull();
      expect(q('database-sort-add')).toBeNull();
    });

    // notion-motion.md Round 46 §C.5: the toolbar's filter and sort pickers open 4 under the button (303.2 under 299.2).
    it.each([
      ['database-toolbar-filter', 'database-filter-picker'],
      ['database-toolbar-sort', 'database-sort-picker'],
    ])('%s opens its picker 4px under the button', (button, picker) => {
      setup();
      const anchor = q(button);

      if (anchor === null) throw new Error('no button');
      anchor.getBoundingClientRect = () => new DOMRect(1100, 275, 28, 24);
      click(button);

      expect(q(picker)?.closest<HTMLElement>('[data-blok-popover]')?.style.top).toBe('303px');
    });

    // notion-motion.md Round 47 §D: the bar's "+ Filter" chip opens its picker 4 under it, as the toolbar button does.
    it('opens the "+ Filter" chip\'s picker 4px under the chip', () => {
      withSort();
      const add = q('database-filter-bar-add');

      if (add === null) throw new Error('no chip');
      add.getBoundingClientRect = () => new DOMRect(700, 301, 60, 24);
      click('database-filter-bar-add');

      expect(q('database-filter-picker')?.closest<HTMLElement>('[data-blok-popover]')?.style.top).toBe('329px');
    });

    it('opens 4px under the chip', () => {
      withSort();
      const chip = q('database-sort-pill');

      if (chip === null) throw new Error('no chip');
      chip.getBoundingClientRect = () => new DOMRect(539, 277, 82, 24);
      click('database-sort-pill');

      expect(q('database-sort-panel')?.closest<HTMLElement>('[data-blok-popover]')?.style.top).toBe('305px');
    });

    // notion-motion.md Rounds 10-11 "Add sort picker": a separate picker under the row, its search focused,
    // the already-sorted property left out, the sort panel still open under it.
    it('opens "Add sort" as a separate picker over the open sort panel, search focused', () => {
      withSort();
      click('database-sort-pill');
      click('database-sort-add');
      const picker = q('database-sort-add-picker');

      expect(picker).not.toBeNull();
      expect(q('database-sort-panel')?.isConnected).toBe(true);
      expect(q('database-sort-panel')?.contains(picker)).toBe(false);
      expect(q('database-sort-add')).not.toBeNull();
      expect(q('database-sort-add-picker-search')).toHaveFocus();
      expect(picker?.style.width).toBe(menuWidthPx('db-sort-add-picker', 'en'));
      expect(picker?.querySelector('[data-blok-testid="database-pick-property-num"]')).toBeNull();
      expect(picker?.querySelector('[data-blok-testid="database-pick-property-title"]')).not.toBeNull();
    });

    it('adds the picked property, closes only the picker and redraws the panel with the new rule', () => {
      const { controls, saved } = withSort();

      click('database-sort-pill');
      click('database-sort-add');
      click('database-pick-property-title');

      expect(controls.effective(saved.view).sorts.map((sort) => sort.propertyId)).toEqual(['num', 'title']);
      expect(q('database-sort-add-picker')).toBeNull();
      expect(q('database-sort-panel')?.querySelectorAll('[data-blok-database-sort-row]')).toHaveLength(2);
    });

    // notion-motion.md Round 91 §1 #8 (r91-n-dark-addsort.raw: 230 in dark) and r11-picker-vs-addsort.raw
    // (56,56,54 in light): the Add sort picker's glyphs take the sort picker's strong ink.
    it('marks the Add sort list as a sort picker for its glyph ink', () => {
      withSort();
      click('database-sort-pill');
      click('database-sort-add');

      expect(q('database-sort-add-picker')?.querySelector('[data-blok-database-picker-list]')?.getAttribute('data-blok-database-picker-list')).toBe('sort');
    });

    // notion-motion.md Round 91 §1 #4 (r91-n-sort-2rules.raw): the panel grows at once to fit the new rule.
    // data-fit-content lets the popover box follow the panel (database.css), so the rule's × is not cut off.
    it('lets the popover box grow with the panel when a rule is added', () => {
      withSort();
      click('database-sort-pill');
      click('database-sort-add');
      click('database-pick-property-title');

      expect(q('database-sort-panel')?.hasAttribute('data-fit-content')).toBe(true);
      expect(q('database-sort-panel')?.style.width).toBe('max-content');
    });

    it('moves focus to "Delete sort" when the last unsorted property is added', () => {
      withSort();
      click('database-sort-pill');
      click('database-sort-add');
      click('database-pick-property-title');

      expect(q('database-sort-add')).toBeNull();
      expect(q('database-sort-delete-all')).toHaveFocus();
    });

    it('Escape closes only the picker and puts focus back on "Add sort"', () => {
      withSort();
      click('database-sort-pill');
      click('database-sort-add');
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(q('database-sort-add-picker')).toBeNull();
      expect(q('database-sort-panel')).not.toBeNull();
      expect(q('database-sort-add')).toHaveFocus();
    });

    // notion-motion.md Round 52 §4 (r52-n-sort-add.raw, origin 0px 287px with 3 rows) and Rounds 10/17: the box is
    // 280×287 whatever it lists. Under the row when 287 fits, else above it, its bottom on the row's top.
    describe('Add sort picker side', () => {
      const openAt = (rowTop: number): HTMLElement | null => {
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(717);
        // The popover measures a clone; it is as tall as the picker's own fixed height.
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
          const picker = this.querySelector<HTMLElement>('[data-blok-testid="database-sort-add-picker"]');

          return picker === null ? 0 : parseFloat(picker.style.height) || 0;
        });
        withSort();
        click('database-sort-pill');
        const row = q('database-sort-add');

        if (row === null) throw new Error('no Add sort row');
        row.getBoundingClientRect = () => new DOMRect(543, rowTop, 317.6, 28);
        click('database-sort-add');

        return q('database-sort-add-picker')?.closest<HTMLElement>('[data-blok-popover]') ?? null;
      };

      it('is 287 tall even with few properties', () => {
        openAt(351);

        expect(q('database-sort-add-picker')?.style.height).toBe('287px');
      });

      it('opens under the row when it fits', () => {
        expect(openAt(351)?.style.top).toBe('379px');
      });

      it('opens above the row, its bottom on the row top, when it does not fit under', () => {
        expect(parseFloat(openAt(396.2)?.style.top ?? '')).toBeCloseTo(396.2 - 287, 1);
      });

      // notion-motion.md Round 91 §1 #3 (r91-n-sort-side.raw): under with 299.8 below the row, above with 298.8.
      it('stays under with 299.8 below the row', () => {
        expect(parseFloat(openAt(717 - 28 - 299.8)?.style.top ?? '')).toBeCloseTo(717 - 299.8, 1);
      });

      it('flips above with 298.8 below the row', () => {
        expect(parseFloat(openAt(717 - 28 - 298.8)?.style.top ?? '')).toBeCloseTo(717 - 28 - 298.8 - 287, 1);
      });
    });

    it('closes the picker when the sort panel closes another way', () => {
      const { controls } = withSort();

      click('database-sort-pill');
      click('database-sort-add');
      controls.destroy();

      expect(q('database-sort-add-picker')).toBeNull();
    });

    it('names the panel page "sort" for its measured rule spacing', () => {
      withSort();
      click('database-sort-pill');

      expect(q('database-sort-panel')?.getAttribute('data-blok-database-panel-page')).toBe('sort');
    });

    it('still lists every property when an existing sort changes its property', () => {
      withSort();
      click('database-sort-pill');
      click('database-sort-property-s1');

      expect(q('database-pick-property-num')).not.toBeNull();
    });

    // notion-motion.md Round 17 §5: with a sort, ⇅ first hides the bar, then shows it and opens the panel.
    it('hides the filter bar on the first Sort button click, with no panel', () => {
      withSort();
      click('database-toolbar-sort');

      expect(q('database-sort-panel')).toBeNull();
      expect(q('database-sort-pill')).toBeNull();
    });

    it('shows the bar and opens the sort panel under the chip on the next click', () => {
      withSort();
      click('database-toolbar-sort');
      click('database-toolbar-sort');

      expect(q('database-sort-panel')).not.toBeNull();
      expect(q('database-sort-pill')?.hasAttribute('data-popover-open')).toBe(true);
    });


    it('deletes every sort and closes', () => {
      const { controls, saved } = withSort();

      click('database-sort-pill');
      click('database-sort-delete-all');

      expect(controls.effective(saved.view).sorts).toEqual([]);
      expect(q('database-sort-panel')).toBeNull();
    });
  });

  describe('Sort with no rule (Notion: the property picker opens at once)', () => {
    const many: PropertyDefinition[] = [
      { id: 'zeta', name: 'Zeta', type: 'text', position: 'a0' },
      { id: 'title', name: 'Name', type: 'title', position: 'a1' },
      { id: 'alpha', name: 'Alpha', type: 'number', position: 'a2' },
      { id: 'act', name: 'Act', type: 'button', position: 'a3' },
    ];

    it('lists Name first, then A→Z, with type glyphs, and a pick creates the sort', () => {
      const { controls, saved } = setup({ schema: () => many });

      click('database-toolbar-sort');
      const rows = [...document.querySelectorAll('[data-blok-testid="database-sort-picker"] [data-blok-database-panel-row]')];

      expect(rows.map((row) => row.getAttribute('data-blok-testid'))).toEqual([
        'database-pick-property-title', 'database-pick-property-alpha', 'database-pick-property-zeta',
      ]);
      expect(rows[0]?.querySelector('[data-blok-database-panel-icon] svg')).not.toBeNull();

      click('database-pick-property-alpha');

      expect(controls.effective(saved.view).sorts).toEqual([expect.objectContaining({ propertyId: 'alpha', direction: 'asc' })]);
      expect(q('database-sort-picker')).toBeNull();
    });

    // notion-motion.md Round 47 §D: picking a property opens the new sort's panel under its chip.
    it('opens the new sort\'s panel under its chip after a pick', () => {
      setup({ schema: () => many });

      click('database-toolbar-sort');
      click('database-pick-property-alpha');

      expect(q('database-sort-panel')).not.toBeNull();
      expect(q('database-sort-pill')?.hasAttribute('data-popover-open')).toBe(true);
    });

    // notion-motion.md Round 114 §1 #11: after the pick Notion focuses the Sort button, not the new rule's handle.
    it('focuses the Sort button after a pick, with the sort panel still open', () => {
      setup({ schema: () => many });
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));

      click('database-toolbar-sort');
      click('database-pick-property-alpha');

      expect(q('database-toolbar-sort')).toHaveFocus();
      expect(q('database-sort-panel')).not.toBeNull();
      expect(q('database-sort-pill')?.hasAttribute('data-popover-open')).toBe(true);
    });
  });
  describe('search box (Notion: the magnifier stays, a clear ×)', () => {
    it('keeps the magnifier in front of the input', () => {
      setup();
      click('database-toolbar-search');
      const magnifier = q('database-toolbar-search');

      expect(magnifier?.hidden).toBe(false);
      expect(magnifier?.nextElementSibling).toBe(q('database-search-input'));
    });

    it('shows a clear × once there is a query, and the × empties the search and keeps the focus', () => {
      const { controls, host } = setup();

      click('database-toolbar-search');
      const input = q('database-search-input') as HTMLInputElement;

      expect(q('database-search-clear')?.hidden).toBe(true);
      input.value = 'al';
      input.dispatchEvent(new Event('input'));
      expect(q('database-search-clear')?.hidden).toBe(false);
      expect(q('database-search-clear')?.getAttribute('aria-label')).toBe('tools.database.searchClear');

      vi.mocked(host.rerender).mockClear();
      click('database-search-clear');

      expect(controls.search).toBe('');
      expect(input.value).toBe('');
      expect(input).toHaveFocus();
      expect(host.rerender).toHaveBeenCalled();
      expect(q('database-search-clear')?.hidden).toBe(true);
    });

    it('takes the magnifier and the × away on Escape', () => {
      setup();
      click('database-toolbar-search');
      (q('database-search-input') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(q('database-search-input')).toBeNull();
      expect(q('database-search-clear')).toBeNull();
      expect(q('database-toolbar-search')?.hidden).toBe(false);
    });
  });
  // notion-motion.md Round 4 re-checks: while search is open Notion shows "»" ("Minimize") left of the icons.
  // It closes the search and minimizes the whole toolbar, saved with the view; « ("Expand") brings it back.
  describe('» minimizes the toolbar (Notion "Minimize")', () => {
    it('shows » left of the icons while the search is open, and » closes the search and minimizes the toolbar', () => {
      const { controls, host } = setup();

      expect(q('database-toolbar-minimize')?.getAttribute('data-blok-database-toolbar-hover-only')).toBe('idle');
      click('database-toolbar-search');
      const minimize = q('database-toolbar-minimize');

      expect(minimize?.hidden).toBe(false);
      expect(minimize?.getAttribute('aria-label')).toBe('tools.database.filterBarMinimize');
      expect(nextShown(q('database-toolbar-no-date'))).toBe(q('database-toolbar-filter'));

      click('database-toolbar-minimize');

      expect(host.updateView).toHaveBeenCalledWith({ toolbarMinimized: true });
      expect(q('database-search-input')).toBeNull();
      expect(q('database-toolbar-minimize')?.hidden).toBe(true);
      expect(controls.toolbar.hasAttribute('data-minimized')).toBe(true);
      expect(controls.filterBar.hidden).toBe(true);
    });

    // notion-motion.md Round 41 Part B (r41-n-empty-form.png): a form view's toolbar has no ».
    it('shows no » on a form view', () => {
      const form = { id: 'v1', name: 'Form builder', type: 'form', position: 'a0', sorts: [], filters: [], visibleProperties: [] } as DatabaseViewConfig;

      setup({ levers: { savedView: () => form } });

      expect(q('database-toolbar-minimize')?.hidden).toBe(true);
    });

    // notion-motion.md Round 101 §1 #2 (r101-n-minimize-hover-search-closed*.raw): with no sort or filter, Notion mounts » while the pointer is on the controls.
    it('keeps » for the pointer with the search closed and no rule on the view', () => {
      setup();
      const minimize = q('database-toolbar-minimize');

      expect(minimize?.hidden).toBe(false);
      expect(minimize?.getAttribute('data-blok-database-toolbar-hover-only')).toBe('idle');

      click('database-toolbar-search');

      expect(minimize?.getAttribute('data-blok-database-toolbar-hover-only')).toBe('');
    });

    // notion-motion.md Round 100 §1 #7 (r100-n-minimize-hover-search-open*.raw): with only the search open, » shows while the pointer is on the controls.
    // Round 102 §1 #1: a sort does not change that.
    it('keeps » hover-only with the search open, with or without a sort', () => {
      const { controls, saved } = setup();

      click('database-toolbar-search');
      const minimize = q('database-toolbar-minimize');

      expect(minimize?.hidden).toBe(false);
      expect(minimize?.getAttribute('data-blok-database-toolbar-hover-only')).toBe('');

      saved.view = { ...saved.view, sorts: [{ propertyId: 'title', direction: 'asc' }] };
      controls.refresh();

      expect(minimize?.getAttribute('data-blok-database-toolbar-hover-only')).toBe('');
    });

    it('takes » away when a sorted view switches to a form', () => {
      const { controls, saved } = setup();

      saved.view = { ...saved.view, sorts: [{ propertyId: 'title', direction: 'asc' }] };
      controls.refresh();
      expect(q('database-toolbar-minimize')?.hidden).toBe(false);

      saved.view = { ...saved.view, type: 'form' };
      controls.refresh();

      expect(q('database-toolbar-minimize')?.hidden).toBe(true);
    });

    it('opens a view saved minimized with only « and settings', () => {
      const { controls, saved } = setup();

      saved.view = { ...saved.view, toolbarMinimized: true };
      controls.refresh();
      const expand = q('database-toolbar-expand');

      expect(controls.toolbar.hasAttribute('data-minimized')).toBe(true);
      expect(expand?.hidden).toBe(false);
      expect(expand?.getAttribute('aria-label')).toBe('tools.toggle.ariaLabelExpand');
      expect(expand?.querySelector('svg')).not.toBeNull();
      expect(q('database-toolbar-minimize')?.hidden).toBe(true);
    });

    it('« brings every control back, and fades them in once', () => {
      vi.useFakeTimers();
      try {
        const { controls, host, saved } = setup();

        saved.view = { ...saved.view, toolbarMinimized: true };
        controls.refresh();
        // The host redraws inside updateView and may lay out: the fade mark must already be on.
        const markedAtUpdate: boolean[] = [];

        vi.mocked(host.updateView).mockImplementation((changes) => {
          markedAtUpdate.push(controls.toolbar.hasAttribute('data-expanding'));
          saved.view = { ...saved.view, ...changes };
        });
        click('database-toolbar-expand');

        expect(markedAtUpdate).toEqual([true]);
        expect(host.updateView).toHaveBeenCalledWith({ toolbarMinimized: false });
        expect(controls.toolbar.hasAttribute('data-minimized')).toBe(false);
        expect(q('database-toolbar-expand')?.hidden).toBe(true);
        expect(controls.toolbar.hasAttribute('data-expanding')).toBe(true);
        vi.advanceTimersByTime(300);
        expect(controls.toolbar.hasAttribute('data-expanding')).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    // notion-motion.md Round 104 §1 #2 (r104-n-expand-sticky.raw): « stays at rest after », until the pointer
    // enters it and leaves; from then on it shows only on hover. A new » starts that over.
    it('makes « hover-only once the pointer has left it, until the next »', () => {
      setup();
      click('database-toolbar-minimize');
      const expand = q('database-toolbar-expand');
      const HOVER_ONLY = 'data-blok-database-expand-hover-only';

      expect(expand?.hidden).toBe(false);
      expect(expand?.hasAttribute(HOVER_ONLY)).toBe(false);

      expand?.dispatchEvent(new PointerEvent('pointerenter'));
      expect(expand?.hasAttribute(HOVER_ONLY)).toBe(false);
      expand?.dispatchEvent(new PointerEvent('pointerleave'));
      expect(expand?.hasAttribute(HOVER_ONLY)).toBe(true);

      click('database-toolbar-expand');
      click('database-toolbar-minimize');
      expect(q('database-toolbar-expand')?.hasAttribute(HOVER_ONLY)).toBe(false);
    });

    it('shows « with no » while minimized, even with the search open', () => {
      const { controls, saved } = setup();

      click('database-toolbar-search');
      saved.view = { ...saved.view, toolbarMinimized: true };
      controls.refresh();

      expect(q('database-toolbar-minimize')?.hidden).toBe(true);
      expect(q('database-toolbar-expand')?.hidden).toBe(false);
    });

    // A blur on an empty query closes the search, so the press must not take the focus first.
    it('keeps the focus in the field on press', () => {
      setup();
      click('database-toolbar-search');
      const press = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });

      q('database-toolbar-minimize')?.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true);
    });

    // notion-motion.md Round 102 §1 #8, Round 87 §1 #11: a click on » or « leaves the focus on the page.
    it('leaves the focus on the page after a mouse click on » and on «', () => {
      const { saved, host } = setup();

      vi.mocked(host.updateView).mockImplementation((changes) => {
        saved.view = { ...saved.view, ...changes };
      });
      pointerClick('database-toolbar-minimize');
      expect(document.body).toHaveFocus();

      pointerClick('database-toolbar-expand');
      expect(document.body).toHaveFocus();
    });

    it('leaves the focus on the page after a mouse click on » with the search open', () => {
      setup();
      click('database-toolbar-search');
      q('database-search-input')?.setAttribute('style', 'transition-duration: 0.2s');
      q('database-toolbar-minimize')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));

      expect(document.body).toHaveFocus();
    });

    // Enter or Space keeps the keyboard user's place: the focus moves to the button that undoes it.
    it('moves the focus from » to « and back for Enter or Space', () => {
      const { saved, host } = setup();

      vi.mocked(host.updateView).mockImplementation((changes) => {
        saved.view = { ...saved.view, ...changes };
      });
      click('database-toolbar-minimize');
      expect(q('database-toolbar-expand')).toHaveFocus();

      click('database-toolbar-expand');
      expect(q('database-toolbar-minimize')).toHaveFocus();
    });

    it('gives the focus to settings for Enter on « when » cannot show', () => {
      const { controls, saved } = setup({ schema: () => [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }] });

      saved.view = { ...saved.view, toolbarMinimized: true };
      controls.refresh();
      click('database-toolbar-expand');

      expect(q('database-toolbar-minimize')?.hidden).toBe(true);
      expect(q('database-toolbar-settings')).toHaveFocus();
    });

    it('hints its name on hover, after the delay', () => {
      destroyTooltip();
      vi.useFakeTimers();
      try {
        setup();
        click('database-toolbar-search');
        hover(q('database-toolbar-minimize'));
        vi.advanceTimersByTime(HINT_DELAY - 1);
        expect(shownHint()).toBeNull();
        vi.advanceTimersByTime(1);
        expect(shownHint()?.text).toBe('tools.database.filterBarMinimize');
      } finally {
        vi.useRealTimers();
      }
    });

    // Notion: the field goes width 150→0 and opacity 1→0 over 200ms ease, then leaves.
    it('keeps the field while it shrinks away, and drops it when the shrink ends', () => {
      setup();
      click('database-toolbar-search');
      const input = q('database-search-input') as HTMLInputElement;

      input.style.transitionDuration = '0.2s';
      click('database-toolbar-minimize');

      expect(input.isConnected).toBe(true);
      expect(input.hasAttribute('data-closing')).toBe(true);
      expect(q('database-toolbar-minimize')?.hidden).toBe(true);
      expect(q('database-search-clear')).toBeNull();

      input.dispatchEvent(new Event('transitionend'));

      expect(input.isConnected).toBe(false);
      expect(input.hasAttribute('data-closing')).toBe(false);
    });

    it('drops the field after the shrink time even when no transitionend comes', () => {
      vi.useFakeTimers();
      try {
        setup();
        click('database-toolbar-search');
        const input = q('database-search-input') as HTMLInputElement;

        input.style.transitionDuration = '0.2s';
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(input.isConnected).toBe(true);
        vi.advanceTimersByTime(300);
        expect(input.isConnected).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('opens again over a field that is still shrinking', () => {
      vi.useFakeTimers();
      try {
        setup();
        click('database-toolbar-search');
        const input = q('database-search-input') as HTMLInputElement;

        input.style.transitionDuration = '0.2s';
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        click('database-toolbar-search');
        vi.advanceTimersByTime(300);
        input.dispatchEvent(new Event('transitionend'));

        expect(input.isConnected).toBe(true);
        expect(input.hasAttribute('data-closing')).toBe(false);
        expect(input).toHaveFocus();
        expect(q('database-toolbar-minimize')?.hidden).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('Escape gives focus back to the button that opened the popover (findings K03)', () => {
    const escape = (): void => {
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    };

    it('Filter', () => {
      setup();
      click('database-toolbar-filter');
      expect(q('database-filter-picker')).not.toBeNull();
      escape();

      expect(q('database-filter-picker')).toBeNull();
      expect(q('database-toolbar-filter')).toHaveFocus();
    });

    it('Sort, with no rule and with one', () => {
      const { saved } = setup();

      click('database-toolbar-sort');
      escape();
      expect(q('database-sort-picker')).toBeNull();
      expect(q('database-toolbar-sort')).toHaveFocus();

      saved.view = { ...saved.view, sorts: [{ propertyId: 'num', direction: 'asc' }] };
      click('database-toolbar-sort');
      expect(q('database-sort-panel')).not.toBeNull();
      escape();
      expect(q('database-sort-panel')).toBeNull();
      expect(q('database-toolbar-sort')).toHaveFocus();
    });

    it('View settings', () => {
      setup();
      click('database-toolbar-settings');
      expect(q('database-view-settings')).not.toBeNull();
      escape();

      expect(q('database-view-settings')).toBeNull();
      expect(q('database-toolbar-settings')).toHaveFocus();
    });

    it('Search', () => {
      setup();
      click('database-toolbar-search');
      escape();

      expect(q('database-search-input')).toBeNull();
      expect(q('database-toolbar-search')).toHaveFocus();
    });
  });

  describe('search match highlight (Notion: matched text tinted, the DOM untouched)', () => {
    class FakeHighlight {
      readonly ranges: Range[];

      constructor(...ranges: Range[]) {
        this.ranges = ranges;
      }
    }
    const registry = new Map<string, FakeHighlight>();

    beforeEach(() => {
      registry.clear();
      vi.stubGlobal('Highlight', FakeHighlight);
      vi.stubGlobal('CSS', { ...globalThis.CSS, escape: (v: string) => v, highlights: registry });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('paints every match in the view with the Highlight API and leaves the DOM as it was', () => {
      const { controls } = setup();
      const root = document.createElement('div');
      const body = document.createElement('div');

      // A column name and the footer's "Calculate" are chrome: only row values are tinted.
      body.innerHTML = '<span data-blok-database-table-column-name>Alpha col</span><span data-blok-database-cell>Alpha</span>'
        + '<span data-blok-database-card-title>Delta alpha</span><span data-blok-database-table-calc-placeholder>Calculate</span>';
      root.append(controls.toolbar, controls.filterBar, body);
      document.body.append(root);
      const before = body.innerHTML;

      click('database-toolbar-search');
      const input = q('database-search-input') as HTMLInputElement;

      input.value = 'AL';
      input.dispatchEvent(new Event('input'));
      const painted = registry.get('blok-database-search-match');

      expect(painted?.ranges.map((range) => range.toString())).toEqual(['Al', 'al']);
      expect(body.innerHTML).toBe(before);

      click('database-search-clear');

      expect(registry.has('blok-database-search-match')).toBe(false);
    });

    it('never tints the OPEN pill inside a timeline panel title', () => {
      const { controls } = setup();
      const root = document.createElement('div');
      const body = document.createElement('div');

      body.innerHTML = '<div data-blok-database-timeline-table-title><span>Open day</span>'
        + '<button data-blok-database-table-open><span></span><span>Open</span></button></div>';
      root.append(controls.toolbar, controls.filterBar, body);
      document.body.append(root);

      click('database-toolbar-search');
      const input = q('database-search-input') as HTMLInputElement;

      input.value = 'open';
      input.dispatchEvent(new Event('input'));

      expect(registry.get('blok-database-search-match')?.ranges.map((range) => range.toString())).toEqual(['Open']);
      expect(registry.get('blok-database-search-match')?.ranges[0]?.startContainer.parentElement?.closest('[data-blok-database-table-open]')).toBeNull();
    });
  });
  describe('Filter toggles the chip bar; » minimizes it (Notion)', () => {
    const withFilter = (): ReturnType<typeof setup> => {
      const env = setup();

      env.saved.view = { ...env.saved.view, filters: [{ id: 'f1', propertyId: 'num', operator: 'greater_than', value: 5 }] };
      env.controls.refresh();

      return env;
    };

    // notion-motion.md Round 102 §1 #2 (r102-n-minimize-filter-only*.raw): » shows on hover for a bar of filters alone.
    // It keeps its room, so the tab fold leaves space for it, as before it went hover-only.
    it('keeps a hover-only » for a bar of filters alone', () => {
      withFilter();
      const minimize = q('database-toolbar-minimize');

      expect(minimize?.hidden).toBe(false);
      expect(minimize?.getAttribute('data-blok-database-toolbar-hover-only')).toBe('bar');
    });

    // notion-motion.md Round 102 §1 #1 (r102-n-minimize-sort-only.raw, -both.raw): with a sort » is hover-only too.
    it('keeps » hover-only while the bar shows a sort', () => {
      const { controls, saved } = withFilter();

      saved.view = { ...saved.view, sorts: [{ id: 's1', propertyId: 'num', direction: 'asc' }] };
      controls.refresh();

      expect(q('database-toolbar-minimize')?.getAttribute('data-blok-database-toolbar-hover-only')).toBe('bar');
    });

    it('keeps » for a sort on a database with only a title', () => {
      const { controls, saved } = setup({ schema: () => [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }] });

      expect(q('database-toolbar-minimize')?.hidden).toBe(true);
      saved.view = { ...saved.view, sorts: [{ id: 's1', propertyId: 'title', direction: 'asc' }] };
      controls.refresh();

      expect(q('database-toolbar-minimize')?.hidden).toBe(false);
    });

    // notion-motion.md Round 102 §1 #4 (r102-n-after-minimize-filter.raw, -sort.raw): » folds the controls, not the chip bar.
    it('shows » left of Filter while the bar shows a sort, and » keeps the bar', () => {
      const { controls, saved } = withFilter();

      saved.view = { ...saved.view, sorts: [{ id: 's1', propertyId: 'num', direction: 'asc' }] };
      controls.refresh();
      const minimize = q('database-toolbar-minimize');

      expect(controls.filterBar.hidden).toBe(false);
      expect(minimize?.hidden).toBe(false);
      // A calendar or timeline's "No date" sits between them (findings C03); here it is hidden.
      expect(minimize?.nextElementSibling).toBe(q('database-toolbar-no-date'));
      expect(nextShown(q('database-toolbar-no-date'))).toBe(q('database-toolbar-filter'));
      expect(minimize?.getAttribute('aria-label')).toBe('tools.database.filterBarMinimize');
      expect(minimize?.querySelector('svg')).not.toBeNull();

      click('database-toolbar-minimize');

      expect(controls.filterBar.hidden).toBe(false);
      expect(q('database-sort-pill')).not.toBeNull();
      expect(q('database-toolbar-minimize')?.hidden).toBe(true);
    });

    it('hides and shows the bar from the Filter button while a rule exists', () => {
      const { controls } = withFilter();

      click('database-toolbar-filter');
      expect(controls.filterBar.hidden).toBe(true);
      expect(q('database-filter-picker')).toBeNull();

      click('database-toolbar-filter');
      expect(controls.filterBar.hidden).toBe(false);
      expect(q('database-filter-picker')).toBeNull();
    });

    it('shows the bar again when a column header sorts after a minimize', () => {
      const { controls, saved } = withFilter();

      saved.view = { ...saved.view, sorts: [{ id: 's1', propertyId: 'num', direction: 'asc' }] };
      controls.refresh();
      click('database-toolbar-minimize');
      controls.sortBy('num', document.body);
      click('database-header-sort-asc');

      expect(controls.filterBar.hidden).toBe(false);
      expect(q('database-sort-pill')).not.toBeNull();
    });

    // notion-motion.md Round 10 "Add filter picker": the already-filtered property is left out.
    it('leaves the filtered property out of "+ Filter"', () => {
      withFilter();
      click('database-filter-bar-add');

      expect(q('database-filter-picker')).not.toBeNull();
      expect(q('database-pick-property-num')).toBeNull();
      expect(q('database-pick-property-title')).not.toBeNull();
    });

    // notion-motion.md Round 18 §2 (r18-bar-addfilter-allused.raw): an empty list says "No results".
    it('says "No results" in "+ Filter" once every property is filtered', () => {
      const { controls, saved } = setup();

      saved.view = {
        ...saved.view,
        filters: [{ id: 'f1', propertyId: 'num', operator: 'greater_than', value: 5 }, { id: 'f2', propertyId: 'title', operator: 'contains', value: 'a' }],
      };
      controls.refresh();
      click('database-filter-bar-add');
      const note = q('database-filter-picker')?.querySelector('[data-blok-database-panel-note]');

      expect(note?.textContent).toBe('find.noResults');
      expect(q('database-filter-picker-advanced')).not.toBeNull();
    });

    it('keeps the bar, with only "+ Filter", after the last rule is deleted', () => {
      const { controls } = withFilter();

      click('database-filter-pill-f1');
      click('database-filter-more');
      click('database-filter-delete');

      expect(controls.filterBar.hidden).toBe(false);
      expect(q('database-filter-bar-add')).not.toBeNull();
      expect(document.querySelector('[data-filter-id]')).toBeNull();
    });
  });
});
