import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { readMainCss } from './helpers/read-main-css';
import { resolveColor, THEMES, type NotionTheme } from './helpers/notion-color';

/**
 * Selected states are gray, never blue (CLAUDE.md "No blue selected states").
 * These tokens paint every selected popover item, active inline tool button
 * and the find bar's options button, so their defaults decide the whole editor.
 */

const css = readMainCss();

/**
 * The keyboard cursor fill counts as selected too: Notion paints it gray.
 * A database cell selection is not here: it is a selection, blue like the block plate (highlight rule 7, USER 2026-12-15).
 */
const SELECTED_FILLS = ['--blok-fill-strong-overlay', '--blok-fill-hover-overlay', '--blok-fill-selection-inactive-overlay', '--blok-line-strong-overlay', '--blok-line-accent'];

/** Selected ink: primary text and icon ink. */
const SELECTED_INKS = ['--blok-text', '--blok-icon'];

const declarations = (token: string, source = css): string[] =>
  [...source.matchAll(new RegExp(`${token}:\\s*([^;]+);`, 'g'))].map(match => match[1].trim());

const rgba = (token: string, theme: NotionTheme): number[] =>
  (resolveColor(`var(${token})`, theme).match(/[\d.]+/g) ?? []).map(Number);

/** The color a token paints over the page, in one theme. */
const painted = (token: string, theme: NotionTheme): number[] => {
  const [r, g, b, a = 1] = rgba(token, theme);
  const page = rgba('--blok-fill-page', theme);

  return [r, g, b].map((channel, i) => channel * a + page[i] * (1 - a));
};

const isGray = ([r, g, b]: number[]): boolean => Math.max(r, g, b) - Math.min(r, g, b) <= 12;

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('selected-state tokens are neutral', () => {
  it.each(SELECTED_FILLS)('%s is a gray fill in every theme', (token) => {
    THEMES.forEach(theme => expect(isGray(painted(token, theme)), `${token} in ${theme}`).toBe(true));
  });

  it.each(SELECTED_INKS)('%s is a gray ink in every theme', (token) => {
    THEMES.forEach(theme => expect(isGray(painted(token, theme)), `${token} in ${theme}`).toBe(true));
  });

  it('the keyboard cursor row paints the hover fill', () => {
    expect(declarations('--color-fill-hover-overlay')).toEqual(['var(--blok-fill-hover-overlay)']);
  });

  it('the public settingsButtonActive class paints primary ink on a gray fill', () => {
    const rule = css.match(/@utility blok-settings-button--active\s*\{([^}]*)\}/);

    expect(rule?.[1]).toContain('text-icon');
    expect(rule?.[1]).toContain('bg-fill-strong-overlay');
    expect(rule?.[1]).not.toContain('active-icon;');
  });

  it('the text Ask AI works on keeps a gray selection tint', () => {
    const rule = css.match(/::highlight\(blok-assistant-selection\)\s*\{([^}]*)\}/);

    expect(rule?.[1]).toContain('background-color: var(--blok-fill-selection-inactive-overlay)');
  });

  // The find bar's icons are one gray (--blok-find-icon); the plate alone marks the state.
  it('the find options button marks an active option with the gray plate and keeps its ink', () => {
    const rule = css.match(/\[data-blok-find-options\]\[data-blok-find-options-active\][^{]*\{([^}]*)\}/);

    expect(rule?.[1]).toContain('background: var(--blok-fill-strong-overlay)');
    expect(rule?.[1]).not.toMatch(/(^|[;\s])color:/);
  });

  it('a feed card marks your own reaction with the gray tokens, not Notion\'s blue', () => {
    const rule = css.match(/\[data-blok-database-feed-reaction\]\[data-mine\]\s*\{([^}]*)\}/);

    expect(rule?.[1]).toContain('background-color: var(--blok-fill-strong-overlay)');
    expect(rule?.[1]).toContain('color: var(--blok-icon)');
  });

  it('the row open in the side peek is ringed in primary ink, not Notion\'s blue', () => {
    // Every row carries the ring at opacity 0; the peeked row only shows it.
    const rule = css.match(/\[data-blok-database-table-row\]::before\s*\{([^}]*)\}/);

    expect(rule?.[1]).toContain('box-shadow: inset 0 0 0 1px var(--blok-icon)');
    expect(rule?.[1]).not.toMatch(/rgb|#[0-9a-f]{3,6}/i);
  });

  it('an on day chip in Edit cadence is gray with primary ink, not Notion\'s blue', () => {
    const rule = css.match(/\[data-blok-database-template-cadence-days\] button\[aria-pressed="true"\]\s*\{([^}]*)\}/);

    expect(rule?.[1]).toContain('background-color: var(--blok-fill-strong-overlay)');
    expect(rule?.[1]).toContain('color: var(--blok-icon)');
  });

  it('the current PDF thumbnail is ringed in primary ink with no fill, not blue', () => {
    const label = css.match(/\.blok-file-preview-pdf-thumb\[aria-current="true"\]\s*\{([^}]*)\}/)?.[1];
    const ring = css.match(/\.blok-file-preview-pdf-thumb\[aria-current="true"\] > canvas\s*\{([^}]*)\}/)?.[1];

    expect(label).toContain('color: var(--blok-text)');
    expect(label).not.toContain('background');
    expect(ring).toContain('outline: 2px solid var(--blok-line-accent)');
    expect(`${label}${ring}`).not.toMatch(/rgb|#[0-9a-f]{3,6}/i);
  });

  it('a pressed file preview toggle is gray with primary ink, not blue', () => {
    const rule = css.match(/\.blok-file-preview-icon-button\[aria-pressed="true"\]\s*\{([^}]*)\}/)?.[1];

    expect(rule).toContain('background: var(--blok-fill-strong-overlay)');
    expect(rule).toContain('color: var(--blok-icon)');
  });
});
