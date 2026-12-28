import type { I18n } from '../../../types';
import { menuWidth } from '../../components/utils/popover/menu-width';
import { DatabasePanel, panelInput, panelText } from './database-panel';
import { rowPageGlyph } from './page-icon';
import type { DatabaseRow } from './types';

/** What the database toolbar's "No date (N)" button needs from a calendar or timeline view, or a map's "No place (N)". */
export interface NoDateControl {
  count: number;
  label: string;
  /** Stands for the label on a phone, beside the count. */
  icon: string;
  open: (anchor: HTMLElement) => void;
  /** Extra attributes the button carries while this control owns it. */
  attributes?: Readonly<Record<string, string>>;
}

export interface NoDatePanelOptions {
  anchor: HTMLElement;
  i18n: Pick<I18n, 't'> & Partial<Pick<I18n, 'getLocale'>>;
  rows: DatabaseRow[];
  titlePropertyId: string;
  hint: string;
  /** A row was clicked: give it a date. */
  pick: (rowId: string) => void;
  open: (rowId: string) => void;
  /** Whether a row's page has a body: it picks the row's page glyph. */
  rowHasBody?: (rowId: string) => boolean;
  /** A press on a row that may become a drag onto the view. */
  press?: (rowId: string, event: PointerEvent) => void;
}

/** Notion's "No date" popover (findings C03/C04): a search, a hint, then each undated page with "Open". */
export const openNoDatePanel = (options: NoDatePanelOptions): DatabasePanel => {
  const t = (key: string): string => options.i18n.t(key);
  const state = { query: '' };
  const list = document.createElement('div');
  const titleOf = (row: DatabaseRow): string => {
    const title = row.properties[options.titlePropertyId];

    return typeof title === 'string' ? title : '';
  };
  const fill = (panel: DatabasePanel): void => {
    const query = state.query.trim().toLowerCase();

    list.replaceChildren(...options.rows.filter((row) => titleOf(row).toLowerCase().includes(query)).map((row) => {
      const item = document.createElement('div');
      const title = document.createElement('span');
      const open = document.createElement('button');

      item.setAttribute('data-blok-database-no-date-row', '');
      item.setAttribute('data-row-id', row.id);
      item.setAttribute('role', 'button');
      item.tabIndex = 0;
      title.setAttribute('data-blok-database-no-date-title', '');
      title.textContent = titleOf(row);
      if (title.textContent === '') {
        title.setAttribute('data-placeholder', t('tools.database.cardTitlePlaceholder'));
      }
      open.type = 'button';
      open.setAttribute('data-blok-database-no-date-open', '');
      open.textContent = t('tools.database.tableOpen');
      open.addEventListener('click', (event) => {
        event.stopPropagation();
        panel.close();
        options.open(row.id);
      });
      item.append(rowPageGlyph(row, options.rowHasBody?.(row.id) === true, true) ?? '', title, open);
      item.addEventListener('click', () => {
        panel.close();
        options.pick(row.id);
      });
      item.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.target === item) {
          event.preventDefault();
          item.click();
        }
      });
      item.addEventListener('pointerdown', (event) => {
        if (event.button === 0 && !(event.target instanceof Element && event.target.closest('[data-blok-database-no-date-open]') !== null)) {
          options.press?.(row.id, event);
        }
      });

      return item;
    }));
  };

  list.setAttribute('data-blok-database-no-date-list', '');
  const panel = new DatabasePanel({
    anchor: options.anchor,
    testId: 'database-no-date',
    width: menuWidth('db-calendar-no-date', options.i18n.getLocale?.()),
    // notion-motion.md Round 46 §B: 4 under the toolbar button.
    gap: 4,
    backLabel: t('tools.database.peekBack'),
    closeLabel: t('tools.database.close'),
    root: {
      build: (current) => {
        const search = panelInput({
          value: state.query,
          placeholder: t('tools.database.noDateSearch'),
          label: t('tools.database.noDateSearch'),
          testId: 'database-no-date-search',
          onInput: (value) => {
            state.query = value;
            fill(current);
          },
        });

        fill(current);

        return [search, panelText(options.hint), list];
      },
    },
  });

  panel.open();

  return panel;
};
