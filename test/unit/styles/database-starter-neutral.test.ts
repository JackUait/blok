import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { readMainCss } from './helpers/read-main-css';

/**
 * Customize chips and view cards (research/27 §1b) ring a pick in blue in
 * Notion. Blok marks it with primary ink only (CLAUDE.md "No blue selected states").
 */
const css = readMainCss();

const rule = (selector: string): string => {
  const at = css.indexOf(`${selector} {`);

  if (at < 0) throw new Error(`no rule ${selector}`);

  return css.slice(at, css.indexOf('}', at));
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('starter Customize picks are neutral', () => {
  it.each(['[data-blok-database-starter-chip][aria-pressed="true"]', '[data-blok-database-starter-card][aria-pressed="true"]'])('%s has no fill and no ink of its own, and rings in primary ink', (selector) => {
    const body = rule(selector);

    expect(body).not.toMatch(/background/);
    expect(body).not.toMatch(/(^|[\s;{])color:/);
    expect(body).toMatch(/box-shadow:[^;]*var\(--blok-text\)/);
  });
});

describe('the database icon a template gives (research/27:42)', () => {
  it('is a 21x21 tile with the 21–34px control corner, tinted with the Suggested tile tokens', () => {
    const body = rule('[data-blok-database-icon]');

    expect(body).toMatch(/inline-size:\s*21px/);
    expect(body).toMatch(/block-size:\s*21px/);
    expect(body).toContain('border-radius: var(--blok-radius-control)');
    for (const tint of ['green', 'blue', 'gray']) {
      const paint = (selector: string): string[] =>
        [...rule(selector).matchAll(/(?:^|[\s;{])(background-color|color):\s*([^;]+)/g)].map((match) => `${match[1]}: ${match[2].trim()}`);

      expect(paint(`[data-blok-database-icon="${tint}"]`)).toHaveLength(2);
      expect(paint(`[data-blok-database-icon="${tint}"]`)).toEqual(paint(`[data-blok-database-starter-tile="${tint}"]`));
    }
  });

  it('the template menu\'s "Default" reads in secondary ink, no fill', () => {
    const body = rule('[data-blok-database-template-default]');

    expect(body).toContain('var(--blok-text-soft)');
    expect(body).not.toMatch(/background/);
  });
});

// notion-motion.md Round 67 §1: an emoji icon is a 22x22 button at 538 with the title at 567 (no icon: 539).
describe('an emoji database icon', () => {
  it('is a 22x22 button 1px before the title\'s start, the title 6px after its box', () => {
    const body = rule('[data-blok-database-icon="emoji"]');

    expect(body).toMatch(/inline-size:\s*22px/);
    expect(body).toMatch(/block-size:\s*22px/);
    expect(body).toContain('margin-inline-end: var(--blok-space-1-5)');
    expect(body).toMatch(/position:\s*relative/);
    expect(body).toMatch(/inset-inline-start:\s*-1px/);
  });
});

describe('a template\'s database icon sits right before the title', () => {
  // With tabs the title carries the centring offset itself, so the icon took it over (research/27:42).
  it('the icon takes the content offset and the title after it drops its own', () => {
    expect(rule('[data-blok-database-icon]')).toMatch(/margin-inline-start: calc\(max\(0px, calc\(\(100% - var\(--blok-content-max-width, var\(--max-width-content\)\)\) \* var\(--_blok-database-lead, 0\.5\)\)\) \+ var\(--blok-frame-inset\)\)/);
    expect(rule('[data-blok-database-icon] + [data-blok-database-title]')).toMatch(/padding-inline-start: 0/);
    expect(rule('[data-blok-database-title-row][data-single-view] [data-blok-database-icon]')).toMatch(/margin-inline-start: 0/);
  });
});
