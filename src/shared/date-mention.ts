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

/** Optional display settings a mention keeps, as the date picker's Date format, time format and time zone rows set them. */
export const DATE_MENTION_FORMAT_ATTR = 'data-blok-date-format';
export const DATE_MENTION_TIME_FORMAT_ATTR = 'data-blok-time-format';
export const DATE_MENTION_TIME_ZONE_ATTR = 'data-blok-time-zone';

const DATE_FORMATS = ['full', 'short', 'month_day_year', 'day_month_year', 'year_month_day', 'relative'];
const TIME_FORMATS = ['12_hour', '24_hour', 'hidden'];
// An IANA zone name. Checked by shape, not Intl: the servers run this code without it.
const TIME_ZONE = /^[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)*$/;

const MENTION_PART = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?$/;

/** One stored part, `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`, as its saved text, or null. */
const storedPartLabel = (part: string): string | null => {
  const match = MENTION_PART.exec(part);
  const date = match === null ? null : parseDateKey(match[1]);

  if (match === null || date === null) {
    return null;
  }
  const day = `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  const [hours, minutes] = [match[2], match[3]];

  if (hours === undefined || minutes === undefined) {
    return day;
  }

  return Number(hours) < 24 && Number(minutes) < 60 ? `${day} ${hours}:${minutes}` : null;
};

/**
 * The saved text: one fixed language, so exports and saved data do not depend
 * on who saved them. The editor paints its own label over it.
 * @param value - `YYYY-MM-DD[THH:mm][/YYYY-MM-DD[THH:mm]]`, as the date picker writes it
 */
export const storedDateLabel = (value: string): string | null => {
  const parts = value.split('/');
  const labels = parts.map(storedPartLabel);

  if (parts.length > 2 || labels.some((label) => label === null)) {
    return null;
  }

  return labels.join(' → ');
};

/**
 * The saved markup of a date mention.
 * @param key - a valid `YYYY-MM-DD`
 */
export const dateMentionHtml = (key: string): string =>
  `<time ${DATE_MENTION_ATTR}="${key}">${storedDateLabel(key) ?? key}</time>`;

/**
 * Sanitizer rule for `<time>`: keeps the date and its valid display settings,
 * and resets the text to the stored label, so a painted "Today" is never saved.
 * Anything else is unwrapped.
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
  const valid = (attribute: string, test: (value: string) => boolean): boolean => {
    const value = node.getAttribute(attribute);

    return value !== null && test(value);
  };

  return {
    [DATE_MENTION_ATTR]: true,
    ...(valid(DATE_MENTION_FORMAT_ATTR, (value) => DATE_FORMATS.includes(value)) ? { [DATE_MENTION_FORMAT_ATTR]: true } : {}),
    ...(valid(DATE_MENTION_TIME_FORMAT_ATTR, (value) => TIME_FORMATS.includes(value)) ? { [DATE_MENTION_TIME_FORMAT_ATTR]: true } : {}),
    ...(valid(DATE_MENTION_TIME_ZONE_ATTR, (value) => TIME_ZONE.test(value)) ? { [DATE_MENTION_TIME_ZONE_ATTR]: true } : {}),
  };
};
