/**
 * Page icon sizes in the calendar, timeline and feed, measured in Notion
 * (research/16 §2). jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const ruleBody = (selector: string): string =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter((match) => (match[1] ?? '').split(',').map((part) => part.trim()).includes(selector))
    .map((match) => match[2] ?? '')
    .join(';');

const ICON = '[data-blok-database-page-icon]';

describe('database page icon sizes', () => {
  it.each([
    { name: 'calendar', parent: '[data-blok-database-calendar-event]', box: '14px', glyph: '12.6px', gap: 'calc(var(--blok-space-0-75) - var(--blok-space-1-5))' },
    { name: 'timeline', parent: '[data-blok-database-timeline-bar-content]', box: '20px', glyph: '18px', gap: '0' },
    { name: 'feed', parent: '[data-blok-database-feed-head]', box: '26px', glyph: '23.4px', gap: '0' },
  ])('$name: $box box, $glyph glyph, measured gap to the title', ({ parent, box, glyph, gap }) => {
    const body = ruleBody(`${parent} > ${ICON}`);

    expect(body).toMatch(new RegExp(`inline-size:\\s*${box.replace('.', '\\.')}`));
    expect(body).toMatch(new RegExp(`block-size:\\s*${box.replace('.', '\\.')}`));
    expect(body).toMatch(new RegExp(`font-size:\\s*${glyph.replace('.', '\\.')}`));
    expect(body).toMatch(new RegExp(`line-height:\\s*${glyph.replace('.', '\\.')}`));
    expect(body).toContain(`margin-inline-end: ${gap}`);
    expect(body).toMatch(/flex:\s*none/);
  });

  it('the parents keep the gaps the icon margins assume', () => {
    expect(ruleBody('[data-blok-database-calendar-event]')).toContain('gap: var(--blok-space-1-5)');
    expect(ruleBody('[data-blok-database-timeline-bar]')).toContain('gap: var(--blok-space-1-5)');
    expect(ruleBody('[data-blok-database-timeline-bar-content]')).toContain('gap: var(--blok-space-1-5)');
    expect(ruleBody('[data-blok-database-feed-head]')).toMatch(/gap:\s*var\(--blok-space-1\)/);
  });
});

describe('icon and name of a card', () => {
  const PLACEHOLDER = '[data-blok-database-page-icon-placeholder]';
  const CARD = '[data-blok-database-card]';
  const GALLERY = '[data-blok-database-gallery-card]';

  it.each([CARD, GALLERY])('%s: a chosen icon takes the same box as the page glyph', (card) => {
    const own = ruleBody(`${card} > ${ICON}`);
    const glyph = ruleBody(`${card} > ${PLACEHOLDER}`);

    for (const part of ['inline-size: 20px', 'block-size: 22.5px', 'margin-inline: 0 var(--blok-space-1-5)']) {
      expect(own).toContain(part);
      expect(glyph).toContain(part);
    }
    expect(own).toContain('font-size: 18px');
  });

  it('a long board name wraps beside its icon, not under it', () => {
    expect(ruleBody(`${CARD} > ${ICON}`)).toContain('float: inline-start');
    expect(ruleBody(`${CARD} > ${PLACEHOLDER}`)).toContain('float: inline-start');
    expect(ruleBody('[data-blok-database-card-title]')).toContain('display: flow-root');
    expect(ruleBody(`${ICON} + [data-blok-database-card-title]`)).toBe('');
    expect(ruleBody(`${PLACEHOLDER} + [data-blok-database-card-title]`)).toBe('');
  });

  it('a gallery name shares the line of a chosen icon, as it does with the page glyph', () => {
    expect(ruleBody(`${GALLERY} > ${ICON}`)).toContain('margin-block: var(--blok-space-2) calc(-22.5px - var(--blok-space-2))');
    expect(ruleBody(`${ICON} + [data-blok-database-gallery-title]`))
      .toContain('padding-inline-start: calc(var(--blok-space-2-75) + var(--blok-space-4-5) + var(--blok-space-1-75))');
    expect(ruleBody(`${ICON} + [data-blok-database-gallery-title]`)).not.toContain('display: inline');
  });

  it('a name field fits beside a chosen icon', () => {
    expect(ruleBody(`${ICON} + [data-blok-database-card-title-input]`)).toContain('width: calc(100% - 26px)');
  });
});
