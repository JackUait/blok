import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clean } from '../../../src/components/utils/sanitizer';
import {
  DATE_MENTION_ATTR,
  dateMentionHtml,
  localDateKey,
  storedDateLabel,
} from '../../../src/shared/date-mention';
import { matchDateQuery, shownDateLabel } from '../../../src/shared/date-mention-labels';
import { INLINE_TEXT_SANITIZE } from '../../../src/shared/inline-text-sanitize';
import { htmlToSegmentsDom } from '../../../src/components/utils/rich-text-dom';
import { htmlToSegmentsNode } from '../../../src/view/rich-text-node';
import { segmentsToHtml } from '../../../src/shared/rich-text/segments-to-html';
import { tableSanitize } from '../../../src/shared/tool-descriptions/sanitize/blocks';
import type { SanitizerConfig } from '../../../types';

describe('date mention', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keys a date by the local calendar day, not UTC', () => {
    expect(localDateKey(new Date(2026, 11, 12, 0, 30))).toBe('2026-12-12');
    expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('stores an English long date as the text', () => {
    expect(storedDateLabel('2026-12-12')).toBe('December 12, 2026');
    expect(storedDateLabel('2026-02-30')).toBeNull();
    expect(storedDateLabel('soon')).toBeNull();
  });

  it('builds the saved markup', () => {
    expect(dateMentionHtml('2026-12-12')).toBe(`<time ${DATE_MENTION_ATTR}="2026-12-12">December 12, 2026</time>`);
  });

  it('saves only the date and rebuilds the text from it', () => {
    const live = `a <time ${DATE_MENTION_ATTR}="2026-12-12" contenteditable="false" class="x" data-blok-mutation-free="true">Today</time> b`;

    expect(clean(live, INLINE_TEXT_SANITIZE)).toBe(`a ${dateMentionHtml('2026-12-12')} b`);
  });

  it('unwraps a time element that holds no valid date', () => {
    expect(clean(`<time ${DATE_MENTION_ATTR}="nope">x</time>`, INLINE_TEXT_SANITIZE)).toBe('x');
    expect(clean('<time datetime="2026-12-12">x</time>', INLINE_TEXT_SANITIZE)).toBe('x');
  });

  it('stores a time and an end date, as the date picker writes them', () => {
    expect(storedDateLabel('2026-12-13T09:05')).toBe('December 13, 2026 09:05');
    expect(storedDateLabel('2026-12-13/2026-12-15')).toBe('December 13, 2026 → December 15, 2026');
    expect(storedDateLabel('2026-12-13T09:00/2026-12-15T18:30')).toBe('December 13, 2026 09:00 → December 15, 2026 18:30');
    expect(storedDateLabel('2026-12-13T25:00')).toBeNull();
    expect(storedDateLabel('2026-12-13/2026-12-15/2026-12-16')).toBeNull();
    expect(storedDateLabel('2026-12-13T09:00:00.000Z')).toBeNull();
  });

  it('keeps a valid date format, time format and time zone, and drops the rest', () => {
    const live = `<time ${DATE_MENTION_ATTR}="2026-12-13T09:00" data-blok-date-format="full" data-blok-time-format="24_hour" data-blok-time-zone="Europe/Moscow" title="x">Today</time>`;

    expect(clean(live, INLINE_TEXT_SANITIZE)).toBe(
      `<time ${DATE_MENTION_ATTR}="2026-12-13T09:00" data-blok-date-format="full" data-blok-time-format="24_hour" data-blok-time-zone="Europe/Moscow">December 13, 2026 09:00</time>`
    );
    expect(clean(`<time ${DATE_MENTION_ATTR}="2026-12-13" data-blok-date-format="fancy" data-blok-time-format="9" data-blok-time-zone="<b>">x</time>`, INLINE_TEXT_SANITIZE))
      .toBe(dateMentionHtml('2026-12-13'));
  });

  it('survives in a table cell', () => {
    const content = tableSanitize().content as SanitizerConfig;

    expect(clean(dateMentionHtml('2026-12-12'), content)).toBe(dateMentionHtml('2026-12-12'));
  });

  it.each([['parse5', htmlToSegmentsNode], ['dom', htmlToSegmentsDom]] as const)('is one atomic segment that round-trips (%s)', (_name, read) => {
    const html = `on ${dateMentionHtml('2026-12-12')}!`;
    const segments = read(html);

    expect(segments).toEqual([
      { text: 'on ' },
      { embed: { html: dateMentionHtml('2026-12-12') } },
      { text: '!' },
    ]);
    expect(segmentsToHtml(segments)).toBe(html);
  });
});

describe('date mention labels', () => {
  const now = new Date(2026, 11, 12, 15, 0);

  it('names nearby days relative to now, in the reader language', () => {
    expect(shownDateLabel('2026-12-12', now, 'en')).toBe('Today');
    expect(shownDateLabel('2026-12-13', now, 'en')).toBe('Tomorrow');
    expect(shownDateLabel('2026-12-11', now, 'en')).toBe('Yesterday');
    expect(shownDateLabel('2026-12-12', now, 'ru')).toBe('Сегодня');
  });

  it('names the days of this week and the weeks around it as Notion does', () => {
    // Sunday, December 13, 2026: Notion showed "Next Sunday" for the 20th and "Next Friday" for the 18th.
    const sunday = new Date(2026, 11, 13, 10, 0);
    const t = (key: string): string => ({
      'tools.database.dateRelative.nextSunday': 'Next Sunday',
      'tools.database.dateRelative.nextFriday': 'Next Friday',
      'tools.database.dateRelative.lastSunday': 'Last Sunday',
    })[key] ?? key;

    expect(shownDateLabel('2026-12-20', sunday, 'en', t)).toBe('Next Sunday');
    expect(shownDateLabel('2026-12-18', sunday, 'en', t)).toBe('Next Friday');
    expect(shownDateLabel('2026-12-10', sunday, 'en', t)).toBe('Thursday');
    expect(shownDateLabel('2026-12-06', sunday, 'en', t)).toBe('Last Sunday');
    expect(shownDateLabel('2026-12-25', sunday, 'en', t)).toBe('December 25, 2026');
  });

  it('names other days by their full date', () => {
    expect(shownDateLabel('2026-12-25', now, 'en')).toBe('December 25, 2026');
    expect(shownDateLabel('2026-12-25', now, 'ru')).toBe('25 декабря 2026 г.');
  });

  it('matches a typed word to the one best day: today, tomorrow or yesterday', () => {
    expect(matchDateQuery('today', now, 'en')).toEqual(['2026-12-12']);
    expect(matchDateQuery('To', now, 'en')).toEqual(['2026-12-12']);
    expect(matchDateQuery('tom', now, 'en')).toEqual(['2026-12-13']);
    expect(matchDateQuery('yest', now, 'en')).toEqual(['2026-12-11']);
    expect(matchDateQuery('сег', now, 'ru')).toEqual(['2026-12-12']);
    expect(matchDateQuery('today', now, 'ru')).toEqual(['2026-12-12']);
    expect(matchDateQuery('roadmap', now, 'en')).toEqual([]);
  });

  it('offers today for a bare "@", as Notion does', () => {
    expect(matchDateQuery('', now, 'en')).toEqual(['2026-12-12']);
  });
});
