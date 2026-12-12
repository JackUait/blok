import type { I18n } from '../../types';

/** Literal keys, Monday first, so the i18n checks see each one. One key per weekday: the adjective agrees with it. */
const LAST_WEEKDAY_KEYS = [
  'tools.database.dateRelative.lastMonday',
  'tools.database.dateRelative.lastTuesday',
  'tools.database.dateRelative.lastWednesday',
  'tools.database.dateRelative.lastThursday',
  'tools.database.dateRelative.lastFriday',
  'tools.database.dateRelative.lastSaturday',
  'tools.database.dateRelative.lastSunday',
] as const;

const NEXT_WEEKDAY_KEYS = [
  'tools.database.dateRelative.nextMonday',
  'tools.database.dateRelative.nextTuesday',
  'tools.database.dateRelative.nextWednesday',
  'tools.database.dateRelative.nextThursday',
  'tools.database.dateRelative.nextFriday',
  'tools.database.dateRelative.nextSaturday',
  'tools.database.dateRelative.nextSunday',
] as const;

const capitalize = (text: string, locale: string): string => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);

/**
 * Relative words for a day `diff` days from today (research/30 B6): ±1 day as
 * Today / Tomorrow / Yesterday, the rest of this Monday–Sunday week as the
 * weekday, the weeks around it as "Last" / "Next" <weekday>. null further out,
 * or for those two weeks when there is no `i18n`. Monday is fixed: Notion's
 * grid starts on Sunday and the rule still splits weeks on Monday.
 */
export const relativeDay = (diff: number, date: Date, now: Date, locale: string, i18n?: Pick<I18n, 't'>): string | null => {
  if (Math.abs(diff) <= 1) {
    // research/23 §1: Notion writes "Today".
    return capitalize(new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(diff, 'day'), locale);
  }
  const todayFromMonday = (now.getDay() + 6) % 7;
  const week = Math.floor((todayFromMonday + diff) / 7);
  const weekday = todayFromMonday + diff - week * 7;

  if (week === 0) return capitalize(new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date), locale);
  if (i18n === undefined || Math.abs(week) > 1) return null;

  return i18n.t((week < 0 ? LAST_WEEKDAY_KEYS : NEXT_WEEKDAY_KEYS)[weekday]);
};
