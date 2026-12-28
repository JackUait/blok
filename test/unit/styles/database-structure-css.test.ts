/**
 * Phase 6 structure look: the "New" split button (measured, research/08),
 * the button cell, the template banner, sub-item nesting, dependency
 * arrows and the linked-view states. jsdom has no CSS, so these read the
 * authored source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveColor, resolveThemed } from './helpers/notion-color';

const css = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const ruleBody = (selector: string): string =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter((match) => (match[1] ?? '').split(',').map((part) => part.trim()).includes(selector))
    .map((match) => match[2] ?? '')
    .join(';');

/** Each part, the property it paints and the token it reads. */
const PAINTS: Array<[string, string, string]> = [
  ['[data-blok-database-new] > button', 'background-color', '--blok-blue-fill-button'],
  ['[data-blok-database-new] > button', 'color', '--blok-blue-text-on-accent'],
  ['[data-blok-database-new] > button:last-child', 'box-shadow', '--blok-line-overlay'],
  // r5-notion.md §1: Notion's arrow is its yellow accent, rgb(216,163,47); the hover mark its red.
  ['[data-blok-database-timeline-arrow]', '--_blok-database-arrow-ink', '--blok-yellow-line-accent'],
  ['[data-blok-database-timeline-arrow-part="remove"] svg', 'color', '--blok-red-icon-accent'],
  ['[data-blok-database-timeline-arrow-part="remove"] span', 'background-color', '--blok-fill-page'],
  ['[data-blok-database-timeline-arrow][data-conflict]', '--_blok-database-arrow-ink', '--blok-red-line-accent'],
];

describe('database structure styles', () => {
  it.each(PAINTS)('%s paints %s from %s, a token set in every theme', (selector, property, token) => {
    expect(ruleBody(selector)).toMatch(new RegExp(`${property}: [^;]*var\\(${token}\\)`));
    expect(resolveThemed([`var(${token})`, `var(${token})`, `var(${token})`])).toHaveLength(3);
  });

  it('paints "New" as Notion\'s blue split button, darkened to pass AA for its words', () => {
    expect(resolveColor('var(--blok-blue-fill-button)', 'light')).toBe('rgb(30, 110, 195)');
    expect(resolveColor('var(--blok-blue-text-on-accent)', 'light')).toBe('rgb(255, 255, 255)');
    expect(ruleBody('[data-blok-database-new] > button')).toMatch(/height:\s*28px/);
    expect(ruleBody('[data-blok-database-new] > button:first-child')).toMatch(/border-start-end-radius:\s*0/);
  });

  it('indents a sub-item by its depth with logical properties', () => {
    const body = ruleBody('[data-blok-database-table-row][data-subitem-depth] [data-type="title"]');

    expect(body).toMatch(/padding-inline-start:\s*calc\(/);
    expect(body).toContain('--blok-database-subitem-depth');
  });

  // r19 db-table-subitem-row-drag: Notion's page icon moves 24px per level, and the "New sub-item" plus sits 42px in.
  it('indents a table level by 24px and "New sub-item" 18px more', () => {
    expect(ruleBody('[data-blok-database-table]')).toMatch(/--blok-database-subitem-indent:\s*24px/);
    expect(ruleBody('[data-blok-database-add-subitem] button')).toMatch(/padding-inline-start:\s*calc\(var\(--blok-space-2\) \+ var\(--blok-space-4-5\)/);
  });

  // Notion: an open triangle is rgb(56,56,54), a closed one rgb(142,139,134), and a row with no sub-items shows one on hover only.
  it('inks the toggle by state and hides an empty one until its row is hovered', () => {
    expect(ruleBody('[data-blok-database-subitem-toggle]')).toMatch(/color:\s*var\(--blok-icon-soft\)/);
    expect(ruleBody('[data-blok-database-subitem-toggle][aria-expanded="true"]')).toMatch(/color:\s*var\(--blok-icon\)/);
    expect(ruleBody('[data-blok-database-subitem-toggle][data-empty]')).toMatch(/opacity:\s*0(;|\s|$)/);
    expect(ruleBody('[data-blok-database-table-row]:hover [data-blok-database-subitem-toggle][data-empty]')).toMatch(/opacity:\s*1/);
    expect(ruleBody('[data-blok-database-subitem-toggle][data-empty]:focus-visible')).toMatch(/opacity:\s*1/);
  });

  it('turns the toggle when open, with no motion for reduced-motion users', () => {
    expect(ruleBody('[data-blok-database-subitem-toggle][aria-expanded="true"] svg')).toMatch(/rotate\(90deg\)/);
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));

    expect(reduced).toContain('[data-blok-database-subitem-toggle] svg');
  });

  it('draws each dependency arrow from its parts', () => {
    expect(ruleBody('[data-blok-database-timeline-arrows]')).toMatch(/pointer-events:\s*none/);
    expect(ruleBody('[data-blok-database-timeline-arrow-part="line"]')).toMatch(/stroke-width:\s*2px/);
    expect(ruleBody('[data-blok-database-timeline-arrow-part="head"]')).toMatch(/stroke-width:\s*2px/);
    expect(ruleBody('[data-blok-database-timeline-arrow-part="hit"]')).toMatch(/stroke-width:\s*16px/);
    expect(ruleBody('[data-blok-database-timeline-arrow-part="hit"]')).toMatch(/pointer-events:\s*stroke/);
    expect(ruleBody('[data-blok-database-timeline-arrow-part="remove"]')).toMatch(/display:\s*none/);
    expect(ruleBody('[data-blok-database-timeline-arrow]:hover [data-blok-database-timeline-arrow-part="remove"]')).toMatch(/display:\s*block/);
    expect(ruleBody('[data-blok-database-timeline-arrow]:hover [data-blok-database-timeline-arrow-part="head"]')).toMatch(/display:\s*none/);
    expect(ruleBody('[data-blok-database-timeline-arrow][data-conflict]')).toContain('--_blok-database-arrow-ink: var(--blok-red-line-accent)');
  });

  it('puts the link handle past the bar end, never over the resize zone', () => {
    expect(ruleBody('[data-blok-database-timeline-link-handle]')).toMatch(/inset-inline-end:\s*-/);
  });

  it('styles the banner\'s "Duplicate every…" button and the list\'s ↻ in neutral ink, never blue', () => {
    expect(ruleBody('[data-blok-database-template-repeat]')).toContain('cursor: pointer');
    expect(ruleBody('[data-blok-database-template-repeat]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(ruleBody('[data-blok-database-template-repeat-icon]')).toContain('color: var(--blok-icon-soft)');
  });

  it('puts a cadence row\'s value at its right end, in secondary ink (shot 61: "At  Around midnight ›")', () => {
    expect(ruleBody('[data-blok-popover-item-title]:has(> [data-blok-database-template-cadence-setting])')).toContain('flex: 1');
    expect(ruleBody('[data-blok-database-template-cadence-setting]')).toContain('justify-content: space-between');
    expect(ruleBody('[data-blok-database-template-cadence-value]')).toContain('color: var(--blok-text-soft)');
    expect(ruleBody('[data-blok-database-template-cadence-zone-offset]')).toContain('color: var(--blok-text-soft)');
  });

  it('lays out Edit cadence as measured: a panel that fills its card, 28px round day chips with 12px text, a chevron on the banner button', () => {
    expect(ruleBody('[data-blok-database-template-cadence]')).not.toMatch(/(^|[^-])width:/);
    const chip = ruleBody('[data-blok-database-template-cadence-days] button');

    expect(chip).toContain('width: 28px');
    expect(chip).toContain('height: 28px');
    expect(chip).toContain('border-radius: 50%');
    expect(chip).toContain('font-size: 12px');
    expect(ruleBody('[data-blok-database-template-repeat-chevron] svg')).toContain('width: 16px');
  });

  it('styles the button cell, template banner and linked-view states', () => {
    for (const selector of ['[data-blok-database-button]', '[data-blok-database-template-banner]', '[data-blok-database-source-missing]', '[data-blok-database-source-picker]', '[data-blok-database-add-subitem] button']) {
      expect(ruleBody(selector), selector).not.toBe('');
    }
  });
});

// notion-motion.md Round 35 (r35-newmenu.png ink rows): the description's text at 346-359, the rule at 370.2,
// "New template" at 383, in a menu at 303.2.
describe('templates menu description (Round 35)', () => {
  it('sets the description 9px under the header and the rule 6px under it', () => {
    expect(ruleBody('[data-blok-database-template-description]')).toContain('padding-block: var(--blok-space-2-25) var(--blok-space-0-5)');
  });

  it('leaves 4px between the rule and the first row', () => {
    expect(ruleBody("[data-blok-item-name='template-description'] + [data-blok-popover-item-separator]")).toContain('padding-block-end: var(--blok-space-1)');
  });
});
