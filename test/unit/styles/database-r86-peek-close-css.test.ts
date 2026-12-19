/**
 * notion-motion.md Round 41 Part A: the side peek's » is 12 x 12 of ink in Notion.
 * jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveThemed } from './helpers/notion-color';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const ruleBody = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = database.match(new RegExp(`(?:^|[{}])\\s*${escaped}\\s*\\{([^{}]*)\\}`));

  return match?.[1] ?? '';
};

/** A color with its alpha as the 0-255 byte, since Notion stores 8-digit hex. */
const alphaByte = (color: string): string =>
  color.replace(/^rgba\((.+),\s*([\d.]+)\)$/, (_match: string, rgb: string, alpha: string) => `rgba(${rgb}, ${Math.round(Number(alpha) * 255)}/255)`);

describe('side peek close glyph size', () => {
  // Keyline's » is 8.75 x 8.25 units of ink; 24px draws it 10.5 x 9.9.
  it('draws the side peek » at 24px', () => {
    const body = ruleBody('[data-peek-mode="side"] [data-blok-database-drawer-close] svg');

    expect(body).toContain('width: 24px');
    expect(body).toContain('height: 24px');
    expect(body).toContain('flex: none');
    expect(body).toContain('max-height: none');
  });

  // The full page's ‹ shares the button and was not measured.
  it('keeps the button glyph at 20px outside the side peek', () => {
    const body = ruleBody('[data-blok-database-drawer-close] svg');

    expect(body).toContain('width: 20px');
    expect(body).toContain('height: 20px');
  });
});

// notion-motion.md Round 56 §1 and r66-n-headers.raw: each 1x14 rule sits 8 from the buttons beside it
// (side: Open 794, rule 826, Switch 835, Previous 876), so a button step across a rule is 41.
describe('peek header rules', () => {
  it('spaces each rule 6px inside the toolbar\'s 2px gap', () => {
    expect(ruleBody('[data-blok-database-drawer-toolbar]')).toContain('gap: var(--blok-space-0-5)');
    expect(ruleBody('[data-blok-database-peek-separator]')).toContain('margin-inline: var(--blok-space-1-5)');
  });

  // notion-motion.md Round 81 §1 (r81-n-peek-header.raw): light rule ink.
  it('inks the light rule as Notion\'s', () => {
    expect(ruleBody('[data-blok-database-peek-separator]')).toContain('background-color: var(--blok-line-overlay)');
    expect(resolveThemed(Array<string>(3).fill('var(--blok-line-overlay)')).map(alphaByte))
      .toEqual(['rgba(28, 19, 1, 0.11)', 'rgba(255, 255, 235, 0.1)', 'rgba(255, 255, 235, 0.1)'].map(alphaByte));
  });
});
