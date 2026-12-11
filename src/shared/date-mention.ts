import type { TagConfig } from '../../types/configs/sanitizer-config';

/** Holds the day as `YYYY-MM-DD`. The text is derived from it on save. */
export const DATE_MENTION_ATTR = 'data-blok-date';

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (value: number): string => String(value).padStart(2, '0');

/**
 * The local calendar day. Never `toISOString()`: that is UTC, so just after
 * midnight east of Greenwich it names yesterday.
 * @param date - the moment to key
 */
export const localDateKey = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/**
 * The day a key names, at local midnight, or `null` for a key that is not a real day.
 * @param key - `YYYY-MM-DD`
 */
export const parseDateKey = (key: string): Date | null => {
  const match = DATE_KEY.exec(key);

  if (match === null) {
    return null;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);

  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
};

// Not Intl: the servers run this code in JS engines without it.
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * The saved text: one fixed language, so exports and saved data do not depend
 * on who saved them. The editor paints its own label over it.
 * @param key - `YYYY-MM-DD`
 */
export const storedDateLabel = (key: string): string | null => {
  const date = parseDateKey(key);

  return date === null ? null : `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
};

/**
 * The saved markup of a date mention.
 * @param key - a valid `YYYY-MM-DD`
 */
export const dateMentionHtml = (key: string): string =>
  `<time ${DATE_MENTION_ATTR}="${key}">${storedDateLabel(key) ?? key}</time>`;

/**
 * Sanitizer rule for `<time>`: keeps the date and resets the text to the
 * stored label, so a painted "Today" is never saved. Anything else is unwrapped.
 * @param node - the cleaner's copy of the node, in its sandbox document
 */
export const preserveDateMention = (node: Element): TagConfig => {
  const label = storedDateLabel(node.getAttribute(DATE_MENTION_ATTR) ?? '');

  if (label === null) {
    return false;
  }
  if (node.textContent !== label) {
    // eslint-disable-next-line no-param-reassign -- the sanitizer passes a detached node
    node.textContent = label;
  }

  return { [DATE_MENTION_ATTR]: true };
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from `now`'s day to `date`'s day. Rounded: a DST day is 23 or 25 hours. */
const dayOffset = (date: Date, now: Date): number => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  return Math.round((date.getTime() - today.getTime()) / DAY_MS);
};

const capitalize = (text: string, locale: string): string =>
  text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);

/** "today", "tomorrow", "yesterday" in `locale`, from the runtime's own data. */
const relativeDay = (offset: -1 | 0 | 1, locale: string): string =>
  capitalize(new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(offset, 'day'), locale);

/**
 * What the editor shows for a date: Today, Tomorrow or Yesterday, else the full date.
 * @param key - `YYYY-MM-DD`
 * @param now - the reader's current moment
 * @param locale - the reader's language
 */
export const shownDateLabel = (key: string, now: Date, locale: string): string => {
  const date = parseDateKey(key);

  if (date === null) {
    return key;
  }
  const offset = dayOffset(date, now);

  if (offset === -1 || offset === 0 || offset === 1) {
    return relativeDay(offset, locale);
  }

  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(date);
};

const NEAR_DAYS = [0, 1, -1] as const;

/**
 * Days whose relative name starts with `query`, in `locale` or in English.
 * @param query - the text typed after "@"
 * @param now - the current moment
 * @param locale - the editor's language
 */
export const matchDateQuery = (query: string, now: Date, locale: string): string[] => {
  const typed = query.trim().toLocaleLowerCase(locale);

  if (typed === '') {
    return [];
  }

  return NEAR_DAYS
    .filter((offset) => [locale, 'en'].some((language) => relativeDay(offset, language).toLocaleLowerCase(language).startsWith(typed)))
    .map((offset) => localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)));
};
