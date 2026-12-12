import type { I18n } from '../../types';
import { localDateKey, parseDateKey } from './date-mention';
import { relativeDay } from './relative-day';

// Apart from date-mention.ts: the sanitizer imports that file into every text tool, and these labels need Intl.

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from `now`'s day to `date`'s day. Rounded: a DST day is 23 or 25 hours. */
const dayOffset = (date: Date, now: Date): number => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  return Math.round((date.getTime() - today.getTime()) / DAY_MS);
};

const capitalize = (text: string, locale: string): string =>
  text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);

/** "today", "tomorrow", "yesterday" in `locale`, from the runtime's own data. */
const nearDayName = (offset: -1 | 0 | 1, locale: string): string =>
  capitalize(new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(offset, 'day'), locale);

/**
 * What the editor shows for a date, as Notion's relative format: Today,
 * Tomorrow, Yesterday, a weekday this week, Last or Next <weekday> around it,
 * else the full date.
 * @param key - `YYYY-MM-DD`
 * @param now - the reader's current moment
 * @param locale - the reader's language
 * @param t - translates the Last/Next weekday keys; without it those weeks show the full date
 */
export const shownDateLabel = (key: string, now: Date, locale: string, t?: I18n['t']): string => {
  const date = parseDateKey(key);

  if (date === null) {
    return key;
  }

  return relativeDay(dayOffset(date, now), date, now, locale, t === undefined ? undefined : { t })
    ?? new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(date);
};

const NEAR_DAYS = [0, 1, -1] as const;

/**
 * The one day `query` names, as Notion offers it: today for a bare "@", else
 * the first of today, tomorrow, yesterday whose name, in `locale` or English,
 * starts with the query.
 * @param query - the text typed after "@"
 * @param now - the current moment
 * @param locale - the editor's language
 */
export const matchDateQuery = (query: string, now: Date, locale: string): string[] => {
  const typed = query.trim().toLocaleLowerCase(locale);
  const offset = NEAR_DAYS.find((near) =>
    [locale, 'en'].some((language) => nearDayName(near, language).toLocaleLowerCase(language).startsWith(typed)));

  return offset === undefined
    ? []
    : [localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset))];
};
