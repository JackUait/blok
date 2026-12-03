import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';
import { openNoDatePanel } from '../../../../src/tools/database/database-no-date';
import { openNewSourcePanel } from '../../../../src/tools/database/database-new-source-panel';
import { openLinkedAddView, openLinkedPicker } from '../../../../src/tools/database/database-linked-picker';
import { openFilterList } from '../../../../src/tools/database/database-view-settings-panel';
import type { ViewSettingsContext } from '../../../../src/tools/database/database-view-settings-panel';

const t = (key: string): string => key;
const panel = (testId: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-blok-testid="${testId}"]`);

  if (found === null) throw new Error(`no ${testId}`);

  return found;
};
const anchor = (): HTMLElement => document.body.appendChild(document.createElement('button'));
const source = { id: 's1', title: 'Tasks', parent: 'Page' };

describe('database panels take their width from the menu width table', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('"No date" is the table width, whatever its rows', () => {
    openNoDatePanel({
      anchor: anchor(),
      i18n: { t, getLocale: () => 'en' },
      rows: [{ id: 'r1', position: 'a0', properties: { 'p-title': 'A page title far wider than any menu could ever hold' } }],
      titlePropertyId: 'p-title',
      hint: 'hint',
      pick: vi.fn(),
      open: vi.fn(),
    });

    expect(panel('database-no-date').style.width).toBe(menuWidthPx('db-calendar-no-date', 'en'));
  });

  it.each(['en', 'hr'])('New data source and New database are their table widths in %s', (locale) => {
    openNewSourcePanel({ anchor: anchor(), t, locale, sources: () => [], linkExisting: vi.fn() });
    openNewSourcePanel({ anchor: anchor(), t, locale, sources: () => [], linkExisting: vi.fn(), newDatabase: true });

    expect(panel('database-new-source-panel').style.width).toBe(menuWidthPx('db-new-source-panel', locale));
    expect(panel('database-new-database-panel').style.width).toBe(menuWidthPx('db-new-database-panel', locale));
  });

  it.each(['en', 'ka', 'ru'])('the linked source picker and its New view page each take their own width in %s', (locale) => {
    openLinkedPicker({ anchor: anchor(), t, locale, sources: () => [source], views: () => [], newEmpty: vi.fn(), pickSource: () => undefined, newTableView: vi.fn(), copyView: vi.fn() });
    const picker = panel('database-linked-picker');

    expect(picker.style.width).toBe(menuWidthPx('db-linked-source-picker', locale));
    panel('database-linked-source-s1').click();
    expect(picker.style.width).toBe(menuWidthPx('db-linked-new-view', locale));
    expect(picker.hasAttribute('data-page-width')).toBe(true);
  });

  it.each(['en', 'ru'])('the linked add view panel and its New view page each take their own width in %s', (locale) => {
    openLinkedAddView({ anchor: anchor(), t, locale, source, newViewLabel: 'New board view', views: () => [], copyView: vi.fn() });
    const added = panel('database-linked-add-view');

    expect(added.style.width).toBe(menuWidthPx('db-linked-add-view', locale));
    panel('database-linked-source-s1').click();
    expect(added.style.width).toBe(menuWidthPx('db-linked-new-view', locale));
  });

  it('a button\'s "Edit pages in" filter list is its table width', () => {
    const ctx: ViewSettingsContext = {
      i18n: { t, getLocale: () => 'en' },
      view: () => ({ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }),
      schema: () => [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }],
      locked: () => false,
      layouts: ['table'],
      canDeleteView: () => false,
      updateView: vi.fn(),
      updatePersonal: vi.fn(),
      setLayout: vi.fn(),
      setLocked: vi.fn(),
      duplicateView: vi.fn(),
      deleteView: vi.fn(),
      copyViewLink: vi.fn(),
      groups: () => [],
    };

    openFilterList(anchor(), ctx, 'database-button-filter');

    expect(panel('database-button-filter').style.width).toBe(menuWidthPx('db-button-filter-list', 'en'));
  });
});
