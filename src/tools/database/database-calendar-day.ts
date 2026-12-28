import type { I18n } from '../../../types';
import { IconChevronLeft20, IconChevronRight20, IconPlus20 } from '../../components/icons';
import { menuWidth } from '../../components/utils/popover/menu-width';
import { addDays } from './calendar-dates';
import { toLocalDate } from './cells/date-format';
import { DatabasePanel, panelRow } from './database-panel';
import { rowPageGlyph } from './page-icon';
import type { DatabaseRow } from './types';

export interface DayPagesOptions {
  anchor: HTMLElement;
  i18n: Pick<I18n, 't'> & Partial<Pick<I18n, 'getLocale'>>;
  /** The day shown first, `YYYY-MM-DD`. */
  day: string;
  locale: string | undefined;
  rowsOn: (day: string) => DatabaseRow[];
  titleOf: (row: DatabaseRow) => string;
  rowHasBody: (rowId: string) => boolean;
  open: (rowId: string) => void;
  /** Absent when read-only. */
  add?: (day: string) => void;
}

/** The pages of one day, for a month too narrow to hold names. */
export const openDayPages = (options: DayPagesOptions): DatabasePanel => {
  const t = (key: string): string => options.i18n.t(key);
  const state = { day: options.day };
  const longDay = new Intl.DateTimeFormat(options.locale, { weekday: 'long', month: 'long', day: 'numeric' });

  const step = (panel: DatabasePanel, by: 1 | -1): HTMLButtonElement => {
    const button = document.createElement('button');

    button.type = 'button';
    button.setAttribute('data-blok-testid', by === 1 ? 'database-calendar-day-next' : 'database-calendar-day-previous');
    button.setAttribute('aria-label', t(by === 1 ? 'tools.database.timelineNext' : 'tools.database.timelinePrevious'));
    button.innerHTML = by === 1 ? IconChevronRight20 : IconChevronLeft20;
    button.addEventListener('click', () => {
      state.day = addDays(state.day, by);
      panel.refresh();
    });

    return button;
  };

  const panel = new DatabasePanel({
    anchor: options.anchor,
    testId: 'database-calendar-day-pages',
    width: menuWidth('db-calendar-no-date', options.i18n.getLocale?.()),
    backLabel: t('tools.database.peekBack'),
    closeLabel: t('tools.database.close'),
    root: {
      build: (current) => {
        const head = document.createElement('div');
        const title = document.createElement('div');

        head.setAttribute('data-blok-database-calendar-day-head', '');
        title.setAttribute('aria-live', 'polite');
        title.textContent = longDay.format(toLocalDate(state.day));
        head.append(title, step(current, -1), step(current, 1));

        const rows = options.rowsOn(state.day).map((row) => {
          const item = panelRow({
            label: options.titleOf(row),
            testId: `database-calendar-day-page-${row.id}`,
            onClick: () => {
              current.close();
              options.open(row.id);
            },
          });
          const glyph = rowPageGlyph(row, options.rowHasBody(row.id), true);

          if (glyph !== null) item.prepend(glyph);

          return item;
        });
        const { add } = options;

        return [head, ...rows, ...(add === undefined ? [] : [panelRow({
          label: t('tools.database.newPage'),
          testId: 'database-calendar-day-new',
          icon: IconPlus20,
          muted: true,
          onClick: () => {
            current.close();
            add(state.day);
          },
        })])];
      },
    },
  });

  panel.open();

  return panel;
};
